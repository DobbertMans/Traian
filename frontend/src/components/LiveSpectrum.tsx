import { useEffect, useMemo, useRef, useState } from "react";
import type { Classification, SpectrumFrame } from "../../../contracts/ts";
import { HONESTY_LABELS, SENSITIVITY_K_MAX, SENSITIVITY_K_MIN } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

interface LiveSpectrumProps {
  frame: SpectrumFrame;
  classification?: Classification | null;
  calibrating?: boolean;
  lastEventTs?: string;
  onCalibrate?: () => void;
  /** Sensitivity slider (D-37). Omit to hide the control. */
  onChangeK?: (k: number) => void;
  /** Short note under the slider (e.g. live backend vs. offline local preview). */
  sensitivityNote?: string;
}

/** Backend analysis band (D-36) and f0 search range, mirrored for display only. */
export const ANALYSIS_BAND_HZ: [number, number] = [80, 3500];
export const F0_SEARCH_HZ: [number, number] = [70, 1200];
const MAX_MARKED_F0_HZ = 1500;
const MAX_HARMONIC_MARKERS = 16;
const PLOT_HEIGHT = 210;
const WATERFALL_ROWS = 96;
const PAD = { left: 38, right: 10, top: 12, bottom: 24 };

const isJsdom = () => typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");

/** 256-entry dark → cyan → amber colour map for the waterfall. */
const WATERFALL_LUT: Uint8ClampedArray = (() => {
  const stops: Array<[number, [number, number, number]]> = [
    [0, [8, 13, 22]],
    [0.35, [30, 58, 138]],
    [0.6, [8, 145, 178]],
    [0.82, [250, 204, 21]],
    [1, [254, 243, 199]],
  ];
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i += 1) {
    const t = i / 255;
    let k = 0;
    while (k < stops.length - 2 && t > stops[k + 1][0]) k += 1;
    const [t0, c0] = stops[k];
    const [t1, c1] = stops[k + 1];
    const u = (t - t0) / Math.max(1e-6, t1 - t0);
    for (let j = 0; j < 3; j += 1) lut[i * 3 + j] = c0[j] + (c1[j] - c0[j]) * u;
  }
  return lut;
})();

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : -80;
}

/** Display range from the frame: floor median − 18 dB … peak + 6 dB (≥ 45 dB span). */
function targetRange(frame: SpectrumFrame): { lo: number; hi: number } {
  const lo = median(frame.noise_floor_db) - 18;
  const peak = Math.max(...frame.magnitudes_db);
  return { lo, hi: Math.max(peak + 6, lo + 45) };
}

export function LiveSpectrum({
  frame,
  classification = null,
  calibrating = false,
  lastEventTs,
  onCalibrate,
  onChangeK,
  sensitivityNote,
}: LiveSpectrumProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waterfallRef = useRef<HTMLCanvasElement | null>(null);
  const rangeRef = useRef<{ lo: number; hi: number } | null>(null);
  const [hoverBin, setHoverBin] = useState<number | null>(null);
  const [draftK, setDraftK] = useState<number | null>(null);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const binHz = frame.f_max_hz / Math.max(1, frame.magnitudes_db.length);
  const binToHz = (idx: number) => (idx + 0.5) * binHz;

  const peakInfo = useMemo(() => {
    let bestIdx = 0;
    let bestDb = -Infinity;
    const len = frame.magnitudes_db.length;
    for (let i = 1; i < len; i += 1) {
      if (frame.magnitudes_db[i] > bestDb) {
        bestDb = frame.magnitudes_db[i];
        bestIdx = i;
      }
    }
    return {
      bin: bestIdx,
      freqHz: (bestIdx + 0.5) * (frame.f_max_hz / Math.max(1, len)),
      db: Number.isFinite(bestDb) ? bestDb : -80,
    };
  }, [frame.magnitudes_db, frame.f_max_hz]);

  const f0 = classification?.features.f0_hz;
  const harmonics = useMemo(() => {
    if (typeof f0 !== "number" || f0 <= 40 || f0 > MAX_MARKED_F0_HZ) return [];
    const out: number[] = [];
    for (let h = 1; h <= MAX_HARMONIC_MARKERS && f0 * h <= frame.f_max_hz; h += 1) {
      out.push(f0 * h);
    }
    return out;
  }, [f0, frame.f_max_hz]);

  // Line plot: magnitude, floor, threshold, bands, harmonic comb
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || isJsdom()) return;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;

    const target = targetRange(frame);
    const prev = rangeRef.current ?? target;
    const range = {
      lo: prev.lo + 0.25 * (target.lo - prev.lo),
      hi: prev.hi + 0.25 * (target.hi - prev.hi),
    };
    rangeRef.current = range;

    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const cssWidth = canvas.clientWidth || 640;
    const cssHeight = PLOT_HEIGHT;
    if (canvas.width !== Math.round(cssWidth * dpr) || canvas.height !== Math.round(cssHeight * dpr)) {
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    const plotW = Math.max(10, cssWidth - PAD.left - PAD.right);
    const plotH = Math.max(10, cssHeight - PAD.top - PAD.bottom);

    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = "#080d16";
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const mapX = (freqHz: number) =>
      PAD.left + (Math.max(0, Math.min(frame.f_max_hz, freqHz)) / frame.f_max_hz) * plotW;
    const mapY = (db: number) => {
      const clamped = Math.max(range.lo, Math.min(range.hi, db));
      return PAD.top + plotH - ((clamped - range.lo) / (range.hi - range.lo)) * plotH;
    };

    // Analysis band (80–3500 Hz) and f0 search range (70–1200 Hz)
    ctx.fillStyle = "rgba(56, 189, 248, 0.055)";
    ctx.fillRect(mapX(ANALYSIS_BAND_HZ[0]), PAD.top, mapX(ANALYSIS_BAND_HZ[1]) - mapX(ANALYSIS_BAND_HZ[0]), plotH);
    ctx.fillStyle = "rgba(249, 115, 22, 0.5)";
    ctx.fillRect(mapX(F0_SEARCH_HZ[0]), PAD.top + plotH - 3, mapX(F0_SEARCH_HZ[1]) - mapX(F0_SEARCH_HZ[0]), 3);

    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const step = range.hi - range.lo > 70 ? 20 : 10;
    for (let db = Math.ceil(range.lo / step) * step; db <= range.hi; db += step) {
      const y = mapY(db);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD.left, y);
      ctx.lineTo(PAD.left + plotW, y);
      ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.fillText(`${db}`, PAD.left - 5, y);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let f = 0; f <= frame.f_max_hz; f += 500) {
      const x = mapX(f);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
      ctx.beginPath();
      ctx.moveTo(x, PAD.top);
      ctx.lineTo(x, PAD.top + plotH);
      ctx.stroke();
      ctx.fillStyle = "#64748b";
      ctx.fillText(f === 0 ? "0" : `${f / 1000}k`, x, PAD.top + plotH + 6);
    }

    // Harmonic comb markers (any f0 up to 1.5 kHz)
    if (harmonics.length > 0) {
      ctx.setLineDash([2, 3]);
      ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
      harmonics.forEach((fh, i) => {
        const hx = mapX(fh);
        ctx.strokeStyle = i === 0 ? "rgba(249, 115, 22, 0.75)" : "rgba(249, 115, 22, 0.3)";
        ctx.beginPath();
        ctx.moveTo(hx, PAD.top);
        ctx.lineTo(hx, PAD.top + plotH);
        ctx.stroke();
        if (i < 8) {
          ctx.fillStyle = "rgba(251, 146, 60, 0.9)";
          ctx.fillText(i === 0 ? "f0" : `${i + 1}×`, hx, PAD.top + 1);
        }
      });
      ctx.setLineDash([]);
    }

    const drawSeries = (series: number[], stroke: string, lineWidth: number, dashed: boolean, fill: boolean) => {
      if (series.length === 0) return;
      ctx.beginPath();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dashed ? [4, 3] : []);
      series.forEach((val, idx) => {
        const x = mapX(binToHz(idx));
        const y = mapY(val);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      if (fill) {
        ctx.lineTo(PAD.left + plotW, PAD.top + plotH);
        ctx.lineTo(PAD.left, PAD.top + plotH);
        ctx.closePath();
        ctx.fillStyle = "rgba(56, 189, 248, 0.13)";
        ctx.fill();
      }
      ctx.setLineDash([]);
    };

    drawSeries(frame.noise_floor_db, "#64748b", 1.1, true, false);
    drawSeries(frame.threshold_db, "#f59e0b", 1.3, false, false);
    drawSeries(frame.magnitudes_db, "#38bdf8", 1.7, false, true);

    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.arc(mapX(peakInfo.freqHz), mapY(peakInfo.db), 3.5, 0, Math.PI * 2);
    ctx.fill();

    if (hoverBin !== null && hoverBin >= 0 && hoverBin < frame.magnitudes_db.length) {
      const hx = mapX(binToHz(hoverBin));
      ctx.strokeStyle = "rgba(226, 232, 240, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, PAD.top);
      ctx.lineTo(hx, PAD.top + plotH);
      ctx.stroke();
    }
    ctx.restore();
    // binToHz is derived from frame
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, harmonics, peakInfo, hoverBin]);

  // Waterfall: one row per spectrum frame, newest on top (persistent lines = vertical streaks)
  useEffect(() => {
    const canvas = waterfallRef.current;
    if (!canvas || isJsdom()) return;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;
    const width = frame.magnitudes_db.length;
    if (canvas.width !== width || canvas.height !== WATERFALL_ROWS) {
      canvas.width = width;
      canvas.height = WATERFALL_ROWS;
      ctx.fillStyle = "#080d16";
      ctx.fillRect(0, 0, width, WATERFALL_ROWS);
    }
    ctx.drawImage(canvas, 0, 0, width, WATERFALL_ROWS - 1, 0, 1, width, WATERFALL_ROWS - 1);
    const range = rangeRef.current ?? targetRange(frame);
    const row = ctx.createImageData(width, 1);
    for (let b = 0; b < width; b += 1) {
      const t = (frame.magnitudes_db[b] - range.lo) / Math.max(1, range.hi - range.lo);
      const i = Math.max(0, Math.min(255, Math.round(t * 255)));
      row.data[b * 4] = WATERFALL_LUT[i * 3];
      row.data[b * 4 + 1] = WATERFALL_LUT[i * 3 + 1];
      row.data[b * 4 + 2] = WATERFALL_LUT[i * 3 + 2];
      row.data[b * 4 + 3] = 255;
    }
    ctx.putImageData(row, 0, 0);
  }, [frame]);

  useEffect(() => {
    return () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
    };
  }, []);

  const sourceLabel =
    frame.source === "GROVE"
      ? HONESTY_LABELS.grove_mic
      : frame.source === "MIC"
        ? HONESTY_LABELS.laptop_mic
        : HONESTY_LABELS.mock_mode;

  const hoverDetails =
    hoverBin !== null && hoverBin >= 0 && hoverBin < frame.magnitudes_db.length
      ? {
          freqHz: binToHz(hoverBin),
          mag: frame.magnitudes_db[hoverBin],
          floor: frame.noise_floor_db[hoverBin],
          thresh: frame.threshold_db[hoverBin],
        }
      : null;

  const kShown = draftK ?? frame.k;
  const releaseDraft = () => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => setDraftK(null), 700);
  };

  return (
    <section className="card" aria-label="Spectru acustic live">
      <div className="card-header">
        <div>
          <h3 style={{ margin: 0 }}>
            Spectru FFT 0–{frame.f_max_hz} Hz · {frame.fft_size} pct · {frame.magnitudes_db.length} benzi
          </h3>
          <p className="honesty-note" style={{ margin: "0.2rem 0 0" }}>
            Eșantionare {frame.sample_rate_hz} Hz · bandă analiză {ANALYSIS_BAND_HZ[0]}–
            {ANALYSIS_BAND_HZ[1]} Hz · căutare f0 {F0_SEARCH_HZ[0]}–{F0_SEARCH_HZ[1]} Hz · fără
            audio brut stocat sau transmis pe /ws/live
          </p>
        </div>
        <HonestyBadge provenance={frame.provenance} label={sourceLabel} />
      </div>

      <div className="spectrum-status-bar">
        <span
          role="status"
          className={frame.clipped ? "clip-pill clip-pill-warn" : "clip-pill clip-pill-ok"}
          data-testid="adc-clip-badge"
        >
          {frame.clipped ? "ATENȚIE: saturație ADC (clipping)" : "Semnal nesaturat"}
        </span>
        <span className="meta-pill">Prag: podea + {frame.k.toFixed(1)}·MAD</span>
        <span className="meta-pill">
          Vârf: {peakInfo.freqHz.toFixed(0)} Hz ({peakInfo.db.toFixed(1)} dB)
        </span>
        {typeof f0 === "number" ? (
          <span className="meta-pill meta-pill-accent">
            f0 {f0.toFixed(1)} Hz · {harmonics.length} markeri armonici
          </span>
        ) : null}
        {calibrating ? <span className="meta-pill meta-pill-warn">Calibrare podea…</span> : null}
      </div>

      <canvas
        ref={canvasRef}
        width={640}
        height={PLOT_HEIGHT}
        className="spectrum-canvas"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (e.clientX - rect.left - PAD.left) / Math.max(1, rect.width - PAD.left - PAD.right);
          if (relX < 0 || relX > 1) {
            setHoverBin(null);
            return;
          }
          setHoverBin(Math.min(frame.magnitudes_db.length - 1, Math.floor(relX * frame.magnitudes_db.length)));
        }}
        onMouseLeave={() => setHoverBin(null)}
      />
      <div className="waterfall-wrap" style={{ paddingLeft: PAD.left, paddingRight: PAD.right }}>
        <canvas
          ref={waterfallRef}
          className="waterfall-canvas"
          aria-label="Spectrogramă cascadă: liniile verticale persistente sunt armonice stabile"
        />
        <span className="waterfall-caption">
          Cascadă (cel mai nou sus) — liniile verticale continue = armonice persistente; vocea apare
          ca pete scurte
        </span>
      </div>

      <div className="spectrum-legend">
        <span>
          <i className="swatch swatch-mag" /> Magnitudine (512 benzi)
        </span>
        <span>
          <i className="swatch swatch-floor" /> Podea zgomot
        </span>
        <span>
          <i className="swatch swatch-thresh" /> Prag ({frame.k.toFixed(1)}·MAD)
        </span>
        <span>
          <i className="swatch swatch-comb" /> Pieptene armonic (f0 · n)
        </span>
        <span>Nod: {frame.node_id}</span>
        {hoverDetails ? (
          <span className="hover-readout">
            Cursor: {hoverDetails.freqHz.toFixed(0)} Hz · {hoverDetails.mag.toFixed(1)} dB (podea{" "}
            {hoverDetails.floor.toFixed(1)} / prag {hoverDetails.thresh.toFixed(1)})
          </span>
        ) : (
          <span>Timestamp cadru: {lastEventTs ?? "—"}</span>
        )}
      </div>

      {onChangeK || onCalibrate ? (
        <div className="detect-controls" role="group" aria-label="Control detecție">
          {onChangeK ? (
            <label className="k-slider">
              <span>
                Sensibilitate <strong>k = {kShown.toFixed(1)}</strong>·MAD
                <small> (mic = sensibil · mare = conservator)</small>
              </span>
              <input
                type="range"
                min={SENSITIVITY_K_MIN}
                max={SENSITIVITY_K_MAX}
                step={0.1}
                value={kShown}
                aria-label="Sensibilitate detecție k (multiplu MAD)"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setDraftK(v);
                  onChangeK(v);
                }}
                onPointerUp={releaseDraft}
                onKeyUp={releaseDraft}
                onBlur={releaseDraft}
              />
              {sensitivityNote ? <small className="honesty-note">{sensitivityNote}</small> : null}
            </label>
          ) : null}
          {onCalibrate ? (
            <button
              type="button"
              className="btn btn-sm"
              disabled={calibrating}
              onClick={onCalibrate}
              title="Reînvață podeaua de zgomot a camerei (păstrați liniște 6 s)"
            >
              {calibrating ? "Calibrare podea în curs…" : "↻ Re-calibrează podea (6 s)"}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
