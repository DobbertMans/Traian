import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import type { MapCamera, NodeStatus, Track } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import type { GeoFeatureCollection, OfflineGeoBundle } from "../data/geoLoader";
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
}

const DEFAULT_CENTER: [number, number] = [28.625, 45.22];
const DEFAULT_ZOOM = 10.4;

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
  switch (kind) {
    case "HOSPITAL":
      return "#f43f5e";
    case "SCHOOL":
      return "#a78bfa";
    case "PORT":
      return "#2dd4bf";
    case "TOWN_HALL":
      return "#fb923c";
    case "SIREN_MAST":
      return "#fbbf24";
    default:
      return "#cbd5e1";
  }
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
  });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [webglReady] = useState<boolean>(() => isWebGLAvailable());
  const [droneProgress, setDroneProgress] = useState<number>(0.72);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const droneMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onSelectNodeRef = useRef(onSelectNode);
  onSelectNodeRef.current = onSelectNode;

  // Sync layer visibility when narrative steps specify explicit layers
  useEffect(() => {
    if (!activeLayers || activeLayers.length === 0) return;
    const set = new Set(activeLayers);
    setLayers({
      hillshade: set.has("hillshade"),
      landcover: set.has("landcover"),
      losScreen: set.has("los_screen"),
      corridor: set.has("corridor") || set.has("nodes"),
      objectives: set.has("objectives"),
      nodes: set.has("nodes") || set.has("security_events") || set.has("corridor"),
      track: set.has("track"),
    });
  }, [activeLayers]);

  const nodesGeoJson = useMemo(
    () => buildNodesGeoJson(nodes, highlightedIds),
    [nodes, highlightedIds],
  );
  const trackGeoJson = useMemo(() => buildTrackGeoJson(track), [track]);
  const selectedNode = useMemo(
    () => nodes.find((n) => n.node_id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );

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
      nodes: {
        type: "geojson",
        data: nodesGeoJson,
      },
      track: {
        type: "geojson",
        data: trackGeoJson,
      },
    };

    const styleLayers: maplibregl.LayerSpecification[] = [
      {
        id: "offline-bg",
        type: "background",
        paint: { "background-color": "#091322" },
      },
    ];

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
        paint: { "raster-opacity": 0.65 },
      });
    }

    if (geo.landcover) {
      sources.landcover = {
        type: "geojson",
        data: geo.landcover as unknown as GeoJSON.FeatureCollection,
      };
      styleLayers.push({
        id: "landcover-layer",
        type: "fill",
        source: "landcover",
        paint: {
          "fill-color": "#1e3a5f",
          "fill-opacity": 0.25,
          "fill-outline-color": "#38bdf8",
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
          "circle-radius": 5.5,
          "circle-color": [
            "match",
            ["get", "kind"],
            "HOSPITAL",
            "#f43f5e",
            "SCHOOL",
            "#a78bfa",
            "PORT",
            "#2dd4bf",
            "TOWN_HALL",
            "#fb923c",
            "SIREN_MAST",
            "#fbbf24",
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
        id: "nodes-points",
        type: "circle",
        source: "nodes",
        paint: {
          "circle-radius": ["case", ["boolean", ["get", "is_live_kit"], false], 7.5, 5.5],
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
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");

    map.on("click", "nodes-points", (e) => {
      const feature = e.features?.[0];
      const clickedId = feature?.properties?.node_id as string | undefined;
      if (clickedId) {
        setSelectedNodeId(clickedId);
      }
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // Only recreate MapLibre instance when geo bundle or webgl capability changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, webglReady]);

  // Update dynamic GeoJSON sources and HTML label markers (zero remote glyph dependency)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const applyUpdates = () => {
      const nodesSrc = map.getSource("nodes") as maplibregl.GeoJSONSource | undefined;
      nodesSrc?.setData(nodesGeoJson);

      const trackSrc = map.getSource("track") as maplibregl.GeoJSONSource | undefined;
      trackSrc?.setData(trackGeoJson);

      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];

      if (layers.nodes) {
        nodes.forEach((node) => {
          const el = document.createElement("button");
          el.type = "button";
          el.className = "map-node-label";
          el.textContent = node.is_live_kit ? `${node.node_id} ●` : node.node_id;
          el.title = `${node.label} (${node.position_provenance})`;
          el.onclick = () => {
            setSelectedNodeId(node.node_id);
            onSelectNodeRef.current?.(node);
          };
          const marker = new maplibregl.Marker({ element: el, offset: [0, -14] })
            .setLngLat([node.lon, node.lat])
            .addTo(map);
          markersRef.current.push(marker);
        });
      }
    };

    if (map.isStyleLoaded()) {
      applyUpdates();
    } else {
      map.once("load", applyUpdates);
    }
  }, [nodes, nodesGeoJson, trackGeoJson, layers.nodes]);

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
      setVis("los-screen-layer", layers.losScreen);
      setVis("corridor-line", layers.corridor);
      setVis("objectives-points", layers.objectives);
      setVis("nodes-points", layers.nodes);
      setVis("nodes-halo", layers.nodes);
      setVis("track-line", layers.track);
      setVis("track-points", layers.track);
    };

    if (map.isStyleLoaded()) {
      syncVisibility();
    } else {
      map.once("load", syncVisibility);
    }
  }, [layers]);

  // Smooth camera transitions when narrative step / alert changes camera
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !camera) return;
    map.easeTo({
      center: camera.center,
      zoom: camera.zoom,
      duration: 750,
    });
  }, [camera]);

  // Smooth ~50 m/s drone marker animation during replay_drone_pass step
  const droneAnimated = animation === "replay_drone_pass" && Boolean(track && track.points.length >= 2);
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
      const el = document.createElement("div");
      el.className = "drone-live-marker";
      el.title = `Traiectorie simulată (${track?.speed_mps.toFixed(0) ?? 50} m/s · HYPOTHETICAL)`;
      el.innerHTML = `<span class="drone-pulse-ring"></span><span class="drone-dot">✈ ~${track?.speed_mps.toFixed(0) ?? 50} m/s</span>`;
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

  // Projection helpers for the offline SVG fallback (used in jsdom or non-WebGL browsers)
  const minLon = 28.42;
  const maxLon = 28.83;
  const minLat = 45.15;
  const maxLat = 45.29;
  const project = (lon: number, lat: number): [number, number] => {
    const x = ((lon - minLon) / (maxLon - minLon)) * 560 + 20;
    const y = (1 - (lat - minLat) / (maxLat - minLat)) * 250 + 18;
    return [x, y];
  };

  const corridorPaths = useMemo(() => {
    const fc: GeoFeatureCollection = geo.corridor;
    return fc.features
      .filter((f) => f.geometry.type === "LineString")
      .map((f, idx) => {
        const coords = f.geometry.coordinates as [number, number][];
        const d = coords
          .map(([lon, lat], i) => {
            const [x, y] = project(lon, lat);
            return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
          })
          .join(" ");
        return { key: String(f.properties.id ?? idx), d };
      });
  }, [geo.corridor]);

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
      <div className="card-header">
        <div>
          <h3 style={{ margin: 0 }}>Coridor Isaccea → Tulcea (MapLibre Offline)</h3>
          <p className="honesty-note" style={{ margin: "0.2rem 0 0" }}>
            Copernicus DEM GLO-30 (30 m nativ) · CORINE Land Cover 2018 (100 m, MMU 25 ha) ·{" "}
            <strong>proxy de linie de vedere</strong>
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
            aria-label="Harta offline ilustrativă a nodurilor OrbWeaver între Isaccea și Tulcea"
          >
            <rect x="0" y="0" width="600" height="290" fill="#091322" />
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

            {droneAnimated && animatedDroneCoord ? (
              (() => {
                const [dx, dy] = project(animatedDroneCoord[0], animatedDroneCoord[1]);
                return (
                  <g data-testid="animated-drone-marker">
                    <circle cx={dx} cy={dy} r={11} fill="rgba(249,115,22,0.28)" />
                    <circle cx={dx} cy={dy} r={5} fill="#f97316" stroke="#fff" strokeWidth="1.5" />
                  </g>
                );
              })()
            ) : null}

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
                          x={x - 4}
                          y={y - 4}
                          width="8"
                          height="8"
                          rx="1.5"
                          fill={objectiveColor(kind)}
                          stroke="#0b111b"
                          strokeWidth="1"
                        >
                          <title>{`${name} (${kind} · ${String(f.properties.provenance ?? "OBSERVED")})`}</title>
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
                  return (
                    <g
                      key={node.node_id}
                      style={{ cursor: "pointer" }}
                      onClick={() => {
                        setSelectedNodeId(node.node_id);
                        onSelectNode?.(node);
                      }}
                    >
                      {isHighlighted || node.tamper || node.is_live_kit ? (
                        <circle
                          cx={x}
                          cy={y}
                          r={12}
                          fill={node.tamper ? "rgba(239,68,68,0.28)" : "rgba(250,204,21,0.18)"}
                        />
                      ) : null}
                      <circle
                        cx={x}
                        cy={y}
                        r={node.is_live_kit ? 7 : 5}
                        fill={fill}
                        stroke="#0b111b"
                        strokeWidth="1.5"
                      />
                      <text x={x + 8} y={y + 3.5} fill="#cbd5e1" fontSize="9.5">
                        {node.node_id}
                      </text>
                    </g>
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
            <span>OSNMA: {selectedNode.osnma}</span>
            <span>Tamper: {selectedNode.tamper ? "ACTIV" : "OK"}</span>
            <span>
              Poziție ({selectedNode.position_provenance}): {selectedNode.lat.toFixed(4)}°N,{" "}
              {selectedNode.lon.toFixed(4)}°E
            </span>
          </div>
        </div>
      ) : null}

      <div className="map-footer">
        <span className="honesty-note" style={{ margin: 0 }}>
          {HONESTY_LABELS.map}
        </span>
        <span className="honesty-note" style={{ margin: 0 }}>
          Manifest EO: {geo.manifest.updated_ts} · Ultimul eveniment live: {lastEventTs ?? "—"}
        </span>
      </div>
    </section>
  );
}
