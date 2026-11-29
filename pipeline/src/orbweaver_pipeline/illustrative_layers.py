"""Deterministic generator for HYPOTHETICAL scenario GeoJSON layers (owned by P4).

Produces three lightweight, OPSEC-compliant offline map layers grounded directly in
frozen fixtures (`contracts/fixtures/nodes.json`, `contracts/fixtures/track.json`):
  1. `data/processed/geo/corridor.geojson` — illustrative Isaccea -> Tulcea Danube
     corridor centerline + 3 km acoustic screening buffer (`provenance: "HYPOTHETICAL"`).
  2. `data/processed/geo/nodes_illustrative.geojson` — 200 illustrative sensor poles
     `N01`–`N200` (`position_provenance: "HYPOTHETICAL"`, `N07` marked `is_live_kit: true`);
     `N31`–`N200` come from the deterministic `generate_extended_nodes` (D-41).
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


# ─── D-41: deterministic extension of the illustrative network to 200 poles ──────────────────
# Corridor waypoints (lon, lat, reference place) on the Romanian side, Galați → Jurilovca.
# Positions are illustrative only (OPSEC, D-10): never real or planned sensor sites.
EXTENDED_NODE_TOTAL = 200
EXTENDED_SEGMENTS: tuple[tuple[tuple[float, float, str], ...], ...] = (
    ((27.965, 45.265, "Brăila"), (28.000, 45.350, "Brăila"), (28.040, 45.430, "Galați"),
     (28.120, 45.440, "Galați")),
    ((28.130, 45.245, "Măcin"), (28.175, 45.315, "Garvăn"), (28.205, 45.390, "Grindu"),
     (28.275, 45.290, "Luncavița"), (28.360, 45.295, "Rachelu"), (28.420, 45.290, "Isaccea")),
    ((28.230, 45.185, "Greci"), (28.330, 45.150, "Horia"), (28.420, 45.120, "Cerna"),
     (28.480, 45.180, "Niculițel"), (28.560, 45.140, "Mihail Kogălniceanu"),
     (28.640, 45.110, "Frecăței")),
    ((28.800, 45.300, "Ceatal Chilia"), (28.960, 45.315, "Pardina"),
     (29.120, 45.360, "Chilia Veche"), (29.285, 45.420, "Chilia Veche"),
     (29.540, 45.400, "Periprava")),
    ((28.960, 45.190, "Partizani"), (29.110, 45.180, "Maliuc"), (29.250, 45.175, "Gorgova"),
     (29.390, 45.170, "Crișan"), (29.650, 45.160, "Sulina")),
    ((28.920, 45.145, "Nufăru"), (29.080, 45.085, "Mahmudia"), (29.160, 45.040, "Murighiol"),
     (29.350, 44.980, "Dunavățu"), (29.590, 44.900, "Sfântu Gheorghe")),
    ((28.700, 45.020, "Cataloi"), (28.730, 44.890, "Babadag"), (28.820, 44.880, "Enisala"),
     (28.850, 44.950, "Sarichioi"), (28.870, 44.775, "Jurilovca"), (29.000, 45.030, "Agighiol")),
)
EXTENDED_MIN_SPACING_M = 1_200.0
EXTENDED_MIN_REPLAY_DISTANCE_M = 4_500.0
COMPANION_EXTENSION_M = 15_000.0  # D-32: replay continues 15 km along the final heading


def _point_in_ring(lon: float, lat: float, ring: list[list[float]]) -> bool:
    inside = False
    for i in range(len(ring)):
        x1, y1 = ring[i - 1][0], ring[i - 1][1]
        x2, y2 = ring[i][0], ring[i][1]
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def _in_polygons(lon: float, lat: float, geometry: dict[str, Any]) -> bool:
    polys = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    for poly in polys:
        if _point_in_ring(lon, lat, poly[0]) and not any(
            _point_in_ring(lon, lat, hole) for hole in poly[1:]
        ):
            return True
    return False


def replay_guard_path(track_fixture_path: Path) -> list[tuple[float, float]]:
    """Fixture track + the D-32 companion extension (lat, lon), sampled every 500 m."""
    pts = [
        (float(p["lat"]), float(p["lon"]))
        for p in json.loads(track_fixture_path.read_text(encoding="utf-8"))["points"]
    ]
    (lat_a, lon_a), (lat_b, lon_b) = pts[-2], pts[-1]
    d = haversine_m(lat_a, lon_a, lat_b, lon_b)
    steps = int(COMPANION_EXTENSION_M // 500)
    ext = [
        (lat_b + (lat_b - lat_a) * (k * 500.0) / d, lon_b + (lon_b - lon_a) * (k * 500.0) / d)
        for k in range(1, steps + 1)
    ]
    return pts + ext


def generate_extended_nodes(
    base_nodes: list[dict[str, Any]],
    landcover_path: Path,
    basemap_path: Path,
    track_fixture_path: Path,
    total: int = EXTENDED_NODE_TOTAL,
) -> list[dict[str, Any]]:
    """Deterministically add illustrative poles until `total` (D-41).

    Every new pole is on Romanian land (Natural Earth 1:10M), outside CORINE 2018 WATER and
    lakes, ≥ 4.5 km from the replay path (so the tier-engine tests see the same companions),
    and ≥ 1.2 km from every other pole. All are `HYPOTHETICAL`, none is an OSNMA anchor.
    """
    water = [
        f["geometry"]
        for f in json.loads(landcover_path.read_text(encoding="utf-8"))["features"]
        if f["properties"].get("mask_class") == "WATER"
    ]
    basemap = json.loads(basemap_path.read_text(encoding="utf-8"))["features"]
    romania = [
        f["geometry"]
        for f in basemap
        if f["properties"].get("layer") == "land" and f["properties"].get("iso_a3") == "ROU"
    ]
    lakes = [f["geometry"] for f in basemap if f["properties"].get("layer") == "lake"]
    guard = replay_guard_path(track_fixture_path)

    nodes = [dict(n) for n in base_nodes]
    placed = [(float(n["lat"]), float(n["lon"])) for n in nodes]
    template = next(n for n in base_nodes if not n["is_live_kit"])
    seed = 0x0B5E_2026

    def rand() -> float:
        nonlocal seed
        seed = (seed * 6364136223846793005 + 1442695040888963407) % (1 << 64)
        return (seed >> 11) / float(1 << 53)

    def ok(lat: float, lon: float) -> bool:
        if not any(_in_polygons(lon, lat, g) for g in romania):
            return False
        if any(_in_polygons(lon, lat, g) for g in water) or any(
            _in_polygons(lon, lat, g) for g in lakes
        ):
            return False
        if min(haversine_m(lat, lon, a, b) for a, b in guard) < EXTENDED_MIN_REPLAY_DISTANCE_M:
            return False
        return all(haversine_m(lat, lon, a, b) >= EXTENDED_MIN_SPACING_M for a, b in placed)

    # Round-robin over segments so every part of the corridor fills evenly.
    seg_lengths = [
        sum(
            haversine_m(s[i][1], s[i][0], s[i + 1][1], s[i + 1][0]) for i in range(len(s) - 1)
        )
        for s in EXTENDED_SEGMENTS
    ]
    attempts = 0
    while len(nodes) < total:
        attempts += 1
        if attempts > 200_000:
            raise RuntimeError("could not place illustrative poles; relax constraints")
        k = attempts % len(EXTENDED_SEGMENTS)
        seg = EXTENDED_SEGMENTS[k]
        along = rand() * seg_lengths[k]
        i = 0
        while i < len(seg) - 2:
            step = haversine_m(seg[i][1], seg[i][0], seg[i + 1][1], seg[i + 1][0])
            if along <= step:
                break
            along -= step
            i += 1
        (lon1, lat1, name1), (lon2, lat2, name2) = seg[i], seg[i + 1]
        step = max(1.0, haversine_m(lat1, lon1, lat2, lon2))
        t = min(1.0, along / step)
        lat = lat1 + (lat2 - lat1) * t + (rand() - 0.5) * 0.06
        lon = lon1 + (lon2 - lon1) * t + (rand() - 0.5) * 0.08
        lat, lon = round(lat, 4), round(lon, 4)
        if not ok(lat, lon):
            continue
        idx = len(nodes) + 1
        node = dict(template)
        node.update(
            node_id=f"N{idx:02d}" if idx < 100 else f"N{idx}",
            label=f"{name1 if t < 0.5 else name2} – stâlp {idx} (Ilustrativ)",
            lat=lat,
            lon=lon,
            position_provenance="HYPOTHETICAL",
            is_live_kit=False,
            link="OK",
            last_heartbeat=f"2026-11-28T21:{16 + (idx // 60) % 4:02d}:{idx % 60:02d}Z",
            battery_v=round(12.4 + (idx * 0.13) % 1.0, 1),
            noise_floor_db=round(-74.0 + (idx * 0.7) % 7.0, 1),
            gnss="SIMULATED",
            osnma="NOT_AVAILABLE",
            tamper=False,
            provenance="HYPOTHETICAL",
            ui_label=UI_LABEL_POSITIONS,
        )
        nodes.append(node)
        placed.append((lat, lon))
    return nodes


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
