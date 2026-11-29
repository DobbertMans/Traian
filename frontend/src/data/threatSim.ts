import type { NodeStatus, Track } from "../../../contracts/ts";
import { haversineKm } from "./web";

/**
 * Deterministic, purely illustrative threat simulation for the "Flight Demo" stage.
 * The drone crosses the Danube from the north, enters at the fixture track's first point
 * (Isaccea, D-32) and then flies a smooth low-level path that weaves around the pole chain at
 * 0.6–2.5 km lateral offsets (never through a pole) before arcing on toward the delta, at
 * 50 m/s (~180 km/h), shown as a time-lapse. Poles within the estimated acoustic radius
 * "hear" it; tiers follow the tier engine's counting idea (1 pole → T0, 2 → T1, ≥ 3 → T2).
 * T3 only through the operator's escalation.
 */
export const SIM_DURATION_S = 24;
export const SIM_SPEED_MPS = 50;
export const SIM_RADIUS_KM = 3;
const SAMPLES = 1200;
const SPLINE_STEPS = 40;
const KM_PER_DEG_LAT = 111.32;

/**
 * Illustrative waypoints in km (east, north) relative to the fixture track's first point.
 * Models a realistic Shahed-136 / Geran-2 waypoint cruise: steady NNW border ingress into
 * Isaccea (0, 0), one smooth sweeping turn into the low Danube valley corridor (no slalom
 * zig-zagging), and a gentle exit bank past Tulcea toward the Delta.
 */
export const SIM_WAYPOINTS_KM: ReadonlyArray<[number, number]> = [
  [-2.8, 9.2],
  [-1.4, 4.6],
  [0, 0],
  [4.0, -3.1],
  [9.4, -5.8],
  [15.0, -8.2],
  [20.6, -10.1],
  [26.2, -11.1],
  [31.5, -11.0],
];

export type SimTier = "NONE" | "T0" | "T1" | "T2";

export interface SimPath {
  points: Array<{ lat: number; lon: number }>;
  /** cumulative km at each point */
  cum: number[];
  lengthKm: number;
}

type Xy = [number, number];

/** Centripetal Catmull-Rom (α = 0.5): no cusps or overshoot loops between close waypoints. */
function catmullRom(p0: Xy, p1: Xy, p2: Xy, p3: Xy, u: number): Xy {
  const tj = (ti: number, a: Xy, b: Xy) => ti + Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) + 1e-9;
  const t0 = 0;
  const t1 = tj(t0, p0, p1);
  const t2 = tj(t1, p1, p2);
  const t3 = tj(t2, p2, p3);
  const t = t1 + (t2 - t1) * u;
  const lerp = (a: Xy, b: Xy, ta: number, tb: number): Xy => {
    const w = (t - ta) / (tb - ta);
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  return lerp(lerp(a1, a2, t0, t2), lerp(a2, a3, t1, t3), t1, t2);
}

export function buildSimPath(track: Track): SimPath {
  const origin = track.points[0] ?? { lat: 45.274, lon: 28.455 };
  const kmPerDegLon = KM_PER_DEG_LAT * Math.cos((origin.lat * Math.PI) / 180);
  const w = SIM_WAYPOINTS_KM as Xy[];
  const ctrl: Xy[] = [w[0], ...w, w[w.length - 1]];
  const xy: Xy[] = [];
  for (let i = 1; i < ctrl.length - 2; i += 1) {
    for (let k = 0; k < SPLINE_STEPS; k += 1) xy.push(catmullRom(ctrl[i - 1], ctrl[i], ctrl[i + 1], ctrl[i + 2], k / SPLINE_STEPS));
  }
  xy.push(w[w.length - 1]);
  const pts = xy.map(([x, y]) => ({ lat: origin.lat + y / KM_PER_DEG_LAT, lon: origin.lon + x / kmPerDegLon }));
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon));
  }
  return { points: pts, cum, lengthKm: cum[cum.length - 1] ?? 0 };
}

function bearingDeg(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const y = Math.sin(((b.lon - a.lon) * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180);
  const x =
    Math.cos((a.lat * Math.PI) / 180) * Math.sin((b.lat * Math.PI) / 180) -
    Math.sin((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.cos(((b.lon - a.lon) * Math.PI) / 180);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Position + heading (deg, 0 = north, clockwise) at fraction `f` ∈ [0, 1] of the path. */
export function positionAt(path: SimPath, f: number): { lat: number; lon: number; headingDeg: number } {
  const target = Math.max(0, Math.min(1, f)) * path.lengthKm;
  let i = 1;
  while (i < path.cum.length - 1 && path.cum[i] < target) i += 1;
  const a = path.points[i - 1];
  const b = path.points[i];
  const seg = Math.max(1e-9, path.cum[i] - path.cum[i - 1]);
  const t = (target - path.cum[i - 1]) / seg;
  // Tangent over a short window (± 2 samples) so the icon banks smoothly along the curve.
  const lo = path.points[Math.max(0, i - 3)];
  const hi = path.points[Math.min(path.points.length - 1, i + 2)];
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, headingDeg: bearingDeg(lo, hi) };
}

export interface SimPlan {
  path: SimPath;
  /** pole id → [enter, leave] sim seconds while inside the acoustic radius */
  windows: Map<string, [number, number]>;
  /** pole ids in order of first detection */
  order: string[];
  timeLapse: number;
}

export function planSimulation(track: Track, nodes: NodeStatus[]): SimPlan {
  const path = buildSimPath(track);
  const windows = new Map<string, [number, number]>();
  for (let s = 0; s <= SAMPLES; s += 1) {
    const f = s / SAMPLES;
    const p = positionAt(path, f);
    const t = f * SIM_DURATION_S;
    for (const n of nodes) {
      if (haversineKm(p.lat, p.lon, n.lat, n.lon) <= SIM_RADIUS_KM) {
        const w = windows.get(n.node_id);
        if (w) w[1] = t;
        else windows.set(n.node_id, [t, t]);
      }
    }
  }
  const order = [...windows.entries()].sort((a, b) => a[1][0] - b[1][0]).map(([id]) => id);
  const realSeconds = (path.lengthKm * 1000) / SIM_SPEED_MPS;
  return { path, windows, order, timeLapse: realSeconds / SIM_DURATION_S };
}

export interface SimState {
  t: number;
  fraction: number;
  lat: number;
  lon: number;
  headingDeg: number;
  /** poles currently hearing the drone */
  hearing: string[];
  /** poles that have heard it so far, in order */
  heard: string[];
  tier: SimTier;
}

export function simStateAt(plan: SimPlan, t: number): SimState {
  const tt = Math.max(0, Math.min(SIM_DURATION_S, t));
  const fraction = tt / SIM_DURATION_S;
  const p = positionAt(plan.path, fraction);
  const heard = plan.order.filter((id) => (plan.windows.get(id)?.[0] ?? Infinity) <= tt);
  const hearing = heard.filter((id) => {
    const w = plan.windows.get(id);
    return Boolean(w && tt <= w[1] + 0.25);
  });
  const tier: SimTier = heard.length >= 3 ? "T2" : heard.length === 2 ? "T1" : heard.length === 1 ? "T0" : "NONE";
  return { t: tt, fraction, ...p, hearing, heard, tier };
}
