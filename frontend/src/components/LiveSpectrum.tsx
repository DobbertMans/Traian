import { useEffect, useMemo, useRef, useState } from "react";
import type { Classification, SpectrumFrame } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

interface LiveSpectrumProps {
  frame: SpectrumFrame;
  classification?: Classification | null;
  calibrating?: boolean;
  lastEventTs?: string;
  onCalibrate?: () => void;
}

const MIN_DB = -90;
const MAX_DB = -10;
const DB_RANGE = MAX_DB - MIN_DB;

export function LiveSpectrum({
  frame,
  classification = null,
  calibrating = false,
  lastEventTs,
  onCalibrate,
}: LiveSpectrumProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hoverBin, setHoverBin] = useState<number | null>(null);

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
    const freqHz = (bestIdx / Math.max(1, len - 1)) * frame.f_max_hz;
    return {
      bin: bestIdx,
      freqHz,
      db: Number.isFinite(bestDb) ? bestDb : -80,
    };
  }, [frame.magnitudes_db, frame.f_max_hz]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (
      !canvas ||
      (typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom"))
    ) {
      return;
    }
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;

    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const cssWidth = canvas.clientWidth || 640;
    const cssHeight = 200;
    if (canvas.width !== Math.round(cssWidth * dpr) || canvas.height !== Math.round(cssHeight * dpr)) {
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    const padLeft = 38;
    const padRight = 10;
    const padTop = 12;
    const padBottom = 24;
    const plotW = Math.max(10, cssWidth - padLeft - padRight);
    const plotH = Math.max(10, cssHeight - padTop - padBottom);

    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.fillStyle = "#080d16";
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const mapX = (freqHz: number) =>
      padLeft + (Math.max(0, Math.min(frame.f_max_hz, freqHz)) / frame.f_max_hz) * plotW;
    const mapBinX = (idx: number, len: number) =>
      padLeft + (idx / Math.max(1, len - 1)) * plotW;
    const mapY = (db: number) => {
      const clamped = Math.max(MIN_DB, Math.min(MAX_DB, db));
      return padTop + plotH - ((clamped - MIN_DB) / DB_RANGE) * plotH;
    };

    // Highlight piston-drone fundamental/harmonic interest band (80–1200 Hz)
    const bandStart = mapX(80);
    const bandEnd = mapX(1200);
    ctx.fillStyle = "rgba(56, 189, 248, 0.06)";
    ctx.fillRect(bandStart, padTop, bandEnd - bandStart, plotH);

    // Horizontal dB gridlines
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const dbTick of [-80, -60, -40, -20]) {
      const y = mapY(dbTick);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = "#64748b";
      ctx.fillText(`${dbTick}`, padLeft - 5, y);
    }

    // Vertical frequency gridlines
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let f = 0; f <= frame.f_max_hz; f += 500) {
      const x = mapX(f);
      ctx.strokeStyle = "rgba(148, 163, 184, 0.12)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();

      ctx.fillStyle = "#64748b";
      ctx.fillText(f === 0 ? "0" : `${f / 1000}k`, x, padTop + plotH + 6);
    }

    // Optional harmonic comb markers when classifier reports f0_hz
    const f0 = classification?.features.f0_hz;
    if (typeof f0 === "number" && f0 > 40 && f0 < 500) {
      ctx.strokeStyle = "rgba(249, 115, 22, 0.25)";
      ctx.setLineDash([2, 3]);
      for (let h = 1; h <= 8; h += 1) {
        const fh = f0 * h;
        if (fh > frame.f_max_hz) break;
        const hx = mapX(fh);
        ctx.beginPath();
        ctx.moveTo(hx, padTop);
        ctx.lineTo(hx, padTop + plotH);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    const drawSeries = (
      series: number[],
      stroke: string,
      lineWidth = 1.5,
      dashed = false,
      fillUnder = false,
    ) => {
      if (series.length === 0) return;
      ctx.beginPath();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.setLineDash(dashed ? [4, 3] : []);
      series.forEach((val, idx) => {
        const x = mapBinX(idx, series.length);
        const y = mapY(val);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      if (fillUnder) {
        ctx.lineTo(padLeft + plotW, padTop + plotH);
        ctx.lineTo(padLeft, padTop + plotH);
        ctx.closePath();
        ctx.fillStyle = "rgba(56, 189, 248, 0.13)";
        ctx.fill();
      }
      ctx.setLineDash([]);
    };

    drawSeries(frame.noise_floor_db, "#64748b", 1.1, true, false);
    drawSeries(frame.threshold_db, "#f59e0b", 1.3, false, false);
    drawSeries(frame.magnitudes_db, "#38bdf8", 1.8, false, true);

    // Peak marker dot
    const px = mapBinX(peakInfo.bin, frame.magnitudes_db.length);
    const py = mapY(peakInfo.db);
    ctx.fillStyle = "#f97316";
    ctx.beginPath();
    ctx.arc(px, py, 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Hover crosshair
    if (hoverBin !== null && hoverBin >= 0 && hoverBin < frame.magnitudes_db.length) {
      const hx = mapBinX(hoverBin, frame.magnitudes_db.length);
      ctx.strokeStyle = "rgba(226, 232, 240, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, padTop + plotH);
      ctx.stroke();
    }

    ctx.restore();
  }, [frame, classification, peakInfo, hoverBin]);

  const sourceLabel =
    frame.source === "GROVE"
      ? HONESTY_LABELS.grove_mic
      : frame.source === "MIC"
        ? HONESTY_LABELS.laptop_mic
        : HONESTY_LABELS.mock_mode;

  const hoverDetails =
    hoverBin !== null && hoverBin >= 0 && hoverBin < frame.magnitudes_db.length
      ? {
          freqHz: (hoverBin / Math.max(1, frame.magnitudes_db.length - 1)) * frame.f_max_hz,
          mag: frame.magnitudes_db[hoverBin],
          floor: frame.noise_floor_db[hoverBin],
          thresh: frame.threshold_db[hoverBin],
        }
      : null;

  return (
    <section className="card" aria-label="Spectru acustic live">
      <div className="card-header">
        <div>
          <h3 style={{ margin: 0 }}>
            Spectru FFT (0–{frame.f_max_hz} Hz · {frame.fft_size} pct · {frame.magnitudes_db.length} benzi)
          </h3>
          <p className="honesty-note" style={{ margin: "0.2rem 0 0" }}>
            Frecvență eșantionare: {frame.sample_rate_hz} Hz · Fără audio brut stocat sau transmis pe /ws/live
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
        <span className="meta-pill">
          Prag: podea + {frame.k.toFixed(1)}·MAD
        </span>
        <span className="meta-pill">
          Vârf: {peakInfo.freqHz.toFixed(0)} Hz ({peakInfo.db.toFixed(1)} dB)
        </span>
        {onCalibrate ? (
          <button
            type="button"
            className="btn btn-sm"
            disabled={calibrating}
            onClick={onCalibrate}
          >
            {calibrating ? "Calibrare podea în curs…" : "Calibrează podea (6 s)"}
          </button>
        ) : null}
      </div>

      <canvas
        ref={canvasRef}
        width={640}
        height={200}
        className="spectrum-canvas"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (e.clientX - rect.left - 38) / Math.max(1, rect.width - 48);
          if (relX < 0 || relX > 1) {
            setHoverBin(null);
            return;
          }
          setHoverBin(Math.round(relX * (frame.magnitudes_db.length - 1)));
        }}
        onMouseLeave={() => setHoverBin(null)}
      />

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
    </section>
  );
}
