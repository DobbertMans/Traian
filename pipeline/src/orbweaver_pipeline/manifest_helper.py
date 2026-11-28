"""Helpers for verifying EO/GIS artifacts against OrbWeaver size and honesty guardrails."""

from __future__ import annotations

import hashlib
import json
import struct
from pathlib import Path
from typing import Any

MAX_SINGLE_GEO_FILE_BYTES = 2 * 1024 * 1024
MAX_TOTAL_GEO_BYTES = 10 * 1024 * 1024
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_geo_size_budget(geo_dir: Path) -> tuple[int, list[str]]:
    """Return total bytes and any files exceeding the 2 MB single-file limit."""
    total = 0
    oversized: list[str] = []
    if not geo_dir.exists():
        return 0, []
    for item in sorted(geo_dir.iterdir()):
        if not item.is_file() or item.name.startswith("."):
            continue
        size = item.stat().st_size
        total += size
        if size > MAX_SINGLE_GEO_FILE_BYTES:
            oversized.append(f"{item.name} ({size} bytes > {MAX_SINGLE_GEO_FILE_BYTES})")
    return total, oversized


def load_manifest(manifest_path: Path) -> dict[str, Any]:
    return json.loads(manifest_path.read_text(encoding="utf-8"))


def read_png_ihdr(path: Path) -> dict[str, int]:
    """Parse PNG signature and IHDR metadata using Python stdlib only."""
    header = path.read_bytes()[:33]
    if len(header) < 33 or header[:8] != PNG_SIGNATURE:
        raise ValueError(f"Not a valid PNG file: {path}")
    chunk_len, chunk_type = struct.unpack(">I4s", header[8:16])
    if chunk_type != b"IHDR" or chunk_len != 13:
        raise ValueError(f"Unexpected PNG IHDR chunk in {path}: {chunk_type!r} ({chunk_len})")
    width, height, bit_depth, color_type, compression, filter_method, interlace = struct.unpack(
        ">IIBBBBB", header[16:29]
    )
    return {
        "width": width,
        "height": height,
        "bit_depth": bit_depth,
        "color_type": color_type,
        "compression": compression,
        "filter_method": filter_method,
        "interlace": interlace,
    }


def summarize_geo_artifacts(geo_dir: Path) -> list[dict[str, Any]]:
    """Return SHA-256, byte size, and record count summary for every file in geo_dir.

    Used by P4 to report exact metadata for P1 to register in data/processed/manifest.json.
    """
    summary: list[dict[str, Any]] = []
    if not geo_dir.exists():
        return summary
    for item in sorted(geo_dir.iterdir()):
        if not item.is_file() or item.name.startswith("."):
            continue
        record_count: int | None = None
        if item.suffix.lower() == ".geojson":
            payload = json.loads(item.read_text(encoding="utf-8"))
            record_count = len(payload.get("features", []))
        elif item.suffix.lower() == ".png":
            ihdr = read_png_ihdr(item)
            record_count = ihdr["width"] * ihdr["height"]
        summary.append(
            {
                "name": item.name,
                "bytes": item.stat().st_size,
                "sha256": sha256_file(item),
                "record_count": record_count,
            }
        )
    return summary
