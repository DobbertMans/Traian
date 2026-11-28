import type { NodeStatus, Track } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

interface TulceaMapProps {
  nodes: NodeStatus[];
  track: Track | null;
  highlightedIds?: string[];
}

/**
 * Offline Isaccea -> Tulcea map shell (Day-0 skeleton).
 * Uses strictly local committed coordinates — zero external basemap tiles.
 * Gate 1 (P1) upgrades this canvas with interactive MapLibre GL JS + local hillshade PNG.
 */
export function TulceaMap({ nodes, track, highlightedIds = [] }: TulceaMapProps) {
  const minLon = 28.42;
  const maxLon = 28.83;
  const minLat = 45.15;
  const maxLat = 45.29;

  const project = (lon: number, lat: number): [number, number] => {
    const x = ((lon - minLon) / (maxLon - minLon)) * 560 + 20;
    const y = (1 - (lat - minLat) / (maxLat - minLat)) * 240 + 20;
    return [x, y];
  };

  const trackPath = track
    ? track.points
        .map((pt, idx) => {
          const [x, y] = project(pt.lon, pt.lat);
          return `${idx === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(" ")
    : "";

  return (
    <section className="card" aria-label="Hartă offline coridor Isaccea Tulcea">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        <h3 style={{ margin: 0 }}>Coridor Isaccea → Tulcea (Offline)</h3>
        <HonestyBadge provenance="HYPOTHETICAL" label={HONESTY_LABELS.node_positions} />
      </div>
      <svg
        viewBox="0 0 600 280"
        style={{ width: "100%", height: "260px", background: "#091322", borderRadius: "6px", marginTop: "0.5rem" }}
        role="img"
        aria-label="Harta ilustrativă a nodurilor OrbWeaver între Isaccea și Tulcea"
      >
        {trackPath ? (
          <path d={trackPath} fill="none" stroke="#f97316" strokeWidth="3" strokeDasharray="6 4" />
        ) : null}
        {nodes.map((node) => {
          const [x, y] = project(node.lon, node.lat);
          const isHighlighted = highlightedIds.includes(node.node_id);
          const fill = node.tamper
            ? "#ef4444"
            : node.is_live_kit
              ? "#4ade80"
              : isHighlighted
                ? "#facc15"
                : "#38bdf8";
          return (
            <g key={node.node_id}>
              <circle cx={x} cy={y} r={node.is_live_kit ? 7 : 5} fill={fill} stroke="#0b111b" strokeWidth="1.5" />
              <text x={x + 8} y={y + 4} fill="#cbd5e1" fontSize="10">
                {node.node_id}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="honesty-note">{HONESTY_LABELS.map}</p>
    </section>
  );
}
