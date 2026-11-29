"""Deterministic generator for HYPOTHETICAL scenario GeoJSON layers (owned by P4).

Produces three lightweight, OPSEC-compliant offline map layers grounded directly in
frozen fixtures (`contracts/fixtures/nodes.json`, `contracts/fixtures/track.json`):
  1. `data/processed/geo/corridor.geojson` — illustrative Isaccea -> Tulcea Danube
     corridor centerline + 3 km acoustic screening buffer (`provenance: "HYPOTHETICAL"`).
  2. `data/processed/geo/nodes_illustrative.geojson` — 217 illustrative sensor poles
     `N01`–`N217` (`position_provenance: "HYPOTHETICAL"`, `N07` marked `is_live_kit: true`);
     `N31`–`N217` come from the deterministic gap-free border barrier + organic
     Dobrogea road/levee network in `generate_extended_nodes` (D-41, updated in D-47).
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


# ─── D-41 / D-47: deterministic zero-gap border barrier + organic Dobrogea road/levee mesh ───
# Frontline perimeter chains along the Romanian Danube bank, Delta arms, Black Sea coastal
# levee, and Razim shore, backed by organic pole lines along Dobrogea county roads and Delta
# sandbanks (natural jitter, no mechanical honeycomb). Positions are strictly illustrative
# (OPSEC, D-10): never real or planned sensor sites.
EXTENDED_NODE_TOTAL = 217
EXTENDED_MIN_SPACING_M = 2_250.0
EXTENDED_MIN_REPLAY_DISTANCE_M = 4_500.0
EXTENDED_MIN_SIM_SPLINE_DISTANCE_M = 650.0
COMPANION_EXTENSION_M = 15_000.0  # D-32: replay continues 15 km along the final heading

# Reference places (lon, lat, Romanian name) used for readable illustrative pole labels
REFERENCE_PLACES: tuple[tuple[float, float, str], ...] = (
    (27.965, 45.265, "Brăila"),
    (28.045, 45.438, "Galați"),
    (28.135, 45.247, "Măcin"),
    (28.185, 45.335, "Garvăn"),
    (28.210, 45.395, "Grindu"),
    (28.270, 45.290, "Luncavița"),
    (28.355, 45.295, "Rachelu"),
    (28.450, 45.274, "Isaccea"),
    (28.230, 45.185, "Greci"),
    (28.330, 45.150, "Horia"),
    (28.320, 45.080, "Cerna"),
    (28.485, 45.180, "Niculițel"),
    (28.560, 45.140, "Mihail Kogălniceanu"),
    (28.640, 45.110, "Frecăței"),
    (28.620, 45.030, "Nalbant"),
    (28.700, 45.020, "Cataloi"),
    (28.786, 45.182, "Tulcea"),
    (28.800, 45.305, "Ceatal Chilia"),
    (28.960, 45.315, "Pardina"),
    (29.285, 45.420, "Chilia Veche"),
    (29.540, 45.400, "Periprava"),
    (29.530, 45.300, "Letea"),
    (28.960, 45.190, "Partizani"),
    (29.110, 45.180, "Maliuc"),
    (29.250, 45.175, "Gorgova"),
    (29.390, 45.170, "Crișan"),
    (29.655, 45.156, "Sulina"),
    (28.925, 45.144, "Nufăru"),
    (29.080, 45.085, "Mahmudia"),
    (29.160, 45.040, "Murighiol"),
    (29.350, 44.980, "Dunavățu"),
    (29.590, 44.900, "Sfântu Gheorghe"),
    (28.730, 44.895, "Babadag"),
    (28.830, 44.880, "Enisala"),
    (28.855, 44.950, "Sarichioi"),
    (28.875, 44.775, "Jurilovca"),
    (29.000, 45.030, "Agighiol"),
    (28.490, 44.990, "Ciucurova"),
    (28.550, 44.910, "Slava Cercheză"),
    (28.390, 44.890, "Topolog"),
    (28.200, 44.970, "Peceneaga"),
    (28.155, 45.085, "Turcoaia"),
    (29.200, 44.800, "Gura Portiței"),
)

# Zero-gap frontline barrier polylines (lon, lat) hugging Romanian banks & Delta levees
BARRIER_CHAINS: tuple[tuple[tuple[float, float], ...], ...] = (
    # 1. Brăila -> Galați -> Grindu/Pisica -> Garvăn -> Luncavița -> Rachelu -> Isaccea
    (
        (27.965, 45.265), (28.005, 45.350), (28.045, 45.438), (28.140, 45.445),
        (28.205, 45.440), (28.260, 45.425), (28.265, 45.390), (28.295, 45.330),
        (28.350, 45.300), (28.420, 45.280),
    ),
    # 2. Tulcea (N12) -> Ceatal Chilia -> Plauru -> Pardina -> Chilia Veche -> Periprava -> Musura
    (
        (28.804, 45.193), (28.820, 45.235), (28.785, 45.270), (28.800, 45.305),
        (28.850, 45.300), (28.920, 45.282), (28.970, 45.312), (29.040, 45.335),
        (29.115, 45.365), (29.185, 45.392), (29.245, 45.415), (29.320, 45.430),
        (29.420, 45.422), (29.540, 45.395), (29.625, 45.355),
    ),
    # 3. Black Sea coastal levee: Musura -> Cardon -> Sulina -> Câșla Vădanei -> Sf. Gheorghe -> Portița
    (
        (29.625, 45.355), (29.645, 45.310), (29.650, 45.260), (29.645, 45.210),
        (29.655, 45.156), (29.645, 45.100), (29.635, 45.030), (29.610, 44.950),
        (29.590, 44.900), (29.570, 44.855), (29.520, 44.835), (29.420, 44.820),
        (29.315, 44.805), (29.195, 44.798), (29.135, 44.782), (29.060, 44.745),
    ),
    # 4. Sulina arm: Partizani -> Maliuc -> Gorgova -> Crișan -> Sulina
    (
        (28.865, 45.190), (28.960, 45.190), (29.110, 45.180), (29.250, 45.175),
        (29.390, 45.170), (29.520, 45.165), (29.655, 45.156),
    ),
    # 5. Sfântu Gheorghe arm: Nufăru -> Mahmudia -> Murighiol -> Dunavățu -> Sf. Gheorghe
    (
        (28.885, 45.165), (28.925, 45.144), (29.080, 45.085), (29.160, 45.040),
        (29.350, 44.980), (29.470, 44.940), (29.590, 44.900),
    ),
    # 6. Razim western shore: Murighiol -> Agighiol -> Sarichioi -> Enisala -> Jurilovca
    (
        (29.160, 45.040), (29.040, 45.015), (28.950, 45.000), (28.865, 44.950),
        (28.855, 44.900), (28.895, 44.840), (28.875, 44.775), (28.800, 44.750),
    ),
)

# Realistic inland road/village corridors (DN22, DN22A, DN22D, DJ222) & natural Delta sandbanks
INLAND_ROAD_CHAINS: tuple[tuple[tuple[float, float], ...], ...] = (
    # DN22D: Măcin -> Greci -> Cerna -> Horia -> Ciucurova -> Slava Cercheză -> Babadag
    (
        (28.135, 45.247), (28.230, 45.185), (28.310, 45.105), (28.390, 45.050),
        (28.490, 44.990), (28.560, 44.920), (28.650, 44.900), (28.730, 44.895),
    ),
    # DN22A: Luncavița -> Niculițel -> Izvoarele -> Nalbant -> Cataloi -> Babadag
    (
        (28.270, 45.290), (28.375, 45.235), (28.485, 45.180), (28.555, 45.135),
        (28.625, 45.060), (28.700, 45.020), (28.715, 44.955), (28.730, 44.895),
    ),
    # DJ222: Tulcea -> Agighiol -> Valea Nucarilor
    ((28.771, 45.164), (28.830, 45.095), (28.910, 45.050), (29.000, 45.030)),
    # Cross-county road: Horia -> Nalbant -> Frecăței -> Cataloi -> Sarichioi
    (
        (28.330, 45.150), (28.425, 45.125), (28.530, 45.080), (28.640, 45.040),
        (28.770, 45.015), (28.865, 44.950),
    ),
    # Western flank: Măcin -> Turcoaia -> Peceneaga -> Topolog -> Slava -> Babadag south
    (
        (28.135, 45.247), (28.165, 45.140), (28.190, 45.030), (28.280, 44.950),
        (28.390, 44.890), (28.510, 44.875), (28.650, 44.840), (28.770, 44.815),
    ),
    # Brăila – Măcin bridge & Galați – Garvăn approaches
    ((27.965, 45.265), (28.055, 45.275), (28.135, 45.247)),
    ((28.045, 45.438), (28.105, 45.365), (28.175, 45.315)),
    # Natural Delta sandbanks (Letea & Caraorman only)
    ((29.530, 45.390), (29.535, 45.305), (29.520, 45.230), (29.510, 45.165)),
    ((29.390, 45.170), (29.395, 45.075), (29.355, 44.980)),
)

# Relative km (east, north) waypoints of the frontend Flight Demo spline (D-46 / D-47)
# kept clear by >= 650 m so illustrative poles never sit dead-center on the demo flight path.
_FLIGHT_SIM_WAYPOINTS_KM: tuple[tuple[float, float], ...] = (
    (-2.8, 9.2), (-1.4, 4.6), (0.0, 0.0), (4.0, -3.1), (9.4, -5.8),
    (15.0, -8.2), (20.6, -10.1), (26.2, -11.1), (31.5, -11.0),
)


def _nearest_place_name(lat: float, lon: float) -> str:
    return min(REFERENCE_PLACES, key=lambda p: haversine_m(lat, lon, p[1], p[0]))[2]


def _flight_sim_guard_path(track_fixture_path: Path) -> list[tuple[float, float]]:
    origin = json.loads(track_fixture_path.read_text(encoding="utf-8"))["points"][0]
    lat0, lon0 = float(origin["lat"]), float(origin["lon"])
    km_per_deg_lon = 111.32 * math.cos(math.radians(lat0))
    pts: list[tuple[float, float]] = []
    for i in range(len(_FLIGHT_SIM_WAYPOINTS_KM) - 1):
        x1, y1 = _FLIGHT_SIM_WAYPOINTS_KM[i]
        x2, y2 = _FLIGHT_SIM_WAYPOINTS_KM[i + 1]
        for s in range(25):
            t = s / 25.0
            pts.append((lat0 + (y1 + (y2 - y1) * t) / 111.32, lon0 + (x1 + (x2 - x1) * t) / km_per_deg_lon))
    return pts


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
    total: int | None = None,
) -> list[dict[str, Any]]:
    """Deterministically build the gap-free border barrier + Dobrogea hexagonal mesh (D-47).

    Every new pole is on Romanian land (Natural Earth 1:10M), outside CORINE 2018 WATER and
    lakes (and outside CORINE WETLAND_REEDS on the Dobrogea upland hex lattice), ≥ 4.5 km from
    the D-32 replay path (so tier-engine tests see the exact same companions), ≥ 650 m from the
    Flight Demo spline, and evenly spaced so 2.5 km acoustic circles overlap with zero gaps along
    the Danube northern border, Black Sea coastal levee, and Delta arms. All are `HYPOTHETICAL`,
    none is an OSNMA anchor.
    """
    lc_features = json.loads(landcover_path.read_text(encoding="utf-8"))["features"]
    water = [f["geometry"] for f in lc_features if f["properties"].get("mask_class") == "WATER"]
    reeds = [f["geometry"] for f in lc_features if f["properties"].get("mask_class") == "WETLAND_REEDS"]
    basemap = json.loads(basemap_path.read_text(encoding="utf-8"))["features"]
    romania = [
        f["geometry"]
        for f in basemap
        if f["properties"].get("layer") == "land" and f["properties"].get("iso_a3") == "ROU"
    ]
    lakes = [f["geometry"] for f in basemap if f["properties"].get("layer") == "lake"]
    guard = replay_guard_path(track_fixture_path)
    sim_guard = _flight_sim_guard_path(track_fixture_path)

    nodes = [dict(n) for n in base_nodes]
    placed = [(float(n["lat"]), float(n["lon"])) for n in nodes]
    template = next(n for n in base_nodes if not n["is_live_kit"])
    seed = 0x0B5E_2027

    def rand() -> float:
        nonlocal seed
        seed = (seed * 6364136223846793005 + 1442695040888963407) % (1 << 64)
        return (seed >> 11) / float(1 << 53)

    def valid_land(lat: float, lon: float, *, avoid_reeds: bool) -> bool:
        if not any(_in_polygons(lon, lat, g) for g in romania):
            return False
        if any(_in_polygons(lon, lat, g) for g in water) or any(
            _in_polygons(lon, lat, g) for g in lakes
        ):
            return False
        if avoid_reeds and any(_in_polygons(lon, lat, g) for g in reeds):
            return False
        if min(haversine_m(lat, lon, a, b) for a, b in guard) < EXTENDED_MIN_REPLAY_DISTANCE_M:
            return False
        return (
            min(haversine_m(lat, lon, a, b) for a, b in sim_guard)
            >= EXTENDED_MIN_SIM_SPLINE_DISTANCE_M
        )

    def try_place(
        lat: float,
        lon: float,
        min_spacing_m: float,
        *,
        jitter_m: float,
        avoid_reeds: bool,
        max_nudge_m: float = 1_300.0,
    ) -> bool:
        if total is not None and len(nodes) >= total:
            return False
        ang0 = rand() * 2.0 * math.pi
        r0 = (0.25 + 0.75 * rand()) * jitter_m
        jlat = (r0 * math.sin(ang0)) / 111_320.0
        jlon = (r0 * math.cos(ang0)) / (111_320.0 * math.cos(math.radians(lat)))
        offsets: list[tuple[float, float]] = [(jlat, jlon), (0.0, 0.0)]
        for r_m in (350.0, 700.0, 1_050.0, 1_300.0):
            if r_m > max_nudge_m:
                break
            for ang in range(0, 360, 45):
                rad = math.radians(ang)
                dlat = (r_m * math.sin(rad)) / 111_320.0
                dlon = (r_m * math.cos(rad)) / (111_320.0 * math.cos(math.radians(lat)))
                offsets.append((dlat, dlon))
        for dlat, dlon in offsets:
            la = round(lat + dlat, 4)
            lo = round(lon + dlon, 4)
            if not valid_land(la, lo, avoid_reeds=avoid_reeds):
                continue
            if all(haversine_m(la, lo, a, b) >= min_spacing_m for a, b in placed):
                idx = len(nodes) + 1
                place = _nearest_place_name(la, lo)
                node = dict(template)
                node.update(
                    node_id=f"N{idx:02d}" if idx < 100 else f"N{idx}",
                    label=f"{place} – stâlp {idx} (Ilustrativ)",
                    lat=la,
                    lon=lo,
                    position_provenance="HYPOTHETICAL",
                    is_live_kit=False,
                    link="OK",
                    last_heartbeat=f"2026-11-28T21:{16 + (idx // 60) % 8:02d}:{idx % 60:02d}Z",
                    battery_v=round(12.4 + (idx * 0.13) % 1.0, 1),
                    noise_floor_db=round(-74.0 + (idx * 0.7) % 7.0, 1),
                    gnss="SIMULATED",
                    osnma="NOT_AVAILABLE",
                    tamper=False,
                    provenance="HYPOTHETICAL",
                    ui_label=UI_LABEL_POSITIONS,
                )
                nodes.append(node)
                placed.append((la, lo))
                return True
        return False

    # Pass 1: Continuous zero-gap perimeter & Delta-arm barriers with organic jitter
    for chain_idx, chain in enumerate(BARRIER_CHAINS):
        step_m = 2_950.0 if chain_idx == 2 else 3_150.0
        min_sp = 2_250.0 if chain_idx == 2 else 2_400.0
        jitter_m = 450.0 if chain_idx == 2 else 550.0
        for i in range(len(chain) - 1):
            lon1, lat1 = chain[i]
            lon2, lat2 = chain[i + 1]
            seg_m = haversine_m(lat1, lon1, lat2, lon2)
            steps = max(1, round(seg_m / step_m))
            for s in range(steps + 1):
                t = s / steps
                try_place(
                    lat1 + (lat2 - lat1) * t,
                    lon1 + (lon2 - lon1) * t,
                    min_sp,
                    jitter_m=jitter_m,
                    avoid_reeds=False,
                )

    # Pass 2: Organic inland Dobrogea road/village lines & Delta sandbanks (no rigid grid)
    for chain in INLAND_ROAD_CHAINS:
        for i in range(len(chain) - 1):
            lon1, lat1 = chain[i]
            lon2, lat2 = chain[i + 1]
            seg_m = haversine_m(lat1, lon1, lat2, lon2)
            steps = max(1, round(seg_m / 4_600.0))
            for s in range(steps + 1):
                t = s / steps
                try_place(
                    lat1 + (lat2 - lat1) * t,
                    lon1 + (lon2 - lon1) * t,
                    3_500.0,
                    jitter_m=1_300.0,
                    avoid_reeds=True,
                    max_nudge_m=1_000.0,
                )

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
