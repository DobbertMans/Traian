import type { NodeStatus, Track } from "../../../contracts/ts";
import { haversineKm } from "./web";

/**
 * Deterministic, purely illustrative threat simulation for the "Flight Demo" stage.
 * A drone flies a 6 km approach from the north, the fixture pass (Isaccea → Tulcea) and the 15 km continuation used by the
 * backend companion replay (D-32), at 50 m/s, shown as a time-lapse. Poles within the
 * estimated acoustic radius "hear" it; tiers follow the same counting idea as the tier engine
 * (1 pole → T0, 2 poles → T1, ≥ 3 poles → T2 track). T3 only through the operator button.
 */
export const SIM_DURATION_S = 24;
export const SIM_SPEED_MPS = 50;
export const SIM_RADIUS_KM = 3;
const EXTENSION_KM = 15;
/** Quiet approach before the fixture track so the pass starts outside every acoustic radius. */
const LEAD_IN_KM = 6;
const SAMPLES = 1200;

export type SimTier = "NONE" | "T0" | "T1" | "T2";

export interface SimPath {
  points: Array<{ lat: number; lon: number }>;
  /** cumulative km at each point */
  cum: number[];
  lengthKm: number;
}

export function buildSimPath(track: Track): SimPath {
  const pts = track.points.map((p) => ({ lat: p.lat, lon: p.lon }));
  if (pts.length >= 2) {
    // Approach from the north, across the Danube (no poles on that side of the border).
    const p0 = pts[0];
    pts.unshift({ lat: p0.lat + LEAD_IN_KM / 111.32, lon: p0.lon + 0.01 });
  }
  if (pts.length >= 2) {
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const d = Math.max(1e-6, haversineKm(a.lat, a.lon, b.lat, b.lon));
    pts.push({
      lat: b.lat + ((b.lat - a.lat) * EXTENSION_KM) / d,
      lon: b.lon + ((b.lon - a.lon) * EXTENSION_KM) / d,
    });
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon));
  }
  return { points: pts, cum, lengthKm: cum[cum.length - 1] ?? 0 };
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
  const lat = a.lat + (b.lat - a.lat) * t;
  const lon = a.lon + (b.lon - a.lon) * t;
  const y = Math.sin(((b.lon - a.lon) * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180);
  const x =
    Math.cos((a.lat * Math.PI) / 180) * Math.sin((b.lat * Math.PI) / 180) -
    Math.sin((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.cos(((b.lon - a.lon) * Math.PI) / 180);
  const headingDeg = ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  return { lat, lon, headingDeg };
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
