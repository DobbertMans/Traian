import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NodeStatus, Track } from "../../../contracts/ts";
import type { GeoFeature, OfflineGeoBundle } from "../data/geoLoader";
import { planSimulation, simStateAt, SIM_DURATION_S, SIM_RADIUS_KM, SIM_SPEED_MPS, type SimState } from "../data/threatSim";
import { buildWebEdges } from "../data/web";
import { cssVar, isJsdom } from "../hooks";
import { RECIPIENTS_LINE, T3Escalation } from "./T3Escalation";

interface ThreatSimulationProps {
  nodes: NodeStatus[];
  track: Track;
  geoBundle: OfflineGeoBundle;
  theme: string;
}

const BBOX: [number, number, number, number] = [28.26, 45.0, 29.0, 45.4];
const HUD_STEPS: Array<{ tier: "T0" | "T1" | "T2"; text: string }> = [
  { tier: "T0", text: "Acoustic Signature Detected" },
  { tier: "T1", text: "Multi-Node TDoA Correlated" },
  { tier: "T2", text: "Trajectory Locked" },
];
const TIER_RANK = { NONE: 0, T0: 1, T1: 2, T2: 3 } as const;

function polys(f: GeoFeature): [number, number][][] {
  return f.geometry.type === "MultiPolygon"
    ? (f.geometry.coordinates as [number, number][][][]).flat()
    : (f.geometry.coordinates as [number, number][][]);
}

/** Playable, deterministic threat simulation (illustrative time-lapse, not live data). */
export function ThreatSimulation({ nodes, track, geoBundle, theme }: ThreatSimulationProps) {
  const plan = useMemo(() => planSimulation(track, nodes), [track, nodes]);
  const edges = useMemo(() => buildWebEdges(nodes), [nodes]);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timeRef = useRef<number>(0);
  const [time, setTime] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const speedRef = useRef<1 | 2>(1);
  speedRef.current = speed;

  const state: SimState = useMemo(() => simStateAt(plan, time), [plan, time]);
  const indexById = useMemo(() => new Map(nodes.map((n, i) => [n.node_id, i])), [nodes]);

  const draw = useCallback(
    (t: number) => {
      const canvas = canvasRef.current;
      if (!canvas || isJsdom()) return;
      const ctx = canvas.getContext?.("2d");
      if (!ctx) return;
      const s = simStateAt(plan, t);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth || 900;
      const h = canvas.clientHeight || 520;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const col = {
        bg: cssVar(canvas, "--sim-bg", "#070b10"),
        land: cssVar(canvas, "--sim-land", "#0e161e"),
        border: cssVar(canvas, "--sim-border", "#22303c"),
        river: cssVar(canvas, "--sim-river", "#1f6f9e"),
        web: cssVar(canvas, "--sim-web", "rgba(16,185,129,0.22)"),
        pole: cssVar(canvas, "--sim-pole", "#10b981"),
        hot: "#f59e0b",
        alert: "#ef4444",
        text: cssVar(canvas, "--sim-text", "#8a948c"),
      };
      const [W, S, E, N] = BBOX;
      const k = Math.cos((((S + N) / 2) * Math.PI) / 180);
      const scale = Math.min(w / ((E - W) * k), h / (N - S));
      const ox = (w - (E - W) * k * scale) / 2;
      const oy = (h - (N - S) * scale) / 2;
      const px = (lon: number, lat: number): [number, number] => [ox + (lon - W) * k * scale, oy + (N - lat) * scale];
      const kmPx = scale / 111.32;

      ctx.fillStyle = col.bg;
      ctx.fillRect(0, 0, w, h);

      // Land + Danube (Natural Earth, offline)
      for (const f of geoBundle.basemap?.features ?? []) {
        if (f.properties.layer !== "land") continue;
        ctx.beginPath();
        for (const ring of polys(f)) {
          ring.forEach(([lon, lat], i) => {
            const [x, y] = px(lon, lat);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.closePath();
        }
        ctx.fillStyle = col.land;
        ctx.fill("evenodd");
        ctx.strokeStyle = col.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.save();
      ctx.shadowColor = col.river;
      ctx.shadowBlur = 8;
      ctx.strokeStyle = col.river;
      ctx.lineWidth = 1.6;
      for (const f of geoBundle.basemap?.features ?? []) {
        if (f.properties.layer !== "river") continue;
        for (const line of f.geometry.coordinates as [number, number][][]) {
          ctx.beginPath();
          line.forEach(([lon, lat], i) => {
            const [x, y] = px(lon, lat);
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
      }
      ctx.restore();

      // Spider-web mesh; edges between poles that are hearing the drone flash (TDoA geometry)
      const hearing = new Set(s.hearing);
      const heard = new Set(s.heard);
      ctx.lineWidth = 1;
      for (const [i, j] of edges) {
        const a = nodes[i];
        const b = nodes[j];
        const [x1, y1] = px(a.lon, a.lat);
        const [x2, y2] = px(b.lon, b.lat);
        const hot = hearing.has(a.node_id) && hearing.has(b.node_id);
        const warm = heard.has(a.node_id) && heard.has(b.node_id);
        ctx.strokeStyle = hot ? col.alert : warm ? "rgba(245,158,11,0.55)" : col.web;
        ctx.lineWidth = hot ? 2.2 : warm ? 1.4 : 0.8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      // TDoA triangle between the current listeners
      if (s.hearing.length >= 2) {
        ctx.save();
        ctx.strokeStyle = "rgba(239,68,68,0.9)";
        ctx.shadowColor = col.alert;
        ctx.shadowBlur = 12;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        s.hearing.forEach((id, i) => {
          const n = nodes[indexById.get(id) ?? 0];
          const [x, y] = px(n.lon, n.lat);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        if (s.hearing.length >= 3) ctx.closePath();
        ctx.stroke();
        ctx.restore();
      }

      // Poles + acoustic ripples
      for (const n of nodes) {
        const [x, y] = px(n.lon, n.lat);
        if (x < -10 || y < -10 || x > w + 10 || y > h + 10) continue;
        const w0 = plan.windows.get(n.node_id);
        const isHearing = hearing.has(n.node_id);
        const hasHeard = heard.has(n.node_id);
        if (isHearing && w0) {
          const age = (t - w0[0]) % 1.1;
          const r = 6 + (age / 1.1) * SIM_RADIUS_KM * kmPx;
          ctx.strokeStyle = `rgba(245,158,11,${0.75 * (1 - age / 1.1)})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.save();
        if (isHearing || hasHeard) {
          ctx.shadowColor = isHearing ? col.alert : col.hot;
          ctx.shadowBlur = isHearing ? 16 : 8;
        }
        ctx.fillStyle = isHearing ? col.alert : hasHeard ? col.hot : col.pole;
        ctx.globalAlpha = isHearing || hasHeard ? 1 : 0.75;
        ctx.beginPath();
        ctx.arc(x, y, isHearing ? 4.5 : n.is_live_kit ? 3.6 : 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Estimated trajectory (dashed) behind the drone
      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = "rgba(239,68,68,0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      const steps = 80;
      for (let i = 0; i <= steps; i += 1) {
        const fr = (i / steps) * s.fraction;
        const p = simStateAt(plan, fr * SIM_DURATION_S);
        const [x, y] = px(p.lon, p.lat);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();

      // Drone: delta-wing arrow pointing along the heading
      const [dx, dy] = px(s.lon, s.lat);
      const ang = ((s.headingDeg - 90) * Math.PI) / 180;
      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(ang);
      ctx.shadowColor = col.alert;
      ctx.shadowBlur = 22;
      ctx.fillStyle = col.alert;
      ctx.beginPath();
      ctx.moveTo(15, 0);
      ctx.lineTo(-10, -10);
      ctx.lineTo(-5, 0);
      ctx.lineTo(-10, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Town labels
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillStyle = col.text;
      for (const f of geoBundle.basemap?.features ?? []) {
        if (f.properties.layer !== "place") continue;
        const [lon, lat] = f.geometry.coordinates as [number, number];
        const [x, y] = px(lon, lat);
        if (x > 0 && y > 0 && x < w && y < h) ctx.fillText(String(f.properties.name_ro).toUpperCase(), x + 6, y - 6);
      }
    },
    [plan, nodes, edges, geoBundle, indexById],
  );

  // 60 fps loop while playing; React state is refreshed at ~10 Hz for the HUD.
  useEffect(() => {
    if (!playing || isJsdom() || typeof requestAnimationFrame === "undefined") return;
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      timeRef.current = Math.min(SIM_DURATION_S, timeRef.current + dt * speedRef.current);
      draw(timeRef.current);
      if (now - lastUi > 100 || timeRef.current >= SIM_DURATION_S) {
        lastUi = now;
        setTime(timeRef.current);
      }
      if (timeRef.current >= SIM_DURATION_S) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, draw]);

  // Static redraw (scrub, theme, resize)
  useEffect(() => {
    if (!playing) draw(timeRef.current);
  }, [draw, time, theme, playing]);
  useEffect(() => {
    const onResize = () => draw(timeRef.current);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [draw]);

  const seek = (t: number) => {
    timeRef.current = t;
    setTime(t);
    if (TIER_RANK[simStateAt(plan, t).tier] < TIER_RANK.T2) setConfirmed(null);
  };
  const play = () => {
    if (timeRef.current >= SIM_DURATION_S) seek(0);
    setPlaying(true);
  };
  const replay = () => {
    seek(0);
    setConfirmed(null);
    setPlaying(true);
  };

  const rank = TIER_RANK[state.tier];
  const kmh = Math.round(SIM_SPEED_MPS * 3.6);

  return (
    <div className="sim">
      <div className="sim-stage">
        <canvas ref={canvasRef} className="sim-canvas" aria-label="Threat simulation: drone pass through the OrbWeaver sensor web" />

        <div className="sim-hud" aria-live="polite" data-testid="sim-hud">
          {HUD_STEPS.map((step) => (
            <div key={step.tier} className={`hud-step ${rank >= TIER_RANK[step.tier] ? "is-on" : ""} ${state.tier === step.tier ? "is-current" : ""}`}>
              <span className="hud-tier">{step.tier}</span>
              <span>{step.text}</span>
            </div>
          ))}
          <div className="hud-readout mono">
            <span>{state.heard.length} poles</span>
            <span>hdg {Math.round(state.headingDeg)}°</span>
            <span>~{kmh} km/h</span>
          </div>
        </div>

        {rank >= TIER_RANK.T2 ? (
          <div className={`sim-toast ${confirmed ? "is-confirmed" : ""}`} role="alert" data-testid="sim-toast">
            <span className="sim-toast-tier">{confirmed ? "T3 · Human decision" : "T2 · Internal alert"}</span>
            <strong>{confirmed ? "Escalated to T3 by the operator" : "MApN Liaison & ISU Dispatch Alerted"}</strong>
            <p>
              {confirmed
                ? `Reason: “${confirmed}” · logged with a pseudonymous ID · ${RECIPIENTS_LINE}.`
                : "Signed trajectory evidence sent to internal command · Awaiting human confirmation (T3)"}
            </p>
            {!confirmed ? (
              <T3Escalation
                evidence={[
                  { label: "Poles heard", value: String(state.heard.length) },
                  { label: "Track (model)", value: `${kmh} km/h · hdg ${Math.round(state.headingDeg)}°` },
                  { label: "Source", value: "Simulation · illustrative" },
                ]}
                onConfirm={(_op, reason) => setConfirmed(reason)}
              />
            ) : null}
          </div>
        ) : null}

        <span className="sim-caption mono">
          Simulation · illustrative poles · time-lapse ×{Math.round(plan.timeLapse)} · acoustic radius ~{SIM_RADIUS_KM} km (estimate)
        </span>
      </div>

      <div className="sim-controls" role="group" aria-label="Simulation controls">
        <button type="button" className="btn btn-primary btn-pill" onClick={playing ? () => setPlaying(false) : play}>
          {playing ? "❚❚ Pause" : "▶ Play Threat Simulation"}
        </button>
        <button type="button" className="btn btn-ghost btn-pill" onClick={replay}>
          ↺ Replay
        </button>
        <div className="seg" role="group" aria-label="Simulation speed">
          {([1, 2] as const).map((s) => (
            <button key={s} type="button" className={`seg-btn ${speed === s ? "is-on" : ""}`} aria-pressed={speed === s} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
        <input
          type="range"
          className="sim-scrubber"
          min={0}
          max={SIM_DURATION_S}
          step={0.05}
          value={time}
          aria-label="Simulation timeline"
          onChange={(e) => {
            setPlaying(false);
            seek(Number(e.target.value));
          }}
        />
        <span className="mono sim-time">
          {time.toFixed(1)} / {SIM_DURATION_S} s
        </span>
      </div>
    </div>
  );
}
