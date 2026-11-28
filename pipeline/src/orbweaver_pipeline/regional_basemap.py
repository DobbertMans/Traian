"""Offline regional basemap for zoom-out context (D-38).

Builds `data/processed/geo/regional_basemap.geojson`: a light (< 250 KB) generalised vector
basemap so the MapLibre console never shows the Tulcea hillshade as a square floating in a void
when zoomed out. Layers (feature property `layer`):

  * `land`      — country polygons (Romania, Ukraine, R. Moldova, Bulgaria, ... ) clipped to the
                  regional window; the Black Sea is the map background behind them.
  * `lake`      — lakes and limans (Ialpug, Cahul, Babadag, Dniester liman, ...).
  * `river`     — Danube + Delta arms (Chilia, Sulina, Sfântu Gheorghe), Prut, Siret, Dniester.
  * `place`     — reference towns (labels only; never sensor locations).
  * `graticule` — 1° lat/lon grid lines.
  * `eo_aoi`    — outline of the high-resolution EO window (Copernicus DEM GLO-30, 30 m native).

Sources: Natural Earth 1:10M vectors (public domain) downloaded by the operator into `--ne-dir`
(never committed; only the clipped, simplified output is). Small-town label positions come from
the committed OSM town-hall objectives (ODbL); three towns outside the OSM AOI (Sulina, Reni,
Chilia Veche) use approximate reference coordinates flagged `coord_source: "approx"`.

Pure Python standard library only.
"""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

# Regional window (west, south, east, north). East edge stops at 32°E (west of Crimea).
REGION_BBOX: tuple[float, float, float, float] = (20.0, 41.0, 32.0, 49.0)
# Tighter window for small water bodies (Dobrogea + Danube Delta + Bugeac).
LAKE_BBOX: tuple[float, float, float, float] = (27.0, 43.5, 31.0, 46.6)
# High-resolution EO AOI (D-23).
EO_AOI_BBOX: tuple[float, float, float, float] = (28.10, 44.85, 29.10, 45.45)

LAND_TOLERANCE_DEG = 0.012
LAND_TOLERANCE_NEAR_DEG = 0.004  # Romania / Ukraine / Moldova (Delta coastline detail)
LINE_TOLERANCE_DEG = 0.003
COORD_DECIMALS = 3
MAX_BASEMAP_BYTES = 250 * 1024

NEAR_COUNTRIES = {"ROU", "UKR", "MDA"}
COUNTRY_NAMES_RO = {
    "ROU": "România",
    "UKR": "Ucraina",
    "MDA": "Republica Moldova",
    "BGR": "Bulgaria",
    "SRB": "Serbia",
    "HUN": "Ungaria",
    "TUR": "Turcia",
    "GRC": "Grecia",
    "MKD": "Macedonia de Nord",
    "SVK": "Slovacia",
    "POL": "Polonia",
    "XKX": "Kosovo",
    "MNE": "Muntenegru",
    "BIH": "Bosnia și Herțegovina",
    "ALB": "Albania",
}
RIVER_NAMES_RO = {
    "Danube": "Dunărea",
    "Bratul Chillia": "Brațul Chilia",
    "Bratul Sulina": "Brațul Sulina",
    "Bratul Sfintu Gheorghe": "Brațul Sfântu Gheorghe",
    "Prut": "Prut",
    "Siret": "Siret",
    "Dniester": "Nistru",
    "Borcea": "Brațul Borcea",
}
KNOWN_LAKES = [
    # (name, lon, lat) — a lake whose outer-ring bounding box contains this point gets the label.
    # The Razim–Sinoe lagoon complex is not a lake polygon at 1:10M (it is cut out of the land
    # polygons, i.e. it renders as sea); inside the EO AOI the CORINE 2018 WATER masks show it.
    ("Lacul Ialpug", 28.66, 45.45),
    ("Lacul Cahul", 28.37, 45.43),
    ("Lacul Catlabug", 29.00, 45.50),
    ("Lacul Chitai", 29.17, 45.60),
    ("Limanul Nistrului", 30.30, 46.24),
    ("Lacul Babadag", 28.77, 44.92),
    ("Lacul Dranov", 29.20, 44.88),
]
# Reference places: (name, kind, country, source key or (lon, lat)).
NE_PLACES = {
    "Galați": ("city", "ROU"),
    "Brăila": ("city", "ROU"),
    "Tulcea": ("city", "ROU"),
    "Constanța": ("city", "ROU"),
    "Izmayil": ("city", "UKR"),
}
PLACE_LABELS_RO = {"Izmayil": "Izmail"}
OSM_TOWN_HALLS = {
    "Primăria Isaccea": "Isaccea",
    "Primăria Măcin": "Măcin",
    "Primăria Babadag": "Babadag",
    "Primaria Mahmudia": "Mahmudia",
    "Primăria Nufărul": "Nufăru",
}
APPROX_PLACES = [
    ("Sulina", "town", "ROU", 29.655, 45.156),
    ("Chilia Veche", "town", "ROU", 29.285, 45.420),
    ("Reni", "town", "UKR", 28.290, 45.456),
]


def _in_bbox(x: float, y: float, bb: tuple[float, float, float, float]) -> bool:
    return bb[0] <= x <= bb[2] and bb[1] <= y <= bb[3]


def _clip_ring(ring: list[list[float]], bb: tuple[float, float, float, float]) -> list[list[float]]:
    """Sutherland–Hodgman clip of a closed ring against an axis-aligned box."""
    west, south, east, north = bb

    def clip(points: list[list[float]], inside, intersect) -> list[list[float]]:
        out: list[list[float]] = []
        if not points:
            return out
        prev = points[-1]
        for cur in points:
            if inside(cur):
                if not inside(prev):
                    out.append(intersect(prev, cur))
                out.append(cur)
            elif inside(prev):
                out.append(intersect(prev, cur))
            prev = cur
        return out

    def at_x(x0: float):
        def f(a: list[float], b: list[float]) -> list[float]:
            t = (x0 - a[0]) / (b[0] - a[0])
            return [x0, a[1] + t * (b[1] - a[1])]

        return f

    def at_y(y0: float):
        def f(a: list[float], b: list[float]) -> list[float]:
            t = (y0 - a[1]) / (b[1] - a[1])
            return [a[0] + t * (b[0] - a[0]), y0]

        return f

    pts = [list(p[:2]) for p in ring[:-1]] if ring and ring[0] == ring[-1] else [list(p[:2]) for p in ring]
    pts = clip(pts, lambda p: p[0] >= west, at_x(west))
    pts = clip(pts, lambda p: p[0] <= east, at_x(east))
    pts = clip(pts, lambda p: p[1] >= south, at_y(south))
    pts = clip(pts, lambda p: p[1] <= north, at_y(north))
    if len(pts) < 3:
        return []
    return pts + [pts[0]]


def _perp_dist(p: list[float], a: list[float], b: list[float]) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    if dx == 0 and dy == 0:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)
    t = max(0.0, min(1.0, t))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def simplify(points: list[list[float]], tol: float) -> list[list[float]]:
    """Iterative Douglas–Peucker (keeps endpoints)."""
    if len(points) <= 2:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        best, idx = -1.0, -1
        for k in range(i + 1, j):
            d = _perp_dist(points[k], points[i], points[j])
            if d > best:
                best, idx = d, k
        if best > tol and idx > 0:
            keep[idx] = True
            stack.append((i, idx))
            stack.append((idx, j))
    return [p for p, k in zip(points, keep, strict=True) if k]


def _round(points: list[list[float]]) -> list[list[float]]:
    out: list[list[float]] = []
    for x, y in points:
        q = [round(x, COORD_DECIMALS), round(y, COORD_DECIMALS)]
        if not out or out[-1] != q:
            out.append(q)
    return out


def _ring_area(ring: list[list[float]]) -> float:
    return 0.5 * abs(
        sum(ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1] for i in range(len(ring) - 1))
    )


def _polygons(geom: dict[str, Any]) -> list[list[list[list[float]]]]:
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    if geom["type"] == "MultiPolygon":
        return geom["coordinates"]
    return []


def _lines(geom: dict[str, Any]) -> list[list[list[float]]]:
    if geom["type"] == "LineString":
        return [geom["coordinates"]]
    if geom["type"] == "MultiLineString":
        return geom["coordinates"]
    return []


def _clip_simplify_polygons(
    geom: dict[str, Any], bb: tuple[float, float, float, float], tol: float, min_area: float
) -> list[list[list[list[float]]]]:
    out = []
    for poly in _polygons(geom):
        rings = []
        for k, ring in enumerate(poly):
            clipped = _clip_ring(ring, bb)
            if not clipped:
                if k == 0:
                    break
                continue
            simp = _round(simplify(clipped, tol))
            if len(simp) < 4 or _ring_area(simp) < min_area:
                if k == 0:
                    break
                continue
            if simp[0] != simp[-1]:
                simp.append(simp[0])
            rings.append(simp)
        if rings:
            out.append(rings)
    return out


def _clip_lines(
    lines: list[list[list[float]]], bb: tuple[float, float, float, float]
) -> list[list[list[float]]]:
    """Keep maximal runs of vertices inside the box (vertex-level clip; fine at 1:10M)."""
    out: list[list[list[float]]] = []
    for line in lines:
        run: list[list[float]] = []
        for p in line:
            if _in_bbox(p[0], p[1], bb):
                run.append(list(p[:2]))
            elif run:
                if len(run) >= 2:
                    out.append(run)
                run = []
        if len(run) >= 2:
            out.append(run)
    return out


def _feature(props: dict[str, Any], geom: dict[str, Any]) -> dict[str, Any]:
    return {"type": "Feature", "properties": props, "geometry": geom}


def build_regional_basemap(
    ne_dir: Path, objectives_path: Path, output_path: Path
) -> dict[str, Any]:
    """Clip + simplify Natural Earth 1:10M into the committed regional basemap."""

    def load(name: str) -> dict[str, Any]:
        return json.loads((ne_dir / f"{name}.geojson").read_text(encoding="utf-8"))

    features: list[dict[str, Any]] = []
    ne_attr = "Natural Earth 1:10M (domeniu public)"

    # Land (countries).
    for feat in load("ne_10m_admin_0_countries")["features"]:
        iso = feat["properties"].get("ADM0_A3")
        if iso not in COUNTRY_NAMES_RO or not feat.get("geometry"):
            continue
        tol = LAND_TOLERANCE_NEAR_DEG if iso in NEAR_COUNTRIES else LAND_TOLERANCE_DEG
        polys = _clip_simplify_polygons(feat["geometry"], REGION_BBOX, tol, min_area=tol * tol * 4)
        if not polys:
            continue
        features.append(
            _feature(
                {
                    "layer": "land",
                    "iso_a3": iso,
                    "name_ro": COUNTRY_NAMES_RO[iso],
                    "is_romania": iso == "ROU",
                    "provenance": "OBSERVED",
                    "source": ne_attr,
                },
                {"type": "MultiPolygon", "coordinates": polys},
            )
        )

    # Lakes / lagoons.
    lake_count = 0
    for name in ("ne_10m_lakes", "ne_10m_lakes_europe"):
        for feat in load(name)["features"]:
            if not feat.get("geometry"):
                continue
            polys = _clip_simplify_polygons(
                feat["geometry"], LAKE_BBOX, LINE_TOLERANCE_DEG, min_area=0.0004
            )
            if not polys:
                continue
            label = feat["properties"].get("name")
            outer = polys[0][0]
            xs = [p[0] for p in outer]
            ys = [p[1] for p in outer]
            for lname, lx, ly in KNOWN_LAKES:
                if min(xs) <= lx <= max(xs) and min(ys) <= ly <= max(ys):
                    label = lname
                    break
            lake_count += 1
            features.append(
                _feature(
                    {
                        "layer": "lake",
                        "name_ro": label,
                        "provenance": "OBSERVED",
                        "source": ne_attr,
                    },
                    {"type": "MultiPolygon", "coordinates": polys},
                )
            )

    # Rivers (Danube + Delta arms + main tributaries).
    river_names: list[str] = []
    for feat in load("ne_10m_rivers_lake_centerlines")["features"]:
        name = feat["properties"].get("name")
        if name not in RIVER_NAMES_RO or not feat.get("geometry"):
            continue
        lines = [
            _round(simplify(seg, LINE_TOLERANCE_DEG))
            for seg in _clip_lines(_lines(feat["geometry"]), REGION_BBOX)
        ]
        lines = [ln for ln in lines if len(ln) >= 2]
        if not lines:
            continue
        river_names.append(RIVER_NAMES_RO[name])
        features.append(
            _feature(
                {
                    "layer": "river",
                    "name_ro": RIVER_NAMES_RO[name],
                    "is_delta_arm": name.startswith("Bratul") and name != "Borcea",
                    "provenance": "OBSERVED",
                    "source": ne_attr,
                },
                {"type": "MultiLineString", "coordinates": lines},
            )
        )

    # Reference places (labels only — never sensor locations).
    places: list[tuple[str, str, str, float, float, str]] = []
    for feat in load("ne_10m_populated_places_simple")["features"]:
        name = feat["properties"].get("name")
        if name in NE_PLACES:
            kind, iso = NE_PLACES[name]
            x, y = feat["geometry"]["coordinates"]
            places.append((PLACE_LABELS_RO.get(name, name), kind, iso, x, y, "natural_earth"))
    objectives = json.loads(objectives_path.read_text(encoding="utf-8"))
    for feat in objectives["features"]:
        name = feat["properties"].get("name")
        if feat["properties"].get("kind") == "TOWN_HALL" and name in OSM_TOWN_HALLS:
            x, y = feat["geometry"]["coordinates"]
            places.append((OSM_TOWN_HALLS[name], "town", "ROU", x, y, "osm_town_hall"))
    for name, kind, iso, x, y in APPROX_PLACES:
        places.append((name, kind, iso, x, y, "approx"))
    for name, kind, iso, x, y, src in sorted(places):
        features.append(
            _feature(
                {
                    "layer": "place",
                    "name_ro": name,
                    "place_kind": kind,
                    "iso_a3": iso,
                    "coord_source": src,
                    "provenance": "OBSERVED",
                    "source": {
                        "natural_earth": ne_attr,
                        "osm_town_hall": "OSM © contributors (ODbL)",
                        "approx": "Coordonată aproximativă de referință (etichetă)",
                    }[src],
                },
                {"type": "Point", "coordinates": [round(x, 4), round(y, 4)]},
            )
        )

    # Graticule (1°).
    west, south, east, north = REGION_BBOX
    for lon in range(int(west), int(east) + 1):
        features.append(
            _feature(
                {"layer": "graticule", "axis": "meridian", "value_deg": lon},
                {"type": "LineString", "coordinates": [[lon, south], [lon, north]]},
            )
        )
    for lat in range(int(south), int(north) + 1):
        features.append(
            _feature(
                {"layer": "graticule", "axis": "parallel", "value_deg": lat},
                {"type": "LineString", "coordinates": [[west, lat], [east, lat]]},
            )
        )

    # High-resolution EO AOI outline.
    w, s, e, n = EO_AOI_BBOX
    features.append(
        _feature(
            {
                "layer": "eo_aoi",
                "label_ro": "AOI EO 30 m · Copernicus DEM",
                "native_resolution": "30 m native (Copernicus DEM GLO-30)",
                "provenance": "OBSERVED",
            },
            {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]},
        )
    )

    geojson: dict[str, Any] = {
        "type": "FeatureCollection",
        "name": "orbweaver_regional_basemap",
        "bbox": list(REGION_BBOX),
        "properties": {
            "provenance": "OBSERVED",
            "native_resolution": "Generalizat 1:10M (~1 km) — doar context la zoom out",
            "generated_ts": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "layers": ["land", "lake", "river", "place", "graticule", "eo_aoi"],
            "river_names_ro": sorted(set(river_names)),
            "lake_count": lake_count,
            "note_ro": (
                "Hartă de context regională generalizată (Natural Earth 1:10M, domeniu public); "
                "rezoluția înaltă există doar în AOI EO Copernicus DEM GLO-30 (30 m nativ). "
                "Etichetele de localități sunt repere geografice, nu poziții de senzori."
            ),
            "license": "Public Domain (Natural Earth); ODbL 1.0 (OSM town-hall label positions)",
            "attribution": "Natural Earth; OSM © contributors",
        },
        "features": features,
    }
    raw = json.dumps(geojson, ensure_ascii=False, separators=(",", ":")) + "\n"
    if len(raw.encode("utf-8")) > MAX_BASEMAP_BYTES:
        raise ValueError(f"regional basemap too large: {len(raw)} bytes > {MAX_BASEMAP_BYTES}")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(raw, encoding="utf-8")
    return geojson
