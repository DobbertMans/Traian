"""OrbWeaver EO / GIS offline data pipeline (owned by P4)."""

from __future__ import annotations

__all__ = [
    "CLC_MMU_HA",
    "CLC_RES_M",
    "COPERNICUS_DEM_RES_M",
    "TULCEA_AOI_BBOX",
]

# Native EO product resolutions (Guardrail 1: EO Resolution & Quality Honesty)
COPERNICUS_DEM_RES_M = 30
CLC_RES_M = 100
CLC_MMU_HA = 25

# Tulcea County + Isaccea -> Tulcea Danube corridor + Măcin–Babadag relief AOI
# Format: (west_lon, south_lat, east_lon, north_lat) in WGS84 (EPSG:4326)
TULCEA_AOI_BBOX: tuple[float, float, float, float] = (28.10, 44.85, 29.10, 45.45)
