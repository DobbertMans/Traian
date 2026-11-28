import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { MapCamera, NodeStatus, Track } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import type { GeoFeature, GeoFeatureCollection, OfflineGeoBundle } from "../data/geoLoader";
import { loadOfflineGeoBundle } from "../data/geoLoader";
import { HonestyBadge } from "./HonestyBadge";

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
  tall?: boolean;
  lastEventTs?: string;
  geoBundle?: OfflineGeoBundle;
  onSelectNode?: (node: NodeStatus) => void;
  title?: string;
}

const DEFAULT_CENTER: [number, number] = [28.625, 45.22];
const DEFAULT_ZOOM = 10.4;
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

export const LANDCOVER_STYLE: Record<string, { color: string; label: string }> = {
  WATER: { color: "#3b82f6", label: "Apă — Dunăre, lacuri, lagune" },
  WETLAND_REEDS: { color: "#10b981", label: "Zone umede / stufăriș" },
  URBAN: { color: "#f59e0b", label: "Urban / localități" },
  ROAD_PORT: { color: "#c084fc", label: "Drumuri, căi ferate, porturi" },
};

const OBJECTIVE_STYLE: Record<string, { color: string; label: string }> = {
  HOSPITAL: { color: "#f43f5e", label: "Spital" },
  SCHOOL: { color: "#a78bfa", label: "Școală" },
  PORT: { color: "#2dd4bf", label: "Port" },
  TOWN_HALL: { color: "#fb923c", label: "Primărie" },
  SIREN_MAST: { color: "#fbbf24", label: "Sirenă (OSM)" },
};

function isWebGLAvailable(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom")) {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl")),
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
        highlighted: highlightedIds.includes(node.node_id),
        gnss: node.gnss,
        osnma: node.osnma,
        noise_floor_db: node.noise_floor_db,
        provenance: node.provenance,
        position_provenance: node.position_provenance,
      },
      geometry: {
        type: "Point",
        coordinates: [node.lon, node.lat],
      },
    })),
  };
}

/** 48-gon of `radiusKm` around each node (local flat-earth approximation, < 0.1 % error). */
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
        properties: { node_id: node.node_id, is_live_kit: node.is_live_kit },
        geometry: { type: "Polygon", coordinates: [ring] },
      };
    }),
  };
}

function buildTrackGeoJson(track: Track | null): GeoJSON.FeatureCollection {
  if (!track || track.points.length === 0) {
    return { type: "FeatureCollection", features: [] };
  }
  const coords = track.points.map((pt) => [pt.lon, pt.lat]);
  const features: GeoJSON.Feature[] = [];
  if (coords.length >= 2) {
    features.push({
      type: "Feature",
      properties: {
        track_id: track.track_id,
        speed_mps: track.speed_mps,
        heading_deg: track.heading_deg,
        uncertainty_m: track.uncertainty_m,
        provenance: track.provenance,
      },
      geometry: {
        type: "LineString",
        coordinates: coords,
      },
    });
  }
  track.points.forEach((pt, idx) => {
    features.push({
      type: "Feature",
      properties: {
        track_id: track.track_id,
        seq: idx + 1,
        ts: pt.ts,
        is_latest: idx === track.points.length - 1,
      },
      geometry: {
        type: "Point",
        coordinates: [pt.lon, pt.lat],
      },
    });
  });
  return { type: "FeatureCollection", features };
}

function nodeColor(node: NodeStatus, isHighlighted: boolean): string {
  if (node.tamper) return "#ef4444";
  if (node.link === "MUTE") return "#94a3b8";
  if (node.is_live_kit) return "#4ade80";
  if (isHighlighted) return "#facc15";
  return "#38bdf8";
}

function objectiveColor(kind: string): string {
  return OBJECTIVE_STYLE[kind]?.color ?? "#cbd5e1";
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

function nodeTooltipRows(props: Record<string, unknown>): string[] {
  const rows = [
    `Poziție: ${String(props.position_provenance)} — ${HONESTY_LABELS.node_positions}`,
    `Senzor: ${String(props.provenance)} · Link: ${String(props.link)}`,
    `GNSS: ${String(props.gnss)} · OSNMA: ${String(props.osnma)}`,
  ];
  if (props.is_anchor) rows.push("Gateway ancoră OSNMA (sincronizare timp)");
  if (props.is_live_kit) rows.push("Nod live: kit Grove / microfon laptop");
  if (props.tamper) rows.push("ALARMĂ SABOTAJ ACTIVĂ");
  return rows;
}

export function TulceaMap({
  nodes,
  track,
  highlightedIds = [],
  camera = null,
  activeLayers,
  animation = null,
  tall = false,
  lastEventTs,
  geoBundle: externalGeoBundle,
  onSelectNode,
  title = "Coridor Isaccea → Tulcea · Delta Dunării (MapLibre Offline)",
}: TulceaMapProps) {
  const geo = useMemo(
    () => externalGeoBundle ?? loadOfflineGeoBundle(),
    [externalGeoBundle],
  );
  const [layers, setLayers] = useState<LayerVisibility>({
    hillshade: true,
    landcover: true,
    losScreen: true,
    corridor: true,
    objectives: true,
    nodes: true,
    track: true,
    acousticRange: false,
  });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [webglReady] = useState<boolean>(() => isWebGLAvailable());
  const [droneProgress, setDroneProgress] = useState<number>(0.72);
  const [zoom, setZoom] = useState<number>(camera?.zoom ?? DEFAULT_ZOOM);
  const [svgView, setSvgView] = useState<"corridor" | "region">("corridor");
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  /** Set once the style has loaded. MapLibre's style-loaded check is false while any GeoJSON
   * source is still being (re)processed, and `once("load")` never fires again — so updates queued
   * that way after the first load were silently dropped (layers stuck hidden between steps). */
  const styleReadyRef = useRef<boolean>(false);
  const whenReady = (map: maplibregl.Map, fn: () => void) => {
    if (styleReadyRef.current) fn();
    else map.once("load", fn);
  };
  const markersRef = useRef<Array<{ marker: maplibregl.Marker; node: NodeStatus }>>([]);
  const placeMarkersRef = useRef<Array<{ marker: maplibregl.Marker; minZoom: number }>>([]);
  const droneMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  // Sync layer visibility when narrative steps specify explicit layers
  useEffect(() => {
    if (!activeLayers || activeLayers.length === 0) return;
    const set = new Set(activeLayers);
    setLayers((prev) => ({
      hillshade: set.has("hillshade"),
      landcover: set.has("landcover"),
      losScreen: set.has("los_screen"),
      corridor: set.has("corridor") || set.has("nodes"),
      objectives: set.has("objectives"),
      nodes: set.has("nodes") || set.has("security_events") || set.has("corridor"),
      track: set.has("track"),
      acousticRange: prev.acousticRange,
    }));
  }, [activeLayers]);

  const nodesGeoJson = useMemo(
    () => buildNodesGeoJson(nodes, highlightedIds),
    [nodes, highlightedIds],
  );
  const rangeGeoJson = useMemo(() => buildRangeGeoJson(nodes, ACOUSTIC_RANGE_KM), [nodes]);
  const trackGeoJson = useMemo(() => buildTrackGeoJson(track), [track]);
  const selectedNode = useMemo(
    () => nodes.find((n) => n.node_id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );
  const anchorCount = useMemo(() => nodes.filter(isAnchor).length, [nodes]);
  const places = useMemo(() => basemapLayer(geo.basemap, "place"), [geo.basemap]);

  // Initialize 100% offline MapLibre GL JS instance when WebGL is available
  useEffect(() => {
    if (!webglReady || !mapContainerRef.current) return;

    const sources: maplibregl.StyleSpecification["sources"] = {
      corridor: {
        type: "geojson",
        data: geo.corridor as unknown as GeoJSON.FeatureCollection,
      },
      objectives: {
        type: "geojson",
        data: geo.objectives as unknown as GeoJSON.FeatureCollection,
      },
      nodes: { type: "geojson", data: nodesGeoJson },
      acoustic_range: { type: "geojson", data: rangeGeoJson },
      track: { type: "geojson", data: trackGeoJson },
    };

    // Black Sea / outside-land background; the regional land polygons sit on top of it.
    const styleLayers: maplibregl.LayerSpecification[] = [
      {
        id: "offline-bg",
        type: "background",
        paint: { "background-color": "#0a1a2c" },
      },
    ];

    if (geo.basemap) {
      sources.basemap = {
        type: "geojson",
        data: geo.basemap as unknown as GeoJSON.FeatureCollection,
      };
      const byLayer = (name: string): maplibregl.FilterSpecification => [
        "==",
        ["get", "layer"],
        name,
      ];
      styleLayers.push(
        {
          id: "basemap-land",
          type: "fill",
          source: "basemap",
          filter: byLayer("land"),
          paint: {
            "fill-color": ["case", ["boolean", ["get", "is_romania"], false], "#16243a", "#111a29"],
          },
        },
        {
          id: "basemap-border",
          type: "line",
          source: "basemap",
          filter: byLayer("land"),
          paint: {
            "line-color": ["case", ["boolean", ["get", "is_romania"], false], "#4b6487", "#2c3c55"],
            "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.6, 10, 1.4],
          },
        },
        {
          id: "basemap-lake",
          type: "fill",
          source: "basemap",
          filter: byLayer("lake"),
          paint: { "fill-color": "#0f3052", "fill-outline-color": "#1d4f80" },
        },
        {
          id: "basemap-river",
          type: "line",
          source: "basemap",
          filter: byLayer("river"),
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": "#2f7fc4",
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 11, 0.45],
            "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 8, 1.8, 11, 3],
          },
        },
        {
          id: "basemap-graticule",
          type: "line",
          source: "basemap",
          filter: byLayer("graticule"),
          paint: {
            "line-color": "rgba(148, 163, 184, 0.14)",
            "line-width": 0.6,
            "line-dasharray": [2, 4],
          },
        },
      );
    }

    if (geo.hillshade) {
      sources.hillshade = {
        type: "image",
        url: geo.hillshade.url,
        coordinates: geo.hillshade.coordinates,
      };
      styleLayers.push({
        id: "hillshade-layer",
        type: "raster",
        source: "hillshade",
        paint: { "raster-opacity": 0.62, "raster-fade-duration": 0 },
      });
    }

    if (geo.landcover) {
      sources.landcover = {
        type: "geojson",
        data: geo.landcover as unknown as GeoJSON.FeatureCollection,
      };
      const colorByClass: maplibregl.ExpressionSpecification = [
        "match",
        ["get", "mask_class"],
        "WATER",
        LANDCOVER_STYLE.WATER.color,
        "WETLAND_REEDS",
        LANDCOVER_STYLE.WETLAND_REEDS.color,
        "URBAN",
        LANDCOVER_STYLE.URBAN.color,
        "ROAD_PORT",
        LANDCOVER_STYLE.ROAD_PORT.color,
        "#64748b",
      ];
      styleLayers.push(
        {
          id: "landcover-layer",
          type: "fill",
          source: "landcover",
          paint: {
            "fill-color": colorByClass,
            "fill-opacity": ["match", ["get", "mask_class"], "WATER", 0.42, 0.3],
          },
        },
        {
          id: "landcover-outline",
          type: "line",
          source: "landcover",
          paint: { "line-color": colorByClass, "line-opacity": 0.55, "line-width": 0.6 },
        },
      );
    }

    if (geo.basemap) {
      styleLayers.push({
        id: "eo-aoi-outline",
        type: "line",
        source: "basemap",
        filter: ["==", ["get", "layer"], "eo_aoi"],
        paint: {
          "line-color": "#38bdf8",
          "line-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 10, 0.35],
          "line-width": 1.3,
          "line-dasharray": [4, 3],
        },
      });
    }

    if (geo.losScreen) {
      sources.los_screen = {
        type: "geojson",
        data: geo.losScreen as unknown as GeoJSON.FeatureCollection,
      };
      styleLayers.push({
        id: "los-screen-layer",
        type: "fill",
        source: "los_screen",
        paint: {
          "fill-color": "#22c55e",
          "fill-opacity": 0.14,
          "fill-outline-color": "#4ade80",
        },
      });
    }

    styleLayers.push(
      {
        id: "corridor-line",
        type: "line",
        source: "corridor",
        paint: {
          "line-color": "#38bdf8",
          "line-width": 2.5,
          "line-dasharray": [4, 3],
          "line-opacity": 0.75,
        },
      },
      {
        id: "acoustic-range-fill",
        type: "fill",
        source: "acoustic_range",
        layout: { visibility: "none" },
        paint: {
          "fill-color": [
            "case",
            ["boolean", ["get", "is_live_kit"], false],
            "rgba(74, 222, 128, 0.10)",
            "rgba(56, 189, 248, 0.07)",
          ],
        },
      },
      {
        id: "acoustic-range-line",
        type: "line",
        source: "acoustic_range",
        layout: { visibility: "none" },
        paint: {
          "line-color": "rgba(125, 211, 252, 0.55)",
          "line-width": 1,
          "line-dasharray": [2, 2],
        },
      },
      {
        id: "track-line",
        type: "line",
        source: "track",
        filter: ["==", ["geometry-type"], "LineString"],
        paint: {
          "line-color": "#f97316",
          "line-width": 3.5,
          "line-dasharray": [3, 2],
        },
      },
      {
        id: "track-points",
        type: "circle",
        source: "track",
        filter: ["==", ["geometry-type"], "Point"],
        paint: {
          "circle-radius": ["case", ["boolean", ["get", "is_latest"], false], 6, 3.5],
          "circle-color": "#fb923c",
          "circle-stroke-color": "#0b111b",
          "circle-stroke-width": 1.5,
        },
      },
      {
        id: "objectives-points",
        type: "circle",
        source: "objectives",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 7, 2.5, 11, 5.5],
          "circle-color": [
            "match",
            ["get", "kind"],
            "HOSPITAL",
            OBJECTIVE_STYLE.HOSPITAL.color,
            "SCHOOL",
            OBJECTIVE_STYLE.SCHOOL.color,
            "PORT",
            OBJECTIVE_STYLE.PORT.color,
            "TOWN_HALL",
            OBJECTIVE_STYLE.TOWN_HALL.color,
            "SIREN_MAST",
            OBJECTIVE_STYLE.SIREN_MAST.color,
            "#cbd5e1",
          ],
          "circle-stroke-color": "#0b111b",
          "circle-stroke-width": 1.5,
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
        paint: {
          "circle-radius": 13,
          "circle-color": [
            "case",
            ["boolean", ["get", "tamper"], false],
            "rgba(239, 68, 68, 0.35)",
            ["boolean", ["get", "is_live_kit"], false],
            "rgba(74, 222, 128, 0.25)",
            "rgba(250, 204, 21, 0.25)",
          ],
        },
      },
      {
        id: "nodes-anchor-ring",
        type: "circle",
        source: "nodes",
        filter: ["boolean", ["get", "is_anchor"], false],
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 6, 11, 10],
          "circle-color": "rgba(0, 0, 0, 0)",
          "circle-stroke-color": "#fbbf24",
          "circle-stroke-width": 1.6,
        },
      },
      {
        id: "nodes-points",
        type: "circle",
        source: "nodes",
        paint: {
          "circle-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            6,
            ["case", ["boolean", ["get", "is_live_kit"], false], 5, 3.2],
            11,
            ["case", ["boolean", ["get", "is_live_kit"], false], 7.5, 5.5],
          ],
          "circle-color": [
            "case",
            ["boolean", ["get", "tamper"], false],
            "#ef4444",
            ["==", ["get", "link"], "MUTE"],
            "#94a3b8",
            ["boolean", ["get", "is_live_kit"], false],
            "#4ade80",
            ["boolean", ["get", "highlighted"], false],
            "#facc15",
            "#38bdf8",
          ],
          "circle-stroke-color": "#0b111b",
          "circle-stroke-width": 1.8,
        },
      },
    );

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: {
        version: 8,
        sources,
        layers: styleLayers,
      },
      center: camera?.center ?? DEFAULT_CENTER,
      zoom: camera?.zoom ?? DEFAULT_ZOOM,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      maxBounds: REGION_BOUNDS,
      renderWorldCopies: false,
      attributionControl: false,
      cooperativeGestures: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric", maxWidth: 110 }), "bottom-left");

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: "ow-popup",
      maxWidth: "280px",
    });

    const showPopup = (lngLat: maplibregl.LngLatLike, el: HTMLElement) => {
      popup.setLngLat(lngLat).setDOMContent(el).addTo(map);
    };

    map.on("mousemove", "objectives-points", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const p = f.properties ?? {};
      const kind = String(p.kind ?? "OTHER");
      showPopup(
        e.lngLat,
        tooltipElement(String(p.name ?? "Obiectiv civil"), [
          `${OBJECTIVE_STYLE[kind]?.label ?? kind} · OSM © contributors (ODbL)`,
          `Proveniență: ${String(p.provenance ?? "OBSERVED")}`,
        ]),
      );
    });
    map.on("mousemove", "nodes-points", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const p = (f.properties ?? {}) as Record<string, unknown>;
      showPopup(
        e.lngLat,
        tooltipElement(`${String(p.node_id)} · ${String(p.label)}`, nodeTooltipRows(p)),
      );
    });
    for (const layerId of ["objectives-points", "nodes-points"]) {
      map.on("mouseleave", layerId, () => {
        map.getCanvas().style.cursor = "";
        popup.remove();
      });
    }

    map.on("click", "nodes-points", (e) => {
      const feature = e.features?.[0];
      const clickedId = feature?.properties?.node_id as string | undefined;
      if (clickedId) {
        setSelectedNodeId(clickedId);
      }
    });
    map.on("zoomend", () => setZoom(map.getZoom()));

    // Reference town labels + EO AOI label as HTML markers (zero remote glyph dependency).
    placeMarkersRef.current = [];
    for (const f of basemapLayer(geo.basemap, "place")) {
      const [lon, lat] = f.geometry.coordinates as [number, number];
      const el = document.createElement("span");
      const isCity = f.properties.place_kind === "city";
      el.className = `map-place-label ${isCity ? "map-place-city" : ""}`;
      el.textContent = String(f.properties.name_ro ?? "");
      el.title = `${String(f.properties.name_ro)} — reper geografic (${String(f.properties.source)})`;
      const marker = new maplibregl.Marker({ element: el, anchor: "left", offset: [4, 0] })
        .setLngLat([lon, lat])
        .addTo(map);
      placeMarkersRef.current.push({ marker, minZoom: isCity ? 5.5 : 7.5 });
    }
    const aoi = basemapLayer(geo.basemap, "eo_aoi")[0];
    if (aoi) {
      const ring = (aoi.geometry.coordinates as [number, number][][])[0];
      const el = document.createElement("span");
      el.className = "map-aoi-label";
      el.textContent = String(aoi.properties.label_ro ?? "AOI EO 30 m · Copernicus DEM");
      const marker = new maplibregl.Marker({ element: el, anchor: "bottom-left" })
        .setLngLat([ring[0][0], ring[2][1]])
        .addTo(map);
      placeMarkersRef.current.push({ marker, minZoom: -1 });
    }

    styleReadyRef.current = false;
    map.once("load", () => {
      styleReadyRef.current = true;
    });
    mapRef.current = map;

    return () => {
      styleReadyRef.current = false;
      markersRef.current.forEach((m) => m.marker.remove());
      markersRef.current = [];
      placeMarkersRef.current.forEach((m) => m.marker.remove());
      placeMarkersRef.current = [];
      popup.remove();
      map.remove();
      mapRef.current = null;
    };
    // Only recreate MapLibre instance when geo bundle or webgl capability changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, webglReady]);

  // Update dynamic GeoJSON sources and HTML node label markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyUpdates = () => {
      (map.getSource("nodes") as maplibregl.GeoJSONSource | undefined)?.setData(nodesGeoJson);
      (map.getSource("acoustic_range") as maplibregl.GeoJSONSource | undefined)?.setData(
        rangeGeoJson,
      );
      (map.getSource("track") as maplibregl.GeoJSONSource | undefined)?.setData(trackGeoJson);

      markersRef.current.forEach((m) => m.marker.remove());
      markersRef.current = [];

      if (layers.nodes) {
        nodes.forEach((node) => {
          const el = document.createElement("button");
          el.type = "button";
          el.className = `map-node-label ${isAnchor(node) ? "map-node-label-anchor" : ""}`;
          el.textContent = node.is_live_kit ? `${node.node_id} ●` : node.node_id;
          el.title = `${node.label} (${node.position_provenance})`;
          el.onclick = () => {
            setSelectedNodeId(node.node_id);
            onSelectNodeRef.current?.(node);
          };
          const marker = new maplibregl.Marker({ element: el, offset: [0, -14] })
            .setLngLat([node.lon, node.lat])
            .addTo(map);
          markersRef.current.push({ marker, node });
        });
      }
    };

    whenReady(map, applyUpdates);
  }, [nodes, nodesGeoJson, rangeGeoJson, trackGeoJson, layers.nodes]);

  // Declutter HTML labels by zoom (30 nodes + towns would overlap at regional zoom)
  useEffect(() => {
    for (const { marker, node } of markersRef.current) {
      const keep =
        zoom >= 9.2 || node.is_live_kit || highlightedIds.includes(node.node_id) || node.tamper;
      marker.getElement().style.display = keep ? "" : "none";
    }
    for (const { marker, minZoom } of placeMarkersRef.current) {
      const visible = minZoom < 0 ? zoom <= 10.5 : zoom >= minZoom && zoom <= 12.5;
      marker.getElement().style.display = visible ? "" : "none";
    }
  }, [zoom, highlightedIds, nodes, layers.nodes]);

  // Update MapLibre layer visibility toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const setVis = (layerId: string, visible: boolean) => {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
      }
    };

    const syncVisibility = () => {
      setVis("hillshade-layer", layers.hillshade);
      setVis("landcover-layer", layers.landcover);
      setVis("landcover-outline", layers.landcover);
      setVis("los-screen-layer", layers.losScreen);
      setVis("corridor-line", layers.corridor);
      setVis("objectives-points", layers.objectives);
      setVis("nodes-points", layers.nodes);
      setVis("nodes-halo", layers.nodes);
      setVis("nodes-anchor-ring", layers.nodes);
      setVis("acoustic-range-fill", layers.acousticRange);
      setVis("acoustic-range-line", layers.acousticRange);
      setVis("track-line", layers.track);
      setVis("track-points", layers.track);
    };

    whenReady(map, syncVisibility);
  }, [layers]);

  // Cinematic camera transitions: flyTo for big jumps, easeTo for small moves
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !camera) return;
    const dz = Math.abs(map.getZoom() - camera.zoom);
    const c = map.getCenter();
    const far = Math.hypot(c.lng - camera.center[0], c.lat - camera.center[1]) > 0.35;
    if (dz > 1.5 || far) {
      map.flyTo({ center: camera.center, zoom: camera.zoom, speed: 0.9, curve: 1.42 });
    } else {
      map.easeTo({ center: camera.center, zoom: camera.zoom, duration: 950 });
    }
  }, [camera]);

  const fitRegion = () => {
    setSvgView("region");
    const map = mapRef.current;
    if (!map || nodes.length === 0) return;
    const lons = nodes.map((n) => n.lon);
    const lats = nodes.map((n) => n.lat);
    map.fitBounds(
      [
        [Math.min(...lons) - 0.1, Math.min(...lats) - 0.08],
        [Math.max(...lons) + 0.1, Math.max(...lats) + 0.08],
      ],
      { padding: 36, duration: 1100 },
    );
  };

  const focusCorridor = () => {
    setSvgView("corridor");
    mapRef.current?.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, speed: 1.1 });
  };

  // Smooth ~50 m/s drone marker animation during replay_drone_pass step
  const droneAnimated =
    animation === "replay_drone_pass" && Boolean(track && track.points.length >= 2);
  useEffect(() => {
    if (
      !droneAnimated ||
      typeof window === "undefined" ||
      typeof requestAnimationFrame === "undefined" ||
      (typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom"))
    ) {
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const cycleMs = 9000;
    const tick = (now: number) => {
      setDroneProgress(((now - start) % cycleMs) / cycleMs);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [droneAnimated]);

  const animatedDroneCoord = useMemo<[number, number] | null>(() => {
    if (!track || track.points.length < 2 || !layers.track) return null;
    const pts = track.points;
    const scaled = droneProgress * (pts.length - 1);
    const idx = Math.min(pts.length - 2, Math.floor(scaled));
    const t = scaled - idx;
    const a = pts[idx];
    const b = pts[idx + 1];
    return [a.lon + (b.lon - a.lon) * t, a.lat + (b.lat - a.lat) * t];
  }, [track, layers.track, droneProgress]);

  // Sync animated drone HTML marker on MapLibre canvas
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
      dot.textContent = `✈ ~${speed} m/s · simulat`;
      el.append(ring, dot);
      droneMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat(animatedDroneCoord)
        .addTo(map);
    } else {
      droneMarkerRef.current.setLngLat(animatedDroneCoord);
    }
  }, [animatedDroneCoord, droneAnimated, track?.speed_mps]);

  useEffect(() => {
    return () => {
      droneMarkerRef.current?.remove();
      droneMarkerRef.current = null;
    };
  }, []);

  const toggleLayer = (key: keyof LayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hillshadePending = !geo.hillshade;
  const landcoverPending = !geo.landcover;
  const losPending = !geo.losScreen;
  const missingEoCount =
    Number(hillshadePending) + Number(landcoverPending) + Number(losPending);

  // Projection for the offline SVG fallback (jsdom / non-WebGL browsers): equirectangular with a
  // cos(lat) aspect correction, fitted to the corridor or to the whole illustrative network.
  const svgBBox = useMemo<[number, number, number, number]>(() => {
    if (svgView === "corridor" || nodes.length === 0) return CORRIDOR_SVG_BBOX;
    const lons = nodes.map((n) => n.lon);
    const lats = nodes.map((n) => n.lat);
    return [
      Math.min(...lons) - 0.12,
      Math.min(...lats) - 0.08,
      Math.max(...lons) + 0.12,
      Math.max(...lats) + 0.08,
    ];
  }, [svgView, nodes]);

  const project = useMemo(() => {
    const [w, s, e, n] = svgBBox;
    const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
    const spanX = (e - w) * k;
    const spanY = n - s;
    const scale = Math.min(560 / spanX, 254 / spanY);
    const offX = 20 + (560 - spanX * scale) / 2;
    const offY = 18 + (254 - spanY * scale) / 2;
    return (lon: number, lat: number): [number, number] => [
      offX + (lon - w) * k * scale,
      offY + (n - lat) * scale,
    ];
  }, [svgBBox]);

  const toPath = (coords: [number, number][], close: boolean) =>
    coords
      .map(([lon, lat], i) => {
        const [x, y] = project(lon, lat);
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ") + (close ? " Z" : "");

  const svgBasemap = useMemo(() => {
    if (!geo.basemap) return { land: [], rivers: [], lakes: [] };
    const polys = (f: GeoFeature): [number, number][][] => {
      const g = f.geometry;
      const all =
        g.type === "MultiPolygon"
          ? (g.coordinates as [number, number][][][]).flat()
          : (g.coordinates as [number, number][][]);
      return all;
    };
    const near = new Set(["ROU", "UKR", "MDA", "BGR"]);
    return {
      land: basemapLayer(geo.basemap, "land")
        .filter((f) => near.has(String(f.properties.iso_a3)))
        .map((f) => ({
          key: String(f.properties.iso_a3),
          ro: Boolean(f.properties.is_romania),
          d: polys(f)
            .map((r) => toPath(r, true))
            .join(" "),
        })),
      lakes: basemapLayer(geo.basemap, "lake").map((f, i) => ({
        key: `lake-${i}`,
        d: polys(f)
          .map((r) => toPath(r, true))
          .join(" "),
      })),
      rivers: basemapLayer(geo.basemap, "river").map((f, i) => ({
        key: `river-${i}`,
        d: (f.geometry.coordinates as [number, number][][]).map((l) => toPath(l, false)).join(" "),
      })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.basemap, project]);

  const corridorPaths = useMemo(() => {
    const fc: GeoFeatureCollection = geo.corridor;
    return fc.features
      .filter((f) => f.geometry.type === "LineString")
      .map((f, idx) => ({
        key: String(f.properties.id ?? idx),
        d: toPath(f.geometry.coordinates as [number, number][], false),
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo.corridor, project]);

  const trackPath = track
    ? toPath(
        track.points.map((pt) => [pt.lon, pt.lat] as [number, number]),
        false,
      )
    : "";

  const legend = (
    <details className="map-legend">
      <summary>Legendă hartă</summary>
      <div className="map-legend-grid">
        <div>
          <strong>Copertă terestră CLC 2018 (100 m, MMU 25 ha)</strong>
          {Object.entries(LANDCOVER_STYLE).map(([cls, st]) => (
            <span key={cls} className="legend-row">
              <i className="legend-swatch" style={{ background: st.color }} /> {st.label}
            </span>
          ))}
          <span className="legend-row legend-muted">
            <i className="legend-swatch legend-swatch-nodata" /> Fără acoperire EEA la nord de
            Dunăre (nodata, nefabricat)
          </span>
        </div>
        <div>
          <strong>Rețea ilustrativă ({nodes.length} noduri · HYPOTHETICAL)</strong>
          <span className="legend-row">
            <i className="legend-dot" style={{ background: "#4ade80" }} /> Nod live (kit / microfon)
          </span>
          <span className="legend-row">
            <i className="legend-dot legend-dot-anchor" /> Gateway ancoră OSNMA ({anchorCount})
          </span>
          <span className="legend-row">
            <i className="legend-dot" style={{ background: "#38bdf8" }} /> Nod acustic ilustrativ
          </span>
          <span className="legend-row">
            <i className="legend-dot" style={{ background: "#ef4444" }} /> Sabotaj / tamper
          </span>
          <span className="legend-row">
            <i className="legend-ring" /> Rază acustică estimată ~{ACOUSTIC_RANGE_KM} km (MODELED)
          </span>
        </div>
        <div>
          <strong>Obiective civile OSM ({geo.objectives.features.length})</strong>
          {Object.entries(OBJECTIVE_STYLE).map(([kind, st]) => (
            <span key={kind} className="legend-row">
              <i className="legend-dot" style={{ background: st.color }} /> {st.label}
            </span>
          ))}
          <span className="legend-row">
            <i className="legend-swatch legend-swatch-aoi" /> AOI EO 30 m · Copernicus DEM
          </span>
        </div>
      </div>
    </details>
  );

  return (
    <section className="card map-card" aria-label="Hartă offline coridor Isaccea Tulcea">
      <div className="card-header">
        <div>
          <h3 style={{ margin: 0 }}>{title}</h3>
          <p className="honesty-note" style={{ margin: "0.2rem 0 0" }}>
            Copernicus DEM GLO-30 (30 m nativ) · CORINE Land Cover 2018 (100 m, MMU 25 ha) ·{" "}
            <strong>proxy de linie de vedere</strong> · context regional Natural Earth 1:10M
          </p>
        </div>
        <HonestyBadge provenance="HYPOTHETICAL" label={HONESTY_LABELS.node_positions} />
      </div>

      <div className="layer-toolbar" role="group" aria-label="Straturi hartă EO și rețea">
        <button
          type="button"
          className={`layer-chip ${layers.corridor ? "layer-chip-active" : ""}`}
          onClick={() => toggleLayer("corridor")}
        >
          Coridor
        </button>
        <button
          type="button"
          className={`layer-chip ${layers.objectives ? "layer-chip-active" : ""}`}
          onClick={() => toggleLayer("objectives")}
        >
          Obiective OSM ({geo.objectives.features.length})
        </button>
        <button
          type="button"
          className={`layer-chip ${layers.nodes ? "layer-chip-active" : ""}`}
          onClick={() => toggleLayer("nodes")}
        >
          Noduri ({nodes.length})
        </button>
        <button
          type="button"
          className={`layer-chip ${layers.acousticRange ? "layer-chip-active" : ""}`}
          onClick={() => toggleLayer("acousticRange")}
          title="Rază de detecție estimată (MODELED): sursă presupusă 110 dB @ 1 m, noapte calmă"
        >
          Rază ~{ACOUSTIC_RANGE_KM} km
        </button>
        <button
          type="button"
          className={`layer-chip ${layers.track ? "layer-chip-active" : ""}`}
          onClick={() => toggleLayer("track")}
        >
          Traiectorie
        </button>
        <button
          type="button"
          className={`layer-chip ${
            hillshadePending
              ? "layer-chip-missing"
              : layers.hillshade
                ? "layer-chip-active"
                : ""
          }`}
          onClick={() => toggleLayer("hillshade")}
          title="Copernicus DEM GLO-30 (30 m nativ)"
        >
          DEM Hillshade 30 m {hillshadePending ? "(lipsă / în așteptare P4)" : ""}
        </button>
        <button
          type="button"
          className={`layer-chip ${
            landcoverPending
              ? "layer-chip-missing"
              : layers.landcover
                ? "layer-chip-active"
                : ""
          }`}
          onClick={() => toggleLayer("landcover")}
          title="CORINE Land Cover 2018 (100 m, MMU 25 ha)"
        >
          CLC 2018 100 m {landcoverPending ? "(lipsă / în așteptare P4)" : ""}
        </button>
        <button
          type="button"
          className={`layer-chip ${
            losPending ? "layer-chip-missing" : layers.losScreen ? "layer-chip-active" : ""
          }`}
          onClick={() => toggleLayer("losScreen")}
          title="Screening optic pe DEM — proxy de linie de vedere"
        >
          Proxy linie de vedere {losPending ? "(lipsă / în așteptare P4)" : ""}
        </button>
        <span className="toolbar-spacer" />
        <button
          type="button"
          className={`layer-chip ${svgView === "region" ? "layer-chip-active" : ""}`}
          onClick={fitRegion}
          title="Vedere regională: toată rețeaua ilustrativă Galați – Sulina – Babadag"
        >
          ⤢ Regiune
        </button>
        <button
          type="button"
          className={`layer-chip ${svgView === "corridor" ? "layer-chip-active" : ""}`}
          onClick={focusCorridor}
          title="Revenire la coridorul Isaccea → Tulcea"
        >
          ⌖ Coridor
        </button>
      </div>

      {missingEoCount > 0 ? (
        <div className="eo-nodata-banner" role="note">
          Acoperire EO nefabricată ({missingEoCount} straturi în așteptare P4 · afișate gri/nodata):
          se folosește stratul local <code>geo_stub.geojson</code> fără interpolare artificială.
        </div>
      ) : null}

      <div className={`map-viewport ${tall ? "map-viewport-tall" : ""}`}>
        {webglReady ? (
          <div
            ref={mapContainerRef}
            className={`maplibre-container ${tall ? "maplibre-container-tall" : ""}`}
            data-testid="maplibre-canvas"
          />
        ) : (
          <svg
            viewBox="0 0 600 290"
            className={`map-svg-fallback ${tall ? "map-svg-fallback-tall" : ""}`}
            role="img"
            aria-label="Harta offline ilustrativă a nodurilor OrbWeaver în coridorul Dunării"
          >
            <rect x="0" y="0" width="600" height="290" fill="#0a1a2c" />
            {svgBasemap.land.map((l) => (
              <path
                key={l.key}
                d={l.d}
                fill={l.ro ? "#16243a" : "#111a29"}
                stroke={l.ro ? "#4b6487" : "#2c3c55"}
                strokeWidth="0.8"
                fillRule="evenodd"
              />
            ))}
            {svgBasemap.lakes.map((l) => (
              <path key={l.key} d={l.d} fill="#0f3052" stroke="#1d4f80" strokeWidth="0.5" />
            ))}
            {svgBasemap.rivers.map((r) => (
              <path key={r.key} d={r.d} fill="none" stroke="#2f7fc4" strokeWidth="1.4" />
            ))}
            {missingEoCount > 0 ? (
              <g opacity="0.28">
                <rect
                  x="12"
                  y="12"
                  width="576"
                  height="266"
                  fill="none"
                  stroke="#475569"
                  strokeDasharray="6 6"
                />
                <text x="22" y="28" fill="#94a3b8" fontSize="9.5">
                  Straturi raster/EO lipsă (gri/nodata — fără interpolare)
                </text>
              </g>
            ) : null}

            {layers.corridor
              ? corridorPaths.map((cp) => (
                  <path
                    key={cp.key}
                    d={cp.d}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2"
                    strokeDasharray="5 4"
                    opacity="0.7"
                  />
                ))
              : null}

            {layers.track && trackPath ? (
              <path
                d={trackPath}
                fill="none"
                stroke="#f97316"
                strokeWidth="3"
                strokeDasharray="6 4"
              />
            ) : null}

            {droneAnimated && animatedDroneCoord
              ? (() => {
                  const [dx, dy] = project(animatedDroneCoord[0], animatedDroneCoord[1]);
                  return (
                    <g data-testid="animated-drone-marker">
                      <circle cx={dx} cy={dy} r={11} fill="rgba(249,115,22,0.28)" />
                      <circle cx={dx} cy={dy} r={5} fill="#f97316" stroke="#fff" strokeWidth="1.5" />
                    </g>
                  );
                })()
              : null}

            {layers.objectives
              ? geo.objectives.features
                  .filter((f) => f.geometry.type === "Point")
                  .map((f, idx) => {
                    const [lon, lat] = f.geometry.coordinates as [number, number];
                    const [x, y] = project(lon, lat);
                    const kind = String(f.properties.kind ?? "OTHER");
                    const name = String(f.properties.name ?? "Obiectiv");
                    return (
                      <g key={String(f.properties.osm_id ?? idx)}>
                        <rect
                          x={x - 3.5}
                          y={y - 3.5}
                          width="7"
                          height="7"
                          rx="1.5"
                          fill={objectiveColor(kind)}
                          stroke="#0b111b"
                          strokeWidth="1"
                        >
                          <title>{`${name} (${OBJECTIVE_STYLE[kind]?.label ?? kind} · ${String(f.properties.provenance ?? "OBSERVED")})`}</title>
                        </rect>
                      </g>
                    );
                  })
              : null}

            {layers.nodes
              ? nodes.map((node) => {
                  const [x, y] = project(node.lon, node.lat);
                  const isHighlighted = highlightedIds.includes(node.node_id);
                  const fill = nodeColor(node, isHighlighted);
                  const showLabel =
                    svgView === "corridor" || isAnchor(node) || node.is_live_kit || isHighlighted;
                  return (
                    <g
                      key={node.node_id}
                      style={{ cursor: "pointer" }}
                      onClick={() => {
                        setSelectedNodeId(node.node_id);
                        onSelectNode?.(node);
                      }}
                    >
                      <title>{`${node.node_id} · ${node.label} (${node.position_provenance})`}</title>
                      {layers.acousticRange ? (
                        <circle
                          cx={x}
                          cy={y}
                          r={Math.max(
                            3,
                            Math.abs(
                              project(node.lon, node.lat + ACOUSTIC_RANGE_KM / 111.32)[1] - y,
                            ),
                          )}
                          fill="rgba(56,189,248,0.07)"
                          stroke="rgba(125,211,252,0.5)"
                          strokeDasharray="2 2"
                        />
                      ) : null}
                      {isHighlighted || node.tamper || node.is_live_kit ? (
                        <circle
                          cx={x}
                          cy={y}
                          r={12}
                          fill={node.tamper ? "rgba(239,68,68,0.28)" : "rgba(250,204,21,0.18)"}
                        />
                      ) : null}
                      {isAnchor(node) ? (
                        <circle cx={x} cy={y} r={8.5} fill="none" stroke="#fbbf24" strokeWidth="1.4" />
                      ) : null}
                      <circle
                        cx={x}
                        cy={y}
                        r={node.is_live_kit ? 7 : 5}
                        fill={fill}
                        stroke="#0b111b"
                        strokeWidth="1.5"
                      />
                      {showLabel ? (
                        <text x={x + 8} y={y + 3.5} fill="#cbd5e1" fontSize="9.5">
                          {node.node_id}
                        </text>
                      ) : null}
                    </g>
                  );
                })
              : null}

            {svgView === "region"
              ? places.map((f) => {
                  const [lon, lat] = f.geometry.coordinates as [number, number];
                  const [x, y] = project(lon, lat);
                  return (
                    <text
                      key={String(f.properties.name_ro)}
                      x={x + 4}
                      y={y - 4}
                      fill="#94a3b8"
                      fontSize="8.5"
                      fontStyle="italic"
                    >
                      {String(f.properties.name_ro)}
                    </text>
                  );
                })
              : null}
          </svg>
        )}
      </div>

      {selectedNode ? (
        <div className="node-inspector" role="region" aria-label="Detalii nod selectat">
          <div className="card-header" style={{ marginBottom: "0.35rem" }}>
            <strong>
              {selectedNode.node_id} · {selectedNode.label}
            </strong>
            <div style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
              <HonestyBadge
                provenance={selectedNode.provenance}
                label={selectedNode.ui_label ?? HONESTY_LABELS.node_positions}
              />
              <button
                type="button"
                className="btn btn-sm"
                aria-label="Închide detaliile nodului"
                onClick={() => setSelectedNodeId(null)}
              >
                ×
              </button>
            </div>
          </div>
          <div className="meta-row">
            <span>Link: {selectedNode.link}</span>
            <span>Podea zgomot: {selectedNode.noise_floor_db.toFixed(1)} dB</span>
            <span>GNSS: {selectedNode.gnss}</span>
            <span>
              OSNMA: {selectedNode.osnma}
              {isAnchor(selectedNode) ? " (gateway ancoră)" : ""}
            </span>
            <span>Tamper: {selectedNode.tamper ? "ACTIV" : "OK"}</span>
            <span>
              Poziție ({selectedNode.position_provenance}): {selectedNode.lat.toFixed(4)}°N,{" "}
              {selectedNode.lon.toFixed(4)}°E
            </span>
          </div>
        </div>
      ) : null}

      {legend}

      <div className="map-footer">
        <span className="honesty-note" style={{ margin: 0 }}>
          {HONESTY_LABELS.map}
        </span>
        <span className="honesty-note" style={{ margin: 0 }}>
          © Copernicus DEM (ESA/UE) · CLC 2018 © EEA · OSM © contributors (ODbL) · Natural Earth ·
          Manifest EO: {geo.manifest.updated_ts} · Ultimul eveniment live: {lastEventTs ?? "—"}
        </span>
      </div>
    </section>
  );
}
