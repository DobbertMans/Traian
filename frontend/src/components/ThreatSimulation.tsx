import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NodeStatus, Track } from "../../../contracts/ts";
import type { GeoFeature, OfflineGeoBundle } from "../data/geoLoader";
import { planSimulation, simStateAt, SIM_DURATION_S, SIM_RADIUS_KM, SIM_SPEED_MPS, type SimState } from "../data/threatSim";
import { buildWebEdges, haversineKm } from "../data/web";
import { cssVar, isJsdom, prefersReducedMotion } from "../hooks";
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
      const calm = prefersReducedMotion();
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
        hot: cssVar(canvas, "--t1", "#f59e0b"),
        alert: cssVar(canvas, "--escalate", "#ef4444"),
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
      // TDoA filaments: every pair of poles currently hearing the drone (time differences).
      if (s.hearing.length >= 2) {
        ctx.save();
        ctx.shadowColor = col.alert;
        ctx.shadowBlur = 10;
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = col.alert;
        for (let i = 0; i < s.hearing.length; i += 1) {
          for (let j = i + 1; j < s.hearing.length; j += 1) {
            const a = nodes[indexById.get(s.hearing[i]) ?? 0];
            const b = nodes[indexById.get(s.hearing[j]) ?? 0];
            const [x1, y1] = px(a.lon, a.lat);
            const [x2, y2] = px(b.lon, b.lat);
            ctx.globalAlpha = calm ? 0.8 : 0.55 + 0.35 * Math.sin(t * 9 + i * 1.7 + j);
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Poles: brightness weighted by distance inside the acoustic envelope, plus ripples.
      for (const n of nodes) {
        const [x, y] = px(n.lon, n.lat);
        if (x < -10 || y < -10 || x > w + 10 || y > h + 10) continue;
        const w0 = plan.windows.get(n.node_id);
        const isHearing = hearing.has(n.node_id);
        const hasHeard = heard.has(n.node_id);
        const strength = isHearing ? Math.max(0, 1 - haversineKm(s.lat, s.lon, n.lat, n.lon) / SIM_RADIUS_KM) : 0;
        if (isHearing && w0 && !calm) {
          for (let k = 0; k < 2; k += 1) {
            const age = ((((t - w0[0]) / 1.2 + k / 2) % 1) + 1) % 1;
            const r = 5 + age * SIM_RADIUS_KM * kmPx * (0.45 + 0.55 * strength);
            ctx.strokeStyle = col.hot;
            ctx.globalAlpha = (0.25 + 0.6 * strength) * (1 - age);
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
        ctx.save();
        if (isHearing || hasHeard) {
          ctx.shadowColor = isHearing ? col.alert : col.hot;
          ctx.shadowBlur = isHearing ? 6 + 16 * strength : 6;
        }
        ctx.fillStyle = isHearing ? col.alert : hasHeard ? col.hot : col.pole;
        ctx.globalAlpha = isHearing ? 0.55 + 0.45 * strength : hasHeard ? 0.85 : 0.7;
        ctx.beginPath();
        ctx.arc(x, y, isHearing ? 3 + 3 * strength : n.is_live_kit ? 3.6 : 2.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Estimated trajectory (dashed, behind) + a short fading glow trail at the drone.
      const pathPts = plan.path.points;
      const headIdx = Math.max(1, Math.round(s.fraction * (pathPts.length - 1)));
      ctx.save();
      ctx.setLineDash([7, 6]);
      ctx.strokeStyle = col.alert;
      ctx.globalAlpha = 0.75;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i <= headIdx; i += 2) {
        const [x, y] = px(pathPts[i].lon, pathPts[i].lat);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
      const TRAIL = 60;
      ctx.save();
      ctx.lineCap = "round";
      ctx.strokeStyle = col.alert;
      for (let i = Math.max(1, headIdx - TRAIL); i <= headIdx; i += 1) {
        const [x1, y1] = px(pathPts[i - 1].lon, pathPts[i - 1].lat);
        const [x2, y2] = px(pathPts[i].lon, pathPts[i].lat);
        const k = 1 - (headIdx - i) / TRAIL;
        ctx.globalAlpha = 0.6 * k * k;
        ctx.lineWidth = 1 + 4 * k;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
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
            <span>heading {String(Math.round(state.headingDeg)).padStart(3, "0")}°</span>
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
                  { label: "Source", value: "Simulation" },
                ]}
                onConfirm={(_op, reason) => setConfirmed(reason)}
              />
            ) : null}
          </div>
        ) : null}

        <span className="sim-caption">
          Simulation · illustrative path &amp; poles · time-lapse ×{Math.round(plan.timeLapse)} · acoustic radius ~{SIM_RADIUS_KM} km (est.)
        </span>
      </div>

      <div className="sim-controls" role="group" aria-label="Simulation controls">
        <button type="button" className="btn btn-primary btn-pill" onClick={playing ? () => setPlaying(false) : play}>
          <svg className="ico" viewBox="0 0 16 16" aria-hidden="true">
            {playing ? <path d="M5 3.5v9M11 3.5v9" /> : <path d="M5 3l8 5-8 5z" className="ico-fill" />}
          </svg>
          {playing ? "Pause" : "Play Threat Simulation"}
        </button>
        <button type="button" className="btn btn-ghost btn-pill" onClick={replay}>
          <svg className="ico" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3M3.5 2.5v2.6h2.6" />
          </svg>
          Replay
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
