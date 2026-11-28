"""CORINE Land Cover 2018 (100 m, 25 ha MMU) offline mask pipeline (owned by P4).

Fetches ONLY the internal Cloud-Optimized GeoTIFF (COG) tiles covering the Tulcea AOI
`[28.10, 44.85, 29.10, 45.45]` via HTTP Range requests from the public Eurac Research
STAC mirror of EEA CORINE Land Cover 2018 (`EPSG:3035`, 100 m native pixel size),
decodes the TIFF LZW tiles in pure Python, enforces strict Guardrail 1 nodata honesty
(EEA-39 coverage stops at the Romanian/Ukrainian Danube border; `-128` nodata pixels
are NEVER fabricated or filled), polygonizes the acoustic-siting mask classes
(`WATER`, `WETLAND_REEDS`, `URBAN`, `ROAD_PORT`), and writes
`data/processed/geo/landcover_masks.geojson` (<= 2 MB).
"""

from __future__ import annotations

import io
import json
import math
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from orbweaver_pipeline import CLC_MMU_HA, CLC_RES_M, TULCEA_AOI_BBOX
from orbweaver_pipeline.manifest_helper import MAX_SINGLE_GEO_FILE_BYTES
from orbweaver_pipeline.vectorize import polygonize_mask

CLC2018_COG_URL = (
    "https://eurac-eo.s3-eu-west-1.amazonaws.com/CLC2018/corine_lcl_20180101000000.tif"
)
CLC2018_STAC_COLLECTION = "https://stac.eurac.edu/collections/CLC2018"
USER_AGENT = "OrbWeaver-CASSINI-Hackathon/0.1 (P4 GIS Pipeline; CORINE Land Cover 2018)"
CLC_NODATA = -128

# GRS80 ellipsoid & EPSG:3035 (ETRS89-extended / LAEA Europe) constants
_GRS80_A = 6_378_137.0
_GRS80_F = 1.0 / 298.257222101
_GRS80_E2 = 2.0 * _GRS80_F - _GRS80_F * _GRS80_F
_GRS80_E = math.sqrt(_GRS80_E2)
_PHI0 = math.radians(52.0)
_LAM0 = math.radians(10.0)
_FE = 4_321_000.0
_FN = 3_210_000.0


def _authalic_q(phi: float) -> float:
    sp = math.sin(phi)
    return (1.0 - _GRS80_E2) * (
        sp / (1.0 - _GRS80_E2 * sp * sp)
        - (1.0 / (2.0 * _GRS80_E)) * math.log((1.0 - _GRS80_E * sp) / (1.0 + _GRS80_E * sp))
    )


_QP = _authalic_q(math.pi / 2.0)
_Q0 = _authalic_q(_PHI0)
_BETA0 = math.asin(_Q0 / _QP)
_RQ = _GRS80_A * math.sqrt(_QP / 2.0)
_M0 = math.cos(_PHI0) / math.sqrt(1.0 - _GRS80_E2 * math.sin(_PHI0) ** 2)
_D_PARAM = _GRS80_A * _M0 / (_RQ * math.cos(_BETA0))

# Inverse authalic latitude series coefficients (Snyder Eq. 3-18)
_E4 = _GRS80_E2 * _GRS80_E2
_E6 = _E4 * _GRS80_E2
_C2 = _GRS80_E2 / 3.0 + 31.0 * _E4 / 180.0 + 517.0 * _E6 / 5040.0
_C4 = 23.0 * _E4 / 360.0 + 251.0 * _E6 / 3780.0
_C6 = 761.0 * _E6 / 45360.0


def wgs84_to_epsg3035(lon_deg: float, lat_deg: float) -> tuple[float, float]:
    """Project WGS84/ETRS89 `(lon, lat)` degrees to EPSG:3035 `(easting_m, northing_m)`."""
    phi = math.radians(lat_deg)
    lam = math.radians(lon_deg)
    beta = math.asin(max(-1.0, min(1.0, _authalic_q(phi) / _QP)))
    denom = (
        1.0
        + math.sin(_BETA0) * math.sin(beta)
        + math.cos(_BETA0) * math.cos(beta) * math.cos(lam - _LAM0)
    )
    b = _RQ * math.sqrt(2.0 / denom)
    easting = _FE + b * _D_PARAM * math.cos(beta) * math.sin(lam - _LAM0)
    northing = _FN + (b / _D_PARAM) * (
        math.cos(_BETA0) * math.sin(beta)
        - math.sin(_BETA0) * math.cos(beta) * math.cos(lam - _LAM0)
    )
    return easting, northing


def epsg3035_to_wgs84(easting_m: float, northing_m: float) -> tuple[float, float]:
    """Inverse-project EPSG:3035 `(easting_m, northing_m)` to WGS84/ETRS89 `(lon, lat)` degrees."""
    xe = (easting_m - _FE) / _D_PARAM
    yn = (northing_m - _FN) * _D_PARAM
    rho = math.hypot(xe, yn)
    if rho == 0.0:
        return math.degrees(_LAM0), math.degrees(_PHI0)
    ce = 2.0 * math.asin(max(-1.0, min(1.0, rho / (2.0 * _RQ))))
    sin_ce = math.sin(ce)
    cos_ce = math.cos(ce)
    beta = math.asin(
        max(-1.0, min(1.0, cos_ce * math.sin(_BETA0) + (yn * sin_ce * math.cos(_BETA0)) / rho))
    )
    phi = (
        beta
        + _C2 * math.sin(2.0 * beta)
        + _C4 * math.sin(4.0 * beta)
        + _C6 * math.sin(6.0 * beta)
    )
    lam = _LAM0 + math.atan2(
        xe * sin_ce,
        rho * math.cos(_BETA0) * cos_ce - yn * math.sin(_BETA0) * sin_ce,
    )
    return math.degrees(lam), math.degrees(phi)


def decode_tiff_lzw(data: bytes) -> bytes:
    """Decode standard TIFF MSB-first variable-width LZW (early-change) compressed bytes."""
    clear_code = 256
    eoi_code = 257
    out = bytearray()
    bit_pos = 0
    total_bits = len(data) * 8
    code_size = 9

    def _read_code(n_bits: int) -> int:
        nonlocal bit_pos
        if bit_pos + n_bits > total_bits:
            return eoi_code
        byte_idx = bit_pos >> 3
        bit_off = bit_pos & 7
        val = data[byte_idx] << 16
        if byte_idx + 1 < len(data):
            val |= data[byte_idx + 1] << 8
        if byte_idx + 2 < len(data):
            val |= data[byte_idx + 2]
        bit_pos += n_bits
        return (val >> (24 - bit_off - n_bits)) & ((1 << n_bits) - 1)

    table = [bytes([i]) for i in range(256)] + [b"", b""]
    next_code = 258
    prev: bytes | None = None

    while True:
        code = _read_code(code_size)
        if code == eoi_code:
            break
        if code == clear_code:
            table = [bytes([i]) for i in range(256)] + [b"", b""]
            next_code = 258
            code_size = 9
            prev = None
            continue
        if code < len(table):
            entry = table[code]
        elif code == next_code and prev is not None:
            entry = prev + prev[:1]
        else:
            raise ValueError(f"Invalid TIFF LZW code {code} (table size {len(table)})")
        out.extend(entry)
        if prev is not None and next_code < 4096:
            table.append(prev + entry[:1])
            next_code += 1
            if next_code == 511:
                code_size = 10
            elif next_code == 1023:
                code_size = 11
            elif next_code == 2047:
                code_size = 12
        prev = entry
    return bytes(out)


# Acoustic-siting mask grouping of official EEA CORINE Land Cover 2018 GRID_CODE values
CLC_MASK_DEFINITIONS: tuple[dict[str, Any], ...] = (
    {
        "mask_class": "WATER",
        "grid_codes": (40, 41, 42, 43, 44),
        "clc_codes": ("511", "512", "521", "522", "523"),
        "label_ro": "Apă (Dunăre, lacuri, lagune, mare)",
        "acoustic_role_ro": (
            "Coridor de propagare peste apă și trafic naval/ambarcațiuni cu motor "
            "(sursă de alarme false sezoniere)"
        ),
        "min_pixels": 16,  # >= 16 ha (keeps Danube channel continuous)
        "simplify_m": 220.0,
        "max_components": 40,
    },
    {
        "mask_class": "WETLAND_REEDS",
        "grid_codes": (35, 36, 37),
        "clc_codes": ("411", "412", "421"),
        "label_ro": "Zone umede și stufăriș (Delta Dunării)",
        "acoustic_role_ro": (
            "Stufăriș și mlaștini: acces logistic dificil, umiditate ridicată; "
            "propagare acustică peste stuf nevalidată pe teren"
        ),
        "min_pixels": 25,  # >= 25 ha (official CLC MMU)
        "simplify_m": 240.0,
        "max_components": 35,
    },
    {
        "mask_class": "URBAN",
        "grid_codes": (1, 2),
        "clc_codes": ("111", "112"),
        "label_ro": "Țesut urban și localități",
        "acoustic_role_ro": (
            "Zgomot antropic ridicat și obiective civile; nodurile acustice "
            "se amplasează preferabil la periferia zonelor locuite"
        ),
        "min_pixels": 25,  # >= 25 ha (official CLC MMU)
        "simplify_m": 180.0,
        "max_components": 60,
    },
    {
        "mask_class": "ROAD_PORT",
        "grid_codes": (3, 4, 5, 6),
        "clc_codes": ("121", "122", "123", "124"),
        "label_ro": "Porturi, zone industriale, drumuri majore și aeroport",
        "acoustic_role_ro": (
            "Surse persistente de zgomot mecanic/rutier și portuar "
            "(mască de risc alarme false)"
        ),
        "min_pixels": 12,  # >= 12 ha (preserves Tulcea/Isaccea port & airport strips)
        "simplify_m": 160.0,
        "max_components": 50,
    },
)


def _http_range_get(
    url: str, start: int, end: int, *, retries: int = 4, timeout_s: int = 30
) -> bytes:
    last_err: Exception | None = None
    for attempt in range(retries):
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Range": f"bytes={start}-{end}",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                return resp.read()
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = exc
            if attempt + 1 < retries:
                time.sleep(2 ** (attempt + 1))
    raise RuntimeError(f"Range GET {start}-{end} failed for {url}: {last_err}")


def fetch_clc2018_aoi_raster(
    bbox: tuple[float, float, float, float] = TULCEA_AOI_BBOX,
    *,
    raw_dir: Path,
    cog_url: str = CLC2018_COG_URL,
) -> tuple[Any, dict[str, Any]]:
    """Fetch & cache the 100 m EPSG:3035 CLC 2018 raster subset covering `bbox`."""
    import numpy as np
    import tifffile

    raw_dir.mkdir(parents=True, exist_ok=True)
    cache_npz = raw_dir / "clc2018_tulcea_subset.npz"
    cache_meta = raw_dir / "clc2018_tulcea_subset.json"
    if cache_npz.exists() and cache_meta.exists():
        loaded = np.load(cache_npz)
        meta = json.loads(cache_meta.read_text(encoding="utf-8"))
        return loaded["clc"], meta

    west, south, east, north = bbox
    corners = [(west, south), (east, south), (east, north), (west, north)]
    xs, ys = zip(*(wgs84_to_epsg3035(lo, la) for lo, la in corners), strict=True)
    min_e, max_e, min_n, max_n = min(xs), max(xs), min(ys), max(ys)

    # Read first 1 MB of COG containing IFD0 + tile offset/bytecount tables
    hdr_bytes = _http_range_get(cog_url, 0, 1_048_575)
    with tifffile.TiffFile(io.BytesIO(hdr_bytes)) as tif:
        page = tif.pages[0]
        nrows_full, ncols_full = page.shape
        tile_h, tile_w = page.tilelength, page.tilewidth
        scale_x = float(page.tags["ModelPixelScaleTag"].value[0])
        scale_y = float(page.tags["ModelPixelScaleTag"].value[1])
        tie = page.tags["ModelTiepointTag"].value
        origin_e = float(tie[3])
        origin_n = float(tie[4])
        tiles_per_row = (ncols_full + tile_w - 1) // tile_w

        col_min = max(0, math.floor((min_e - origin_e) / scale_x) - 2)
        col_max = min(ncols_full - 1, math.ceil((max_e - origin_e) / scale_x) + 2)
        row_min = max(0, math.floor((origin_n - max_n) / scale_y) - 2)
        row_max = min(nrows_full - 1, math.ceil((origin_n - min_n) / scale_y) + 2)

        tx0, tx1 = col_min // tile_w, col_max // tile_w
        ty0, ty1 = row_min // tile_h, row_max // tile_h

        mosaic_h = (ty1 - ty0 + 1) * tile_h
        mosaic_w = (tx1 - tx0 + 1) * tile_w
        mosaic = np.full((mosaic_h, mosaic_w), CLC_NODATA, dtype=np.int8)
        tile_ids: list[str] = []

        for ty in range(ty0, ty1 + 1):
            for tx in range(tx0, tx1 + 1):
                idx = ty * tiles_per_row + tx
                off = int(page.dataoffsets[idx])
                cnt = int(page.databytecounts[idx])
                tile_ids.append(f"r{ty}_c{tx}")
                if cnt == 0:
                    continue
                comp = _http_range_get(cog_url, off, off + cnt - 1)
                raw = decode_tiff_lzw(comp)
                tile_arr = np.frombuffer(raw, dtype=np.int8).reshape(tile_h, tile_w)
                r0 = (ty - ty0) * tile_h
                c0 = (tx - tx0) * tile_w
                mosaic[r0 : r0 + tile_h, c0 : c0 + tile_w] = tile_arr

    # Crop tightly to AOI in EPSG:3035 pixel indices
    sub_r0 = row_min - ty0 * tile_h
    sub_r1 = row_max - ty0 * tile_h + 1
    sub_c0 = col_min - tx0 * tile_w
    sub_c1 = col_max - tx0 * tile_w + 1
    subset = mosaic[sub_r0:sub_r1, sub_c0:sub_c1].copy()

    meta: dict[str, Any] = {
        "origin_e": origin_e + col_min * scale_x,
        "origin_n": origin_n - row_min * scale_y,
        "scale_x": scale_x,
        "scale_y": scale_y,
        "shape": list(subset.shape),
        "crs": "EPSG:3035",
        "nodata": CLC_NODATA,
        "cog_url": cog_url,
        "tile_ids": tile_ids,
    }
    np.savez_compressed(cache_npz, clc=subset)
    cache_meta.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return subset, meta


def mask_outside_wgs84_bbox(
    clc: Any, meta: dict[str, Any], bbox: tuple[float, float, float, float]
) -> Any:
    """Return a boolean array marking pixels whose centers lie inside WGS84 `bbox`."""
    import numpy as np

    west, south, east, north = bbox
    nrows, ncols = clc.shape
    origin_e = float(meta["origin_e"])
    origin_n = float(meta["origin_n"])
    sx = float(meta["scale_x"])
    sy = float(meta["scale_y"])

    inside = np.zeros((nrows, ncols), dtype=bool)
    # Sample centers row-by-row using exact inverse LAEA
    for r in range(nrows):
        n_m = origin_n - (r + 0.5) * sy
        for c in range(ncols):
            e_m = origin_e + (c + 0.5) * sx
            lon, lat = epsg3035_to_wgs84(e_m, n_m)
            if west <= lon <= east and south <= lat <= north:
                inside[r, c] = True
    return inside


def build_landcover_masks(
    output_path: Path,
    *,
    raw_dir: Path,
    bbox: tuple[float, float, float, float] = TULCEA_AOI_BBOX,
) -> dict[str, Any]:
    """Generate `data/processed/geo/landcover_masks.geojson` from real CORINE 2018 COG."""
    import numpy as np

    clc, meta = fetch_clc2018_aoi_raster(bbox=bbox, raw_dir=raw_dir)
    in_aoi = mask_outside_wgs84_bbox(clc, meta, bbox)

    total_aoi_px = int(in_aoi.sum())
    nodata_mask = in_aoi & ((clc == CLC_NODATA) | (clc <= 0))
    valid_mask = in_aoi & ~nodata_mask
    nodata_px = int(nodata_mask.sum())
    valid_px = int(valid_mask.sum())

    origin_e = float(meta["origin_e"])
    origin_n = float(meta["origin_n"])
    sx = float(meta["scale_x"])
    sy = float(meta["scale_y"])
    pixel_area_ha = (sx * sy) / 10_000.0  # 100 m x 100 m = 1.0 ha

    def _corner_to_xy(col_c: float, row_c: float) -> tuple[float, float]:
        return origin_e + col_c * sx, origin_n - row_c * sy

    west, south, east, north = bbox

    def _xy_to_clamped_lonlat(e_m: float, n_m: float) -> tuple[float, float]:
        lon, lat = epsg3035_to_wgs84(e_m, n_m)
        return max(west, min(east, lon)), max(south, min(north, lat))

    features: list[dict[str, Any]] = []
    counts_by_class: dict[str, int] = {}
    area_ha_by_class: dict[str, float] = {}

    for spec in CLC_MASK_DEFINITIONS:
        cls_name = spec["mask_class"]
        codes = np.array(spec["grid_codes"], dtype=np.int8)
        # Guardrail 1: ONLY observed valid pixels inside AOI; NEVER fill nodata
        binary = valid_mask & np.isin(clc, codes)
        polygons = polygonize_mask(
            binary,
            _corner_to_xy,
            _xy_to_clamped_lonlat,
            min_pixels=spec["min_pixels"],
            simplify_epsilon=spec["simplify_m"],
            min_hole_area=25.0 * 10_000.0,  # Keep interior holes >= 25 ha MMU
            coord_decimals=5,
            max_components=spec["max_components"],
        )
        counts_by_class[cls_name] = len(polygons)
        total_cls_ha = 0.0
        for idx, poly in enumerate(polygons, start=1):
            area_ha = round(poly["pixel_count"] * pixel_area_ha, 1)
            total_cls_ha += area_ha
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "id": f"clc2018-{cls_name.lower()}-{idx:03d}",
                        "mask_class": cls_name,
                        "clc_codes": list(spec["clc_codes"]),
                        "label_ro": spec["label_ro"],
                        "acoustic_role_ro": spec["acoustic_role_ro"],
                        "area_ha": area_ha,
                        "native_resolution_m": CLC_RES_M,
                        "mmu_ha": CLC_MMU_HA,
                        "provenance": "OBSERVED",
                        "license": "Copernicus Land Monitoring Service (EEA/EU)",
                        "attribution": "CORINE Land Cover 2018 © EEA/UE",
                    },
                    "geometry": poly["geometry"],
                }
            )
        area_ha_by_class[cls_name] = round(total_cls_ha, 1)

    generated_ts = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    valid_ratio = round(valid_px / total_aoi_px, 4) if total_aoi_px else 0.0

    geojson: dict[str, Any] = {
        "type": "FeatureCollection",
        "name": "orbweaver_clc2018_landcover_masks",
        "bbox": [west, south, east, north],
        "properties": {
            "provenance": "OBSERVED",
            "native_resolution_m": CLC_RES_M,
            "mmu_ha": CLC_MMU_HA,
            "native_resolution_label": "100 m, 25 ha MMU (CORINE Land Cover 2018)",
            "dataset_reference_year": 2018,
            "dataset_release": "CORINE Land Cover 2018 v2020_20u1 (EEA/EU, EPSG:3035 COG)",
            "source_stac": CLC2018_STAC_COLLECTION,
            "generated_ts": generated_ts,
            "bbox": [west, south, east, north],
            "nodata_policy": "masked_omitted_no_fabrication",
            "aoi_pixel_count": total_aoi_px,
            "valid_pixel_count": valid_px,
            "nodata_pixel_count": nodata_px,
            "valid_coverage_ratio": valid_ratio,
            "nodata_note_ro": (
                "Acoperirea EEA CORINE Land Cover 2018 se oprește la frontiera Dunării (UE/EEA-39); "
                f"cei {nodata_px} pixeli fără date (nordul Dunării / Ucraina) sunt mascați onest ca "
                "nodata și nu sunt fabricați sau interpolați."
            ),
            "feature_count": len(features),
            "counts_by_class": counts_by_class,
            "area_ha_by_class": area_ha_by_class,
            "license": "Copernicus Land Monitoring Service (EEA/EU)",
            "attribution": "CORINE Land Cover 2018 © EEA/UE",
        },
        "features": features,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(geojson, ensure_ascii=False, separators=(",", ":")) + "\n"
    raw_bytes = serialized.encode("utf-8")
    if len(raw_bytes) > MAX_SINGLE_GEO_FILE_BYTES:
        raise ValueError(
            f"landcover_masks.geojson exceeds 2 MB limit ({len(raw_bytes)} bytes)"
        )
    output_path.write_bytes(raw_bytes)
    return geojson
