"""Offline unit and artifact verification tests for Gate 2 [P4] EO/GIS products.

All core artifact, schema, provenance, OPSEC, and size-budget checks use Python
stdlib only so CI (`uv run --with pytest pytest -v pipeline`) executes them without
optional geo extras.
"""

from __future__ import annotations

import importlib.util
import json
import math
import subprocess
import sys
from pathlib import Path

import pytest

PIPELINE_SRC = Path(__file__).resolve().parents[1] / "src"
if str(PIPELINE_SRC) not in sys.path:
    sys.path.insert(0, str(PIPELINE_SRC))

from orbweaver_pipeline import CLC_MMU_HA, CLC_RES_M, COPERNICUS_DEM_RES_M, TULCEA_AOI_BBOX
from orbweaver_pipeline.corine_landcover import (
    decode_tiff_lzw,
    epsg3035_to_wgs84,
    wgs84_to_epsg3035,
)
from orbweaver_pipeline.los_screening import PROXY_LABEL_RO, compute_observer_los
from orbweaver_pipeline.manifest_helper import (
    MAX_SINGLE_GEO_FILE_BYTES,
    MAX_TOTAL_GEO_BYTES,
    verify_geo_size_budget,
)
from orbweaver_pipeline.vectorize import (
    douglas_peucker,
    polygonize_mask,
    signed_ring_area,
    simplify_closed_ring,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
GEO_DIR = REPO_ROOT / "data" / "processed" / "geo"
FIXTURES_DIR = REPO_ROOT / "contracts" / "fixtures"
HAS_NUMPY = importlib.util.find_spec("numpy") is not None

FORBIDDEN_RAW_EXTS = {
    ".tif",
    ".tiff",
    ".jp2",
    ".zip",
    ".tar",
    ".gz",
    ".tgz",
    ".nc",
    ".hdf",
    ".hdf5",
    ".gpkg",
    ".shp",
}


# ---------------------------------------------------------------------------
# Pure-stdlib unit tests (EPSG:3035, LZW, Douglas-Peucker)
# ---------------------------------------------------------------------------


def test_epsg3035_laea_roundtrip_accuracy() -> None:
    for lon, lat in ((28.10, 44.85), (28.46, 45.27), (28.80, 45.18), (29.10, 45.45)):
        e_m, n_m = wgs84_to_epsg3035(lon, lat)
        lon2, lat2 = epsg3035_to_wgs84(e_m, n_m)
        assert math.isclose(lon2, lon, abs_tol=1e-6)
        assert math.isclose(lat2, lat, abs_tol=1e-6)


def test_tiff_lzw_decoder_roundtrip_small_stream() -> None:
    # Hand-encoded MSB-first 9-bit TIFF LZW stream: CLEAR(256), 'A'(65), 'B'(66), 'A'(65), EOI(257)
    codes = [256, 65, 66, 65, 257]
    bits = "".join(f"{c:09b}" for c in codes)
    bits += "0" * ((8 - len(bits) % 8) % 8)
    raw_lzw = bytes(int(bits[i : i + 8], 2) for i in range(0, len(bits), 8))
    assert decode_tiff_lzw(raw_lzw) == b"ABA"


def test_douglas_peucker_and_ring_helpers() -> None:
    pts = [(0.0, 0.0), (1.0, 0.01), (2.0, 0.0), (3.0, 2.0)]
    simplified = douglas_peucker(pts, epsilon=0.1)
    assert simplified == [(0.0, 0.0), (2.0, 0.0), (3.0, 2.0)]

    square = [(0.0, 0.0), (10.0, 0.0), (10.0, 10.0), (0.0, 10.0), (0.0, 0.0)]
    assert math.isclose(signed_ring_area(square), 100.0)
    assert len(simplify_closed_ring(square, epsilon=0.5)) >= 4


# ---------------------------------------------------------------------------
# Committed Gate 2 artifact verification (100% offline, stdlib-only)
# ---------------------------------------------------------------------------


def _assert_valid_polygon_geometry(geom: dict, bbox: tuple[float, float, float, float]) -> None:
    west, south, east, north = bbox
    assert geom["type"] == "Polygon"
    rings = geom["coordinates"]
    assert isinstance(rings, list) and len(rings) >= 1
    for ring in rings:
        assert len(ring) >= 4
        assert ring[0] == ring[-1]
        for lon, lat in ring:
            assert west - 1e-4 <= lon <= east + 1e-4
            assert south - 1e-4 <= lat <= north + 1e-4


def test_committed_landcover_masks_geojson_valid() -> None:
    path = GEO_DIR / "landcover_masks.geojson"
    assert path.exists(), "Missing Gate 2 artifact: landcover_masks.geojson"
    assert 5_000 < path.stat().st_size <= MAX_SINGLE_GEO_FILE_BYTES

    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["type"] == "FeatureCollection"
    props = data["properties"]
    assert props["provenance"] == "OBSERVED"
    assert props["native_resolution_m"] == CLC_RES_M == 100
    assert props["mmu_ha"] == CLC_MMU_HA == 25
    assert "CORINE Land Cover 2018 © EEA/UE" in props["attribution"]
    assert props["nodata_policy"] == "masked_omitted_no_fabrication"
    # Ukraine north of the Danube is outside EEA-39 -> genuine nodata must be reported honestly
    assert props["nodata_pixel_count"] > 0
    assert 0.5 < props["valid_coverage_ratio"] < 0.99
    assert props["feature_count"] == len(data["features"])

    classes_found: set[str] = set()
    for feat in data["features"]:
        assert feat["type"] == "Feature"
        _assert_valid_polygon_geometry(feat["geometry"], TULCEA_AOI_BBOX)
        fp = feat["properties"]
        assert fp["provenance"] == "OBSERVED"
        assert fp["native_resolution_m"] == 100
        assert fp["mmu_ha"] == 25
        assert fp["area_ha"] > 0
        assert "CORINE Land Cover 2018 © EEA/UE" in fp["attribution"]
        classes_found.add(fp["mask_class"])

    assert {"WATER", "WETLAND_REEDS", "URBAN", "ROAD_PORT"}.issubset(classes_found)


def test_committed_los_screen_geojson_valid() -> None:
    path = GEO_DIR / "los_screen.geojson"
    assert path.exists(), "Missing Gate 2 artifact: los_screen.geojson"
    assert 2_000 < path.stat().st_size <= MAX_SINGLE_GEO_FILE_BYTES

    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["type"] == "FeatureCollection"
    props = data["properties"]
    assert props["provenance"] == "MODELED"
    assert props["proxy_label"] == PROXY_LABEL_RO
    assert PROXY_LABEL_RO in props["attribution"].lower()
    assert PROXY_LABEL_RO in props["honesty_note"].lower()
    assert props["native_resolution_m"] == COPERNICUS_DEM_RES_M == 30
    assert props["nodata_policy"] == "masked_not_visible_no_interpolation"
    assert props["earth_curvature_applied"] is True
    # Măcin–Babadag hills must cast substantial optical shadow
    assert props["macin_babadag_shadow_fraction"] > 0.25
    assert props["feature_count"] == len(data["features"]) >= 1

    for feat in data["features"]:
        assert feat["type"] == "Feature"
        _assert_valid_polygon_geometry(feat["geometry"], TULCEA_AOI_BBOX)
        fp = feat["properties"]
        assert fp["provenance"] == "MODELED"
        assert fp["proxy_label"] == PROXY_LABEL_RO
        assert PROXY_LABEL_RO in fp["honesty_note"].lower()
        assert fp["native_resolution_m"] == 30


def test_committed_corridor_geojson_valid() -> None:
    path = GEO_DIR / "corridor.geojson"
    assert path.exists(), "Missing Gate 2 artifact: corridor.geojson"
    assert path.stat().st_size <= MAX_SINGLE_GEO_FILE_BYTES

    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["type"] == "FeatureCollection"
    assert data["properties"]["provenance"] == "HYPOTHETICAL"
    assert data["properties"]["ui_label"] == "Poziții ilustrative"

    by_id = {f["properties"]["id"]: f for f in data["features"]}
    assert "corridor-isaccea-tulcea" in by_id
    assert by_id["corridor-isaccea-tulcea"]["geometry"]["type"] == "LineString"
    assert len(by_id["corridor-isaccea-tulcea"]["geometry"]["coordinates"]) >= 8
    assert any(f["geometry"]["type"] == "Polygon" for f in data["features"])
    for feat in data["features"]:
        assert feat["properties"]["provenance"] == "HYPOTHETICAL"


def test_committed_nodes_illustrative_matches_fixture_and_opsec() -> None:
    path = GEO_DIR / "nodes_illustrative.geojson"
    assert path.exists(), "Missing Gate 2 artifact: nodes_illustrative.geojson"
    assert path.stat().st_size <= MAX_SINGLE_GEO_FILE_BYTES

    data = json.loads(path.read_text(encoding="utf-8"))
    fixture_nodes = json.loads((FIXTURES_DIR / "nodes.json").read_text(encoding="utf-8"))

    assert data["type"] == "FeatureCollection"
    assert data["properties"]["position_provenance"] == "HYPOTHETICAL"
    assert data["properties"]["provenance"] == "HYPOTHETICAL"
    assert len(data["features"]) == len(fixture_nodes)
    assert len(fixture_nodes) == 392
    assert [n["node_id"] for n in fixture_nodes[:12]] == [f"N{i:02d}" for i in range(1, 13)]

    by_id = {f["properties"]["node_id"]: f for f in data["features"]}
    for node in fixture_nodes:
        nid = node["node_id"]
        assert nid in by_id
        feat = by_id[nid]
        assert feat["geometry"]["type"] == "Point"
        lon, lat = feat["geometry"]["coordinates"]
        assert math.isclose(lon, node["lon"], abs_tol=1e-6)
        assert math.isclose(lat, node["lat"], abs_tol=1e-6)
        assert feat["properties"]["position_provenance"] == "HYPOTHETICAL"
        assert feat["properties"]["is_live_kit"] is (nid == "N07")


def test_committed_drone_track_replay_matches_fixture() -> None:
    path = GEO_DIR / "drone_track_replay.geojson"
    assert path.exists(), "Missing Gate 2 artifact: drone_track_replay.geojson"
    assert path.stat().st_size <= MAX_SINGLE_GEO_FILE_BYTES

    data = json.loads(path.read_text(encoding="utf-8"))
    track_fixture = json.loads((FIXTURES_DIR / "track.json").read_text(encoding="utf-8"))

    assert data["type"] == "FeatureCollection"
    assert data["properties"]["provenance"] == "HYPOTHETICAL"
    assert data["properties"]["track_id"] == track_fixture["track_id"]

    lines = [f for f in data["features"] if f["geometry"]["type"] == "LineString"]
    pts = [f for f in data["features"] if f["geometry"]["type"] == "Point"]
    assert len(lines) == 1
    assert len(pts) == len(track_fixture["points"])
    assert math.isclose(lines[0]["properties"]["speed_mps"], track_fixture["speed_mps"])
    for feat in data["features"]:
        assert feat["properties"]["provenance"] == "HYPOTHETICAL"


def test_geo_size_budget_and_zero_raw_rasters_tracked() -> None:
    total_bytes, oversized = verify_geo_size_budget(GEO_DIR)
    assert not oversized, f"Oversized geo files (>2 MB): {oversized}"
    assert total_bytes <= MAX_TOTAL_GEO_BYTES

    tracked = subprocess.check_output(["git", "ls-files"], cwd=REPO_ROOT, text=True).splitlines()
    for rel in tracked:
        ext = Path(rel).suffix.lower()
        assert ext not in FORBIDDEN_RAW_EXTS, f"Raw raster/archive tracked in Git: {rel}"
        assert not rel.startswith("data/raw/"), f"Raw EO directory tracked in Git: {rel}"


# ---------------------------------------------------------------------------
# Optional numpy math tests (LOS ridge shadow & nodata safety)
# ---------------------------------------------------------------------------


@pytest.mark.skipif(not HAS_NUMPY, reason="optional geo extra (numpy) not installed")
def test_los_casts_shadow_behind_ridge_and_respects_nodata() -> None:
    import numpy as np

    # Flat plain (10 m) with a steep 320 m ridge in the middle + a NaN nodata block
    nrows, ncols = 41, 41
    dem = np.full((nrows, ncols), 10.0, dtype=np.float32)
    dem[:, 20:23] = 320.0
    dem[5:9, 30:34] = np.nan

    lons = np.linspace(28.40, 28.60, ncols)
    lats = np.linspace(45.30, 45.10, nrows)
    visible, _ = compute_observer_los(
        dem,
        lats,
        lons,
        obs_lon=28.43,
        obs_lat=45.20,
        observer_height_agl_m=6.0,
        target_altitude_agl_m=80.0,
        max_range_m=20_000.0,
        ray_steps=40,
    )
    # Near side of ridge is visible; far side immediately behind 320 m ridge is shadowed
    assert visible[20, 12]
    assert not visible[20, 28]
    # Nodata cells are strictly never reported visible
    assert not np.any(visible[np.isnan(dem)])


@pytest.mark.skipif(not HAS_NUMPY, reason="optional geo extra (numpy) not installed")
def test_polygonize_mask_preserves_exterior_and_hole() -> None:
    import numpy as np

    mask = np.zeros((12, 12), dtype=bool)
    mask[1:11, 1:11] = True
    mask[4:8, 4:8] = False  # Interior hole

    polys = polygonize_mask(
        mask,
        corner_to_xy=lambda c, r: (28.0 + c * 0.01, 45.2 - r * 0.01),
        xy_to_lonlat=lambda x, y: (x, y),
        min_pixels=4,
        min_hole_area=0.0001,
    )
    assert len(polys) == 1
    assert polys[0]["pixel_count"] == 100 - 16
    assert len(polys[0]["geometry"]["coordinates"]) == 2  # exterior + 1 hole


def test_extended_392_poles_are_deterministic_opsec_and_gap_free_on_border() -> None:
    """D-41 / D-47: N31–N392 regenerate byte-identically, keep replay clear, and seal border gaps."""
    from orbweaver_pipeline.illustrative_layers import (
        BARRIER_CHAINS,
        EXTENDED_MIN_REPLAY_DISTANCE_M,
        EXTENDED_NODE_TOTAL,
        generate_extended_nodes,
        replay_guard_path,
    )
    from orbweaver_pipeline.osm_objectives import haversine_m

    fixture_nodes = json.loads((FIXTURES_DIR / "nodes.json").read_text(encoding="utf-8"))
    regenerated = generate_extended_nodes(
        fixture_nodes[:30],
        GEO_DIR / "landcover_masks.geojson",
        GEO_DIR / "regional_basemap.geojson",
        FIXTURES_DIR / "track.json",
    )
    assert regenerated == fixture_nodes
    assert [n["node_id"] for n in fixture_nodes[:3]] == ["N01", "N02", "N03"]
    assert fixture_nodes[-1]["node_id"] == f"N{EXTENDED_NODE_TOTAL}"
    assert len({n["node_id"] for n in fixture_nodes}) == EXTENDED_NODE_TOTAL
    guard = replay_guard_path(FIXTURES_DIR / "track.json")
    for n in fixture_nodes[30:]:
        assert n["position_provenance"] == "HYPOTHETICAL"
        assert n["provenance"] == "HYPOTHETICAL"
        assert n["ui_label"] == "Poziții ilustrative"
        assert n["osnma"] == "NOT_AVAILABLE" and not n["is_live_kit"]
        d = min(haversine_m(n["lat"], n["lon"], a, b) for a, b in guard)
        assert d >= EXTENDED_MIN_REPLAY_DISTANCE_M, n["node_id"]

    # Every 500 m sample along the Danube northern border, Black Sea coast, and Delta arms
    # must lie within the 2.5 km modeled acoustic detection radius of at least one pole.
    pts = [(n["lat"], n["lon"]) for n in fixture_nodes]
    for chain in BARRIER_CHAINS[:6]:
        for i in range(len(chain) - 1):
            lon1, lat1 = chain[i]
            lon2, lat2 = chain[i + 1]
            steps = max(1, int(haversine_m(lat1, lon1, lat2, lon2) / 500.0))
            for s in range(steps):
                t = s / steps
                la = lat1 + (lat2 - lat1) * t
                lo = lon1 + (lon2 - lon1) * t
                nearest_m = min(haversine_m(la, lo, a, b) for a, b in pts)
                assert nearest_m <= 2_500.0, f"Border gap {nearest_m:.0f} m at ({la:.4f}, {lo:.4f})"
