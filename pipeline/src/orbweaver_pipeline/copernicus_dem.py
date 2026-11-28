"""Copernicus DEM GLO-30 hillshade generator (Tulcea corridor AOI).

Downloads real 1-arcsecond (~30 m native) Copernicus DEM GLO-30 COG GeoTIFF tiles
from AWS Open Data into git-ignored `data/raw/copernicus_dem/`, mosaics the Tulcea
County / Măcin–Babadag / Isaccea–Tulcea AOI, resamples onto a Web Mercator row grid
for exact MapLibre GL JS `image` source alignment without ever interpolating over
nodata/missing pixels, computes a multi-directional Horn hillshade with dark-theme
hypsometric tinting, and writes:
  - `data/processed/geo/tulcea_hillshade.png` (<= 2 MB)
  - `data/processed/geo/tulcea_hillshade.bounds.json`

Optional third-party dependencies (`numpy`, `PIL`, `tifffile`) are imported lazily so
pure-Python metadata/math helpers and offline CI tests run in stdlib-only environments.
"""

from __future__ import annotations

import json
import math
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from orbweaver_pipeline import COPERNICUS_DEM_RES_M, TULCEA_AOI_BBOX
from orbweaver_pipeline.manifest_helper import MAX_SINGLE_GEO_FILE_BYTES

COPERNICUS_S3_BASE = "https://copernicus-dem-30m.s3.amazonaws.com"
EARTH_RADIUS_M = 6_378_137.0
USER_AGENT = "OrbWeaver-CASSINI-Hackathon/0.1 (P4 GIS Pipeline; Copernicus DEM GLO-30)"


def format_copernicus_tile_name(lat_deg: int, lon_deg: int) -> str:
    """Return the canonical AWS Open Data Copernicus DEM GLO-30 1°×1° tile name."""
    ns = "N" if lat_deg >= 0 else "S"
    ew = "E" if lon_deg >= 0 else "W"
    return f"Copernicus_DSM_COG_10_{ns}{abs(lat_deg):02d}_00_{ew}{abs(lon_deg):03d}_00_DEM"


def tile_url(tile_name: str) -> str:
    return f"{COPERNICUS_S3_BASE}/{tile_name}/{tile_name}.tif"


def required_tile_coords(
    bbox: tuple[float, float, float, float] = TULCEA_AOI_BBOX,
) -> list[tuple[int, int]]:
    """List all (lat_deg, lon_deg) 1°×1° tiles intersecting `bbox = (west, south, east, north)`."""
    west, south, east, north = bbox
    if not (west < east and south < north):
        raise ValueError(f"Invalid bbox (expected west<east and south<north): {bbox}")
    min_lat = math.floor(south)
    max_lat = math.ceil(north) - 1
    min_lon = math.floor(west)
    max_lon = math.ceil(east) - 1
    coords: list[tuple[int, int]] = []
    for lat_deg in range(min_lat, max_lat + 1):
        for lon_deg in range(min_lon, max_lon + 1):
            coords.append((lat_deg, lon_deg))
    return coords


def lat_to_mercator_y(lat_deg: float) -> float:
    """Convert WGS84 latitude (degrees) to unit-sphere Web Mercator Y."""
    lat_rad = math.radians(lat_deg)
    return math.log(math.tan(math.pi / 4.0 + lat_rad / 2.0))


def mercator_y_to_lat(y_merc: float) -> float:
    """Convert unit-sphere Web Mercator Y back to WGS84 latitude (degrees)."""
    return math.degrees(2.0 * math.atan(math.exp(y_merc)) - math.pi / 2.0)


def compute_mercator_grid_shape(
    bbox: tuple[float, float, float, float], width: int
) -> tuple[int, int]:
    """Compute (height, width) with square Web Mercator pixels for MapLibre alignment."""
    west, south, east, north = bbox
    dx = math.radians(east - west)
    dy = lat_to_mercator_y(north) - lat_to_mercator_y(south)
    height = max(1, round(width * (dy / dx)))
    return height, width


def download_tile(
    tile_name: str,
    raw_dir: Path,
    *,
    retries: int = 4,
    timeout_s: int = 60,
) -> Path:
    """Download a Copernicus DEM GLO-30 COG GeoTIFF into git-ignored `raw_dir`."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    dst = raw_dir / f"{tile_name}.tif"
    if dst.exists() and dst.stat().st_size > 0:
        return dst

    url = tile_url(tile_name)
    tmp = dst.with_suffix(".tif.tmp")
    last_err: Exception | None = None
    for attempt in range(retries):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp, tmp.open("wb") as out:
                while True:
                    chunk = resp.read(262_144)
                    if not chunk:
                        break
                    out.write(chunk)
            tmp.replace(dst)
            return dst
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = exc
            if tmp.exists():
                tmp.unlink(missing_ok=True)
            if attempt + 1 < retries:
                time.sleep(2 ** (attempt + 1))

    raise RuntimeError(f"Failed to download {tile_name} from {url}: {last_err}")


def _decode_deflate_fp_predictor_tiled(tif: Any, page: Any) -> Any:
    """Pure-numpy + zlib fallback for tiled float32 GeoTIFF with DEFLATE + Predictor=3."""
    import zlib

    import numpy as np

    if not page.is_tiled or page.compression != 8 or page.predictor != 3:
        raise ValueError(
            f"Unsupported GeoTIFF encoding for pure-numpy fallback: "
            f"tiled={page.is_tiled}, compression={page.compression}, predictor={page.predictor}"
        )
    height, width = page.shape
    tile_h, tile_w = page.tilelength, page.tilewidth
    out = np.full((height, width), np.nan, dtype=np.float32)
    tiles_per_row = (width + tile_w - 1) // tile_w
    fh = tif.filehandle

    for idx, (offset, bytecount) in enumerate(zip(page.dataoffsets, page.databytecounts, strict=True)):
        if bytecount == 0:
            continue
        fh.seek(offset)
        raw = zlib.decompress(fh.read(bytecount))
        arr_u8 = np.frombuffer(raw, dtype=np.uint8).reshape(tile_h, tile_w * 4).copy()
        np.cumsum(arr_u8, axis=1, dtype=np.uint8, out=arr_u8)
        planes = arr_u8.reshape(tile_h, 4, tile_w).transpose(0, 2, 1)
        tile_f32 = np.ascontiguousarray(planes).view(">f4").reshape(tile_h, tile_w).astype(
            np.float32
        )
        ty = (idx // tiles_per_row) * tile_h
        tx = (idx % tiles_per_row) * tile_w
        eh = min(tile_h, height - ty)
        ew = min(tile_w, width - tx)
        out[ty : ty + eh, tx : tx + ew] = tile_f32[:eh, :ew]
    return out


def read_geotiff_dem(path: Path) -> tuple[Any, dict[str, Any]]:
    """Read a GeoTIFF DEM tile into a float32 numpy array with NaN for nodata."""
    import numpy as np
    import tifffile

    with tifffile.TiffFile(path) as tif:
        page = tif.pages[0]
        try:
            arr = np.asarray(page.asarray(), dtype=np.float32)
        except ValueError as exc:
            if "imagecodecs" not in str(exc) and "FLOATINGPOINT" not in str(exc):
                raise
            arr = _decode_deflate_fp_predictor_tiled(tif, page)
        scale_tag = page.tags.get("ModelPixelScaleTag")
        tie_tag = page.tags.get("ModelTiepointTag")
        nodata_tag = page.tags.get("GDAL_NODATA")
        if scale_tag is None or tie_tag is None:
            raise ValueError(f"GeoTIFF missing geotransform tags: {path}")

        scale_x, scale_y = float(scale_tag.value[0]), float(scale_tag.value[1])
        tie = tie_tag.value
        col0, row0, origin_x, origin_y = (
            float(tie[0]),
            float(tie[1]),
            float(tie[3]),
            float(tie[4]),
        )
        nodata_val: float | None = None
        if nodata_tag is not None:
            raw_nd = str(nodata_tag.value).strip().rstrip("\x00")
            if raw_nd:
                try:
                    nodata_val = float(raw_nd)
                except ValueError:
                    nodata_val = None

    arr = arr.copy()
    arr[~np.isfinite(arr)] = np.nan
    if nodata_val is not None and math.isfinite(nodata_val):
        arr[arr == nodata_val] = np.nan

    meta = {
        "scale_x": scale_x,
        "scale_y": scale_y,
        "col0": col0,
        "row0": row0,
        "origin_x": origin_x,
        "origin_y": origin_y,
        "nodata": nodata_val,
        "shape": arr.shape,
    }
    return arr, meta


def sample_tiles_to_mercator_grid(
    tile_rasters: list[tuple[Any, dict[str, Any]]],
    bbox: tuple[float, float, float, float],
    width: int,
) -> tuple[Any, Any, Any]:
    """Sample float32 DEM tiles onto a Web Mercator row grid without interpolating nodata.

    Returns `(elevation_m, lats_1d, lons_1d)` where `elevation_m` has shape `(height, width)`
    and `NaN` strictly marks missing coverage or nodata.
    """
    import numpy as np

    west, south, east, north = bbox
    height, width = compute_mercator_grid_shape(bbox, width)

    # Pixel centers across [west, east] and [y_merc(north), y_merc(south)]
    lons = west + (np.arange(width, dtype=np.float64) + 0.5) * ((east - west) / width)
    y_north = lat_to_mercator_y(north)
    y_south = lat_to_mercator_y(south)
    y_centers = y_north - (np.arange(height, dtype=np.float64) + 0.5) * (
        (y_north - y_south) / height
    )
    lats = np.degrees(2.0 * np.arctan(np.exp(y_centers)) - math.pi / 2.0)

    out = np.full((height, width), np.nan, dtype=np.float32)

    for arr, meta in tile_rasters:
        nrows, ncols = arr.shape
        scale_x = meta["scale_x"]
        scale_y = meta["scale_y"]
        origin_x = meta["origin_x"] - meta["col0"] * scale_x
        origin_y = meta["origin_y"] + meta["row0"] * scale_y

        # Fractional indices into this tile (0..ncols-1, 0..nrows-1)
        fx = (lons - origin_x) / scale_x
        fy = (origin_y - lats) / scale_y

        valid_x = (fx >= 0.0) & (fx <= ncols - 1.0)
        valid_y = (fy >= 0.0) & (fy <= nrows - 1.0)
        if not np.any(valid_x) or not np.any(valid_y):
            continue

        xi = np.where(valid_x)[0]
        yi = np.where(valid_y)[0]
        fx_sub = fx[xi]
        fy_sub = fy[yi]

        x0 = np.floor(fx_sub).astype(np.int64)
        y0 = np.floor(fy_sub).astype(np.int64)
        x1 = np.minimum(x0 + 1, ncols - 1)
        y1 = np.minimum(y0 + 1, nrows - 1)

        wx = (fx_sub - x0).astype(np.float32)[np.newaxis, :]
        wy = (fy_sub - y0).astype(np.float32)[:, np.newaxis]

        v00 = arr[np.ix_(y0, x0)]
        v01 = arr[np.ix_(y0, x1)]
        v10 = arr[np.ix_(y1, x0)]
        v11 = arr[np.ix_(y1, x1)]

        # Guardrail 1: ONLY interpolate when all 4 neighbors are finite (never fill nodata)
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


def compute_multidirectional_hillshade(
    elevation_m: Any,
    lats_1d: Any,
    lons_1d: Any,
    *,
    azimuth_deg: float = 315.0,
    altitude_deg: float = 40.0,
    z_factor: float = 3.0,
) -> Any:
    """Compute Horn 3×3 multi-directional hillshade in [0.0, 1.0], preserving NaN nodata."""
    import numpy as np

    dem = np.asarray(elevation_m, dtype=np.float32)
    nrows, ncols = dem.shape
    if nrows < 3 or ncols < 3:
        raise ValueError("Elevation grid must be at least 3×3 to compute hillshade.")

    # True ground spacing (meters) per pixel row/column
    dlon_rad = abs(float(lons_1d[1] - lons_1d[0])) * math.pi / 180.0
    dlat_rad = np.abs(np.gradient(np.radians(lats_1d)))
    dx_m = (EARTH_RADIUS_M * np.cos(np.radians(lats_1d)) * dlon_rad).astype(np.float32)
    dy_m = (EARTH_RADIUS_M * dlat_rad).astype(np.float32)

    # Pad 1 pixel with edge replication ONLY on outer border (interior NaNs stay NaN!)
    padded = np.pad(dem, 1, mode="edge")
    a = padded[:-2, :-2]
    b = padded[:-2, 1:-1]
    c = padded[:-2, 2:]
    d = padded[1:-1, :-2]
    f = padded[1:-1, 2:]
    g = padded[2:, :-2]
    h = padded[2:, 1:-1]
    i = padded[2:, 2:]

    dz_dx = ((c + 2.0 * f + i) - (a + 2.0 * d + g)) / (8.0 * dx_m[:, np.newaxis])
    dz_dy = ((g + 2.0 * h + i) - (a + 2.0 * b + c)) / (8.0 * dy_m[:, np.newaxis])

    dz_dx = dz_dx * np.float32(z_factor)
    dz_dy = dz_dy * np.float32(z_factor)

    slope = np.arctan(np.hypot(dz_dx, dz_dy))
    aspect = np.arctan2(dz_dy, -dz_dx)

    # Weighted multi-directional illumination (NW primary + W and NNW fill)
    lights = (
        (azimuth_deg, altitude_deg, 0.65),
        ((azimuth_deg - 45.0) % 360.0, altitude_deg + 5.0, 0.20),
        ((azimuth_deg + 40.0) % 360.0, altitude_deg + 5.0, 0.15),
    )
    shade = np.zeros_like(dem, dtype=np.float32)
    for az_deg, alt_deg, weight in lights:
        zenith = math.radians(90.0 - alt_deg)
        az_rad = math.radians(360.0 - az_deg + 90.0)
        contrib = np.cos(zenith) * np.cos(slope) + np.sin(zenith) * np.sin(slope) * np.cos(
            az_rad - aspect
        )
        shade += np.float32(weight) * np.clip(contrib, 0.0, 1.0)

    # Strictly preserve original nodata pixels (and any pixel whose 3×3 stencil had NaN)
    valid = np.isfinite(dem) & np.isfinite(shade)
    shade[~valid] = np.nan
    return shade


def render_hillshade_rgba(elevation_m: Any, hillshade: Any) -> Any:
    """Render dark-tactical hypsometric hillshade RGBA uint8 array (alpha=0 for NaN)."""
    import numpy as np

    dem = np.asarray(elevation_m, dtype=np.float32)
    shade = np.asarray(hillshade, dtype=np.float32)
    valid = np.isfinite(dem) & np.isfinite(shade)

    # Elevation stops (meters) -> muted dark-slate tactical palette matching #091322 UI
    stops_m = np.array([-5.0, 1.5, 8.0, 35.0, 120.0, 260.0, 470.0], dtype=np.float32)
    stops_r = np.array([15.0, 20.0, 32.0, 46.0, 66.0, 96.0, 134.0], dtype=np.float32)
    stops_g = np.array([34.0, 44.0, 56.0, 72.0, 92.0, 118.0, 152.0], dtype=np.float32)
    stops_b = np.array([56.0, 64.0, 74.0, 86.0, 106.0, 132.0, 168.0], dtype=np.float32)

    safe_dem = np.where(valid, dem, 0.0)
    base_r = np.interp(safe_dem, stops_m, stops_r)
    base_g = np.interp(safe_dem, stops_m, stops_g)
    base_b = np.interp(safe_dem, stops_m, stops_b)

    # Contrast-stretched illumination multiplier around flat-ground neutral (~0.66)
    safe_shade = np.where(valid, shade, 0.66)
    illum = np.clip(0.32 + 1.48 * safe_shade, 0.25, 1.75)

    rgba = np.zeros((*dem.shape, 4), dtype=np.uint8)
    rgba[..., 0] = np.where(valid, np.clip(base_r * illum, 0, 255), 128).astype(np.uint8)
    rgba[..., 1] = np.where(valid, np.clip(base_g * illum, 0, 255), 128).astype(np.uint8)
    rgba[..., 2] = np.where(valid, np.clip(base_b * illum, 0, 255), 128).astype(np.uint8)
    rgba[..., 3] = np.where(valid, 235, 0).astype(np.uint8)
    return rgba


def build_bounds_metadata(
    bbox: tuple[float, float, float, float],
    *,
    width: int,
    height: int,
    source_tiles: list[str],
    nodata_pixel_count: int,
    elevation_stats_m: dict[str, float | None],
    azimuth_deg: float,
    altitude_deg: float,
    z_factor: float,
) -> dict[str, Any]:
    """Construct MapLibre-ready `tulcea_hillshade.bounds.json` metadata."""
    west, south, east, north = bbox
    total_pixels = width * height
    valid_ratio = round((total_pixels - nodata_pixel_count) / total_pixels, 6) if total_pixels else 0.0
    generated_ts = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "id": "tulcea_hillshade",
        "image": "tulcea_hillshade.png",
        "bbox": [west, south, east, north],
        "bounds": {
            "west": west,
            "south": south,
            "east": east,
            "north": north,
        },
        # Exact MapLibre GL JS image source corner order: [TL, TR, BR, BL]
        "coordinates": [
            [west, north],
            [east, north],
            [east, south],
            [west, south],
        ],
        "bounds_crs": "EPSG:4326",
        "image_projection": "EPSG:3857_web_mercator_rows_for_maplibre",
        "width": width,
        "height": height,
        "provenance": "OBSERVED",
        "source": "Copernicus DEM GLO-30 (AWS Open Data COG, 1-arcsecond)",
        "source_tiles": source_tiles,
        "native_resolution_m": COPERNICUS_DEM_RES_M,
        "native_resolution_label": "30 m native (Copernicus DEM GLO-30)",
        "dataset_release": "Copernicus DEM GLO-30 (static reference elevation, DGED/COG)",
        "generated_ts": generated_ts,
        "nodata_policy": "masked_transparent_no_interpolation",
        "nodata_pixel_count": nodata_pixel_count,
        "valid_pixel_ratio": valid_ratio,
        "elevation_stats_m": elevation_stats_m,
        "hillshade_params": {
            "method": "horn_3x3_multidirectional",
            "azimuth_deg": azimuth_deg,
            "altitude_deg": altitude_deg,
            "z_factor": z_factor,
        },
        "license": "Copernicus DEM License (ESA/EU)",
        "attribution": "Copernicus DEM GLO-30 © ESA/UE",
        "ui_label": (
            "OSM © contributors; Copernicus DEM GLO-30 © ESA/UE; "
            "viewshed = proxy de linie de vedere"
        ),
    }


def _save_png_under_budget(
    rgba: Any, output_png: Path, max_bytes: int, *, has_nodata: bool
) -> None:
    """Save hillshade PNG guaranteed <= `max_bytes`; preserve alpha whenever nodata exists."""
    from PIL import Image

    output_png.parent.mkdir(parents=True, exist_ok=True)
    if has_nodata:
        img = Image.fromarray(rgba, mode="RGBA")
    else:
        img = Image.fromarray(rgba[..., :3], mode="RGB")
    img.save(output_png, format="PNG", optimize=True, compress_level=9)
    if output_png.stat().st_size <= max_bytes:
        return

    # Fallback: palette quantization keeps relief crisp and strictly <= max_bytes
    quantized = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    quantized.save(output_png, format="PNG", optimize=True, compress_level=9)
    if output_png.stat().st_size > max_bytes:
        raise ValueError(
            f"{output_png.name} exceeds budget after quantization: "
            f"{output_png.stat().st_size} > {max_bytes}"
        )


def build_tulcea_hillshade(
    output_png: Path,
    output_bounds: Path,
    *,
    raw_dir: Path,
    bbox: tuple[float, float, float, float] = TULCEA_AOI_BBOX,
    width: int = 1400,
    azimuth_deg: float = 315.0,
    altitude_deg: float = 40.0,
    z_factor: float = 3.0,
) -> dict[str, Any]:
    """Download/read Copernicus DEM GLO-30 tiles and emit hillshade PNG + `.bounds.json`."""
    import numpy as np

    tile_coords = required_tile_coords(bbox)
    tile_names = [format_copernicus_tile_name(lat, lon) for lat, lon in tile_coords]
    tile_rasters: list[tuple[Any, dict[str, Any]]] = []
    for name in tile_names:
        tif_path = download_tile(name, raw_dir)
        tile_rasters.append(read_geotiff_dem(tif_path))

    elevation_m, lats_1d, lons_1d = sample_tiles_to_mercator_grid(tile_rasters, bbox, width=width)
    hillshade = compute_multidirectional_hillshade(
        elevation_m,
        lats_1d,
        lons_1d,
        azimuth_deg=azimuth_deg,
        altitude_deg=altitude_deg,
        z_factor=z_factor,
    )
    rgba = render_hillshade_rgba(elevation_m, hillshade)
    valid_mask = np.isfinite(elevation_m) & np.isfinite(hillshade)
    nodata_count = int((~valid_mask).sum())
    _save_png_under_budget(
        rgba, output_png, MAX_SINGLE_GEO_FILE_BYTES, has_nodata=nodata_count > 0
    )
    if np.any(valid_mask):
        valid_elev = elevation_m[valid_mask]
        elev_stats: dict[str, float | None] = {
            "min": round(float(np.min(valid_elev)), 2),
            "max": round(float(np.max(valid_elev)), 2),
            "mean": round(float(np.mean(valid_elev)), 2),
        }
    else:
        elev_stats = {"min": None, "max": None, "mean": None}

    height, actual_width = elevation_m.shape
    bounds_meta = build_bounds_metadata(
        bbox,
        width=actual_width,
        height=height,
        source_tiles=tile_names,
        nodata_pixel_count=nodata_count,
        elevation_stats_m=elev_stats,
        azimuth_deg=azimuth_deg,
        altitude_deg=altitude_deg,
        z_factor=z_factor,
    )
    output_bounds.parent.mkdir(parents=True, exist_ok=True)
    bounds_bytes = (json.dumps(bounds_meta, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if len(bounds_bytes) > MAX_SINGLE_GEO_FILE_BYTES:
        raise ValueError(f"{output_bounds.name} exceeds 2 MB limit ({len(bounds_bytes)} bytes)")
    output_bounds.write_bytes(bounds_bytes)
    return bounds_meta
