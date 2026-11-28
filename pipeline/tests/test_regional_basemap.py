"""D-38: offline regional zoom-out basemap (Natural Earth 1:10M, clipped + simplified)."""

from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "pipeline" / "src"))

from orbweaver_pipeline.regional_basemap import (
    EO_AOI_BBOX,
    MAX_BASEMAP_BYTES,
    REGION_BBOX,
    simplify,
)

BASEMAP = REPO_ROOT / "data" / "processed" / "geo" / "regional_basemap.geojson"


def _points(coords, out):
    if coords and isinstance(coords[0], (int, float)):
        out.append(coords)
    else:
        for c in coords:
            _points(c, out)


def test_committed_basemap_is_light_complete_and_inside_region() -> None:
    raw = BASEMAP.read_bytes()
    assert len(raw) <= MAX_BASEMAP_BYTES
    data = json.loads(raw)
    layers: dict[str, list] = {}
    for f in data["features"]:
        layers.setdefault(f["properties"]["layer"], []).append(f)
    assert set(layers) == {"land", "lake", "river", "place", "graticule", "eo_aoi"}

    land = {f["properties"]["iso_a3"] for f in layers["land"]}
    assert {"ROU", "UKR", "MDA", "BGR"} <= land
    rivers = {f["properties"]["name_ro"] for f in layers["river"]}
    assert {"Dunărea", "Brațul Chilia", "Brațul Sulina", "Brațul Sfântu Gheorghe"} <= rivers
    places = {f["properties"]["name_ro"] for f in layers["place"]}
    assert {"Galați", "Brăila", "Isaccea", "Măcin", "Tulcea", "Babadag", "Sulina"} <= places
    assert {"Constanța", "Izmail", "Reni"} <= places

    west, south, east, north = REGION_BBOX
    assert east <= 32.0, "east edge must stay west of Crimea"
    for f in data["features"]:
        pts: list = []
        _points(f["geometry"]["coordinates"], pts)
        assert all(west - 1e-6 <= x <= east + 1e-6 and south - 1e-6 <= y <= north + 1e-6 for x, y in pts)
        if f["properties"]["layer"] != "graticule":
            assert f["properties"]["provenance"] == "OBSERVED"

    (aoi,) = layers["eo_aoi"]
    assert "30 m" in aoi["properties"]["label_ro"]
    ring = aoi["geometry"]["coordinates"][0]
    assert ring[0] == [EO_AOI_BBOX[0], EO_AOI_BBOX[1]]
    assert "nu poziții de senzori" in data["properties"]["note_ro"]


def test_douglas_peucker_keeps_corners_and_drops_collinear_points() -> None:
    line = [[0.0, 0.0], [0.5, 0.0001], [1.0, 0.0], [1.0, 1.0]]
    assert simplify(line, 0.01) == [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0]]
