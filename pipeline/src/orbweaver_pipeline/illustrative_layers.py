"""Deterministic generator for HYPOTHETICAL scenario GeoJSON layers (owned by P4).

Produces three lightweight, OPSEC-compliant offline map layers grounded directly in
frozen fixtures (`contracts/fixtures/nodes.json`, `contracts/fixtures/track.json`):
  1. `data/processed/geo/corridor.geojson` — illustrative Isaccea -> Tulcea Danube
     corridor centerline + 3 km acoustic screening buffer (`provenance: "HYPOTHETICAL"`).
  2. `data/processed/geo/nodes_illustrative.geojson` — 30 illustrative sensor nodes
     `N01`–`N30` (`position_provenance: "HYPOTHETICAL"`, `N07` marked `is_live_kit: true`).
  3. `data/processed/geo/drone_track_replay.geojson` — synthetic ~50 m/s night pass
     replay track (`provenance: "HYPOTHETICAL"`).

Pure Python standard library only (zero third-party dependencies).
"""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from orbweaver_pipeline.manifest_helper import MAX_SINGLE_GEO_FILE_BYTES
from orbweaver_pipeline.osm_objectives import haversine_m

EARTH_RADIUS_M = 6_371_000.0
UI_LABEL_POSITIONS = "Poziții ilustrative"
UI_LABEL_MOCK = "MOD SIMULARE – fără hardware"

# Illustrative Isaccea -> Tulcea Danube centerline (aligned with N01..N10 in nodes.json)
CORRIDOR_CENTERLINE_COORDS: tuple[tuple[float, float], ...] = (
    (28.4420, 45.2742),
    (28.4680, 45.2725),
    (28.4960, 45.2630),
    (28.5280, 45.2490),
    (28.5620, 45.2385),
    (28.6010, 45.2240),
    (28.6480, 45.2065),
    (28.6980, 45.1975),
    (28.7420, 45.1885),
    (28.7860, 45.1820),
)


def _polyline_length_km(coords: list[tuple[float, float]] | tuple[tuple[float, float], ...]) -> float:
    total_m = 0.0
    for i in range(len(coords) - 1):
        lon1, lat1 = coords[i]
        lon2, lat2 = coords[i + 1]
        total_m += haversine_m(lat1, lon1, lat2, lon2)
    return round(total_m / 1000.0, 2)


def _offset_polyline_buffer(
    coords: tuple[tuple[float, float], ...], half_width_m: float = 3_000.0
) -> list[list[float]]:
    """Build a smooth closed CCW polygon buffering a polyline by `half_width_m`."""
    mid_lat = sum(lat for _, lat in coords) / len(coords)
    m_per_deg_lat = (math.pi / 180.0) * EARTH_RADIUS_M
    m_per_deg_lon = m_per_deg_lat * math.cos(math.radians(mid_lat))

    left_side: list[tuple[float, float]] = []
    right_side: list[tuple[float, float]] = []
    n = len(coords)

    for i, (lon, lat) in enumerate(coords):
        prev_lon, prev_lat = coords[max(0, i - 1)]
        next_lon, next_lat = coords[min(n - 1, i + 1)]
        tx = (next_lon - prev_lon) * m_per_deg_lon
        ty = (next_lat - prev_lat) * m_per_deg_lat
        norm = math.hypot(tx, ty) or 1.0
        # Left unit normal (-ty, tx) in meters
        nx = -ty / norm
        ny = tx / norm
        dlon = (nx * half_width_m) / m_per_deg_lon
        dlat = (ny * half_width_m) / m_per_deg_lat
        left_side.append((lon + dlon, lat + dlat))
        right_side.append((lon - dlon, lat - dlat))

    # Build CCW ring: right side forward -> left side reversed -> close
    ring_pts = [*right_side, *reversed(left_side)]
    ring = [[round(lo, 5), round(la, 5)] for lo, la in ring_pts]
    ring.append(ring[0])
    return ring


def _write_geojson_checked(payload: dict[str, Any], output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    raw = (json.dumps(payload, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if len(raw) > MAX_SINGLE_GEO_FILE_BYTES:
        raise ValueError(f"{output_path.name} exceeds 2 MB budget ({len(raw)} bytes)")
    output_path.write_bytes(raw)


def build_corridor_geojson(output_path: Path) -> dict[str, Any]:
    """Generate `data/processed/geo/corridor.geojson` (`HYPOTHETICAL`)."""
    length_km = _polyline_length_km(CORRIDOR_CENTERLINE_COORDS)
    buffer_ring = _offset_polyline_buffer(CORRIDOR_CENTERLINE_COORDS, half_width_m=3_000.0)
    generated_ts = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    all_lons = [c[0] for c in buffer_ring]
    all_lats = [c[1] for c in buffer_ring]
    bbox = [round(min(all_lons), 5), round(min(all_lats), 5), round(max(all_lons), 5), round(max(all_lats), 5)]

    geojson: dict[str, Any] = {
        "type": "FeatureCollection",
        "name": "orbweaver_corridor_isaccea_tulcea",
        "bbox": bbox,
        "properties": {
            "provenance": "HYPOTHETICAL",
            "native_resolution": "Vector illustrative corridor Isaccea -> Tulcea",
            "generated_ts": generated_ts,
            "corridor_length_km": length_km,
            "buffer_half_width_km": 3.0,
            "estimated_transit_50mps_s": round((length_km * 1000.0) / 50.0, 1),
            "feature_count": 2,
            "ui_label": UI_LABEL_POSITIONS,
            "license": "MIT",
            "attribution": "OrbWeaver (poziții ilustrative)",
        },
        "features": [
            {
                "type": "Feature",
                "properties": {
                    "id": "corridor-isaccea-tulcea",
                    "kind": "CORRIDOR",
                    "name": "Coridor ilustrativ Isaccea → Tulcea (Dunăre)",
                    "length_km": length_km,
                    "provenance": "HYPOTHETICAL",
                    "ui_label": UI_LABEL_POSITIONS,
                },
                "geometry": {
                    "type": "LineString",
                    "coordinates": [[round(lo, 5), round(la, 5)] for lo, la in CORRIDOR_CENTERLINE_COORDS],
                },
            },
            {
                "type": "Feature",
                "properties": {
                    "id": "corridor-isaccea-tulcea-envelope-3km",
                    "kind": "CORRIDOR_ENVELOPE",
                    "name": "Anvelopă screening ±3 km coridor Isaccea → Tulcea (Ilustrativ)",
                    "half_width_km": 3.0,
                    "provenance": "HYPOTHETICAL",
                    "ui_label": UI_LABEL_POSITIONS,
                },
                "geometry": {
                    "type": "Polygon",
                    "coordinates": [buffer_ring],
                },
            },
        ],
    }
    _write_geojson_checked(geojson, output_path)
    return geojson


def build_nodes_illustrative_geojson(
    nodes_fixture_path: Path, output_path: Path
) -> dict[str, Any]:
    """Generate `data/processed/geo/nodes_illustrative.geojson` matching `contracts/fixtures/nodes.json`."""
    nodes = json.loads(nodes_fixture_path.read_text(encoding="utf-8"))
    if not isinstance(nodes, list) or len(nodes) == 0:
        raise ValueError(f"Expected non-empty node array in {nodes_fixture_path}")

    features: list[dict[str, Any]] = []
    lons: list[float] = []
    lats: list[float] = []
    live_kit_ids: list[str] = []

    for node in nodes:
        if node.get("position_provenance") != "HYPOTHETICAL":
            raise ValueError(
                f"OPSEC guardrail violated: node {node.get('node_id')} position_provenance must be HYPOTHETICAL"
            )
        lon = float(node["lon"])
        lat = float(node["lat"])
        lons.append(lon)
        lats.append(lat)
        if node.get("is_live_kit"):
            live_kit_ids.append(str(node["node_id"]))
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "node_id": node["node_id"],
                    "label": node["label"],
                    "position_provenance": "HYPOTHETICAL",
                    "is_live_kit": bool(node["is_live_kit"]),
                    "link": node["link"],
                    "gnss": node["gnss"],
                    "osnma": node["osnma"],
                    "noise_floor_db": node["noise_floor_db"],
                    "sensor_provenance": node["provenance"],
                    "provenance": "HYPOTHETICAL",
                    "ui_label": UI_LABEL_POSITIONS,
                },
                "geometry": {
                    "type": "Point",
                    "coordinates": [round(lon, 6), round(lat, 6)],
                },
            }
        )

    generated_ts = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    geojson: dict[str, Any] = {
        "type": "FeatureCollection",
        "name": "orbweaver_nodes_illustrative",
        "bbox": [round(min(lons), 6), round(min(lats), 6), round(max(lons), 6), round(max(lats), 6)],
        "properties": {
            "provenance": "HYPOTHETICAL",
            "position_provenance": "HYPOTHETICAL",
            "native_resolution": "Illustrative sensor placements (OPSEC)",
            "generated_ts": generated_ts,
            "source_fixture": "contracts/fixtures/nodes.json",
            "feature_count": len(features),
            "live_kit_node_ids": live_kit_ids,
            "opsec_notice": (
                "Nicio coordonată reală de senzor nu este publicată; toate cele "
                f"{len(features)} poziții ({features[0]['properties']['node_id']}–"
                f"{features[-1]['properties']['node_id']}) sunt strict ilustrative pentru "
                "consola internă ISU/CJSU."
            ),
            "osnma_anchor_node_ids": [
                str(n["node_id"]) for n in nodes if n.get("osnma") == "SIMULATED"
            ],
            "ui_label": UI_LABEL_POSITIONS,
            "license": "MIT",
            "attribution": "OrbWeaver (poziții ilustrative)",
        },
        "features": features,
    }
    _write_geojson_checked(geojson, output_path)
    return geojson


def build_drone_track_replay_geojson(
    track_fixture_path: Path, output_path: Path
) -> dict[str, Any]:
    """Generate `data/processed/geo/drone_track_replay.geojson` matching `contracts/fixtures/track.json`."""
    track = json.loads(track_fixture_path.read_text(encoding="utf-8"))
    points = track.get("points") or []
    if len(points) < 2:
        raise ValueError(f"Expected >= 2 track points in {track_fixture_path}")

    line_coords = [[round(float(p["lon"]), 6), round(float(p["lat"]), 6)] for p in points]
    lons = [c[0] for c in line_coords]
    lats = [c[1] for c in line_coords]
    length_km = _polyline_length_km([(c[0], c[1]) for c in line_coords])

    features: list[dict[str, Any]] = [
        {
            "type": "Feature",
            "properties": {
                "track_id": track["track_id"],
                "kind": "DRONE_TRACK_REPLAY",
                "name": "Trecere nocturnă simulată ~50 m/s (Isaccea → Mineri)",
                "speed_mps": float(track["speed_mps"]),
                "heading_deg": float(track["heading_deg"]),
                "uncertainty_m": float(track["uncertainty_m"]),
                "length_km": length_km,
                "start_ts": points[0]["ts"],
                "end_ts": points[-1]["ts"],
                "provenance": "HYPOTHETICAL",
                "ui_label": UI_LABEL_MOCK,
            },
            "geometry": {
                "type": "LineString",
                "coordinates": line_coords,
            },
        }
    ]

    for idx, pt in enumerate(points, start=1):
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "track_id": track["track_id"],
                    "kind": "DRONE_TRACK_WAYPOINT",
                    "seq": idx,
                    "ts": pt["ts"],
                    "is_latest": idx == len(points),
                    "speed_mps": float(track["speed_mps"]),
                    "heading_deg": float(track["heading_deg"]),
                    "uncertainty_m": float(track["uncertainty_m"]),
                    "provenance": "HYPOTHETICAL",
                    "ui_label": UI_LABEL_MOCK,
                },
                "geometry": {
                    "type": "Point",
                    "coordinates": [round(float(pt["lon"]), 6), round(float(pt["lat"]), 6)],
                },
            }
        )

    generated_ts = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    geojson: dict[str, Any] = {
        "type": "FeatureCollection",
        "name": "orbweaver_drone_track_replay",
        "bbox": [round(min(lons), 6), round(min(lats), 6), round(max(lons), 6), round(max(lats), 6)],
        "properties": {
            "provenance": "HYPOTHETICAL",
            "native_resolution": "Synthetic 50 m/s night pass replay",
            "generated_ts": generated_ts,
            "source_fixture": "contracts/fixtures/track.json",
            "track_id": track["track_id"],
            "speed_mps": float(track["speed_mps"]),
            "heading_deg": float(track["heading_deg"]),
            "uncertainty_m": float(track["uncertainty_m"]),
            "waypoint_count": len(points),
            "feature_count": len(features),
            "ui_label": UI_LABEL_MOCK,
            "license": "MIT",
            "attribution": "OrbWeaver (MOD SIMULARE – fără hardware)",
        },
        "features": features,
    }
    _write_geojson_checked(geojson, output_path)
    return geojson
