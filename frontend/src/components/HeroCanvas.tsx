import { useEffect, useRef } from "react";
import { cssVar, isJsdom, prefersReducedMotion } from "../hooks";

/**
 * Decorative dot-matrix terrain (stylised Măcin hills → flat Danube Delta) with acoustic rings
 * radiating from one illustrative sensor. Pure canvas, no data, 100 % offline. Pauses when off
 * screen; a single static frame is drawn under `prefers-reduced-motion`.
 */
export function HeroCanvas({ theme }: { theme: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || isJsdom()) return;
    const ctx = canvas.getContext?.("2d");
    if (!ctx) return;

    const COLS = 74;
    const ROWS = 38;
    // Stylised relief: hills on the west (Măcin), plateau south (Babadag), flat delta east.
    const relief = (u: number, v: number) => {
      const hills =
        1.05 * Math.exp(-((u - 0.16) ** 2 / 0.012 + (v - 0.45) ** 2 / 0.05)) +
        0.7 * Math.exp(-((u - 0.3) ** 2 / 0.02 + (v - 0.75) ** 2 / 0.03)) +
        0.45 * Math.exp(-((u - 0.45) ** 2 / 0.03 + (v - 0.9) ** 2 / 0.02));
      const river = -0.18 * Math.exp(-((v - (0.32 + 0.12 * u)) ** 2) / 0.002);
      const delta = u > 0.55 ? -0.06 : 0;
      return hills + river + delta;
    };
    const sensor = { u: 0.58, v: 0.42 };

    let width = 0;
    let height = 0;
    let dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = canvas.clientWidth || 800;
      height = canvas.clientHeight || 600;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };
    resize();

    let ink = "#14452f";
    let accent = "#c2410c";
    const readColors = () => {
      ink = cssVar(canvas, "--hero-dot", "#14452f");
      accent = cssVar(canvas, "--hero-ring", "#c2410c");
    };
    readColors();

    const draw = (tMs: number) => {
      const t = tMs / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const horizon = height * 0.18;
      const project = (u: number, v: number, h: number) => {
        // v = depth (0 far … 1 near); simple perspective onto the canvas.
        const depth = 0.35 + 0.65 * v;
        const x = width * (0.5 + (u - 0.5) * (0.55 + 0.75 * depth));
        const y = horizon + (height - horizon) * (v * 0.92) - h * 120 * depth;
        return { x, y, depth };
      };

      for (let r = 0; r < ROWS; r += 1) {
        const v = r / (ROWS - 1);
        for (let c = 0; c < COLS; c += 1) {
          const u = c / (COLS - 1);
          const wave = 0.035 * Math.sin(u * 9 + t * 0.9) * Math.cos(v * 7 - t * 0.6);
          const d = Math.hypot(u - sensor.u, (v - sensor.v) * 1.3);
          const pulse = 0.05 * Math.exp(-((d - ((t * 0.12) % 0.9)) ** 2) / 0.0015);
          const p = project(u, v, relief(u, v) + wave + pulse);
          const size = 0.6 + 1.5 * p.depth;
          ctx.globalAlpha = 0.18 + 0.6 * p.depth + Math.min(0.35, pulse * 6);
          ctx.fillStyle = pulse > 0.012 ? accent : ink;
          ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
        }
      }

      // Acoustic rings on the ground plane around the sensor.
      const s = project(sensor.u, sensor.v, relief(sensor.u, sensor.v));
      for (let k = 0; k < 4; k += 1) {
        const phase = ((t * 0.35 + k / 4) % 1 + 1) % 1;
        const rx = 18 + phase * width * 0.32;
        ctx.globalAlpha = 0.55 * (1 - phase);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, rx, rx * 0.32, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    };

    const reduced = prefersReducedMotion();
    let raf = 0;
    let running = false;
    const loop = (now: number) => {
      draw(now);
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      if (running || reduced) return;
      running = true;
      raf = requestAnimationFrame(loop);
    };
    const stop = () => {
      running = false;
      cancelAnimationFrame(raf);
    };

    draw(1200);
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) start();
            else stop();
          })
        : null;
    if (io) io.observe(canvas);
    else start();
    const onResize = () => {
      resize();
      if (!running) draw(1200);
    };
    window.addEventListener("resize", onResize);
    return () => {
      stop();
      io?.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [theme]);

  return <canvas ref={canvasRef} className="hero-canvas" aria-hidden="true" />;
}
