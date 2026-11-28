"""Unit tests for OrbWeaver P3 Audio Lab (wire protocol, FFT bench test, feature extractor, firewall).

Run directly with stdlib Python (no pytest required):
    python3 audio_lab/tests/test_audio_lab.py
"""

from __future__ import annotations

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


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            print(f"PASS: {name}")
    print("All audio_lab unit tests passed.")
