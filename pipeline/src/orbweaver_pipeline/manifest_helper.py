"""Helpers for verifying EO/GIS artifacts against OrbWeaver size and honesty guardrails."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

MAX_SINGLE_GEO_FILE_BYTES = 2 * 1024 * 1024
MAX_TOTAL_GEO_BYTES = 10 * 1024 * 1024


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


def load_manifest(manifest_path: Path) -> dict:
    return json.loads(manifest_path.read_text(encoding="utf-8"))
