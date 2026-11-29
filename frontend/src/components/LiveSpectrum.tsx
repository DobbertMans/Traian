import { useEffect, useMemo, useRef, useState } from "react";
import type { Classification, SpectrumFrame } from "../../../contracts/ts";
import { SENSITIVITY_K_MAX, SENSITIVITY_K_MIN } from "../../../contracts/ts";
import { cssVar, isJsdom } from "../hooks";
import { EN_LABELS } from "../labels";

interface LiveSpectrumProps {
  frame: SpectrumFrame;
  classification?: Classification | null;
  calibrating?: boolean;
  lastEventTs?: string;
  onCalibrate?: () => void;
  /** Sensitivity slider (D-37). Omit to hide the control. */
  onChangeK?: (k: number) => void;
  /** Short note under the slider (live backend vs. offline local preview). */
  sensitivityNote?: string;
  /** Active colour theme — canvases re-read their palette when it changes. */
  theme?: string;
}

/** Backend analysis band (D-36) and f0 search range, mirrored for display only. */
export const ANALYSIS_BAND_HZ: [number, number] = [80, 3500];
export const F0_SEARCH_HZ: [number, number] = [70, 1200];
const MAX_MARKED_F0_HZ = 1500;
const MAX_HARMONIC_MARKERS = 16;
const PLOT_HEIGHT = 230;
const WATERFALL_ROWS = 80;
/** Rows painted before the waterfall stops showing its "fills as frames arrive" hint. */
const WATERFALL_READY_ROWS = 6;
const PAD = { left: 40, right: 12, top: 16, bottom: 26 };

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "").trim();
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0");
  const n = parseInt(full.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [0, 0, 0];
}

/** 256-entry colour map interpolated through the theme's five waterfall stops. */
function buildLut(stops: string[]): Uint8ClampedArray {
  const rgb = stops.map(hexToRgb);
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i += 1) {
    const t = (i / 255) * (rgb.length - 1);
    const k = Math.min(rgb.length - 2, Math.floor(t));
    const u = t - k;
    for (let j = 0; j < 3; j += 1) lut[i * 3 + j] = rgb[k][j] + (rgb[k + 1][j] - rgb[k][j]) * u;
  }
  return lut;
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : -80;
}

/** Display range: floor median − 18 dB … peak + 6 dB (≥ 45 dB span). */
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
  theme = "light",
}: LiveSpectrumProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const waterfallRef = useRef<HTMLCanvasElement | null>(null);
  const rangeRef = useRef<{ lo: number; hi: number } | null>(null);
  const lutRef = useRef<{ theme: string; lut: Uint8ClampedArray } | null>(null);
  const [hoverBin, setHoverBin] = useState<number | null>(null);
  const [draftK, setDraftK] = useState<number | null>(null);
  const [showWaterfall, setShowWaterfall] = useState<boolean>(true);
  const [waterfallRows, setWaterfallRows] = useState<number>(0);
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const binHz = frame.f_max_hz / Math.max(1, frame.magnitudes_db.length);

  const f0 = classification?.features.f0_hz;
  const harmonics = useMemo(() => {
    if (typeof f0 !== "number" || f0 <= 40 || f0 > MAX_MARKED_F0_HZ) return [];
    const out: number[] = [];
    for (let h = 1; h <= MAX_HARMONIC_MARKERS && f0 * h <= frame.f_max_hz; h += 1) out.push(f0 * h);
    return out;
  }, [f0, frame.f_max_hz]);

  // Line plot: magnitude (gradient fill), floor, threshold, bands, harmonic comb
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || isJsdom()) return;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;

    const col = {
      bg: cssVar(canvas, "--plot-bg", "#ffffff"),
      grid: cssVar(canvas, "--plot-grid", "rgba(0,0,0,0.08)"),
      axis: cssVar(canvas, "--plot-axis", "#6b726c"),
      band: cssVar(canvas, "--plot-band", "rgba(20,69,47,0.05)"),
      line: cssVar(canvas, "--plot-line", "#14452f"),
      fillTop: cssVar(canvas, "--plot-fill-top", "rgba(20,69,47,0.28)"),
      floor: cssVar(canvas, "--plot-floor", "#8a918b"),
      thresh: cssVar(canvas, "--plot-thresh", "#c2410c"),
      comb: cssVar(canvas, "--plot-comb", "#c2410c"),
    };

    const target = targetRange(frame);
    const prev = rangeRef.current ?? target;
    const range = { lo: prev.lo + 0.2 * (target.lo - prev.lo), hi: prev.hi + 0.2 * (target.hi - prev.hi) };
    rangeRef.current = range;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || 800;
    const h = PLOT_HEIGHT;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.save();
    ctx.scale(dpr, dpr);
    const plotW = Math.max(10, w - PAD.left - PAD.right);
    const plotH = Math.max(10, h - PAD.top - PAD.bottom);
    ctx.fillStyle = col.bg;
    ctx.fillRect(0, 0, w, h);

    const mapX = (hz: number) => PAD.left + (Math.max(0, Math.min(frame.f_max_hz, hz)) / frame.f_max_hz) * plotW;
    const mapY = (db: number) =>
      PAD.top + plotH - ((Math.max(range.lo, Math.min(range.hi, db)) - range.lo) / (range.hi - range.lo)) * plotH;
    const binX = (i: number) => mapX((i + 0.5) * binHz);

    ctx.fillStyle = col.band;
    ctx.fillRect(mapX(ANALYSIS_BAND_HZ[0]), PAD.top, mapX(ANALYSIS_BAND_HZ[1]) - mapX(ANALYSIS_BAND_HZ[0]), plotH);
    ctx.fillStyle = col.comb;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(mapX(F0_SEARCH_HZ[0]), PAD.top + plotH - 2, mapX(F0_SEARCH_HZ[1]) - mapX(F0_SEARCH_HZ[0]), 2);
    ctx.globalAlpha = 1;

    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    const step = range.hi - range.lo > 70 ? 20 : 10;
    for (let db = Math.ceil(range.lo / step) * step; db <= range.hi; db += step) {
      const y = mapY(db);
      ctx.strokeStyle = col.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD.left, y);
      ctx.lineTo(PAD.left + plotW, y);
      ctx.stroke();
      ctx.fillStyle = col.axis;
      ctx.fillText(`${db}`, PAD.left - 6, y);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let f = 0; f <= frame.f_max_hz; f += 500) {
      ctx.fillStyle = col.axis;
      ctx.fillText(f === 0 ? "0" : `${f / 1000}k`, mapX(f), PAD.top + plotH + 8);
    }

    if (harmonics.length > 0) {
      ctx.setLineDash([2, 4]);
      ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
      harmonics.forEach((fh, i) => {
        const x = mapX(fh);
        ctx.strokeStyle = col.comb;
        ctx.globalAlpha = i === 0 ? 0.8 : 0.32;
        ctx.beginPath();
        ctx.moveTo(x, PAD.top + 10);
        ctx.lineTo(x, PAD.top + plotH);
        ctx.stroke();
        if (i < 8) {
          ctx.globalAlpha = 0.85;
          ctx.fillStyle = col.comb;
          ctx.fillText(i === 0 ? "f0" : `${i + 1}×`, x, PAD.top - 2);
        }
      });
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    }

    // Magnitude with a soft gradient underneath.
    const mags = frame.magnitudes_db;
    ctx.beginPath();
    mags.forEach((v, i) => (i === 0 ? ctx.moveTo(binX(i), mapY(v)) : ctx.lineTo(binX(i), mapY(v))));
    ctx.lineTo(PAD.left + plotW, PAD.top + plotH);
    ctx.lineTo(PAD.left, PAD.top + plotH);
    ctx.closePath();
    const grad = ctx.createLinearGradient(0, PAD.top, 0, PAD.top + plotH);
    grad.addColorStop(0, col.fillTop);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fill();

    const stroke = (series: number[], color: string, width: number, dash: number[]) => {
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      series.forEach((v, i) => (i === 0 ? ctx.moveTo(binX(i), mapY(v)) : ctx.lineTo(binX(i), mapY(v))));
      ctx.stroke();
      ctx.setLineDash([]);
    };
    stroke(frame.noise_floor_db, col.floor, 1, [3, 3]);
    stroke(frame.threshold_db, col.thresh, 1.2, []);
    stroke(mags, col.line, 1.6, []);

    if (hoverBin !== null && hoverBin >= 0 && hoverBin < mags.length) {
      ctx.strokeStyle = col.axis;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(binX(hoverBin), PAD.top);
      ctx.lineTo(binX(hoverBin), PAD.top + plotH);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }, [frame, harmonics, hoverBin, binHz, theme]);

  // Waterfall: one row per spectrum frame, newest on top (persistent lines = vertical streaks)
  useEffect(() => {
    const canvas = waterfallRef.current;
    if (!canvas || !showWaterfall || isJsdom()) return;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;
    if (!lutRef.current || lutRef.current.theme !== theme) {
      const stops = [0, 1, 2, 3, 4].map((i) => cssVar(canvas, `--wf-${i}`, i === 0 ? "#ffffff" : "#14452f"));
      lutRef.current = { theme, lut: buildLut(stops) };
      canvas.width = 0; // force a clean background below
    }
    const lut = lutRef.current.lut;
    const width = frame.magnitudes_db.length;
    if (canvas.width !== width || canvas.height !== WATERFALL_ROWS) {
      canvas.width = width;
      canvas.height = WATERFALL_ROWS;
      ctx.fillStyle = `rgb(${lut[0]},${lut[1]},${lut[2]})`;
      ctx.fillRect(0, 0, width, WATERFALL_ROWS);
    }
    ctx.drawImage(canvas, 0, 0, width, WATERFALL_ROWS - 1, 0, 1, width, WATERFALL_ROWS - 1);
    const range = rangeRef.current ?? targetRange(frame);
    const row = ctx.createImageData(width, 1);
    for (let b = 0; b < width; b += 1) {
      const t = (frame.magnitudes_db[b] - range.lo) / Math.max(1, range.hi - range.lo);
      const i = Math.max(0, Math.min(255, Math.round(t * 255)));
      row.data[b * 4] = lut[i * 3];
      row.data[b * 4 + 1] = lut[i * 3 + 1];
      row.data[b * 4 + 2] = lut[i * 3 + 2];
      row.data[b * 4 + 3] = 255;
    }
    ctx.putImageData(row, 0, 0);
    setWaterfallRows((n) => (n < WATERFALL_READY_ROWS ? n + 1 : n));
  }, [frame, showWaterfall, theme]);

  useEffect(() => () => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
  }, []);

  const sourceLabel =
    frame.source === "GROVE"
      ? EN_LABELS.grove_mic
      : frame.source === "MIC"
        ? EN_LABELS.laptop_mic
        : EN_LABELS.mock_mode;

  const hover =
    hoverBin !== null && hoverBin >= 0 && hoverBin < frame.magnitudes_db.length
      ? {
          hz: (hoverBin + 0.5) * binHz,
          mag: frame.magnitudes_db[hoverBin],
          thresh: frame.threshold_db[hoverBin],
        }
      : null;

  const kShown = draftK ?? frame.k;
  const releaseDraft = () => {
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => setDraftK(null), 700);
  };

  return (
    <section className="spectrum" aria-label="Live acoustic spectrum">
      <header className="spectrum-head">
        <div>
          <h3 className="panel-title">What pole {frame.node_id} hears</h3>
          <p className="panel-sub">Live FFT spectrum · 0–{frame.f_max_hz.toLocaleString("en-US")} Hz</p>
          <p className="fine">
            {frame.fft_size}-point FFT · {frame.magnitudes_db.length} bins · {frame.sample_rate_hz} Hz ·
            analysis band {ANALYSIS_BAND_HZ[0]}–{ANALYSIS_BAND_HZ[1]} Hz · f0 search{" "}
            {F0_SEARCH_HZ[0]}–{F0_SEARCH_HZ[1]} Hz · no raw audio stored or transmitted
          </p>
        </div>
        <div className="spectrum-tags">
          <span className="tag">{sourceLabel}</span>
          <span
            role="status"
            className={`tag ${frame.clipped ? "tag-warn" : "tag-ok"}`}
            data-testid="adc-clip-badge"
          >
            {frame.clipped ? "WARNING: ADC clipping" : "Signal not clipped"}
          </span>
          {calibrating ? <span className="tag tag-warn">Calibrating floor…</span> : null}
        </div>
      </header>

      <canvas
        ref={canvasRef}
        width={800}
        height={PLOT_HEIGHT}
        className="spectrum-canvas"
        role="img"
        aria-label={`Spectrum of pole ${frame.node_id}, 0–${frame.f_max_hz} Hz${
          typeof f0 === "number" ? `, f0 ≈ ${Math.round(f0)} Hz with ${harmonics.length} comb markers` : ", no stable f0"
        }`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const rel = (e.clientX - rect.left - PAD.left) / Math.max(1, rect.width - PAD.left - PAD.right);
          setHoverBin(rel < 0 || rel > 1 ? null : Math.min(frame.magnitudes_db.length - 1, Math.floor(rel * frame.magnitudes_db.length)));
        }}
        onMouseLeave={() => setHoverBin(null)}
      />
      {showWaterfall ? (
        <div className="waterfall-wrap" style={{ paddingLeft: PAD.left, paddingRight: PAD.right }}>
          <canvas
            ref={waterfallRef}
            className="waterfall-canvas"
            aria-label="Waterfall spectrogram: persistent vertical lines are stable harmonics"
          />
          {waterfallRows < WATERFALL_READY_ROWS ? (
            <span className="waterfall-hint">Waterfall fills one row per frame — press Play on the replay</span>
          ) : null}
        </div>
      ) : null}

      <div className="spectrum-legend">
        <span><i className="sw sw-mag" /> Magnitude</span>
        <span><i className="sw sw-floor" /> Noise floor</span>
        <span><i className="sw sw-thresh" /> Threshold {frame.k.toFixed(1)}·MAD</span>
        <span><i className="sw sw-comb" /> Harmonic comb f0·n</span>
        <span className="legend-readout">
          {hover
            ? `${hover.hz.toFixed(0)} Hz · ${hover.mag.toFixed(1)} dB (threshold ${hover.thresh.toFixed(1)})`
            : `Frame ${lastEventTs ?? "—"}`}
        </span>
      </div>

      {onChangeK || onCalibrate ? (
        <div className="detect-controls" role="group" aria-label="Detection controls">
          {onCalibrate ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={calibrating}
              onClick={onCalibrate}
              title="Re-learn the room noise floor (keep quiet for 6 s)"
            >
              {calibrating ? "Calibrating…" : "Calibrate Floor"}
            </button>
          ) : null}
          {onChangeK ? (
            <label className="k-slider">
              <span>
                Sensitivity <strong>k = {kShown.toFixed(1)}</strong>
                <small> · low = sensitive, high = conservative</small>
              </span>
              <input
                type="range"
                min={SENSITIVITY_K_MIN}
                max={SENSITIVITY_K_MAX}
                step={0.1}
                value={kShown}
                aria-label="Detection sensitivity k (MAD multiple)"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setDraftK(v);
                  onChangeK(v);
                }}
                onPointerUp={releaseDraft}
                onKeyUp={releaseDraft}
                onBlur={releaseDraft}
              />
              {sensitivityNote ? <small className="fine">{sensitivityNote}</small> : null}
            </label>
          ) : null}
          <button
            type="button"
            className={`btn btn-ghost ${showWaterfall ? "is-on" : ""}`}
            aria-pressed={showWaterfall}
            onClick={() => setShowWaterfall((v) => !v)}
          >
            Waterfall {showWaterfall ? "ON" : "OFF"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
