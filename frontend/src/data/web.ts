import type { NodeStatus } from "../../../contracts/ts";

/** Great-circle distance in km. */
export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lon2 - lon1) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type WebEdge = [number, number];

/**
 * The "OrbWeaver" mesh: each pole links to its `k` nearest neighbours within `maxKm`
 * (undirected, de-duplicated). O(n²) on 200 poles — trivial, computed once in memory.
 */
export function buildWebEdges(nodes: NodeStatus[], k = 3, maxKm = 8): WebEdge[] {
  const seen = new Set<string>();
  const edges: WebEdge[] = [];
  nodes.forEach((a, i) => {
    const near = nodes
      .map((b, j) => ({ j, d: i === j ? Infinity : haversineKm(a.lat, a.lon, b.lat, b.lon) }))
      .filter((x) => x.d <= maxKm)
      .sort((x, y) => x.d - y.d)
      .slice(0, k);
    for (const { j } of near) {
      const key = i < j ? `${i}-${j}` : `${j}-${i}`;
      if (!seen.has(key)) {
        seen.add(key);
        edges.push(i < j ? [i, j] : [j, i]);
      }
    }
  });
  return edges;
}

/** English display label for a pole (fixture labels are Romanian place names + "(Ilustrativ)"). */
export function poleLabel(node: NodeStatus): string {
  return node.label.replace(/\s*\(Ilustrativ\)\s*$/u, "").replace(/stâlp/gu, "pole");
}

/** Order in which poles light up during the reveal: outward from the live kit (N07). */
export function revealOrder(nodes: NodeStatus[]): string[] {
  const origin = nodes.find((n) => n.is_live_kit) ?? nodes[0];
  if (!origin) return [];
  return [...nodes]
    .sort(
      (a, b) =>
        haversineKm(origin.lat, origin.lon, a.lat, a.lon) -
        haversineKm(origin.lat, origin.lon, b.lat, b.lon),
    )
    .map((n) => n.node_id);
}
