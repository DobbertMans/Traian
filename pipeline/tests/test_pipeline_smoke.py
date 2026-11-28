import sys
from pathlib import Path

PIPELINE_SRC = Path(__file__).resolve().parents[1] / "src"
if str(PIPELINE_SRC) not in sys.path:
    sys.path.insert(0, str(PIPELINE_SRC))

from orbweaver_pipeline import CLC_MMU_HA, CLC_RES_M, COPERNICUS_DEM_RES_M
from orbweaver_pipeline.manifest_helper import (
    MAX_TOTAL_GEO_BYTES,
    load_manifest,
    sha256_file,
    verify_geo_size_budget,
)

REPO_ROOT = Path(__file__).resolve().parents[2]


def test_eo_native_resolution_constants():
    assert COPERNICUS_DEM_RES_M == 30
    assert CLC_RES_M == 100
    assert CLC_MMU_HA == 25


def test_committed_geo_files_respect_budget_and_manifest_sha():
    geo_dir = REPO_ROOT / "data" / "processed" / "geo"
    total_bytes, oversized = verify_geo_size_budget(geo_dir)
    assert not oversized, f"Geo artifacts exceed 2 MB limit: {oversized}"
    assert total_bytes <= MAX_TOTAL_GEO_BYTES

    manifest = load_manifest(REPO_ROOT / "data" / "processed" / "manifest.json")
    for entry in manifest["artifacts"]:
        if entry["status"] in ("DEMO_FIXTURE_ONLY", "REAL_PROCESSED"):
            target = REPO_ROOT / entry["path"]
            assert target.exists(), f"Missing registered artifact: {entry['path']}"
            assert sha256_file(target) == entry["sha256"]
