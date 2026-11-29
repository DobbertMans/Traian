"""Unit tests for OrbWeaver P3 Audio Lab (wire protocol, FFT bench test, feature extractor, firewall).

Run directly with stdlib Python (no pytest required):
    python3 audio_lab/tests/test_audio_lab.py
"""

from __future__ import annotations

import csv
import json
import math
import struct
import sys
import tempfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
AUDIO_LAB_DIR = REPO_ROOT / "audio_lab"
if str(AUDIO_LAB_DIR) not in sys.path:
    sys.path.insert(0, str(AUDIO_LAB_DIR))

import bench_test as bt
import eval_classifier as ec
import feature_extractor as fe


def test_crc8_matches_contract_and_cpp() -> None:
    # Exact cross-language check against firmware/tests/test_protocol.cpp
    assert bt.crc8(b"123456789") == 0xF4
    assert bt.crc8(b"") == 0x00

    # 0x03 HELLO wire bytes: 0xA5 0x5A 0x03 0x04 0x00 0x00 0x02 0x00 0x02 <crc>
    hello_wire = bt.encode_frame(bt.FRAME_HELLO, bytes([0, 2, 0, 2]))
    assert len(hello_wire) == 10
    assert hello_wire[:5] == bytes([0xA5, 0x5A, 0x03, 0x04, 0x00])
    assert hello_wire[-1] == bt.crc8(hello_wire[2:-1])


def test_stream_parser_handles_noise_crc_errors_and_all_frame_types() -> None:
    parser = bt.FrameStreamParser()
    ping = bt.build_ping_frame()
    alert = bt.build_alert_frame(2, "T1 DRONE f0=172Hz")
    status_payload = struct.pack("<BHHhhhhHI B", 1, 1023, 450, -125, 42, 1004, 185, 620, 101325, 3)
    status = bt.encode_frame(bt.FRAME_STATUS, status_payload)

    # Corrupt copy of ping
    bad_ping = bytearray(ping)
    bad_ping[-1] ^= 0x01

    stream = b"\x00\xff\xa5" + bytes(bad_ping) + b"\xa5" + ping + alert + status
    # Feed byte-by-byte to stress incremental framing
    got = []
    for b in stream:
        got.extend(parser.feed(bytes([b])))

    assert parser.crc_errors == 1
    assert [f.frame_type for f in got] == [bt.FRAME_PING, bt.FRAME_ALERT, bt.FRAME_STATUS]
    st = bt.parse_status_payload(got[2].payload)
    assert st["button"] == 1
    assert st["pot"] == 1023
    assert st["accel_x_mg"] == -125
    assert st["temp_c"] == 18.5
    assert st["rh_pct"] == 62.0
    assert st["pressure_pa"] == 101325
    assert st["tamper_accel"] is True and st["tamper_light"] is True


def test_simulated_200hz_and_440hz_bench_passes() -> None:
    rep = bt.run_simulated_bench()
    assert rep["provenance"] == "HYPOTHETICAL"
    assert rep["crc_errors"] == 0
    assert rep["decision"]["bench_passed"] is True
    assert rep["decision"]["primary_source"] == "grove"
    assert abs(rep["tone_200hz"]["freq_err_hz"]) <= 4.0
    assert abs(rep["tone_440hz"]["freq_err_hz"]) <= 4.0
    assert rep["tone_200hz"]["fundamental_snr_db"] >= 15.0
    assert rep["tone_440hz"]["fundamental_snr_db"] >= 15.0
    # Half-wave clipping must visibly generate 2f0 harmonic (proves LM358 model accuracy)
    assert rep["tone_200hz"]["harmonics_snr_db"]["2f0"] >= 8.0


def test_bench_fallback_decision_on_noise_only() -> None:
    noise = bt.simulate_grove_tone_u8(200.0, duration_s=1.0, amplitude=0.0, noise_std=6.0, seed=7)
    t200 = bt.analyze_tone_capture(noise, 200.0)
    t440 = bt.analyze_tone_capture(noise, 440.0)
    dec = bt.decide_primary_source(t200, t440, drop_rate=0.0)
    assert dec["bench_passed"] is False
    assert dec["primary_source"] == "mic"


def test_feature_extractor_matches_classification_schema_bounds() -> None:
    # Synthesize a steady 160 Hz harmonic comb (like piston/propeller proxy)
    n = 8_000
    samples = []
    for i in range(n):
        t = i / fe.SAMPLE_RATE_HZ
        v = sum((1.0 / h) * math.sin(2.0 * math.pi * 160.0 * h * t) for h in range(1, 6))
        samples.append(v)

    feats = fe.extract_clip_features(samples)
    assert feats["f0_hz"] is not None
    assert abs(feats["f0_hz"] - 160.0) <= 5.0
    assert feats["harmonic_count"] >= 3
    assert 0.0 <= feats["harmonicity"] <= 1.0
    assert 0.0 <= feats["spectral_flatness"] <= 1.0
    assert feats["spectral_flatness"] < 0.25  # tonal signal has low flatness
    assert feats["f0_stability_hz"] >= 0.0
    assert feats["band_ratio"] > 1.0

    # Verify decimation to 512 bins
    _, db = fe.compute_spectrum_power_and_db(samples[: fe.FFT_SIZE])
    bins_512 = fe.decimate_to_512_bins(db)
    assert len(bins_512) == 512


def test_wav_generation_and_manifest_firewall() -> None:
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)
        wavs = bt.generate_test_wavs(tmp)
        assert len(wavs) == 3
        mono_200 = fe.read_wav_mono_8k(wavs[0])
        assert len(mono_200) >= 8_000
        f200 = fe.extract_clip_features(mono_200[:8_000])
        assert f200["f0_hz"] is not None and abs(f200["f0_hz"] - 200.0) <= 5.0
        mono_piston = fe.read_wav_mono_8k(wavs[2])
        fpiston = fe.extract_clip_features(mono_piston[:16_000])
        assert fpiston["f0_hz"] is not None and abs(fpiston["f0_hz"] - 140.0) <= 6.0
        assert fpiston["harmonic_count"] >= 4

    errs = fe.validate_clips_manifest(AUDIO_LAB_DIR / "clips_manifest.json", REPO_ROOT)
    assert errs == [], f"Unexpected manifest errors: {errs}"


def test_gate2_committed_clips_manifest_and_bench_report() -> None:
    manifest = json.loads((AUDIO_LAB_DIR / "clips_manifest.json").read_text(encoding="utf-8"))
    clips = manifest.get("clips", [])
    assert len(clips) >= 3, "Gate 2 requires >= 3 committed <1 MB clips in clips_manifest.json"
    classes = {c["class"] for c in clips}
    assert classes == {"CLEAR", "GROUND_TRAFFIC", "DRONE"}
    splits = {c["split"] for c in clips}
    assert {"train", "val"}.issubset(splits)
    for c in clips:
        for req in ("path", "class", "session_id", "source", "sha256", "duration_s", "bytes"):
            assert req in c, f"Missing required manifest field {req}"
        assert 0 < c["bytes"] < fe.MAX_COMMITTED_CLIP_BYTES

    report_md = (AUDIO_LAB_DIR / "bench_test_report.md").read_text(encoding="utf-8")
    assert "Provenance:" in report_md
    assert "Active Demo Primary-Source Decision:" in report_md
    assert "200 Hz" in report_md and "440 Hz" in report_md


def test_gate2_session_split_csv_and_confusion_matrix() -> None:
    csv_path = AUDIO_LAB_DIR / "features_session_split.csv"
    cm_path = AUDIO_LAB_DIR / "confusion_matrix.json"
    assert csv_path.exists()
    assert cm_path.exists()

    # Re-evaluate in-memory (no disk mutation) and verify parity with committed JSON
    fresh = ec.evaluate_session_split(csv_path, out_json=None)
    committed = json.loads(cm_path.read_text(encoding="utf-8"))
    assert committed["lab_only"] is True
    assert committed["provenance"] == "MODELED"
    assert committed["zero_session_leakage"] is True
    assert set(committed["train_sessions"]).isdisjoint(set(committed["val_sessions"]))
    assert committed["confusion_matrix"] == fresh["confusion_matrix"]
    assert committed["accuracy"] >= 0.80

    # Verify exported model table for P2 Rust backend
    model = committed["exported_model"]
    assert model["classes"] == ["CLEAR", "GROUND_TRAFFIC", "DRONE"]
    n_feat = len(model["feature_names"])
    assert len(model["means"]) == n_feat
    assert len(model["stds"]) == n_feat
    assert len(model["weights"]) == 3
    assert all(len(row) == n_feat for row in model["weights"])
    assert len(model["biases"]) == 3
    # Physics sanity: DRONE weight on f0_stability_hz must be negative (steadier f0 -> DRONE)
    stab_idx = model["feature_names"].index("f0_stability_hz")
    assert model["weights"][2][stab_idx] < 0.0

    # Verify session-leakage guard rejects overlapping train/val session IDs
    with tempfile.TemporaryDirectory() as td:
        leaky_csv = Path(td) / "leaky.csv"
        rows = list(csv.DictReader(csv_path.open("r", encoding="utf-8", newline="")))
        rows[-1]["session_id"] = rows[0]["session_id"]
        with leaky_csv.open("w", encoding="utf-8", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
        raised = False
        try:
            ec.evaluate_session_split(leaky_csv, out_json=None)
        except ValueError:
            raised = True
        assert raised, "eval_classifier.py must reject overlapping train/val sessions"


def test_hps_octave_guard_keeps_drone_f0_stable() -> None:
    # 8-harmonic steady 142 Hz drone proxy must not suffer octave-doubling f0 jumps
    samples = []
    for i in range(16_000):
        t = i / fe.SAMPLE_RATE_HZ
        v = sum((1.15 if 2 <= h <= 5 else 1.0) / (h ** 0.72) * math.sin(2.0 * math.pi * 142.0 * h * t) for h in range(1, 9))
        samples.append(v)
    feats = fe.extract_clip_features(samples)
    assert feats["f0_hz"] is not None and abs(feats["f0_hz"] - 142.0) <= 5.0
    assert feats["harmonic_count"] >= 6
    assert feats["f0_stability_hz"] <= 4.0


def test_verify_peripherals_simulated_happy_path_and_checklist() -> None:
    summary = bt.run_simulated_verify_peripherals()
    assert summary["provenance"] == "HYPOTHETICAL"
    assert summary["passed"] is True
    assert summary["hello_ok"] is True
    assert summary["hello"]["fw_major"] == 0
    assert summary["hello"]["fw_minor"] == 2
    assert summary["status_rate_ok"] is True
    assert 8.0 <= summary["status_hz"] <= 12.5
    assert summary["crc_ok"] is True
    assert summary["alerts_ok"] is True
    assert [a["level"] for a in summary["alerts_sent"]] == [0, 1, 2, 0]
    assert summary["pot"]["stable_vs_ui_slider"] is True
    assert summary["accel"]["plausible_1g"] is True
    assert summary["env"]["temp_plausible"] is True
    assert summary["env"]["rh_plausible"] is True
    assert summary["env"]["pressure_present"] is True

    checklist = bt.format_peripherals_checklist(summary)
    assert "PASS — BOARD READY FOR STAGE" in checklist
    assert "0 -> 1 -> 2 -> 0" in checklist
    assert "0x03 HELLO" in checklist
    assert "0x02 STATUS rate" in checklist


def test_verify_peripherals_fails_cleanly_without_hello() -> None:
    class _SilentPort:
        def __init__(self) -> None:
            self._t = 0.0
            self.writes: list[bytes] = []

        def clock(self) -> float:
            return self._t

        def write(self, data: bytes) -> int:
            self.writes.append(data)
            return len(data)

        def read(self, _n: int) -> bytes:
            self._t += 0.5
            return b""

    port = _SilentPort()
    summary = bt.verify_peripherals_stream(
        port,
        step_duration_s=0.5,
        hello_timeout_s=1.0,
        clock_fn=port.clock,
        verbose=False,
        provenance="HYPOTHETICAL",
    )
    assert summary["passed"] is False
    assert summary["hello_ok"] is False
    assert summary["status_frames"] == 0
    assert [a["level"] for a in summary["alerts_sent"]] == [0, 1, 2, 0]
    assert "FAIL" in bt.format_peripherals_checklist(summary)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"PASS: {name}")
    print("All audio_lab unit tests passed.")
