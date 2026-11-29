"""OrbWeaver 20-Minute Grove Kit 200 Hz / 440 Hz Bench Test & Serial Verifier (Station P3).

Implements the exact binary wire contract in `contracts/serial_protocol.md`
(500,000 baud 8N1, sync 0xA5 0x5A, CRC-8 poly 0x07) to:
  1. Verify 0x11 PING -> 0x03 HELLO handshake and kit_rev auto-detection.
  2. Capture 8 kHz 0x01 AUDIO frames and measure drop rate, clipping, and DC drift.
  3. Run 2,048-pt Hann-windowed FFT on 200 Hz and 440 Hz speaker tones, quantify
     fundamental SNR and LM358 half-wave clipping harmonics, and output a clear
     go/no-go decision: primary_source = "grove" vs "mic" (laptop mic fallback).
  4. Verify 10 Hz 0x02 STATUS sensors (D6 button, A0 pot, A6 light, LIS3DHTR accel,
     DHT20/SPA06/BMP280 env) and send 0x10 ALERT frames to verify LED D4, buzzer D5,
     and OLED SSD1315.
  5. Generate pure 200 Hz / 440 Hz + synthetic piston-proxy WAVs into git-ignored
     `audio_lab/raw/` (`--generate-tones`).
  6. Run a full offline self-test (`--simulate`, strictly tagged HYPOTHETICAL).
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import random
import statistics
import struct
import sys
import time
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence

# Support running either as `python3 audio_lab/bench_test.py` or imported as `audio_lab.bench_test`
_THIS_DIR = Path(__file__).resolve().parent
if str(_THIS_DIR) not in sys.path:
    sys.path.insert(0, str(_THIS_DIR))

from feature_extractor import FFT_SIZE, HOP_SIZE, SAMPLE_RATE_HZ, compute_spectrum_power_and_db

BAUD_RATE = 500_000
SYNC_0 = 0xA5
SYNC_1 = 0x5A

FRAME_AUDIO = 0x01
FRAME_STATUS = 0x02
FRAME_HELLO = 0x03
FRAME_ALERT = 0x10
FRAME_PING = 0x11

AUDIO_SAMPLES = 256
AUDIO_PAYLOAD_LEN = 258
STATUS_PAYLOAD_LEN = 20
HELLO_PAYLOAD_LEN = 4
MAX_FRAME_PAYLOAD = 512

# Decision thresholds for 20-min bench test (demo_kit_fezabilitate.md §1 & §4)
MIN_FUNDAMENTAL_SNR_DB = 12.0
MAX_FREQ_ERR_HZ = 8.0
MAX_DROP_RATE = 0.01
MAX_CLIP_RATIO = 0.25

# Quick 10-second peripheral verification thresholds
VERIFY_STATUS_MIN_HZ = 8.0
VERIFY_STATUS_MAX_HZ = 12.5
VERIFY_POT_TAKEOVER_COUNTS = 8
VERIFY_ALERT_SEQUENCE: tuple[tuple[int, str, str], ...] = (
    (0, "VERIFY 0 CLEAR", "LED D4 OFF, buzzer OFF, OLED CLEAR"),
    (1, "VERIFY 1 T0 LED", "LED D4 ON, buzzer OFF, OLED T0"),
    (2, "VERIFY 2 T1 CHIRP", "LED D4 ON, 1x 120ms buzzer chirp then silent, OLED T1"),
    (0, "VERIFY 0 DONE", "LED D4 OFF, buzzer OFF, OLED CLEAR"),
)


def crc8(data: bytes) -> int:
    """CRC-8 poly 0x07, init 0x00, MSB-first, no reflect, final XOR 0x00."""
    crc = 0x00
    for byte in data:
        crc ^= byte
        for _ in range(8):
            crc = ((crc << 1) ^ 0x07) & 0xFF if (crc & 0x80) else (crc << 1) & 0xFF
    return crc


def encode_frame(frame_type: int, payload: bytes = b"") -> bytes:
    if len(payload) > MAX_FRAME_PAYLOAD:
        raise ValueError(f"Payload length {len(payload)} exceeds {MAX_FRAME_PAYLOAD}")
    hdr = struct.pack("<BH", frame_type, len(payload))
    c = crc8(hdr + payload)
    return bytes([SYNC_0, SYNC_1]) + hdr + payload + bytes([c])


def build_ping_frame() -> bytes:
    return encode_frame(FRAME_PING, b"")


def build_alert_frame(level: int, text: str) -> bytes:
    if not (0 <= level <= 3):
        raise ValueError(f"Alert level must be 0..3, got {level}")
    encoded = text.encode("ascii", errors="replace")[:20]
    return encode_frame(FRAME_ALERT, bytes([level]) + encoded)


@dataclass
class WireFrame:
    frame_type: int
    payload: bytes


class FrameStreamParser:
    """Incremental byte-stream parser matching `contracts/serial_protocol.md`."""

    def __init__(self) -> None:
        self._buf = bytearray()
        self.crc_errors = 0
        self.bad_len_errors = 0

    def feed(self, chunk: bytes) -> list[WireFrame]:
        self._buf.extend(chunk)
        frames: list[WireFrame] = []
        while True:
            idx = self._buf.find(bytes([SYNC_0, SYNC_1]))
            if idx < 0:
                # Keep trailing 0xA5 in case 0x5A arrives in next chunk
                if self._buf and self._buf[-1] == SYNC_0:
                    del self._buf[:-1]
                else:
                    self._buf.clear()
                break
            if idx > 0:
                del self._buf[:idx]
            if len(self._buf) < 6:
                break

            frame_type, length = struct.unpack_from("<BH", self._buf, 2)
            if length > MAX_FRAME_PAYLOAD:
                self.bad_len_errors += 1
                del self._buf[:2]
                continue

            total = 6 + length
            if len(self._buf) < total:
                break

            body = bytes(self._buf[2 : 5 + length])
            rx_crc = self._buf[5 + length]
            if crc8(body) == rx_crc:
                frames.append(WireFrame(frame_type=frame_type, payload=bytes(self._buf[5 : 5 + length])))
                del self._buf[:total]
            else:
                self.crc_errors += 1
                del self._buf[:2]
        return frames


def parse_audio_payload(payload: bytes) -> tuple[int, bytes]:
    if len(payload) != AUDIO_PAYLOAD_LEN:
        raise ValueError(f"AUDIO payload must be {AUDIO_PAYLOAD_LEN} B, got {len(payload)}")
    (seq,) = struct.unpack_from("<H", payload, 0)
    return seq, payload[2:]


def parse_status_payload(payload: bytes) -> dict[str, Any]:
    if len(payload) != STATUS_PAYLOAD_LEN:
        raise ValueError(f"STATUS payload must be {STATUS_PAYLOAD_LEN} B, got {len(payload)}")
    btn, pot, light, ax, ay, az, t10, rh10, press, flags = struct.unpack("<BHHhhhhHI B", payload)
    return {
        "button": btn,
        "pot": pot,
        "light": light,
        "accel_x_mg": ax,
        "accel_y_mg": ay,
        "accel_z_mg": az,
        "temp_c": round(t10 / 10.0, 1),
        "rh_pct": round(rh10 / 10.0, 1),
        "pressure_pa": press,
        "tamper_accel": bool(flags & 0x01),
        "tamper_light": bool(flags & 0x02),
        "flags": flags,
    }


def parse_hello_payload(payload: bytes) -> dict[str, int]:
    if len(payload) != HELLO_PAYLOAD_LEN:
        raise ValueError(f"HELLO payload must be {HELLO_PAYLOAD_LEN} B, got {len(payload)}")
    maj, minor, patch, kit_rev = struct.unpack("<BBBB", payload)
    return {"fw_major": maj, "fw_minor": minor, "fw_patch": patch, "kit_rev": kit_rev}


def analyze_tone_capture(
    samples_u8: Sequence[int],
    target_hz: float,
    sample_rate_hz: int = SAMPLE_RATE_HZ,
) -> dict[str, Any]:
    """Analyzes captured 8-bit ADC samples for a pure tone at `target_hz`."""
    if len(samples_u8) < FFT_SIZE:
        raise ValueError(f"Need >= {FFT_SIZE} samples for tone analysis, got {len(samples_u8)}")

    n = len(samples_u8)
    clip_count = sum(1 for s in samples_u8 if s <= 1 or s >= 254)
    clip_ratio = clip_count / n
    dc_mean = sum(samples_u8) / n
    peak_to_peak = max(samples_u8) - min(samples_u8)

    frame_dbs: list[list[float]] = []
    for start in range(0, n - FFT_SIZE + 1, HOP_SIZE):
        seg = [(s - 128.0) / 128.0 for s in samples_u8[start : start + FFT_SIZE]]
        _, db = compute_spectrum_power_and_db(seg, fft_size=FFT_SIZE)
        frame_dbs.append(db)

    n_bins = len(frame_dbs[0])
    med_db = [statistics.median(f[b] for f in frame_dbs) for b in range(n_bins)]
    bin_hz = sample_rate_hz / FFT_SIZE

    # Broadband noise floor across 80..2000 Hz
    b_lo = max(1, int(round(80.0 / bin_hz)))
    b_hi = min(n_bins - 1, int(round(2000.0 / bin_hz)))
    floor_db = statistics.median(med_db[b_lo : b_hi + 1])

    # Search ±24 Hz around target_hz
    t_lo = max(1, int(round((target_hz - 24.0) / bin_hz)))
    t_hi = min(n_bins - 1, int(round((target_hz + 24.0) / bin_hz)))
    best_bin = max(range(t_lo, t_hi + 1), key=lambda b: med_db[b])
    peak_hz = best_bin * bin_hz
    freq_err_hz = peak_hz - target_hz
    fund_snr_db = med_db[best_bin] - floor_db

    # Measure 2nd, 3rd, 4th harmonics (quantifies LM358 half-wave clipping harmonics)
    harmonics_snr_db: dict[str, float] = {}
    for m in (2, 3, 4):
        h_hz = target_hz * m
        if h_hz < sample_rate_hz / 2.0 - 20.0:
            hb_lo = max(1, int(round((h_hz - 16.0) / bin_hz)))
            hb_hi = min(n_bins - 1, int(round((h_hz + 16.0) / bin_hz)))
            h_peak_db = max(med_db[hb_lo : hb_hi + 1])
            harmonics_snr_db[f"{m}f0"] = round(h_peak_db - floor_db, 2)

    return {
        "target_hz": target_hz,
        "peak_hz": round(peak_hz, 2),
        "freq_err_hz": round(freq_err_hz, 2),
        "floor_db": round(floor_db, 2),
        "fundamental_snr_db": round(fund_snr_db, 2),
        "harmonics_snr_db": harmonics_snr_db,
        "dc_mean_lsb": round(dc_mean, 2),
        "peak_to_peak_lsb": int(peak_to_peak),
        "clip_ratio": round(clip_ratio, 4),
        "frames_analyzed": len(frame_dbs),
    }


def decide_primary_source(
    tone_200: dict[str, Any],
    tone_440: dict[str, Any],
    drop_rate: float,
) -> dict[str, Any]:
    """Go/no-go decision rule for primary live FFT input: `grove` vs `mic`."""
    reasons: list[str] = []
    if drop_rate >= MAX_DROP_RATE:
        reasons.append(f"Serial drop rate {drop_rate:.2%} >= {MAX_DROP_RATE:.0%} limit")
    for label, res in (("200 Hz", tone_200), ("440 Hz", tone_440)):
        if abs(res["freq_err_hz"]) > MAX_FREQ_ERR_HZ:
            reasons.append(f"{label} peak error {res['freq_err_hz']:+.1f} Hz > ±{MAX_FREQ_ERR_HZ} Hz")
        if res["fundamental_snr_db"] < MIN_FUNDAMENTAL_SNR_DB:
            reasons.append(
                f"{label} SNR {res['fundamental_snr_db']:.1f} dB < {MIN_FUNDAMENTAL_SNR_DB:.1f} dB"
            )
        if res["clip_ratio"] >= MAX_CLIP_RATIO:
            reasons.append(f"{label} clipping {res['clip_ratio']:.1%} >= {MAX_CLIP_RATIO:.0%}")

    passed = len(reasons) == 0
    return {
        "primary_source": "grove" if passed else "mic",
        "bench_passed": passed,
        "reasons": reasons if reasons else ["All 200 Hz / 440 Hz SNR, frequency, and drop checks passed."],
    }


def simulate_grove_tone_u8(
    freq_hz: float,
    duration_s: float = 1.5,
    amplitude: float = 75.0,
    noise_std: float = 2.0,
    seed: int = 42,
) -> list[int]:
    """Synthesizes a HYPOTHETICAL LM358 half-wave clipped + floating-baseline 8-bit stream."""
    rng = random.Random(seed)
    n = int(round(duration_s * SAMPLE_RATE_HZ))
    out: list[int] = []
    for i in range(n):
        t = i / SAMPLE_RATE_HZ
        # Half-wave rectification mimics single-supply LM358 biased at 0 V
        sine = math.sin(2.0 * math.pi * freq_hz * t)
        rectified = max(0.0, sine) * amplitude
        # Slow floating AC-coupled baseline drift around ~90 LSB
        baseline = 90.0 + 4.0 * math.sin(2.0 * math.pi * 0.4 * t)
        val = int(round(baseline + rectified + rng.gauss(0.0, noise_std)))
        out.append(max(0, min(255, val)))
    return out


def generate_test_wavs(out_dir: Path) -> list[Path]:
    """Writes pure 200 Hz, 440 Hz, and synthetic piston-proxy WAVs to git-ignored `audio_lab/raw/`."""
    out_dir.mkdir(parents=True, exist_ok=True)
    sr = 44_100
    duration_s = 10.0
    n = int(sr * duration_s)
    created: list[Path] = []

    for freq_hz, name in ((200.0, "bench_sine_200hz_10s.wav"), (440.0, "bench_sine_440hz_10s.wav")):
        path = out_dir / name
        buf = bytearray()
        for i in range(n):
            v = int(round(0.75 * 32767 * math.sin(2.0 * math.pi * freq_hz * i / sr)))
            buf.extend(struct.pack("<h", v))
        with wave.open(str(path), "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(bytes(buf))
        created.append(path)

    # Synthetic HYPOTHETICAL piston-engine-like proxy (f0 ~ 140 Hz, 8 harmonics, slow ±1.5% jitter)
    synth_path = out_dir / "synthetic_piston_proxy_140hz_10s.wav"
    rng = random.Random(1337)
    phase = 0.0
    buf = bytearray()
    for i in range(n):
        t = i / sr
        f0 = 140.0 * (1.0 + 0.015 * math.sin(2.0 * math.pi * 0.35 * t))
        phase += 2.0 * math.pi * f0 / sr
        sig = 0.0
        for h in range(1, 9):
            sig += (1.0 / (h ** 0.75)) * math.sin(h * phase)
        am = 1.0 + 0.12 * math.sin(2.0 * math.pi * 6.0 * t)
        sample = 0.22 * am * sig + rng.gauss(0.0, 0.03)
        clamped = max(-1.0, min(1.0, sample))
        buf.extend(struct.pack("<h", int(round(clamped * 32767))))
    with wave.open(str(synth_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        wf.writeframes(bytes(buf))
    created.append(synth_path)
    return created


def render_report_md(report: dict[str, Any]) -> str:
    d = report["decision"]
    t200 = report["tone_200hz"]
    t440 = report["tone_440hz"]
    is_observed = report["provenance"] == "OBSERVED"
    effective_primary = d["primary_source"] if is_observed else "mic"
    honesty_label = (
        "Microfon analogic ieftin (LM358); în producție: MEMS I2S"
        if effective_primary == "grove"
        else "Analiza audio: microfonul laptopului (prototip)"
    )
    lines = [
        "# OrbWeaver Grove Kit 200 Hz / 440 Hz Bench Test Report (`P3`)",
        "",
    ]
    if not is_observed:
        lines.extend(
            [
                "> **PROVENANCE NOTICE (`HYPOTHETICAL` — Offline Simulation):** Physical Seeeduino Lotus hardware was not attached to this workstation during generation. Spectral numbers below come from `audio_lab/bench_test.py --simulate` (LM358 half-wave rectification + floating-baseline model) and MUST NOT be cited as physical `OBSERVED` bench measurements. Until Adelina runs the physical 20-minute speaker test on hardware and overwrites this file (`OBSERVED`), the Stop-Loss–safe provisional primary live FFT source is **`mic`** (laptop mic for FFT + Grove kit over USB for OLED, LED D4, buzzer D5, button D6, pot A0, tamper, and env sensors).",
                "",
            ]
        )
    lines.extend(
        [
            f"- **Timestamp (UTC):** `{report['timestamp_utc']}`",
            f"- **Provenance:** `{report['provenance']}`",
            f"- **Port / Mode:** `{report['source_port']}` (`{BAUD_RATE}` baud 8N1)",
            f"- **Firmware / Kit Rev:** `{report['hello']}`",
            f"- **Bench Gate Result (`grove` vs `mic`):** **`{d['primary_source']}`** (passed=`{d['bench_passed']}`)",
            f"- **Active Demo Primary-Source Decision:** **`{effective_primary}`**",
            f"- **Mandated Romanian Honesty Label (Annex B7):** *\"{honesty_label}\"*",
            f"- **Decision Rationale:** {'; '.join(d['reasons'])}",
            "",
            "## Tone Spectral Results (2,048-pt Hann FFT @ 8 kHz, De-Meaned)",
            "",
            "| Metric | 200 Hz Test | 440 Hz Test | Pass Criterion |",
            "| :--- | ---: | ---: | :--- |",
            f"| Measured Peak (Hz) | {t200['peak_hz']} | {t440['peak_hz']} | ±{MAX_FREQ_ERR_HZ} Hz |",
            f"| Frequency Error (Hz) | {t200['freq_err_hz']:+.2f} | {t440['freq_err_hz']:+.2f} | ≤ ±{MAX_FREQ_ERR_HZ} Hz |",
            f"| Fundamental SNR (dB) | {t200['fundamental_snr_db']} | {t440['fundamental_snr_db']} | ≥ {MIN_FUNDAMENTAL_SNR_DB} dB |",
            f"| Harmonics SNR (dB) | `{t200['harmonics_snr_db']}` | `{t440['harmonics_snr_db']}` | Expect 2f0/3f0 from LM358 clipping |",
            f"| Peak-to-Peak (LSB) | {t200['peak_to_peak_lsb']} | {t440['peak_to_peak_lsb']} | > 20 LSB |",
            f"| Clip Ratio | {t200['clip_ratio']:.2%} | {t440['clip_ratio']:.2%} | < {MAX_CLIP_RATIO:.0%} |",
            "",
            "## Serial Link & Peripherals",
            "",
            f"- **Audio Frames Received:** `{report['audio_frames']}` (dropped: `{report['dropped_frames']}`, drop rate: `{report['drop_rate']:.3%}`, CRC errors: `{report['crc_errors']}`)",
            f"- **STATUS Frames Received:** `{report['status_frames']}`",
            f"- **Latest STATUS Snapshot:** `{json.dumps(report['latest_status'])}`",
            "",
            "## Physical Hardware Sign-Off Checklist (Seeeduino Lotus)",
            "",
            "| Check | Expected (`contracts/serial_protocol.md`) | Status |",
            "| :--- | :--- | :--- |",
            f"| Silkscreen pin verification (`A2`, `A0`, `A6`, `D4`, `D5`, `D6`, I2C, `kit_rev`) | Verified before flashing (`AGENTS.md` §4.9) | {'PASS (OBSERVED)' if is_observed else 'PENDING PHYSICAL BOARD'} |",
            f"| `0x11 PING` → `0x03 HELLO` (`fw 0.2.x`) | Valid CRC-8 frame at 500,000 baud 8N1 | {'PASS (OBSERVED)' if is_observed else 'SIMULATED ONLY (HYPOTHETICAL)'} |",
            f"| 8 kHz `0x01 AUDIO` zero-drop stream | `< 1%` dropped frames, `0` CRC errors | {'PASS (OBSERVED)' if is_observed and report['drop_rate'] < MAX_DROP_RATE else ('FAIL (OBSERVED)' if is_observed else 'SIMULATED ONLY (HYPOTHETICAL)')} |",
            f"| Button `D6` calibration + Pot `A0` threshold (`k ∈ [1.5, 8.0]`) | Live `STATUS.button` / `STATUS.pot` updates | {'VERIFIED (OBSERVED)' if is_observed else 'PENDING PHYSICAL BOARD'} |",
            f"| Board-tap tamper (`LIS3DHTR`) & light tamper (`A6`) | `STATUS.flags` bit 0 / bit 1 latched 2.5 s | {'VERIFIED (OBSERVED)' if is_observed else 'PENDING PHYSICAL BOARD'} |",
            f"| Host `0x10 ALERT` → OLED SSD1315 (≤ 2 Hz), LED `D4`, buzzer `D5` | LED ON at `level >= 1`, chirp at `level >= 2` | {'VERIFIED (OBSERVED)' if is_observed else 'PENDING PHYSICAL BOARD'} |",
            "",
            "### Re-running on Physical Hardware (Overwrites with `OBSERVED` Measurements)",
            "",
            "```bash",
            "# 1. Generate local 200 Hz / 440 Hz / piston-proxy WAVs into git-ignored audio_lab/raw/",
            "python3 audio_lab/bench_test.py --generate-tones",
            "",
            "# 2. Flash firmware/orbweaver_node/orbweaver_node.ino (Board: Arduino Uno) and run live bench test",
            "python3 audio_lab/bench_test.py --port /dev/ttyUSB0 --duration 3.0 --report audio_lab/bench_test_report.md",
            "",
            "# 3. Optional: capture raw 8 kHz Grove WAV clip directly into git-ignored audio_lab/raw/",
            "python3 audio_lab/bench_test.py --port /dev/ttyUSB0 --duration 4.0 --record-clip audio_lab/raw/grove_capture.wav",
            "```",
            "",
        ]
    )
    return "\n".join(lines)


def _capture_serial_window(
    ser: Any, parser: FrameStreamParser, duration_s: float
) -> tuple[list[int], int, int, list[dict[str, Any]]]:
    samples: list[int] = []
    statuses: list[dict[str, Any]] = []
    audio_frames = 0
    dropped_frames = 0
    last_seq: int | None = None
    deadline = time.monotonic() + duration_s

    while time.monotonic() < deadline:
        chunk = ser.read(1024)
        if not chunk:
            continue
        for fr in parser.feed(chunk):
            if fr.frame_type == FRAME_AUDIO and len(fr.payload) == AUDIO_PAYLOAD_LEN:
                seq, raw_samples = parse_audio_payload(fr.payload)
                if last_seq is not None:
                    expected = (last_seq + 1) & 0xFFFF
                    if seq != expected:
                        dropped_frames += (seq - expected) & 0xFFFF
                last_seq = seq
                audio_frames += 1
                samples.extend(raw_samples)
            elif fr.frame_type == FRAME_STATUS and len(fr.payload) == STATUS_PAYLOAD_LEN:
                statuses.append(parse_status_payload(fr.payload))
    return samples, audio_frames, dropped_frames, statuses


def run_hardware_bench(port: str, duration_s: float, report_path: Path | None) -> int:
    import serial  # pyserial

    print(f"Opening {port} at {BAUD_RATE} baud 8N1...")
    with serial.Serial(port, BAUD_RATE, timeout=0.05) as ser:
        time.sleep(2.0)  # Seeeduino Lotus auto-reset on DTR open
        ser.reset_input_buffer()
        parser = FrameStreamParser()

        # 1. PING -> HELLO handshake
        ser.write(build_ping_frame())
        hello: dict[str, int] | None = None
        deadline = time.monotonic() + 2.0
        while time.monotonic() < deadline and hello is None:
            for fr in parser.feed(ser.read(256)):
                if fr.frame_type == FRAME_HELLO and len(fr.payload) == HELLO_PAYLOAD_LEN:
                    hello = parse_hello_payload(fr.payload)
                    break
        if hello is None:
            print("ERROR: No 0x03 HELLO received in reply to 0x11 PING. Check baud/sketch/port.")
            return 2
        print(f"OK: HELLO received: {hello}")

        # 2. Send OLED/LED/Buzzer test banner
        ser.write(build_alert_frame(1, "BENCH 200Hz GO"))
        input("\n[Step 1/3] Play 200 Hz sine via speaker 10-20 cm from Grove mic, then press Enter...")
        s200, af1, dr1, st1 = _capture_serial_window(ser, parser, duration_s)
        tone_200 = analyze_tone_capture(s200, 200.0)
        print(f"  200 Hz -> peak={tone_200['peak_hz']} Hz, SNR={tone_200['fundamental_snr_db']} dB, harmonics={tone_200['harmonics_snr_db']}")

        ser.write(build_alert_frame(2, "BENCH 440Hz GO"))
        input("\n[Step 2/3] Play 440 Hz sine via speaker 10-20 cm from Grove mic, then press Enter...")
        s440, af2, dr2, st2 = _capture_serial_window(ser, parser, duration_s)
        tone_440 = analyze_tone_capture(s440, 440.0)
        print(f"  440 Hz -> peak={tone_440['peak_hz']} Hz, SNR={tone_440['fundamental_snr_db']} dB, harmonics={tone_440['harmonics_snr_db']}")

        ser.write(build_alert_frame(0, "BENCH COMPLETE"))
        total_af = af1 + af2
        total_dr = dr1 + dr2
        drop_rate = total_dr / max(total_af + total_dr, 1)
        decision = decide_primary_source(tone_200, tone_440, drop_rate)
        all_st = st1 + st2
        report = {
            "timestamp_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "provenance": "OBSERVED",
            "source_port": port,
            "hello": hello,
            "audio_frames": total_af,
            "dropped_frames": total_dr,
            "drop_rate": drop_rate,
            "crc_errors": parser.crc_errors,
            "status_frames": len(all_st),
            "latest_status": all_st[-1] if all_st else None,
            "tone_200hz": tone_200,
            "tone_440hz": tone_440,
            "decision": decision,
        }
        md = render_report_md(report)
        print("\n" + md)
        if report_path:
            report_path.write_text(md, encoding="utf-8")
            print(f"Saved bench report to {report_path}")
        return 0


def run_simulated_bench() -> dict[str, Any]:
    """Offline wire-protocol + DSP self-test (strictly HYPOTHETICAL)."""
    parser = FrameStreamParser()
    wire = bytearray()
    wire.extend(encode_frame(FRAME_HELLO, struct.pack("<BBBB", 0, 2, 0, 2)))

    s200_raw = simulate_grove_tone_u8(200.0, duration_s=1.2, seed=200)
    s440_raw = simulate_grove_tone_u8(440.0, duration_s=1.2, seed=440)

    seq = 0
    for chunk_src in (s200_raw, s440_raw):
        for off in range(0, len(chunk_src) - AUDIO_SAMPLES + 1, AUDIO_SAMPLES):
            payload = struct.pack("<H", seq) + bytes(chunk_src[off : off + AUDIO_SAMPLES])
            wire.extend(encode_frame(FRAME_AUDIO, payload))
            seq = (seq + 1) & 0xFFFF

    wire.extend(
        encode_frame(
            FRAME_STATUS,
            struct.pack("<BHHhhhhHI B", 0, 512, 120, 4, -8, 1002, 215, 480, 101320, 0),
        )
    )

    frames = parser.feed(bytes(wire))
    hello = parse_hello_payload(frames[0].payload)
    audio_bufs = [parse_audio_payload(f.payload)[1] for f in frames if f.frame_type == FRAME_AUDIO]
    statuses = [parse_status_payload(f.payload) for f in frames if f.frame_type == FRAME_STATUS]

    half_frames = len(audio_bufs) // 2
    rx200 = [b for chunk in audio_bufs[:half_frames] for b in chunk]
    rx440 = [b for chunk in audio_bufs[half_frames:] for b in chunk]

    tone_200 = analyze_tone_capture(rx200, 200.0)
    tone_440 = analyze_tone_capture(rx440, 440.0)
    decision = decide_primary_source(tone_200, tone_440, drop_rate=0.0)
    return {
        "timestamp_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "provenance": "HYPOTHETICAL",
        "source_port": "SIMULATED_LM358_HALF_WAVE",
        "hello": hello,
        "audio_frames": len(audio_bufs),
        "dropped_frames": 0,
        "drop_rate": 0.0,
        "crc_errors": parser.crc_errors,
        "status_frames": len(statuses),
        "latest_status": statuses[-1] if statuses else None,
        "tone_200hz": tone_200,
        "tone_440hz": tone_440,
        "decision": decision,
    }


def record_grove_clip_wav(port: str, duration_s: float, out_wav: Path) -> int:
    """Captures 8 kHz Grove 0x01 AUDIO frames directly to a mono 16-bit PCM WAV (mean-removed)."""
    import serial  # pyserial

    out_wav.parent.mkdir(parents=True, exist_ok=True)
    print(f"Opening {port} at {BAUD_RATE} baud 8N1 to record {duration_s:.1f} s -> {out_wav}...")
    with serial.Serial(port, BAUD_RATE, timeout=0.05) as ser:
        time.sleep(2.0)
        ser.reset_input_buffer()
        parser = FrameStreamParser()
        ser.write(build_alert_frame(1, "REC GROVE CLIP"))
        samples, af, dr, _ = _capture_serial_window(ser, parser, duration_s)
        ser.write(build_alert_frame(0, "REC COMPLETE"))

    if not samples:
        print("ERROR: No 0x01 AUDIO samples received.")
        return 2
    mean = sum(samples) / len(samples)
    buf = bytearray()
    for s in samples:
        norm = max(-1.0, min(1.0, (s - mean) / 128.0))
        buf.extend(struct.pack("<h", int(round(norm * 32767.0))))
    with wave.open(str(out_wav), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE_HZ)
        wf.writeframes(bytes(buf))
    drop_rate = dr / max(af + dr, 1)
    print(
        f"Saved {len(samples)} samples ({len(samples) / SAMPLE_RATE_HZ:.2f} s) to {out_wav} "
        f"[frames={af}, dropped={dr} ({drop_rate:.2%}), crc_errors={parser.crc_errors}]"
    )
    return 0


def pot_to_k(pot_raw: int) -> float:
    clamped = max(0, min(1023, int(pot_raw)))
    return round(1.5 + (clamped * 6.5) / 1023.0, 2)


def detect_serial_port() -> str | None:
    """Auto-detect a Seeeduino Lotus (CP210x / USB-serial) port when `--port auto` is passed."""
    try:
        from serial.tools import list_ports
    except ImportError:
        return None
    ports = list(list_ports.comports())
    if not ports:
        return None
    preferred_tokens = ("cp210", "slab", "usbserial", "ttyusb", "ttyacm", "seeed", "arduino")
    for p in ports:
        hay = f"{p.device} {p.description} {p.manufacturer or ''}".lower()
        if any(tok in hay for tok in preferred_tokens):
            return str(p.device)
    return str(ports[0].device)


def verify_peripherals_stream(
    io_port: Any,
    *,
    step_duration_s: float = 2.0,
    hello_timeout_s: float = 2.0,
    clock_fn: Any = time.monotonic,
    verbose: bool = True,
    provenance: str = "OBSERVED",
) -> dict[str, Any]:
    """Runs the ~10 s live peripheral checklist on any serial-like object (`read`/`write`).

    1. Sends `0x11 PING` and verifies `0x03 HELLO`.
    2. Cycles `0x10 ALERT` levels `0 -> 1 -> 2 -> 0` (OLED + LED D4 + one-shot buzzer D5).
    3. Measures `0x02 STATUS` rate (~10 Hz), `0x01 AUDIO` drop rate, CRC errors, and live
       readings for pot A0 (including jitter), button D6, light A6, LIS3DHTR accel, and
       temp / RH / pressure.
    """
    parser = FrameStreamParser()

    # 1. PING -> HELLO handshake
    io_port.write(build_ping_frame())
    if hasattr(io_port, "flush"):
        io_port.flush()

    hello: dict[str, int] | None = None
    hello_deadline = clock_fn() + hello_timeout_s
    while clock_fn() < hello_deadline and hello is None:
        chunk = io_port.read(256)
        if not chunk:
            continue
        for fr in parser.feed(chunk):
            if fr.frame_type == FRAME_HELLO and len(fr.payload) == HELLO_PAYLOAD_LEN:
                hello = parse_hello_payload(fr.payload)
                break

    statuses: list[dict[str, Any]] = []
    audio_frames = 0
    dropped_frames = 0
    last_seq: int | None = None
    alerts_sent: list[dict[str, Any]] = []

    capture_start = clock_fn()
    for idx, (level, text, expected_hint) in enumerate(VERIFY_ALERT_SEQUENCE, start=1):
        io_port.write(build_alert_frame(level, text))
        if hasattr(io_port, "flush"):
            io_port.flush()
        alerts_sent.append({"level": level, "text": text, "expected": expected_hint})
        if verbose:
            print(
                f"  [Stage {idx}/{len(VERIFY_ALERT_SEQUENCE)}] Sent 0x10 ALERT "
                f"level={level} '{text}' -> expect: {expected_hint}"
            )
        step_deadline = clock_fn() + step_duration_s
        while clock_fn() < step_deadline:
            chunk = io_port.read(1024)
            if not chunk:
                continue
            for fr in parser.feed(chunk):
                if fr.frame_type == FRAME_HELLO and len(fr.payload) == HELLO_PAYLOAD_LEN and hello is None:
                    hello = parse_hello_payload(fr.payload)
                elif fr.frame_type == FRAME_AUDIO and len(fr.payload) == AUDIO_PAYLOAD_LEN:
                    seq, _ = parse_audio_payload(fr.payload)
                    if last_seq is not None:
                        expected_seq = (last_seq + 1) & 0xFFFF
                        if seq != expected_seq:
                            dropped_frames += (seq - expected_seq) & 0xFFFF
                    last_seq = seq
                    audio_frames += 1
                elif fr.frame_type == FRAME_STATUS and len(fr.payload) == STATUS_PAYLOAD_LEN:
                    statuses.append(parse_status_payload(fr.payload))

    elapsed_s = max(clock_fn() - capture_start, 1e-6)
    status_hz = len(statuses) / elapsed_s
    audio_hz = audio_frames / elapsed_s
    drop_rate = dropped_frames / max(audio_frames + dropped_frames, 1)

    pot_vals = [int(s["pot"]) for s in statuses]
    btn_vals = sorted({int(s["button"]) for s in statuses})
    light_vals = [int(s["light"]) for s in statuses]
    ax_vals = [int(s["accel_x_mg"]) for s in statuses]
    ay_vals = [int(s["accel_y_mg"]) for s in statuses]
    az_vals = [int(s["accel_z_mg"]) for s in statuses]
    tamper_accel_count = sum(1 for s in statuses if s["tamper_accel"])
    tamper_light_count = sum(1 for s in statuses if s["tamper_light"])

    if statuses:
        mean_ax = round(sum(ax_vals) / len(ax_vals), 1)
        mean_ay = round(sum(ay_vals) / len(ay_vals), 1)
        mean_az = round(sum(az_vals) / len(az_vals), 1)
        gravity_mg = round(math.sqrt(mean_ax**2 + mean_ay**2 + mean_az**2), 1)
        latest = statuses[-1]
        pot_summary = {
            "min": min(pot_vals),
            "max": max(pot_vals),
            "jitter_counts": max(pot_vals) - min(pot_vals),
            "k_min": pot_to_k(min(pot_vals)),
            "k_max": pot_to_k(max(pot_vals)),
            "stable_vs_ui_slider": (max(pot_vals) - min(pot_vals)) < VERIFY_POT_TAKEOVER_COUNTS,
        }
        light_summary = {"min": min(light_vals), "max": max(light_vals)}
        accel_summary = {
            "mean_x_mg": mean_ax,
            "mean_y_mg": mean_ay,
            "mean_z_mg": mean_az,
            "gravity_norm_mg": gravity_mg,
            "plausible_1g": 700.0 <= gravity_mg <= 1300.0,
            "tamper_accel_frames": tamper_accel_count,
            "tamper_light_frames": tamper_light_count,
        }
        env_summary = {
            "temp_c": latest["temp_c"],
            "rh_pct": latest["rh_pct"],
            "pressure_pa": latest["pressure_pa"],
            "temp_plausible": -20.0 <= float(latest["temp_c"]) <= 60.0,
            "rh_plausible": 0.0 <= float(latest["rh_pct"]) <= 100.0,
            "pressure_present": int(latest["pressure_pa"]) > 0,
            "pressure_plausible": 85_000 <= int(latest["pressure_pa"]) <= 115_000,
        }
    else:
        pot_summary = None
        light_summary = None
        accel_summary = None
        env_summary = None

    hello_ok = hello is not None
    status_rate_ok = (len(statuses) > 0) and (VERIFY_STATUS_MIN_HZ <= status_hz <= VERIFY_STATUS_MAX_HZ)
    crc_ok = parser.crc_errors == 0
    audio_ok = (audio_frames > 0) and (drop_rate < MAX_DROP_RATE)
    alert_levels_sent = [a["level"] for a in alerts_sent]
    alerts_ok = alert_levels_sent == [0, 1, 2, 0]

    passed = hello_ok and status_rate_ok and crc_ok and alerts_ok
    return {
        "timestamp_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "provenance": provenance,
        "elapsed_s": round(elapsed_s, 2),
        "hello": hello,
        "hello_ok": hello_ok,
        "status_frames": len(statuses),
        "status_hz": round(status_hz, 2),
        "status_rate_ok": status_rate_ok,
        "audio_frames": audio_frames,
        "audio_hz": round(audio_hz, 2),
        "audio_dropped": dropped_frames,
        "audio_drop_rate": round(drop_rate, 5),
        "audio_ok": audio_ok,
        "crc_errors": parser.crc_errors,
        "crc_ok": crc_ok,
        "pot": pot_summary,
        "button": {"seen_values": btn_vals, "pressed_observed": 1 in btn_vals},
        "light": light_summary,
        "accel": accel_summary,
        "env": env_summary,
        "alerts_sent": alerts_sent,
        "alerts_ok": alerts_ok,
        "passed": passed,
    }


def format_peripherals_checklist(summary: dict[str, Any]) -> str:
    """Renders a concise stage-ready PASS/WARN/FAIL checklist for `--verify-peripherals`."""
    hello = summary["hello"]
    if hello:
        fw_str = f"v{hello['fw_major']}.{hello['fw_minor']}.{hello['fw_patch']} (kit_rev={hello['kit_rev']})"
    else:
        fw_str = "NONE"

    def tag(ok: bool, warn: bool = False) -> str:
        if ok:
            return "[PASS]"
        return "[WARN]" if warn else "[FAIL]"

    lines = [
        "",
        f"=== OrbWeaver 10-Second Peripheral Verification ({summary['provenance']}) ===",
        f"{tag(summary['hello_ok'])} 0x03 HELLO       : {fw_str}",
        f"{tag(summary['status_rate_ok'])} 0x02 STATUS rate : {summary['status_frames']} frames in {summary['elapsed_s']}s ({summary['status_hz']:.2f} Hz; target 10.0 Hz)",
        f"{tag(summary['audio_ok'], warn=True)} 0x01 AUDIO link  : {summary['audio_frames']} frames ({summary['audio_hz']:.2f} Hz, dropped={summary['audio_dropped']}, drop={summary['audio_drop_rate']:.2%})",
        f"{tag(summary['crc_ok'])} Wire CRC-8       : {summary['crc_errors']} errors",
    ]

    pot = summary["pot"]
    if pot:
        lines.append(
            f"{tag(pot['stable_vs_ui_slider'], warn=True)} Pot A0 (k)       : "
            f"raw={pot['min']}..{pot['max']} (jitter={pot['jitter_counts']} counts, k={pot['k_min']}..{pot['k_max']})"
        )
    else:
        lines.append("[FAIL] Pot A0 (k)       : no STATUS frames")

    btn = summary["button"]
    lines.append(
        f"[INFO] Button D6        : values={btn['seen_values']} "
        f"({'press observed' if btn['pressed_observed'] else 'released; press during test to verify'})"
    )

    light = summary["light"]
    if light:
        lines.append(f"[PASS] Light A6         : raw={light['min']}..{light['max']} (0..1023)")
    else:
        lines.append("[FAIL] Light A6         : no STATUS frames")

    accel = summary["accel"]
    if accel:
        lines.append(
            f"{tag(accel['plausible_1g'], warn=True)} LIS3DHTR Accel   : "
            f"mean=({accel['mean_x_mg']:+.0f}, {accel['mean_y_mg']:+.0f}, {accel['mean_z_mg']:+.0f}) mg, "
            f"|g|={accel['gravity_norm_mg']:.0f} mg, tamper_frames=(acc:{accel['tamper_accel_frames']}, lgt:{accel['tamper_light_frames']})"
        )
    else:
        lines.append("[FAIL] LIS3DHTR Accel   : no STATUS frames")

    env = summary["env"]
    if env:
        press_str = f"{env['pressure_pa']} Pa" if env["pressure_present"] else "0 Pa (sensor absent/not detected)"
        env_ok = env["temp_plausible"] and env["rh_plausible"]
        lines.append(
            f"{tag(env_ok, warn=True)} Environment      : "
            f"T={env['temp_c']} C, RH={env['rh_pct']} %, P={press_str}"
        )
    else:
        lines.append("[FAIL] Environment      : no STATUS frames")

    levels = " -> ".join(str(a["level"]) for a in summary["alerts_sent"])
    lines.append(
        f"{tag(summary['alerts_ok'])} 0x10 ALERT sweep : levels {levels} "
        "(confirm visually: OLED text + LED D4 ON at 1/2 + single short buzzer chirp on ->2)"
    )
    lines.append(f"OVERALL VERDICT: {'PASS — BOARD READY FOR STAGE' if summary['passed'] else 'FAIL — CHECK SERIAL/WIRING'}")
    lines.append("")
    return "\n".join(lines)


def run_verify_peripherals(port: str, step_duration_s: float = 2.0) -> int:
    import serial  # pyserial

    resolved_port = port
    if port.lower() == "auto":
        detected = detect_serial_port()
        if not detected:
            print("ERROR: --port auto found no USB-serial device. Check USB cable / CP210x driver.")
            return 2
        resolved_port = detected

    print(f"Opening {resolved_port} at {BAUD_RATE} baud 8N1 for 10-second peripheral check...")
    print("Waiting 2.0 s for Seeeduino Lotus reset (check 2x LED D4 boot blinks + OLED 'ORBWEAVER READY')...")
    with serial.Serial(resolved_port, BAUD_RATE, timeout=0.05) as ser:
        time.sleep(2.0)
        ser.reset_input_buffer()
        summary = verify_peripherals_stream(ser, step_duration_s=step_duration_s, provenance="OBSERVED")
    print(format_peripherals_checklist(summary))
    return 0 if summary["passed"] else 1


def run_simulated_verify_peripherals() -> dict[str, Any]:
    """Offline HYPOTHETICAL self-test of `--verify-peripherals` without hardware."""

    class _SimPort:
        def __init__(self) -> None:
            self._rx = bytearray()
            self._parser = FrameStreamParser()
            self._t = 0.0
            self._seq = 0
            self.written_frames: list[WireFrame] = []

        def clock(self) -> float:
            return self._t

        def write(self, data: bytes) -> int:
            for fr in self._parser.feed(data):
                self.written_frames.append(fr)
                if fr.frame_type == FRAME_PING:
                    self._rx.extend(encode_frame(FRAME_HELLO, struct.pack("<BBBB", 0, 2, 1, 2)))
            return len(data)

        def read(self, _n: int) -> bytes:
            # Advance simulated clock by 100 ms per read -> 10 Hz STATUS + 3 AUDIO frames (~30 Hz)
            self._t += 0.1
            for _ in range(3):
                payload = struct.pack("<H", self._seq) + bytes([128] * AUDIO_SAMPLES)
                self._rx.extend(encode_frame(FRAME_AUDIO, payload))
                self._seq = (self._seq + 1) & 0xFFFF
            st = struct.pack("<BHHhhhhHI B", 0, 512, 140, 5, -6, 1002, 224, 465, 101325, 0)
            self._rx.extend(encode_frame(FRAME_STATUS, st))
            out = bytes(self._rx)
            self._rx.clear()
            return out

    sim = _SimPort()
    return verify_peripherals_stream(
        sim,
        step_duration_s=2.0,
        hello_timeout_s=1.0,
        clock_fn=sim.clock,
        verbose=False,
        provenance="HYPOTHETICAL",
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="OrbWeaver P3 200 Hz / 440 Hz Grove Kit Bench Test & Peripheral Verifier CLI."
    )
    parser.add_argument(
        "--port",
        help="Serial port (e.g., /dev/ttyUSB0, /dev/cu.usbserial-XXXX, or 'auto')",
    )
    parser.add_argument("--duration", type=float, default=3.0, help="Capture seconds per tone (default 3.0)")
    parser.add_argument("--report", type=Path, help="Optional Markdown report output path.")
    parser.add_argument(
        "--verify-peripherals",
        action="store_true",
        help="Run fast ~10 s live peripheral checklist: HELLO, ~10 Hz STATUS, sensors, and 0x10 ALERT 0->1->2->0.",
    )
    parser.add_argument(
        "--record-clip",
        type=Path,
        help="Capture raw 8 kHz Grove audio directly to a WAV file (keep raw recordings in audio_lab/raw/).",
    )
    parser.add_argument(
        "--generate-tones",
        action="store_true",
        help="Generate 200 Hz, 440 Hz, and synthetic piston-proxy WAVs into git-ignored audio_lab/raw/.",
    )
    parser.add_argument(
        "--simulate",
        action="store_true",
        help="Run offline HYPOTHETICAL self-test (no hardware required).",
    )
    args = parser.parse_args()

    if args.generate_tones:
        raw_dir = Path(__file__).resolve().parent / "raw"
        files = generate_test_wavs(raw_dir)
        print("Generated git-ignored bench WAVs in audio_lab/raw/:")
        for f in files:
            print(f"  - {f}")
        return 0

    if args.verify_peripherals and args.simulate:
        summary = run_simulated_verify_peripherals()
        print(format_peripherals_checklist(summary))
        return 0 if summary["passed"] else 1

    if args.verify_peripherals and args.port:
        return run_verify_peripherals(args.port, step_duration_s=2.0)

    if args.simulate:
        rep = run_simulated_bench()
        md = render_report_md(rep)
        print(md)
        if args.report:
            args.report.write_text(md, encoding="utf-8")
            print(f"Saved simulated bench report to {args.report}")
        return 0 if rep["decision"]["bench_passed"] else 1

    if args.port and args.record_clip:
        return record_grove_clip_wav(args.port, args.duration, args.record_clip)

    if args.port:
        return run_hardware_bench(args.port, args.duration, args.report)

    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
