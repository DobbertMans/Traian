import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { MapCamera, NodeStatus, Track } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import type { GeoFeature, GeoFeatureCollection, OfflineGeoBundle } from "../data/geoLoader";
import { loadOfflineGeoBundle } from "../data/geoLoader";
import { isJsdom } from "../hooks";

export interface LayerVisibility {
  hillshade: boolean;
  landcover: boolean;
  losScreen: boolean;
  corridor: boolean;
  objectives: boolean;
  nodes: boolean;
  track: boolean;
  acousticRange: boolean;
}

interface TulceaMapProps {
  nodes: NodeStatus[];
  track: Track | null;
  highlightedIds?: string[];
  camera?: MapCamera | null;
  activeLayers?: string[];
  animation?: string | null;
  /** `story` = narrative stage (no controls); `full` = hero map; `console` = live demo. */
  variant?: "story" | "full" | "console";
  /** @deprecated kept for older callers — same as variant="story". */
  tall?: boolean;
  lastEventTs?: string;
  geoBundle?: OfflineGeoBundle;
  onSelectNode?: (node: NodeStatus) => void;
  title?: string;
  theme?: string;
}

const DEFAULT_CENTER: [number, number] = [28.625, 45.22];
const DEFAULT_ZOOM = 10.4;
const REGION_CENTER: [number, number] = [28.85, 45.17];
const REGION_ZOOM = 8.3;
/** D-38: free zoom-out over the offline regional basemap (never past its extent). */
const MIN_ZOOM = 5;
const MAX_ZOOM = 15;
const REGION_BOUNDS: [[number, number], [number, number]] = [
  [20.0, 41.0],
  [32.0, 49.0],
];
/** Estimated acoustic detection radius drawn around nodes (MODELED, calm night, D-14). */
export const ACOUSTIC_RANGE_KM = 2.5;
const CORRIDOR_SVG_BBOX: [number, number, number, number] = [28.4, 45.14, 28.84, 45.3];

export const LANDCOVER_LABELS: Record<string, string> = {
  WATER: "Apă — Dunăre, lacuri, lagune",
  WETLAND_REEDS: "Zone umede / stufăriș",
  URBAN: "Urban / localități",
  ROAD_PORT: "Drumuri, căi ferate, porturi",
};

const OBJECTIVE_STYLE: Record<string, { color: string; label: string }> = {
  HOSPITAL: { color: "#e11d48", label: "Spital" },
  SCHOOL: { color: "#7c3aed", label: "Școală" },
  PORT: { color: "#0d9488", label: "Port" },
  TOWN_HALL: { color: "#ea580c", label: "Primărie" },
  SIREN_MAST: { color: "#ca8a04", label: "Sirenă (OSM)" },
};

interface Palette {
  sea: string;
  land: string;
  landRo: string;
  border: string;
  borderRo: string;
  lake: string;
  river: string;
  graticule: string;
  accent: string;
  track: string;
  node: string;
  nodeStroke: string;
  anchor: string;
  live: string;
  highlight: string;
  tamper: string;
  mute: string;
  range: string;
  rangeLine: string;
  hillshade: number;
  landcover: Record<string, string>;
}

const PALETTES: Record<"light" | "dark", Palette> = {
  light: {
    sea: "#d6e2e3",
    land: "#ecebe3",
    landRo: "#f6f5ef",
    border: "#c3c2b6",
    borderRo: "#8e8d80",
    lake: "#c9dce0",
    river: "#6d9bb3",
    graticule: "rgba(17, 22, 19, 0.07)",
    accent: "#14452f",
    track: "#c2410c",
    node: "#1f6b48",
    nodeStroke: "#f6f5ef",
    anchor: "#b45309",
    live: "#c2410c",
    highlight: "#d97706",
    tamper: "#b91c1c",
    mute: "#9ca3af",
    range: "rgba(20, 69, 47, 0.08)",
    rangeLine: "rgba(20, 69, 47, 0.35)",
    hillshade: 0.5,
    landcover: { WATER: "#5b9cc0", WETLAND_REEDS: "#4f9a6e", URBAN: "#c98b3a", ROAD_PORT: "#8d6cc0" },
  },
  dark: {
    sea: "#0a141c",
    land: "#111a22",
    landRo: "#16212b",
    border: "#26333f",
    borderRo: "#3f5567",
    lake: "#0f2a3d",
    river: "#2f7fae",
    graticule: "rgba(238, 242, 238, 0.06)",
    accent: "#10b981",
    track: "#f59e0b",
    node: "#34d399",
    nodeStroke: "#0a0f14",
    anchor: "#f59e0b",
    live: "#f97316",
    highlight: "#fbbf24",
    tamper: "#ef4444",
    mute: "#64748b",
    range: "rgba(16, 185, 129, 0.08)",
    rangeLine: "rgba(16, 185, 129, 0.4)",
    hillshade: 0.6,
    landcover: { WATER: "#2f6f9c", WETLAND_REEDS: "#1f8a5c", URBAN: "#b7791f", ROAD_PORT: "#7c5cb3" },
  },
};

function isWebGLAvailable(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined" || isJsdom()) return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext && (canvas.getContext("webgl2") || canvas.getContext("webgl")),
    );
  } catch {
    return false;
  }
}

function isAnchor(node: NodeStatus): boolean {
  return node.osnma !== "NOT_AVAILABLE";
}

function buildNodesGeoJson(
  nodes: NodeStatus[],
  highlightedIds: string[],
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const hi = new Set(highlightedIds);
  return {
    type: "FeatureCollection",
    features: nodes.map((node) => ({
      type: "Feature",
      properties: {
        node_id: node.node_id,
        label: node.label,
        is_live_kit: node.is_live_kit,
        is_anchor: isAnchor(node),
        tamper: node.tamper,
        link: node.link,
        highlighted: hi.has(node.node_id),
        gnss: node.gnss,
        osnma: node.osnma,
        provenance: node.provenance,
        position_provenance: node.position_provenance,
      },
      geometry: { type: "Point", coordinates: [node.lon, node.lat] },
    })),
  };
}

/** 48-gon of `radiusKm` around each node (local flat-earth approximation). */
function buildRangeGeoJson(nodes: NodeStatus[], radiusKm: number): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: nodes.map((node) => {
      const dLat = radiusKm / 111.32;
      const dLon = radiusKm / (111.32 * Math.cos((node.lat * Math.PI) / 180));
      const ring: [number, number][] = [];
      for (let i = 0; i <= 48; i += 1) {
        const a = (i / 48) * 2 * Math.PI;
        ring.push([node.lon + dLon * Math.cos(a), node.lat + dLat * Math.sin(a)]);
      }
      return {
        type: "Feature",
        properties: { node_id: node.node_id },
        geometry: { type: "Polygon", coordinates: [ring] },
      };
    }),
  };
}

function buildTrackGeoJson(track: Track | null): GeoJSON.FeatureCollection {
  if (!track || track.points.length === 0) return { type: "FeatureCollection", features: [] };
  const features: GeoJSON.Feature[] = [];
  if (track.points.length >= 2) {
    features.push({
      type: "Feature",
      properties: { track_id: track.track_id, provenance: track.provenance },
      geometry: { type: "LineString", coordinates: track.points.map((p) => [p.lon, p.lat]) },
    });
  }
  track.points.forEach((pt, idx) => {
    features.push({
      type: "Feature",
      properties: { seq: idx + 1, is_latest: idx === track.points.length - 1 },
      geometry: { type: "Point", coordinates: [pt.lon, pt.lat] },
    });
  });
  return { type: "FeatureCollection", features };
}

function basemapLayer(bundle: GeoFeatureCollection | null, layer: string): GeoFeature[] {
  return bundle ? bundle.features.filter((f) => f.properties.layer === layer) : [];
}

/** Safe DOM tooltip (OSM names are data: never injected as HTML). */
function tooltipElement(title: string, rows: string[]): HTMLElement {
  const root = document.createElement("div");
  root.className = "ow-tooltip";
  const strong = document.createElement("strong");
  strong.textContent = title;
  root.appendChild(strong);
  for (const row of rows) {
    const line = document.createElement("div");
    line.textContent = row;
    root.appendChild(line);
  }
  return root;
}

function nodeTooltipRows(p: Record<string, unknown>): string[] {
  const rows = [
    `${HONESTY_LABELS.node_positions} (${String(p.position_provenance)})`,
    `Link ${String(p.link)} · GNSS ${String(p.gnss)} · OSNMA ${String(p.osnma)}`,
  ];
  if (p.is_anchor) rows.push("Gateway ancoră OSNMA");
  if (p.is_live_kit) rows.push("Nod live — kit Grove / microfonul laptopului");
  if (p.tamper) rows.push("ALARMĂ SABOTAJ ACTIVĂ");
  return rows;
}

/** Paint every theme-dependent layer property (called on load and on theme change). */
function applyPalette(map: maplibregl.Map, pal: Palette) {
  const set = (layer: string, prop: string, value: unknown) => {
    if (map.getLayer(layer)) map.setPaintProperty(layer, prop, value);
  };
  set("offline-bg", "background-color", pal.sea);
  set("basemap-land", "fill-color", ["case", ["boolean", ["get", "is_romania"], false], pal.landRo, pal.land]);
  set("basemap-border", "line-color", ["case", ["boolean", ["get", "is_romania"], false], pal.borderRo, pal.border]);
  set("basemap-lake", "fill-color", pal.lake);
  set("basemap-river", "line-color", pal.river);
  set("basemap-graticule", "line-color", pal.graticule);
  // Fade the 30 m relief in with zoom so the EO window never reads as a grey box at regional scale.
  set("hillshade-layer", "raster-opacity", ["interpolate", ["linear"], ["zoom"], 8.5, 0.06, 10, pal.hillshade]);
  const lc = [
    "match",
    ["get", "mask_class"],
    "WATER",
    pal.landcover.WATER,
    "WETLAND_REEDS",
    pal.landcover.WETLAND_REEDS,
    "URBAN",
    pal.landcover.URBAN,
    "ROAD_PORT",
    pal.landcover.ROAD_PORT,
    "#8a8a8a",
  ];
  set("landcover-layer", "fill-color", lc);
  set("landcover-outline", "line-color", lc);
  set("eo-aoi-outline", "line-color", pal.accent);
  set("los-screen-layer", "fill-color", pal.accent);
  set("corridor-line", "line-color", pal.accent);
  set("acoustic-range-fill", "fill-color", pal.range);
  set("acoustic-range-line", "line-color", pal.rangeLine);
  set("track-line", "line-color", pal.track);
  set("track-points", "circle-color", pal.track);
  set("track-points", "circle-stroke-color", pal.nodeStroke);
  set("objectives-points", "circle-stroke-color", pal.nodeStroke);
  set("nodes-halo", "circle-color", [
    "case",
    ["boolean", ["get", "tamper"], false],
    pal.tamper,
    ["boolean", ["get", "is_live_kit"], false],
    pal.live,
    pal.highlight,
  ]);
  set("nodes-anchor-ring", "circle-stroke-color", pal.anchor);
  set("nodes-points", "circle-color", [
    "case",
    ["boolean", ["get", "tamper"], false],
    pal.tamper,
    ["==", ["get", "link"], "MUTE"],
    pal.mute,
    ["boolean", ["get", "is_live_kit"], false],
    pal.live,
    ["boolean", ["get", "highlighted"], false],
    pal.highlight,
    pal.node,
  ]);
  set("nodes-points", "circle-stroke-color", pal.nodeStroke);
}

export function TulceaMap({
  nodes,
  track,
  highlightedIds = [],
  camera = null,
  activeLayers,
  animation = null,
  variant: variantProp,
  tall = false,
  lastEventTs,
  geoBundle: externalGeoBundle,
  onSelectNode,
  title = "Rețeaua ilustrativă OrbWeaver",
  theme = "light",
}: TulceaMapProps) {
  const variant = variantProp ?? (tall ? "story" : "console");
  const geo = useMemo(() => externalGeoBundle ?? loadOfflineGeoBundle(), [externalGeoBundle]);
  const palette = PALETTES[theme === "dark" ? "dark" : "light"];
  const [layers, setLayers] = useState<LayerVisibility>({
    hillshade: true,
    landcover: variant !== "console",
    losScreen: variant === "full",
    corridor: true,
    objectives: variant !== "story",
    nodes: true,
    track: true,
    acousticRange: false,
  });
  const [panelOpen, setPanelOpen] = useState<boolean>(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [webglReady] = useState<boolean>(() => isWebGLAvailable());
  const [droneProgress, setDroneProgress] = useState<number>(0.72);
  const [view, setView] = useState<"corridor" | "region">(variant === "full" ? "region" : "corridor");
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  /** MapLibre's style-loaded check is false while a GeoJSON source re-processes and
   * `once("load")` never fires again; this flag is the reliable "ready" signal (D-39). */
  const styleReadyRef = useRef<boolean>(false);
  const liveMarkersRef = useRef<maplibregl.Marker[]>([]);
  const placeMarkersRef = useRef<Array<{ marker: maplibregl.Marker; minZoom: number }>>([]);
  const droneMarkerRef = useRef<maplibregl.Marker | null>(null);
  const paletteRef = useRef<Palette>(palette);
  paletteRef.current = palette;
  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  const whenReady = (map: maplibregl.Map, fn: () => void) => {
    if (styleReadyRef.current) fn();
    else map.once("load", fn);
  };

  // Narrative steps choose the visible layers
  useEffect(() => {
    if (!activeLayers || activeLayers.length === 0) return;
    const set = new Set(activeLayers);
    setLayers((prev) => ({
      hillshade: set.has("hillshade"),
      landcover: set.has("landcover"),
      losScreen: set.has("los_screen"),
      corridor: set.has("corridor") || set.has("nodes"),
      objectives: set.has("objectives"),
      nodes: true,
      track: set.has("track"),
      acousticRange: prev.acousticRange,
    }));
  }, [activeLayers]);

  const nodesGeoJson = useMemo(() => buildNodesGeoJson(nodes, highlightedIds), [nodes, highlightedIds]);
  const rangeGeoJson = useMemo(() => buildRangeGeoJson(nodes, ACOUSTIC_RANGE_KM), [nodes]);
  const trackGeoJson = useMemo(() => buildTrackGeoJson(track), [track]);
  const selectedNode = useMemo(
    () => nodes.find((n) => n.node_id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );
  const anchorCount = useMemo(() => nodes.filter(isAnchor).length, [nodes]);
  const places = useMemo(() => basemapLayer(geo.basemap, "place"), [geo.basemap]);

  // Create the offline MapLibre instance once per geo bundle
  useEffect(() => {
    if (!webglReady || !mapContainerRef.current) return;
    const pal = paletteRef.current;
    const byLayer = (name: string): maplibregl.FilterSpecification => ["==", ["get", "layer"], name];
    const sources: maplibregl.StyleSpecification["sources"] = {
      corridor: { type: "geojson", data: geo.corridor as unknown as GeoJSON.FeatureCollection },
      objectives: { type: "geojson", data: geo.objectives as unknown as GeoJSON.FeatureCollection },
      nodes: { type: "geojson", data: nodesGeoJson },
      acoustic_range: { type: "geojson", data: rangeGeoJson },
      track: { type: "geojson", data: trackGeoJson },
    };
    const L: maplibregl.LayerSpecification[] = [
      { id: "offline-bg", type: "background", paint: { "background-color": pal.sea } },
    ];
    if (geo.basemap) {
      sources.basemap = { type: "geojson", data: geo.basemap as unknown as GeoJSON.FeatureCollection };
      L.push(
        { id: "basemap-land", type: "fill", source: "basemap", filter: byLayer("land"), paint: { "fill-color": pal.land } },
        {
          id: "basemap-border",
          type: "line",
          source: "basemap",
          filter: byLayer("land"),
          paint: { "line-color": pal.border, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.6, 10, 1.2] },
        },
        { id: "basemap-lake", type: "fill", source: "basemap", filter: byLayer("lake"), paint: { "fill-color": pal.lake } },
        {
          id: "basemap-river",
          type: "line",
          source: "basemap",
          filter: byLayer("river"),
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": pal.river,
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.95, 11, 0.5],
            "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 8, 1.8, 11, 3],
          },
        },
        {
          id: "basemap-graticule",
          type: "line",
          source: "basemap",
          filter: byLayer("graticule"),
          paint: { "line-color": pal.graticule, "line-width": 0.6, "line-dasharray": [2, 4] },
        },
      );
    }
    if (geo.hillshade) {
      sources.hillshade = { type: "image", url: geo.hillshade.url, coordinates: geo.hillshade.coordinates };
      L.push({
        id: "hillshade-layer",
        type: "raster",
        source: "hillshade",
        paint: {
          "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8.5, 0.06, 10, pal.hillshade],
          "raster-fade-duration": 0,
          "raster-saturation": -0.6,
        },
      });
    }
    if (geo.landcover) {
      sources.landcover = { type: "geojson", data: geo.landcover as unknown as GeoJSON.FeatureCollection };
      L.push(
        {
          id: "landcover-layer",
          type: "fill",
          source: "landcover",
          paint: { "fill-color": pal.landcover.WATER, "fill-opacity": ["match", ["get", "mask_class"], "WATER", 0.45, 0.3] },
        },
        { id: "landcover-outline", type: "line", source: "landcover", paint: { "line-color": pal.landcover.WATER, "line-opacity": 0.5, "line-width": 0.6 } },
      );
    }
    if (geo.basemap) {
      L.push({
        id: "eo-aoi-outline",
        type: "line",
        source: "basemap",
        filter: byLayer("eo_aoi"),
        paint: {
          "line-color": pal.accent,
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 10, 0.3],
          "line-width": 1.2,
          "line-dasharray": [4, 3],
        },
      });
    }
    if (geo.losScreen) {
      sources.los_screen = { type: "geojson", data: geo.losScreen as unknown as GeoJSON.FeatureCollection };
      L.push({ id: "los-screen-layer", type: "fill", source: "los_screen", paint: { "fill-color": pal.accent, "fill-opacity": 0.12 } });
    }
    L.push(
      { id: "corridor-line", type: "line", source: "corridor", paint: { "line-color": pal.accent, "line-width": 2, "line-dasharray": [4, 3], "line-opacity": 0.7 } },
      { id: "acoustic-range-fill", type: "fill", source: "acoustic_range", layout: { visibility: "none" }, paint: { "fill-color": pal.range } },
      {
        id: "acoustic-range-line",
        type: "line",
        source: "acoustic_range",
        layout: { visibility: "none" },
        paint: { "line-color": pal.rangeLine, "line-width": 0.8, "line-dasharray": [2, 2] },
      },
      {
        id: "track-line",
        type: "line",
        source: "track",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: { "line-color": pal.track, "line-width": 3, "line-dasharray": [3, 2] },
      },
      {
        id: "track-points",
        type: "circle",
        source: "track",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": ["case", ["boolean", ["get", "is_latest"], false], 5.5, 3],
          "circle-color": pal.track,
          "circle-stroke-color": pal.nodeStroke,
          "circle-stroke-width": 1.5,
        },
      },
      {
        id: "objectives-points",
        type: "circle",
        source: "objectives",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 2, 11, 4.5],
          "circle-color": [
            "match",
            ["get", "kind"],
            ...Object.entries(OBJECTIVE_STYLE).flatMap(([k, v]) => [k, v.color]),
            "#888888",
          ] as unknown as maplibregl.ExpressionSpecification,
          "circle-stroke-color": pal.nodeStroke,
          "circle-stroke-width": 1,
        },
      },
      {
        id: "nodes-halo",
        type: "circle",
        source: "nodes",
        filter: [
          "any",
          ["boolean", ["get", "highlighted"], false],
          ["boolean", ["get", "tamper"], false],
          ["boolean", ["get", "is_live_kit"], false],
        ],
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 7, 11, 14], "circle-color": pal.highlight, "circle-opacity": 0.22 },
      },
      {
        id: "nodes-anchor-ring",
        type: "circle",
        source: "nodes",
        filter: ["boolean", ["get", "is_anchor"], false],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 4.5, 11, 9],
          "circle-color": "rgba(0,0,0,0)",
          "circle-stroke-color": pal.anchor,
          "circle-stroke-width": 1.4,
        },
      },
      {
        id: "nodes-points",
        type: "circle",
        source: "nodes",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 1.6, 8, 2.8, 11, 5, 14, 7],
          "circle-color": pal.node,
          "circle-stroke-color": pal.nodeStroke,
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 5, 0.4, 11, 1.4],
        },
      },
    );

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: { version: 8, sources, layers: L },
      center: camera?.center ?? (view === "region" ? REGION_CENTER : DEFAULT_CENTER),
      zoom: camera?.zoom ?? (view === "region" ? REGION_ZOOM : DEFAULT_ZOOM),
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      maxBounds: REGION_BOUNDS,
      renderWorldCopies: false,
      attributionControl: false,
      scrollZoom: variant !== "story",
    });
    if (variant !== "story") {
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    }
    map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 100 }), "bottom-left");

    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: "ow-popup", maxWidth: "280px" });
    map.on("mousemove", "objectives-points", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const p = f.properties ?? {};
      const kind = String(p.kind ?? "OTHER");
      popup
        .setLngLat(e.lngLat)
        .setDOMContent(
          tooltipElement(String(p.name ?? "Obiectiv civil"), [
            `${OBJECTIVE_STYLE[kind]?.label ?? kind} · OSM © contributors (ODbL)`,
            `Proveniență: ${String(p.provenance ?? "OBSERVED")}`,
          ]),
        )
        .addTo(map);
    });
    map.on("mousemove", "nodes-points", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const p = (f.properties ?? {}) as Record<string, unknown>;
      popup.setLngLat(e.lngLat).setDOMContent(tooltipElement(`${String(p.node_id)} · ${String(p.label)}`, nodeTooltipRows(p))).addTo(map);
    });
    for (const id of ["objectives-points", "nodes-points"]) {
      map.on("mouseleave", id, () => {
        map.getCanvas().style.cursor = "";
        popup.remove();
      });
    }
    map.on("click", "nodes-points", (e) => {
      const id = e.features?.[0]?.properties?.node_id as string | undefined;
      if (id) setSelectedNodeId(id);
    });

    // Reference town labels + EO AOI label (few HTML markers, zero remote glyphs)
    placeMarkersRef.current = [];
    for (const f of basemapLayer(geo.basemap, "place")) {
      const [lon, lat] = f.geometry.coordinates as [number, number];
      const el = document.createElement("span");
      const city = f.properties.place_kind === "city";
      el.className = `map-place-label ${city ? "is-city" : ""}`;
      el.textContent = String(f.properties.name_ro ?? "");
      const marker = new maplibregl.Marker({ element: el, anchor: "left", offset: [5, 0] }).setLngLat([lon, lat]).addTo(map);
      placeMarkersRef.current.push({ marker, minZoom: city ? 5.5 : 7.5 });
    }
    const aoi = basemapLayer(geo.basemap, "eo_aoi")[0];
    if (aoi) {
      const ring = (aoi.geometry.coordinates as [number, number][][])[0];
      const el = document.createElement("span");
      el.className = "map-aoi-label";
      el.textContent = String(aoi.properties.label_ro ?? "AOI EO 30 m · Copernicus DEM");
      const marker = new maplibregl.Marker({ element: el, anchor: "bottom-left" }).setLngLat([ring[0][0], ring[2][1]]).addTo(map);
      placeMarkersRef.current.push({ marker, minZoom: -1 });
    }
    const declutter = () => {
      const z = map.getZoom();
      for (const { marker, minZoom } of placeMarkersRef.current) {
        const visible = minZoom < 0 ? z <= 10.5 : z >= minZoom && z <= 12.5;
        marker.getElement().style.display = visible ? "" : "none";
      }
    };
    map.on("zoomend", declutter);

    styleReadyRef.current = false;
    map.once("load", () => {
      styleReadyRef.current = true;
      applyPalette(map, paletteRef.current);
      declutter();
    });
    mapRef.current = map;

    return () => {
      styleReadyRef.current = false;
      liveMarkersRef.current.forEach((m) => m.remove());
      liveMarkersRef.current = [];
      placeMarkersRef.current.forEach((m) => m.marker.remove());
      placeMarkersRef.current = [];
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
    // Recreate only when the geo bundle / WebGL capability changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, webglReady]);

  // Theme → repaint
  useEffect(() => {
    const map = mapRef.current;
    if (map) whenReady(map, () => applyPalette(map, palette));
     
  }, [palette]);

  // Dynamic sources + HTML markers only for the live kit and the selected node
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    whenReady(map, () => {
      (map.getSource("nodes") as maplibregl.GeoJSONSource | undefined)?.setData(nodesGeoJson);
      (map.getSource("acoustic_range") as maplibregl.GeoJSONSource | undefined)?.setData(rangeGeoJson);
      (map.getSource("track") as maplibregl.GeoJSONSource | undefined)?.setData(trackGeoJson);
      liveMarkersRef.current.forEach((m) => m.remove());
      liveMarkersRef.current = [];
      if (!layers.nodes) return;
      for (const node of nodes.filter((n) => n.is_live_kit || n.node_id === selectedNodeId)) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = `map-live-marker ${node.is_live_kit ? "is-live" : "is-selected"} ${node.tamper ? "is-tamper" : ""}`;
        el.title = `${node.node_id} · ${node.label} (${node.position_provenance})`;
        const ring = document.createElement("span");
        ring.className = "map-live-ring";
        const tag = document.createElement("span");
        tag.className = "map-live-tag";
        tag.textContent = node.is_live_kit ? `${node.node_id} · LIVE` : node.node_id;
        el.append(ring, tag);
        el.onclick = () => {
          setSelectedNodeId(node.node_id);
          onSelectNodeRef.current?.(node);
        };
        liveMarkersRef.current.push(new maplibregl.Marker({ element: el }).setLngLat([node.lon, node.lat]).addTo(map));
      }
    });
     
  }, [nodes, nodesGeoJson, rangeGeoJson, trackGeoJson, layers.nodes, selectedNodeId]);

  // Layer visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    whenReady(map, () => {
      const vis = (id: string, on: boolean) => {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      };
      vis("hillshade-layer", layers.hillshade);
      vis("landcover-layer", layers.landcover);
      vis("landcover-outline", layers.landcover);
      vis("los-screen-layer", layers.losScreen);
      vis("corridor-line", layers.corridor);
      vis("objectives-points", layers.objectives);
      for (const id of ["nodes-points", "nodes-halo", "nodes-anchor-ring"]) vis(id, layers.nodes);
      vis("acoustic-range-fill", layers.acousticRange);
      vis("acoustic-range-line", layers.acousticRange);
      vis("track-line", layers.track);
      vis("track-points", layers.track);
    });
     
  }, [layers]);

  // Cinematic camera: flyTo for large jumps, easeTo for small moves
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !camera) return;
    const c = map.getCenter();
    const far = Math.abs(map.getZoom() - camera.zoom) > 1.5 || Math.hypot(c.lng - camera.center[0], c.lat - camera.center[1]) > 0.35;
    if (far) map.flyTo({ center: camera.center, zoom: camera.zoom, speed: 0.8, curve: 1.42 });
    else map.easeTo({ center: camera.center, zoom: camera.zoom, duration: 1100 });
  }, [camera]);

  const goRegion = () => {
    setView("region");
    mapRef.current?.flyTo({ center: REGION_CENTER, zoom: REGION_ZOOM, speed: 0.9 });
  };
  const goCorridor = () => {
    setView("corridor");
    mapRef.current?.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, speed: 0.9 });
  };

  // ~50 m/s drone marker during the replay_drone_pass chapter
  const droneAnimated = animation === "replay_drone_pass" && Boolean(track && track.points.length >= 2);
  useEffect(() => {
    if (!droneAnimated || isJsdom() || typeof requestAnimationFrame === "undefined") return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      setDroneProgress(((now - start) % 9000) / 9000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [droneAnimated]);

  const animatedDroneCoord = useMemo<[number, number] | null>(() => {
    if (!track || track.points.length < 2 || !layers.track) return null;
    const pts = track.points;
    const scaled = droneProgress * (pts.length - 1);
    const i = Math.min(pts.length - 2, Math.floor(scaled));
    const t = scaled - i;
    return [pts[i].lon + (pts[i + 1].lon - pts[i].lon) * t, pts[i].lat + (pts[i + 1].lat - pts[i].lat) * t];
  }, [track, layers.track, droneProgress]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!animatedDroneCoord || !droneAnimated) {
      droneMarkerRef.current?.remove();
      droneMarkerRef.current = null;
      return;
    }
    if (!droneMarkerRef.current) {
      const speed = track?.speed_mps.toFixed(0) ?? "50";
      const el = document.createElement("div");
      el.className = "drone-live-marker";
      el.title = `Traiectorie simulată (${speed} m/s · HYPOTHETICAL)`;
      const ring = document.createElement("span");
      ring.className = "drone-pulse-ring";
      const dot = document.createElement("span");
      dot.className = "drone-dot";
      dot.textContent = `~${speed} m/s · simulat`;
      el.append(ring, dot);
      droneMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat(animatedDroneCoord).addTo(map);
    } else {
      droneMarkerRef.current.setLngLat(animatedDroneCoord);
    }
  }, [animatedDroneCoord, droneAnimated, track?.speed_mps]);

  useEffect(() => () => {
    droneMarkerRef.current?.remove();
    droneMarkerRef.current = null;
  }, []);

  const toggleLayer = (key: keyof LayerVisibility) => setLayers((prev) => ({ ...prev, [key]: !prev[key] }));

  const hillshadePending = !geo.hillshade;
  const landcoverPending = !geo.landcover;
  const losPending = !geo.losScreen;
  const missingEoCount = Number(hillshadePending) + Number(landcoverPending) + Number(losPending);

  // Offline SVG fallback (jsdom / no WebGL): equirectangular with cos(lat) aspect correction
  const svgBBox = useMemo<[number, number, number, number]>(() => {
    if (view === "corridor" || nodes.length === 0) return CORRIDOR_SVG_BBOX;
    const lons = nodes.map((n) => n.lon);
    const lats = nodes.map((n) => n.lat);
    return [Math.min(...lons) - 0.1, Math.min(...lats) - 0.07, Math.max(...lons) + 0.1, Math.max(...lats) + 0.07];
  }, [view, nodes]);
  const project = useMemo(() => {
    const [w, s, e, n] = svgBBox;
    const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
    const scale = Math.min(560 / ((e - w) * k), 254 / (n - s));
    const offX = 20 + (560 - (e - w) * k * scale) / 2;
    const offY = 18 + (254 - (n - s) * scale) / 2;
    return (lon: number, lat: number): [number, number] => [offX + (lon - w) * k * scale, offY + (n - lat) * scale];
  }, [svgBBox]);
  const toPath = (coords: [number, number][], close: boolean) =>
    coords
      .map(([lon, lat], i) => {
        const [x, y] = project(lon, lat);
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ") + (close ? " Z" : "");
  const svgBasemap = useMemo(() => {
    if (!geo.basemap) return { land: [], rivers: [] };
    const near = new Set(["ROU", "UKR", "MDA", "BGR"]);
    const polys = (f: GeoFeature) =>
      f.geometry.type === "MultiPolygon"
        ? (f.geometry.coordinates as [number, number][][][]).flat()
        : (f.geometry.coordinates as [number, number][][]);
    return {
      land: basemapLayer(geo.basemap, "land")
        .filter((f) => near.has(String(f.properties.iso_a3)))
        .map((f) => ({ key: String(f.properties.iso_a3), ro: Boolean(f.properties.is_romania), d: polys(f).map((r) => toPath(r, true)).join(" ") })),
      rivers: basemapLayer(geo.basemap, "river").map((f, i) => ({
        key: `river-${i}`,
        d: (f.geometry.coordinates as [number, number][][]).map((l) => toPath(l, false)).join(" "),
      })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.basemap, project]);
  const corridorPaths = useMemo(
    () =>
      geo.corridor.features
        .filter((f) => f.geometry.type === "LineString")
        .map((f, i) => ({ key: String(f.properties.id ?? i), d: toPath(f.geometry.coordinates as [number, number][], false) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geo.corridor, project],
  );
  const trackPath = track ? toPath(track.points.map((p) => [p.lon, p.lat] as [number, number]), false) : "";

  const chips: Array<{ key: keyof LayerVisibility; label: string; pending?: boolean; title?: string }> = [
    { key: "nodes", label: `Noduri (${nodes.length})` },
    { key: "acousticRange", label: `Rază ~${ACOUSTIC_RANGE_KM} km`, title: "Rază estimată (MODELED): sursă presupusă 110 dB @ 1 m, noapte calmă" },
    { key: "objectives", label: `Obiective OSM (${geo.objectives.features.length})` },
    { key: "corridor", label: "Coridor" },
    { key: "track", label: "Traiectorie" },
    { key: "hillshade", label: "DEM Hillshade 30 m", pending: hillshadePending, title: "Copernicus DEM GLO-30 (30 m nativ)" },
    { key: "landcover", label: "CLC 2018 100 m", pending: landcoverPending, title: "CORINE Land Cover 2018 (100 m, MMU 25 ha)" },
    { key: "losScreen", label: "Proxy linie de vedere", pending: losPending, title: "Screening optic pe DEM — proxy de linie de vedere" },
  ];

  return (
    <section className={`map-card map-${variant}`} aria-label="Hartă offline coridor Isaccea Tulcea">
      {variant !== "story" ? (
        <header className="map-head">
          <div>
            <h3 className="panel-title">{title}</h3>
            <p className="fine">
              Copernicus DEM GLO-30 (30 m nativ) · CORINE Land Cover 2018 (100 m, MMU 25 ha) ·{" "}
              <strong>proxy de linie de vedere</strong> · context Natural Earth 1:10M
            </p>
          </div>
          <span className="tag">
            <span className="prov prov-HYPOTHETICAL">HYPOTHETICAL</span> {HONESTY_LABELS.node_positions}
          </span>
        </header>
      ) : null}

      <div className="map-stage">
        {webglReady ? (
          <div ref={mapContainerRef} className="maplibre-container" data-testid="maplibre-canvas" />
        ) : (
          <svg viewBox="0 0 600 290" className="map-svg-fallback" role="img" aria-label="Harta offline ilustrativă a nodurilor OrbWeaver în coridorul Dunării">
            <rect x="0" y="0" width="600" height="290" fill={palette.sea} />
            {svgBasemap.land.map((l) => (
              <path key={l.key} d={l.d} fill={l.ro ? palette.landRo : palette.land} stroke={l.ro ? palette.borderRo : palette.border} strokeWidth="0.8" fillRule="evenodd" />
            ))}
            {svgBasemap.rivers.map((r) => (
              <path key={r.key} d={r.d} fill="none" stroke={palette.river} strokeWidth="1.3" />
            ))}
            {missingEoCount > 0 ? (
              <text x="22" y="28" fill={palette.mute} fontSize="9.5">
                Straturi raster/EO lipsă (gri/nodata — fără interpolare)
              </text>
            ) : null}
            {layers.corridor
              ? corridorPaths.map((c) => <path key={c.key} d={c.d} fill="none" stroke={palette.accent} strokeWidth="1.8" strokeDasharray="5 4" opacity="0.7" />)
              : null}
            {layers.track && trackPath ? <path d={trackPath} fill="none" stroke={palette.track} strokeWidth="2.6" strokeDasharray="6 4" /> : null}
            {droneAnimated && animatedDroneCoord
              ? (() => {
                  const [dx, dy] = project(animatedDroneCoord[0], animatedDroneCoord[1]);
                  return (
                    <g data-testid="animated-drone-marker">
                      <circle cx={dx} cy={dy} r={10} fill={palette.track} opacity="0.25" />
                      <circle cx={dx} cy={dy} r={4.5} fill={palette.track} />
                    </g>
                  );
                })()
              : null}
            {layers.objectives
              ? geo.objectives.features
                  .filter((f) => f.geometry.type === "Point")
                  .map((f, i) => {
                    const [x, y] = project(...(f.geometry.coordinates as [number, number]));
                    const kind = String(f.properties.kind ?? "OTHER");
                    return (
                      <rect key={String(f.properties.osm_id ?? i)} x={x - 3} y={y - 3} width="6" height="6" rx="1.5" fill={OBJECTIVE_STYLE[kind]?.color ?? "#888"}>
                        <title>{`${String(f.properties.name ?? "Obiectiv")} (${OBJECTIVE_STYLE[kind]?.label ?? kind} · ${String(f.properties.provenance ?? "OBSERVED")})`}</title>
                      </rect>
                    );
                  })
              : null}
            {layers.nodes
              ? nodes.map((node) => {
                  const [x, y] = project(node.lon, node.lat);
                  const hi = highlightedIds.includes(node.node_id);
                  const fill = node.tamper ? palette.tamper : node.link === "MUTE" ? palette.mute : node.is_live_kit ? palette.live : hi ? palette.highlight : palette.node;
                  return (
                    <g key={node.node_id} style={{ cursor: "pointer" }} onClick={() => { setSelectedNodeId(node.node_id); onSelectNode?.(node); }}>
                      <title>{`${node.node_id} · ${node.label} (${node.position_provenance})`}</title>
                      {layers.acousticRange ? (
                        <circle cx={x} cy={y} r={Math.max(2, Math.abs(project(node.lon, node.lat + ACOUSTIC_RANGE_KM / 111.32)[1] - y))} fill={palette.range} stroke={palette.rangeLine} strokeDasharray="2 2" />
                      ) : null}
                      {isAnchor(node) ? <circle cx={x} cy={y} r={6} fill="none" stroke={palette.anchor} strokeWidth="1.2" /> : null}
                      <circle cx={x} cy={y} r={node.is_live_kit ? 5.5 : view === "region" ? 2.2 : 3.6} fill={fill} stroke={palette.nodeStroke} strokeWidth="0.8" />
                      {node.is_live_kit ? (
                        <text x={x + 7} y={y + 3} fill={palette.live} fontSize="9" fontWeight="700">
                          {node.node_id} · LIVE
                        </text>
                      ) : null}
                    </g>
                  );
                })
              : null}
            {view === "region"
              ? places.map((f) => {
                  const [x, y] = project(...(f.geometry.coordinates as [number, number]));
                  return (
                    <text key={String(f.properties.name_ro)} x={x + 4} y={y - 4} fill={palette.mute} fontSize="8.5" fontStyle="italic">
                      {String(f.properties.name_ro)}
                    </text>
                  );
                })
              : null}
          </svg>
        )}

        {variant !== "story" ? (
          <div className="map-float map-float-tl">
            <div className="map-toolbar" role="group" aria-label="Vedere hartă">
              <button type="button" className={`tool ${view === "region" ? "is-on" : ""}`} onClick={goRegion} title="Toată rețeaua ilustrativă Galați – Sulina – Jurilovca">
                ⤢ Regiune
              </button>
              <button type="button" className={`tool ${view === "corridor" ? "is-on" : ""}`} onClick={goCorridor} title="Coridorul Isaccea → Tulcea">
                ⌖ Coridor
              </button>
              <button type="button" className={`tool ${panelOpen ? "is-on" : ""}`} aria-expanded={panelOpen} onClick={() => setPanelOpen((v) => !v)}>
                Straturi
              </button>
            </div>
            <div className="map-layer-panel" role="group" aria-label="Straturi hartă EO și rețea" hidden={!panelOpen}>
              {chips.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={`chip ${c.pending ? "is-missing" : layers[c.key] ? "is-on" : ""}`}
                  aria-pressed={layers[c.key]}
                  title={c.title}
                  onClick={() => toggleLayer(c.key)}
                >
                  {c.label} {c.pending ? "(lipsă / în așteptare P4)" : ""}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {missingEoCount > 0 ? (
          <div className="map-float map-float-tr eo-nodata-banner" role="note">
            Acoperire EO nefabricată ({missingEoCount} straturi în așteptare P4 · afișate gri/nodata), fără interpolare artificială.
          </div>
        ) : null}

        {selectedNode ? (
          <div className="map-float map-float-br node-inspector" role="region" aria-label="Detalii nod selectat">
            <div className="inspector-head">
              <strong>{selectedNode.node_id}</strong>
              <button type="button" className="tool" aria-label="Închide detaliile nodului" onClick={() => setSelectedNodeId(null)}>
                ×
              </button>
            </div>
            <p>{selectedNode.label}</p>
            <dl>
              <dt>Poziție</dt>
              <dd>
                {selectedNode.position_provenance} · {selectedNode.lat.toFixed(3)}°N {selectedNode.lon.toFixed(3)}°E
              </dd>
              <dt>Senzor</dt>
              <dd>
                {selectedNode.provenance} · link {selectedNode.link} · {selectedNode.tamper ? "SABOTAJ" : "fără sabotaj"}
              </dd>
              <dt>Timp</dt>
              <dd>
                GNSS {selectedNode.gnss} · OSNMA {selectedNode.osnma}
                {isAnchor(selectedNode) ? " (ancoră)" : ""}
              </dd>
            </dl>
            <p className="fine">{selectedNode.ui_label ?? HONESTY_LABELS.node_positions}</p>
          </div>
        ) : null}
      </div>

      {variant !== "story" ? (
        <details className="map-legend">
          <summary>Legendă</summary>
          <div className="map-legend-grid">
            <div>
              <strong>CORINE 2018 (100 m, MMU 25 ha)</strong>
              {Object.entries(LANDCOVER_LABELS).map(([cls, label]) => (
                <span key={cls} className="legend-row">
                  <i className="legend-swatch" style={{ background: palette.landcover[cls] }} /> {label}
                </span>
              ))}
              <span className="legend-row legend-muted">
                <i className="legend-swatch legend-swatch-nodata" /> Fără acoperire EEA la nord de Dunăre (nodata, nefabricat)
              </span>
            </div>
            <div>
              <strong>Rețea ilustrativă · {nodes.length} stâlpi (HYPOTHETICAL)</strong>
              <span className="legend-row"><i className="legend-dot" style={{ background: palette.live }} /> Nod live (kit / microfon)</span>
              <span className="legend-row"><i className="legend-dot legend-dot-ring" style={{ borderColor: palette.anchor }} /> Gateway ancoră OSNMA ({anchorCount})</span>
              <span className="legend-row"><i className="legend-dot" style={{ background: palette.node }} /> Stâlp acustic ilustrativ</span>
              <span className="legend-row"><i className="legend-dot" style={{ background: palette.tamper }} /> Sabotaj / tamper</span>
              <span className="legend-row"><i className="legend-dot legend-dot-ring" style={{ borderColor: palette.rangeLine }} /> Rază estimată ~{ACOUSTIC_RANGE_KM} km (MODELED)</span>
            </div>
            <div>
              <strong>Obiective civile OSM ({geo.objectives.features.length})</strong>
              {Object.entries(OBJECTIVE_STYLE).map(([k, v]) => (
                <span key={k} className="legend-row"><i className="legend-dot" style={{ background: v.color }} /> {v.label}</span>
              ))}
              <span className="legend-row"><i className="legend-swatch legend-swatch-aoi" /> AOI EO 30 m · Copernicus DEM</span>
            </div>
          </div>
        </details>
      ) : null}

      <footer className="map-foot fine">
        <span>{HONESTY_LABELS.map}</span>
        <span>
          © Copernicus DEM (ESA/UE) · CLC 2018 © EEA · OSM © contributors (ODbL) · Natural Earth
          {lastEventTs ? ` · ultimul eveniment ${lastEventTs}` : ""}
        </span>
      </footer>
    </section>
  );
}
