"""Copernicus DEM GLO-30 (30 m) Măcin–Babadag line-of-sight screening ("proxy de linie de vedere").

Computes 3D optical line-of-sight (with Earth curvature correction) on real 30 m
Copernicus DEM GLO-30 terrain from illustrative anchor acoustic nodes (`N01`, `N04`,
`N07`, `N10`) across the Isaccea–Tulcea corridor and Măcin–Babadag relief against a
low-flying drone altitude (`80 m AGL`).

Honesty guardrail (AGENTS.md §4.1):
  Optical viewshed is ONLY a screening proxy ("proxy de linie de vedere"): sound
  diffracts over terrain ridges whereas optical/radar rays do not. Missing DEM
  pixels (`NaN`) are strictly never interpolated or reported as visible.
"""

from __future__ import annotations

import json
import math
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from orbweaver_pipeline import COPERNICUS_DEM_RES_M, TULCEA_AOI_BBOX
from orbweaver_pipeline.copernicus_dem import (
    download_tile,
    format_copernicus_tile_name,
    read_geotiff_dem,
    required_tile_coords,
)
from orbweaver_pipeline.manifest_helper import MAX_SINGLE_GEO_FILE_BYTES
from orbweaver_pipeline.vectorize import polygonize_mask

EARTH_RADIUS_M = 6_371_000.0
PROXY_LABEL_RO = "proxy de linie de vedere"

# Illustrative anchor vantage points along Isaccea -> Tulcea corridor (matching nodes.json)
DEFAULT_OBSERVERS: tuple[dict[str, Any], ...] = (
    {"node_id": "N01", "label": "Isaccea Vest (Ilustrativ)", "lon": 28.4420, "lat": 45.2742},
    {
        "node_id": "N04",
        "label": "Telița – Dealul Mănăstirii (Ilustrativ)",
        "lon": 28.5280,
        "lat": 45.2490,
    },
    {"node_id": "N07", "label": "Mineri – Nod Live Kit (Ilustrativ)", "lon": 28.6480, "lat": 45.2065},
    {"node_id": "N10", "label": "Tulcea Faleză Port (Ilustrativ)", "lon": 28.7860, "lat": 45.1820},
)

# Sub-region bounding Măcin Mountains, Niculițel Hills, and Babadag Plateau
MACIN_BABADAG_BBOX: tuple[float, float, float, float] = (28.12, 44.86, 28.82, 45.28)


def sample_dem_to_lonlat_grid(
    tile_rasters: list[tuple[Any, dict[str, Any]]],
    bbox: tuple[float, float, float, float],
    *,
    ncols: int = 440,
    nrows: int = 360,
) -> tuple[Any, Any, Any]:
    """Sample float32 DEM tiles onto a regular WGS84 grid without interpolating nodata."""
    import numpy as np

    west, south, east, north = bbox
    dlon = (east - west) / ncols
    dlat = (north - south) / nrows
    lons = west + (np.arange(ncols, dtype=np.float64) + 0.5) * dlon
    lats = north - (np.arange(nrows, dtype=np.float64) + 0.5) * dlat

    out = np.full((nrows, ncols), np.nan, dtype=np.float32)

    for arr, meta in tile_rasters:
        th, tw = arr.shape
        sx = meta["scale_x"]
        sy = meta["scale_y"]
        ox = meta["origin_x"] - meta["col0"] * sx
        oy = meta["origin_y"] + meta["row0"] * sy

        fx = (lons - ox) / sx
        fy = (oy - lats) / sy
        valid_x = (fx >= 0.0) & (fx <= tw - 1.0)
        valid_y = (fy >= 0.0) & (fy <= th - 1.0)
        if not np.any(valid_x) or not np.any(valid_y):
            continue

        xi = np.where(valid_x)[0]
        yi = np.where(valid_y)[0]
        x0 = np.floor(fx[xi]).astype(np.int64)
        y0 = np.floor(fy[yi]).astype(np.int64)
        x1 = np.minimum(x0 + 1, tw - 1)
        y1 = np.minimum(y0 + 1, th - 1)
        wx = (fx[xi] - x0).astype(np.float32)[np.newaxis, :]
        wy = (fy[yi] - y0).astype(np.float32)[:, np.newaxis]

        v00 = arr[np.ix_(y0, x0)]
        v01 = arr[np.ix_(y0, x1)]
        v10 = arr[np.ix_(y1, x0)]
        v11 = arr[np.ix_(y1, x1)]

        all_valid = np.isfinite(v00) & np.isfinite(v01) & np.isfinite(v10) & np.isfinite(v11)
        interp = (
            v00 * (1.0 - wx) * (1.0 - wy)
            + v01 * wx * (1.0 - wy)
            + v10 * (1.0 - wx) * wy
            + v11 * wx * wy
        )
        block = out[np.ix_(yi, xi)]
        write_mask = all_valid & ~np.isfinite(block)
        block[write_mask] = interp[write_mask]
        out[np.ix_(yi, xi)] = block

    return out, lats, lons


def compute_observer_los(
    dem_m: Any,
    lats_1d: Any,
    lons_1d: Any,
    *,
    obs_lon: float,
    obs_lat: float,
    observer_height_agl_m: float = 6.0,
    target_altitude_agl_m: float = 80.0,
    max_range_m: float = 24_000.0,
    ray_steps: int = 72,
) -> tuple[Any, Any]:
    """Compute boolean `(visible, in_range)` masks for one observer with Earth curvature.

    Any pixel with `NaN` elevation (or whose ray passes over `NaN` DEM) is strictly
    marked `visible=False` (Guardrail 1: never fabricate coverage over nodata).
    """
    import numpy as np

    nrows, ncols = dem_m.shape
    lat_grid = np.broadcast_to(lats_1d[:, np.newaxis], (nrows, ncols))
    lon_grid = np.broadcast_to(lons_1d[np.newaxis, :], (nrows, ncols))

    cos_lat = math.cos(math.radians(obs_lat))
    m_per_deg_lat = (math.pi / 180.0) * EARTH_RADIUS_M
    m_per_deg_lon = m_per_deg_lat * cos_lat

    dx_m = (lon_grid - obs_lon) * m_per_deg_lon
    dy_m = (lat_grid - obs_lat) * m_per_deg_lat
    dist_m = np.hypot(dx_m, dy_m)

    valid_dem = np.isfinite(dem_m)
    in_range = (dist_m <= max_range_m) & valid_dem
    visible = np.zeros((nrows, ncols), dtype=bool)

    # Locate observer pixel in grid coordinates
    obs_c = float(np.interp(obs_lon, lons_1d, np.arange(ncols, dtype=np.float64)))
    obs_r = float(np.interp(obs_lat, lats_1d[::-1], np.arange(nrows - 1, -1, -1, dtype=np.float64)))
    obs_ri = int(np.clip(round(obs_r), 0, nrows - 1))
    obs_ci = int(np.clip(round(obs_c), 0, ncols - 1))
    obs_ground = float(dem_m[obs_ri, obs_ci])
    if not math.isfinite(obs_ground):
        return visible, in_range
    z_obs = obs_ground + observer_height_agl_m

    tgt_rs, tgt_cs = np.nonzero(in_range)
    if tgt_rs.size == 0:
        return visible, in_range

    tgt_dist = dist_m[tgt_rs, tgt_cs].astype(np.float64)
    tgt_z_eff = (
        dem_m[tgt_rs, tgt_cs].astype(np.float64)
        + target_altitude_agl_m
        - (tgt_dist * tgt_dist) / (2.0 * EARTH_RADIUS_M)
    )

    # Vectorized ray march along intermediate fractions t in (0, 1)
    occluded = np.zeros(tgt_rs.size, dtype=bool)
    dr = tgt_rs.astype(np.float64) - obs_r
    dc = tgt_cs.astype(np.float64) - obs_c
    fracs = np.linspace(1.0 / (ray_steps + 1), ray_steps / (ray_steps + 1), ray_steps)

    for t in fracs:
        active = ~occluded
        if not np.any(active):
            break
        sr = np.clip(np.rint(obs_r + t * dr[active]).astype(np.int64), 0, nrows - 1)
        sc = np.clip(np.rint(obs_c + t * dc[active]).astype(np.int64), 0, ncols - 1)
        sample_z = dem_m[sr, sc].astype(np.float64)
        d_step = t * tgt_dist[active]
        sample_eff = sample_z - (d_step * d_step) / (2.0 * EARTH_RADIUS_M)
        ray_z = z_obs + t * (tgt_z_eff[active] - z_obs)
        # Blocked if terrain exceeds ray OR if ray traverses missing nodata
        blocked = (~np.isfinite(sample_z)) | (sample_eff > ray_z)
        active_idx = np.nonzero(active)[0]
        occluded[active_idx[blocked]] = True

    visible[tgt_rs[~occluded], tgt_cs[~occluded]] = True
    return visible, in_range


def build_los_screen(
    output_path: Path,
    *,
    raw_dir: Path,
    bbox: tuple[float, float, float, float] = TULCEA_AOI_BBOX,
    observers: tuple[dict[str, Any], ...] = DEFAULT_OBSERVERS,
    observer_height_agl_m: float = 6.0,
    target_altitude_agl_m: float = 80.0,
    max_range_m: float = 24_000.0,
) -> dict[str, Any]:
    """Compute Măcin–Babadag DEM LOS proxy polygons and write `los_screen.geojson`."""
    import numpy as np

    tile_coords = required_tile_coords(bbox)
    tile_names = [format_copernicus_tile_name(lat, lon) for lat, lon in tile_coords]
    tile_rasters = [read_geotiff_dem(download_tile(name, raw_dir)) for name in tile_names]

    ncols, nrows = 440, 360
    dem_m, lats_1d, lons_1d = sample_dem_to_lonlat_grid(
        tile_rasters, bbox, ncols=ncols, nrows=nrows
    )
    valid_dem = np.isfinite(dem_m)
    nodata_px = int((~valid_dem).sum())

    visible_union = np.zeros_like(valid_dem, dtype=bool)
    in_range_union = np.zeros_like(valid_dem, dtype=bool)
    per_observer_stats: list[dict[str, Any]] = []

    west, south, east, north = bbox
    dlon = (east - west) / ncols
    dlat = (north - south) / nrows
    mid_lat = 0.5 * (south + north)
    cell_area_km2 = (
        (dlat * math.pi / 180.0 * EARTH_RADIUS_M)
        * (dlon * math.pi / 180.0 * EARTH_RADIUS_M * math.cos(math.radians(mid_lat)))
        / 1_000_000.0
    )

    for obs in observers:
        vis, in_rng = compute_observer_los(
            dem_m,
            lats_1d,
            lons_1d,
            obs_lon=float(obs["lon"]),
            obs_lat=float(obs["lat"]),
            observer_height_agl_m=observer_height_agl_m,
            target_altitude_agl_m=target_altitude_agl_m,
            max_range_m=max_range_m,
        )
        visible_union |= vis
        in_range_union |= in_rng
        in_rng_cnt = int(in_rng.sum())
        vis_cnt = int(vis.sum())
        per_observer_stats.append(
            {
                "node_id": obs["node_id"],
                "label": obs["label"],
                "visible_km2": round(vis_cnt * cell_area_km2, 1),
                "shadow_in_range_km2": round((in_rng_cnt - vis_cnt) * cell_area_km2, 1),
                "visible_fraction_in_range": round(vis_cnt / in_rng_cnt, 4) if in_rng_cnt else 0.0,
            }
        )

    shadow_union = in_range_union & ~visible_union & valid_dem

    # Măcin–Babadag relief sub-region shadow statistics
    mb_w, mb_s, mb_e, mb_n = MACIN_BABADAG_BBOX
    lat_mask = (lats_1d >= mb_s) & (lats_1d <= mb_n)
    lon_mask = (lons_1d >= mb_w) & (lons_1d <= mb_e)
    mb_grid = np.outer(lat_mask, lon_mask) & in_range_union
    mb_shadow = mb_grid & shadow_union
    mb_total_px = int(mb_grid.sum())
    mb_shadow_px = int(mb_shadow.sum())

    def _corner_to_lonlat(col_c: float, row_c: float) -> tuple[float, float]:
        return west + col_c * dlon, north - row_c * dlat

    def _identity_lonlat(lon: float, lat: float) -> tuple[float, float]:
        return lon, lat

    # Vectorize union visible footprint (rendered green on map; Măcin–Babadag shadows appear as cutouts)
    visible_polys = polygonize_mask(
        visible_union,
        _corner_to_lonlat,
        _identity_lonlat,
        min_pixels=12,
        simplify_epsilon=0.0022,  # ~200 m simplification keeps GeoJSON crisp & compact
        min_hole_area=0.00018,  # Preserve Măcin/Niculițel ridge shadow cutouts >= ~1.5 km²
        coord_decimals=5,
        max_components=30,
    )

    honesty_note = (
        "Proxy de linie de vedere optică derivat din Copernicus DEM GLO-30 (30 m nativ) "
        f"pentru țintă la {int(target_altitude_agl_m)} m AGL și nod la {int(observer_height_agl_m)} m AGL; "
        "sunetul difractă peste relieful Măcin–Babadag, deci stratul este strict un screening de "
        "linie de vedere (nu propagare acustică completă)."
    )

    features: list[dict[str, Any]] = []
    for idx, poly in enumerate(visible_polys, start=1):
        area_km2 = round(poly["pixel_count"] * cell_area_km2, 2)
        features.append(
            {
                "type": "Feature",
                "properties": {
                    "id": f"los-proxy-visible-{idx:02d}",
                    "los_class": "VISIBLE_LOS_PROXY",
                    "proxy_label": PROXY_LABEL_RO,
                    "label_ro": (
                        f"Acoperire optică screening – {PROXY_LABEL_RO} "
                        f"({int(target_altitude_agl_m)} m AGL)"
                    ),
                    "honesty_note": honesty_note,
                    "area_km2": area_km2,
                    "observer_node_ids": [o["node_id"] for o in observers],
                    "observer_height_agl_m": observer_height_agl_m,
                    "target_altitude_agl_m": target_altitude_agl_m,
                    "max_range_km": round(max_range_m / 1000.0, 1),
                    "native_resolution_m": COPERNICUS_DEM_RES_M,
                    "provenance": "MODELED",
                    "license": "Derived from Copernicus DEM GLO-30 (ESA/EU)",
                    "attribution": (
                        "Copernicus DEM GLO-30 © ESA/UE; viewshed = proxy de linie de vedere"
                    ),
                },
                "geometry": poly["geometry"],
            }
        )

    generated_ts = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    in_range_total = int(in_range_union.sum())
    visible_total = int(visible_union.sum())
    shadow_total = int(shadow_union.sum())

    geojson: dict[str, Any] = {
        "type": "FeatureCollection",
        "name": "orbweaver_macin_babadag_los_screen",
        "bbox": [west, south, east, north],
        "properties": {
            "provenance": "MODELED",
            "proxy_label": PROXY_LABEL_RO,
            "native_resolution_m": COPERNICUS_DEM_RES_M,
            "native_resolution_label": "30 m DEM proxy de linie de vedere (Măcin–Babadag)",
            "dataset_release": "Derived from Copernicus DEM GLO-30 (static reference elevation)",
            "source_tiles": tile_names,
            "generated_ts": generated_ts,
            "bbox": [west, south, east, north],
            "macin_babadag_bbox": list(MACIN_BABADAG_BBOX),
            "observer_height_agl_m": observer_height_agl_m,
            "target_altitude_agl_m": target_altitude_agl_m,
            "max_range_km": round(max_range_m / 1000.0, 1),
            "earth_curvature_applied": True,
            "nodata_policy": "masked_not_visible_no_interpolation",
            "dem_nodata_pixel_count": nodata_px,
            "visible_area_km2": round(visible_total * cell_area_km2, 1),
            "terrain_shadow_in_range_km2": round(shadow_total * cell_area_km2, 1),
            "visible_fraction_in_range": (
                round(visible_total / in_range_total, 4) if in_range_total else 0.0
            ),
            "macin_babadag_shadow_km2": round(mb_shadow_px * cell_area_km2, 1),
            "macin_babadag_shadow_fraction": (
                round(mb_shadow_px / mb_total_px, 4) if mb_total_px else 0.0
            ),
            "observers": per_observer_stats,
            "honesty_note": honesty_note,
            "feature_count": len(features),
            "license": "Derived from Copernicus DEM GLO-30 (ESA/EU)",
            "attribution": "Copernicus DEM GLO-30 © ESA/UE; viewshed = proxy de linie de vedere",
        },
        "features": features,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(geojson, ensure_ascii=False, separators=(",", ":")) + "\n"
    raw_bytes = serialized.encode("utf-8")
    if len(raw_bytes) > MAX_SINGLE_GEO_FILE_BYTES:
        raise ValueError(f"los_screen.geojson exceeds 2 MB limit ({len(raw_bytes)} bytes)")
    output_path.write_bytes(raw_bytes)
    return geojson
