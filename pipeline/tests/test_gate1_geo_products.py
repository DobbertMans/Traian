"""Offline unit and artifact verification tests for Gate 1 [P4] EO/GIS products.

All core artifact, contract, provenance, and honesty tests use Python stdlib only so
CI (`uv run --with pytest pytest -v pipeline`) executes them without optional geo extras.
"""

from __future__ import annotations

import importlib.util
import json
import math
import sys
from pathlib import Path

import pytest

PIPELINE_SRC = Path(__file__).resolve().parents[1] / "src"
if str(PIPELINE_SRC) not in sys.path:
    sys.path.insert(0, str(PIPELINE_SRC))

from orbweaver_pipeline import COPERNICUS_DEM_RES_M, TULCEA_AOI_BBOX
from orbweaver_pipeline.copernicus_dem import (
    build_bounds_metadata,
    compute_mercator_grid_shape,
    compute_multidirectional_hillshade,
    format_copernicus_tile_name,
    lat_to_mercator_y,
    mercator_y_to_lat,
    render_hillshade_rgba,
    required_tile_coords,
    sample_tiles_to_mercator_grid,
)
from orbweaver_pipeline.manifest_helper import (
    MAX_SINGLE_GEO_FILE_BYTES,
    MAX_TOTAL_GEO_BYTES,
    read_png_ihdr,
    verify_geo_size_budget,
)
from orbweaver_pipeline.osm_objectives import (
    VALID_OBJECTIVE_KINDS,
    build_overpass_query,
    classify_osm_tags,
    elements_to_features,
    haversine_m,
)

REPO_ROOT = Path(__file__).resolve().parents[2]
GEO_DIR = REPO_ROOT / "data" / "processed" / "geo"
HAS_NUMPY = importlib.util.find_spec("numpy") is not None


# ---------------------------------------------------------------------------
# Pure-stdlib unit tests (Copernicus DEM helpers & OSM classifier)
# ---------------------------------------------------------------------------


def test_copernicus_tile_naming_and_enumeration() -> None:
    assert format_copernicus_tile_name(45, 28) == "Copernicus_DSM_COG_10_N45_00_E028_00_DEM"
    assert format_copernicus_tile_name(44, 29) == "Copernicus_DSM_COG_10_N44_00_E029_00_DEM"
    tiles = required_tile_coords(TULCEA_AOI_BBOX)
    assert tiles == [(44, 28), (44, 29), (45, 28), (45, 29)]


def test_mercator_roundtrip_and_grid_shape() -> None:
    for lat in (44.85, 45.18, 45.45):
        assert math.isclose(mercator_y_to_lat(lat_to_mercator_y(lat)), lat, abs_tol=1e-9)
    h, w = compute_mercator_grid_shape(TULCEA_AOI_BBOX, width=1400)
    assert w == 1400
    assert 1150 <= h <= 1250


def test_bounds_metadata_enforces_eo_honesty() -> None:
    meta = build_bounds_metadata(
        TULCEA_AOI_BBOX,
        width=100,
        height=85,
        source_tiles=["Copernicus_DSM_COG_10_N45_00_E028_00_DEM"],
        nodata_pixel_count=50,
        elevation_stats_m={"min": -2.0, "max": 467.0, "mean": 60.0},
        azimuth_deg=315.0,
        altitude_deg=40.0,
        z_factor=3.0,
    )
    assert meta["provenance"] == "OBSERVED"
    assert meta["native_resolution_m"] == COPERNICUS_DEM_RES_M == 30
    assert meta["nodata_policy"] == "masked_transparent_no_interpolation"
    assert meta["nodata_pixel_count"] == 50
    assert "proxy de linie de vedere" in meta["ui_label"]
    west, south, east, north = TULCEA_AOI_BBOX
    assert meta["coordinates"] == [[west, north], [east, north], [east, south], [west, south]]


def test_osm_overpass_query_filters_to_romania() -> None:
    query = build_overpass_query(TULCEA_AOI_BBOX)
    assert 'ISO3166-1"="RO"' in query
    assert 'emergency"="siren"' in query
    assert 'amenity"="school"' in query
    assert 'amenity"="hospital"' in query
    assert 'amenity"="townhall"' in query


def test_osm_tag_classification_and_deduplication() -> None:
    assert classify_osm_tags({"amenity": "school"}) == "SCHOOL"
    assert classify_osm_tags({"amenity": "hospital"}) == "HOSPITAL"
    assert classify_osm_tags({"amenity": "clinic"}) == "HOSPITAL"
    assert classify_osm_tags({"amenity": "townhall"}) == "TOWN_HALL"
    assert classify_osm_tags({"industrial": "port"}) == "PORT"
    assert classify_osm_tags({"amenity": "ferry_terminal"}) == "PORT"
    assert classify_osm_tags({"emergency": "siren"}) == "SIREN_MAST"
    assert classify_osm_tags({"amenity": "cafe"}) is None

    # Deduplication should keep the higher-fidelity named `way` over co-located `node`
    elements = [
        {
            "type": "node",
            "id": 1001,
            "lat": 45.2456,
            "lon": 28.1355,
            "tags": {"amenity": "hospital", "name": "Spitalul Măcin"},
        },
        {
            "type": "way",
            "id": 2002,
            "center": {"lat": 45.2453, "lon": 28.1352},
            "tags": {"amenity": "hospital", "name": "Spitalul Orășenesc Măcin"},
        },
        # Out-of-bbox element must be dropped
        {
            "type": "node",
            "id": 9999,
            "lat": 44.40,
            "lon": 26.10,
            "tags": {"amenity": "hospital", "name": "Bucharest Test"},
        },
        # Unnamed siren must be preserved with honest fallback label and osm_name=None
        {
            "type": "node",
            "id": 3003,
            "lat": 45.1881,
            "lon": 28.2339,
            "tags": {"emergency": "siren"},
        },
    ]
    features = elements_to_features(elements, bbox=TULCEA_AOI_BBOX)
    assert len(features) == 2
    by_kind = {f["properties"]["kind"]: f for f in features}
    assert by_kind["HOSPITAL"]["properties"]["osm_id"] == "way/2002"
    assert by_kind["SIREN_MAST"]["properties"]["osm_name"] is None
    assert by_kind["SIREN_MAST"]["properties"]["name_in_osm"] is False
    assert haversine_m(45.2456, 28.1355, 45.2453, 28.1352) < 50.0


# ---------------------------------------------------------------------------
# Committed Gate 1 artifact verification (100% offline, stdlib-only)
# ---------------------------------------------------------------------------


def test_committed_tulcea_hillshade_and_bounds_valid() -> None:
    png_path = GEO_DIR / "tulcea_hillshade.png"
    bounds_path = GEO_DIR / "tulcea_hillshade.bounds.json"
    assert png_path.exists(), "Missing Gate 1 artifact: tulcea_hillshade.png"
    assert bounds_path.exists(), "Missing Gate 1 artifact: tulcea_hillshade.bounds.json"

    assert 10_000 < png_path.stat().st_size <= MAX_SINGLE_GEO_FILE_BYTES
    assert bounds_path.stat().st_size <= MAX_SINGLE_GEO_FILE_BYTES

    ihdr = read_png_ihdr(png_path)
    bounds = json.loads(bounds_path.read_text(encoding="utf-8"))

    assert ihdr["width"] == bounds["width"]
    assert ihdr["height"] == bounds["height"]
    assert bounds["provenance"] == "OBSERVED"
    assert bounds["native_resolution_m"] == 30
    assert "30 m" in bounds["native_resolution_label"]
    assert "Copernicus DEM GLO-30" in bounds["attribution"]
    assert "proxy de linie de vedere" in bounds["ui_label"]
    assert bounds["nodata_policy"] == "masked_transparent_no_interpolation"
    assert bounds["dataset_release"] != bounds["generated_ts"]
    assert len(bounds["coordinates"]) == 4
    # Măcin Mountains Vârful Țuțuiatu (~467 m) must be present in real DEM stats
    assert 450.0 <= bounds["elevation_stats_m"]["max"] <= 480.0
    assert -15.0 <= bounds["elevation_stats_m"]["min"] <= 5.0


def test_committed_osm_objectives_geojson_valid() -> None:
    obj_path = GEO_DIR / "objectives.geojson"
    assert obj_path.exists(), "Missing Gate 1 artifact: objectives.geojson"
    assert 1_000 < obj_path.stat().st_size <= MAX_SINGLE_GEO_FILE_BYTES

    data = json.loads(obj_path.read_text(encoding="utf-8"))
    assert data["type"] == "FeatureCollection"
    props = data["properties"]
    assert props["provenance"] == "OBSERVED"
    assert props["license"] == "ODbL 1.0"
    assert "OSM © contributors" in props["attribution"]
    assert "osm_snapshot_ts" in props
    assert props["feature_count"] == len(data["features"])
    assert len(data["features"]) >= 50

    west, south, east, north = TULCEA_AOI_BBOX
    seen_ids: set[str] = set()
    kinds_found: set[str] = set()
    for feat in data["features"]:
        assert feat["type"] == "Feature"
        assert feat["geometry"]["type"] == "Point"
        lon, lat = feat["geometry"]["coordinates"]
        assert west <= lon <= east and south <= lat <= north

        fprops = feat["properties"]
        assert fprops["provenance"] == "OBSERVED"
        assert fprops["kind"] in VALID_OBJECTIVE_KINDS
        assert fprops["osm_id"].startswith(("node/", "way/", "relation/"))
        assert fprops["osm_id"] not in seen_ids
        assert isinstance(fprops["name"], str) and len(fprops["name"]) > 0
        seen_ids.add(fprops["osm_id"])
        kinds_found.add(fprops["kind"])

    # Verify all 5 required civil objective classes are present
    assert {"SCHOOL", "HOSPITAL", "TOWN_HALL", "PORT", "SIREN_MAST"}.issubset(kinds_found)

    total_bytes, oversized = verify_geo_size_budget(GEO_DIR)
    assert not oversized
    assert total_bytes <= MAX_TOTAL_GEO_BYTES


# ---------------------------------------------------------------------------
# Optional numpy math tests (Guardrail 1: strict nodata non-interpolation)
# ---------------------------------------------------------------------------


@pytest.mark.skipif(not HAS_NUMPY, reason="optional geo extra (numpy) not installed")
def test_dem_resampling_and_hillshade_never_fabricate_nodata() -> None:
    import numpy as np

    # Create a synthetic 20x20 DEM tile with a 4x4 interior NaN hole (missing EO coverage)
    dem = np.tile(np.linspace(0.0, 200.0, 20, dtype=np.float32), (20, 1))
    dem[8:12, 8:12] = np.nan
    meta = {
        "scale_x": 0.01,
        "scale_y": 0.01,
        "col0": 0.0,
        "row0": 0.0,
        "origin_x": 28.0,
        "origin_y": 45.2,
        "nodata": None,
        "shape": dem.shape,
    }
    bbox = (28.01, 45.01, 28.18, 45.18)
    grid, lats, lons = sample_tiles_to_mercator_grid([(dem, meta)], bbox, width=18)

    # Interior NaN hole must remain NaN (never interpolated over!)
    assert np.isnan(grid).sum() > 0

    shade = compute_multidirectional_hillshade(grid, lats, lons)
    assert np.all(np.isnan(shade[np.isnan(grid)]))

    rgba = render_hillshade_rgba(grid, shade)
    assert np.all(rgba[np.isnan(shade), 3] == 0)
    assert np.all(rgba[np.isfinite(shade), 3] > 0)
