"""OrbWeaver Day-0 Contract, Guardrail, Leak-Guard & Acceptance Stub Test Suite.

Runs under pytest (preferred) or standalone Python (`python3 tests/test_contracts_and_guards.py`).
"""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

try:
    import pytest
except ImportError:  # pragma: no cover - fallback when pytest is not installed
    pytest = None

try:
    import jsonschema
    from referencing import Registry, Resource
except ImportError:  # pragma: no cover
    jsonschema = None
    Registry = None
    Resource = None

try:
    import yaml
except ImportError:  # pragma: no cover
    yaml = None

REPO_ROOT = Path(__file__).resolve().parents[1]
SCHEMAS_DIR = REPO_ROOT / "contracts" / "schemas"
FIXTURES_DIR = REPO_ROOT / "contracts" / "fixtures"
INVALID_DIR = FIXTURES_DIR / "invalid"

FORBIDDEN_AUDIO_EXTS = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac"}
FORBIDDEN_RASTER_EXTS = {
    ".tif",
    ".tiff",
    ".jp2",
    ".zip",
    ".tar",
    ".gz",
    ".tgz",
    ".nc",
    ".hdf",
    ".hdf5",
    ".gpkg",
    ".shp",
}
FORBIDDEN_CLAIM_PATTERNS = [
    r"nanosecond\s+sync\s+is\s+required",
    r"osnma\s+protects\s+against\s+jamming",
    r"cars\s+have\s+no\s+harmonics",
    r"kin[eé]is\s+carries\s+alerts",
    r"sky\s+fortress\s+uses\s+phones",
    r"recognis(?:es|ing)\s+shahed\s+drones",
    r"integrates\s+ro-?alert",
]


def _build_schema_registry():
    assert jsonschema is not None and Registry is not None and Resource is not None
    resources = []
    for schema_file in sorted(SCHEMAS_DIR.glob("*.schema.json")):
        data = json.loads(schema_file.read_text(encoding="utf-8"))
        res = Resource.from_contents(data)
        resources.append((data["$id"], res))
        resources.append((schema_file.name, res))
    return Registry().with_resources(resources)


def _validate_against_schema(instance, schema_name: str) -> None:
    schema = json.loads((SCHEMAS_DIR / schema_name).read_text(encoding="utf-8"))
    if jsonschema is None:
        # Minimal structural fallback if jsonschema isn't installed in a bare Python env
        assert isinstance(instance, dict)
        return
    registry = _build_schema_registry()
    validator_cls = jsonschema.validators.validator_for(schema)
    validator_cls.check_schema(schema)
    validator = validator_cls(schema, registry=registry)
    validator.validate(instance)


def test_symlinks_point_to_agents_md() -> None:
    for link_name in ("CLAUDE.md", "GEMINI.md"):
        link_path = REPO_ROOT / link_name
        assert link_path.is_symlink(), f"{link_name} must be a symlink to AGENTS.md"
        assert link_path.readlink() == Path("AGENTS.md")


def test_all_json_schemas_are_valid_draft_2020_12() -> None:
    schema_files = sorted(SCHEMAS_DIR.glob("*.schema.json"))
    assert len(schema_files) >= 13
    for sf in schema_files:
        data = json.loads(sf.read_text(encoding="utf-8"))
        assert data.get("$schema") == "https://json-schema.org/draft/2020-12/schema"
        if jsonschema is not None:
            jsonschema.Draft202012Validator.check_schema(data)


def test_valid_fixtures_and_content_match_schemas() -> None:
    # Arrays
    for node in json.loads((FIXTURES_DIR / "nodes.json").read_text(encoding="utf-8")):
        _validate_against_schema(node, "node_status.schema.json")

    for alert in json.loads((FIXTURES_DIR / "alerts.json").read_text(encoding="utf-8")):
        _validate_against_schema(alert, "alert.schema.json")

    for ev in json.loads((FIXTURES_DIR / "security_events.json").read_text(encoding="utf-8")):
        _validate_against_schema(ev, "security_event.schema.json")

    # Single objects
    single_map = {
        "spectrum_clear.json": "spectrum_frame.schema.json",
        "spectrum_ground_traffic.json": "spectrum_frame.schema.json",
        "spectrum_drone.json": "spectrum_frame.schema.json",
        "classification_clear.json": "classification.schema.json",
        "classification_ground_traffic.json": "classification.schema.json",
        "classification_drone.json": "classification.schema.json",
        "env_reading.json": "env_reading.schema.json",
        "detection_event.json": "detection_event.schema.json",
        "track.json": "track.schema.json",
        "signed_node_message.json": "signed_node_message.schema.json",
        "osnma_demo.json": "osnma_demo.schema.json",
        "story.json": "story_content.schema.json",
        "security.json": "security_content.schema.json",
    }
    for fname, schema_name in single_map.items():
        data = json.loads((FIXTURES_DIR / fname).read_text(encoding="utf-8"))
        _validate_against_schema(data, schema_name)

    # Content files owned by P5 / P6
    _validate_against_schema(
        json.loads((REPO_ROOT / "content" / "story" / "story.json").read_text(encoding="utf-8")),
        "story_content.schema.json",
    )
    _validate_against_schema(
        json.loads(
            (REPO_ROOT / "content" / "security" / "security.json").read_text(encoding="utf-8")
        ),
        "security_content.schema.json",
    )

    # WebSocket replay JSONL
    replay_lines = [
        line
        for line in (FIXTURES_DIR / "ws_replay_drone_pass.jsonl")
        .read_text(encoding="utf-8")
        .splitlines()
        if line.strip()
    ]
    assert len(replay_lines) >= 15
    for line in replay_lines:
        _validate_against_schema(json.loads(line), "ws_envelope.schema.json")


def test_invalid_fixtures_fail_json_schema_validation() -> None:
    if jsonschema is None:
        return
    cases = [
        ("alert_ro_alert_recipient.json", "alert.schema.json"),
        ("node_unknown_field.json", "node_status.schema.json"),
        ("spectrum_missing_provenance.json", "spectrum_frame.schema.json"),
        ("spectrum_raw_audio_field.json", "spectrum_frame.schema.json"),
        ("classification_not_lab_only.json", "classification.schema.json"),
        ("alert_t3_without_decision.json", "alert.schema.json"),
        ("osnma_claims_anti_jamming.json", "osnma_demo.schema.json"),
    ]
    for fname, schema_name in cases:
        data = json.loads((INVALID_DIR / fname).read_text(encoding="utf-8"))
        failed = False
        try:
            _validate_against_schema(data, schema_name)
        except jsonschema.ValidationError:
            failed = True
        assert failed, f"Expected {fname} to fail schema {schema_name}"


def test_openapi_yaml_syntax_and_paths() -> None:
    api_text = (REPO_ROOT / "contracts" / "api.yaml").read_text(encoding="utf-8")
    assert "openapi: 3.1.0" in api_text
    if yaml is not None:
        doc = yaml.safe_load(api_text)
        assert doc["openapi"] == "3.1.0"
        for required_path in (
            "/health",
            "/api/config",
            "/api/nodes",
            "/api/alerts",
            "/api/alerts/{alert_id}/decision",
            "/api/calibrate",
            "/api/sensitivity",
            "/api/demo/inject",
            "/api/osnma/demo",
            "/ws/live",
        ):
            assert required_path in doc["paths"]


def test_manifest_sha256_and_geo_size_limits() -> None:
    manifest_path = REPO_ROOT / "data" / "processed" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    max_single = manifest["max_single_file_bytes"]
    max_total = manifest["max_total_geo_bytes"]
    total_geo = 0
    for item in manifest["artifacts"]:
        if item["status"] in ("DEMO_FIXTURE_ONLY", "REAL_PROCESSED"):
            target = REPO_ROOT / item["path"]
            assert target.exists(), f"Missing manifest file: {item['path']}"
            raw = target.read_bytes()
            assert len(raw) <= max_single
            assert hashlib.sha256(raw).hexdigest() == item["sha256"]
            total_geo += len(raw)
    assert total_geo <= max_total


def test_git_leak_guard() -> None:
    tracked = subprocess.check_output(
        ["git", "ls-files"], cwd=REPO_ROOT, text=True
    ).splitlines()
    clips_manifest = json.loads(
        (REPO_ROOT / "audio_lab" / "clips_manifest.json").read_text(encoding="utf-8")
    )
    registered_clips = {c.get("path") for c in clips_manifest.get("clips", [])}

    for rel in tracked:
        p = Path(rel)
        name = p.name
        ext = p.suffix.lower()
        assert not (name == ".env" or name.startswith(".env.") and name != ".env.example"), (
            f"Leak-guard: secret env file tracked: {rel}"
        )
        assert not rel.startswith("audio_lab/raw/"), f"Leak-guard: raw audio tracked: {rel}"
        assert not rel.startswith("data/raw/"), f"Leak-guard: raw EO data tracked: {rel}"
        assert ext not in FORBIDDEN_RASTER_EXTS, f"Leak-guard: raw raster/archive tracked: {rel}"
        if ext in FORBIDDEN_AUDIO_EXTS:
            assert rel.startswith("audio_lab/committed/"), (
                f"Leak-guard: audio file outside audio_lab/committed/: {rel}"
            )
            full = REPO_ROOT / rel
            assert full.stat().st_size < 1_048_576, f"Leak-guard: audio clip >= 1 MB: {rel}"
            assert rel in registered_clips, (
                f"Leak-guard: committed audio clip missing from clips_manifest.json: {rel}"
            )


def test_forbidden_claims_guardrail() -> None:
    scan_dirs = [
        REPO_ROOT / "content",
        REPO_ROOT / "frontend" / "src",
        REPO_ROOT / "pitch",
        REPO_ROOT / "docs" / "security",
        REPO_ROOT / "docs" / "legal",
        REPO_ROOT / "docs" / "taikai",
    ]
    for base in scan_dirs:
        if not base.exists():
            continue
        for f in base.rglob("*"):
            if not f.is_file() or f.suffix.lower() not in {".json", ".md", ".ts", ".tsx", ".txt"}:
                continue
            text = f.read_text(encoding="utf-8", errors="ignore").lower()
            for pattern in FORBIDDEN_CLAIM_PATTERNS:
                assert not re.search(pattern, text), (
                    f"Forbidden claim ({pattern}) matched in {f.relative_to(REPO_ROOT)}"
                )


# ---------------------------------------------------------------------------
# Strict Acceptance Tests (All 6 stations promoted to strict CI!)
# ---------------------------------------------------------------------------


def test_acceptance_p2_serial_and_dsp_modules() -> None:
    for rel in ("serial.rs", "dsp.rs", "live.rs", "security.rs", "integrity.rs", "classifier.rs", "tiers.rs", "osnma.rs"):
        assert (REPO_ROOT / "backend" / "src" / rel).exists(), f"Missing backend/src/{rel}"


def test_acceptance_p3_firmware_and_bench_harness() -> None:
    assert (REPO_ROOT / "firmware" / "orbweaver_node" / "orbweaver_protocol.h").exists()
    assert (REPO_ROOT / "audio_lab" / "bench_test.py").exists()
    assert (REPO_ROOT / "audio_lab" / "bench_test_report.md").exists()


def test_acceptance_p3_bench_test_and_clips() -> None:
    manifest = json.loads(
        (REPO_ROOT / "audio_lab" / "clips_manifest.json").read_text(encoding="utf-8")
    )
    assert len(manifest.get("clips", [])) >= 3
    assert (REPO_ROOT / "audio_lab" / "confusion_matrix.json").exists()


def test_acceptance_p4_real_eo_geo_products() -> None:
    manifest = json.loads(
        (REPO_ROOT / "data" / "processed" / "manifest.json").read_text(encoding="utf-8")
    )
    by_id = {a["id"]: a for a in manifest["artifacts"]}
    for aid in (
        "tulcea_hillshade",
        "tulcea_hillshade_bounds",
        "landcover_masks",
        "los_screen",
        "objectives",
        "corridor",
        "nodes_illustrative",
        "drone_track_replay",
    ):
        assert by_id[aid]["status"] == "REAL_PROCESSED", f"{aid} must be REAL_PROCESSED"
        assert by_id[aid]["sha256"], f"{aid} missing sha256"
    assert by_id["objectives"]["record_count"] >= 50
    assert by_id["landcover_masks"]["record_count"] >= 50
    fixture_nodes = json.loads((FIXTURES_DIR / "nodes.json").read_text(encoding="utf-8"))
    assert 24 <= len(fixture_nodes) <= 30
    assert by_id["nodes_illustrative"]["record_count"] == len(fixture_nodes)
    assert all(n["position_provenance"] == "HYPOTHETICAL" for n in fixture_nodes)
    assert [n["node_id"] for n in fixture_nodes if n["is_live_kit"]] == ["N07"]
    assert by_id["regional_basemap"]["status"] == "REAL_PROCESSED"
    assert by_id["regional_basemap"]["bytes"] <= 250 * 1024


def test_acceptance_p5_security_and_legal_docs() -> None:
    assert (REPO_ROOT / "docs" / "security" / "threat_model.md").exists()
    assert (REPO_ROOT / "docs" / "security" / "jury_qa.md").exists()
    assert (REPO_ROOT / "docs" / "legal" / "institutional_mapping.md").exists()
    dpia = (REPO_ROOT / "docs" / "legal" / "gdpr_dpia_outline.md").read_text(encoding="utf-8")
    assert "Saint-Étienne" in dpia and "Antwerp" in dpia


def test_acceptance_p6_pitch_and_taikai() -> None:
    assert (REPO_ROOT / "pitch" / "deck_outline.md").exists()
    assert (REPO_ROOT / "docs" / "taikai" / "submission_draft.md").exists()
    story = json.loads(
        (REPO_ROOT / "content" / "story" / "story.json").read_text(encoding="utf-8")
    )
    assert len(story.get("steps", [])) >= 8


if __name__ == "__main__":
    # Standalone runner when pytest is unavailable
    for name, fn in list(globals().items()):
        if name.startswith("test_") and not name.startswith("test_acceptance_") and callable(fn):
            fn()
            print(f"PASS: {name}")
    print("All standalone contract & guardrail checks passed.")
