import { useEffect, useRef } from "react";
import type { SpectrumFrame } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

interface LiveSpectrumProps {
  frame: SpectrumFrame;
}

export function LiveSpectrum({ frame }: LiveSpectrumProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom")) {
      return;
    }
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#080d16";
    ctx.fillRect(0, 0, w, h);

    const mapY = (db: number) => {
      const clamped = Math.max(-90, Math.min(-10, db));
      return h - ((clamped + 90) / 80) * h;
    };

    const drawSeries = (series: number[], stroke: string, lineWidth = 1.5) => {
      ctx.beginPath();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      series.forEach((val, idx) => {
        const x = (idx / Math.max(1, series.length - 1)) * w;
        const y = mapY(val);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };

    drawSeries(frame.noise_floor_db, "#64748b", 1);
    drawSeries(frame.threshold_db, "#f59e0b", 1.2);
    drawSeries(frame.magnitudes_db, "#38bdf8", 1.8);
  }, [frame]);

  const sourceLabel =
    frame.source === "GROVE"
      ? HONESTY_LABELS.grove_mic
      : frame.source === "MIC"
        ? HONESTY_LABELS.laptop_mic
        : HONESTY_LABELS.mock_mode;

  return (
    <section className="card" aria-label="Spectru acustic live">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        <h3 style={{ margin: 0 }}>Spectru FFT (0–{frame.f_max_hz} Hz · {frame.fft_size} pct)</h3>
        <HonestyBadge provenance={frame.provenance} label={sourceLabel} />
      </div>
      <canvas ref={canvasRef} width={512} height={180} className="spectrum-canvas" />
      <p className="honesty-note">
        Nod: <strong>{frame.node_id}</strong> · Prag: podea + {frame.k.toFixed(1)}·MAD ·{" "}
        {frame.clipped ? "ATENȚIE: saturație ADC (clipping)" : "Semnal nesaturat"}
      </p>
    </section>
  );
}
