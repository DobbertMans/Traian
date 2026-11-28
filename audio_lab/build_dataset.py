"""OrbWeaver Audio Lab Session-Split Dataset Builder (Station P3).

Generates deterministic, license-clean team laboratory proxy clips (pure Python 3 stdlib,
zero third-party datasets) across 4 acoustically distinct sessions to prevent session leakage
(EchoHawk / arXiv 2606.29589):
  - S01_TRAIN_REF            (train): flat speaker-to-mic reference chain
  - S02_TRAIN_NOISY          (train): elevated room noise + 50 Hz hum + mild LM358 nonlinearity
  - S03_VAL_SPEAKER_ROLLOFF  (val)  : held-out session with speaker LF roll-off (<135 Hz)
  - S04_VAL_LM358_STRESS     (val)  : held-out Grove LM358 half-wave clipping + hard-negative moped

Also supports `--ingest-dir` so live physical speaker -> Grove/mic recordings captured in
git-ignored `audio_lab/raw/` can replace synthetic proxies with a single command.

Strict Guardrails (`AGENTS.md` §4.2, §4.4, §4.8):
  - Full raw WAVs live ONLY in git-ignored `audio_lab/raw/`.
  - Only representative `< 1 MB` clips are written to `audio_lab/committed/` and registered
    with SHA-256 hashes in `audio_lab/clips_manifest.json`.
  - `GROUND_TRAFFIC` proxies explicitly contain 4-cylinder harmonics in 120..900 Hz
    (respecting Forbidden Claim #3); separation relies on f0 stability, spectral flatness,
    harmonicity, and band energy ratio.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import random
import struct
import sys
import wave
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_THIS_DIR = Path(__file__).resolve().parent
if str(_THIS_DIR) not in sys.path:
    sys.path.insert(0, str(_THIS_DIR))

from feature_extractor import (
    MAX_COMMITTED_CLIP_BYTES,
    SAMPLE_RATE_HZ,
    extract_clip_features,
    read_wav_mono_8k,
    validate_clips_manifest,
)

CLIP_DURATION_S = 3.0
NUM_SAMPLES = int(SAMPLE_RATE_HZ * CLIP_DURATION_S)  # 24,000 samples (~48 KB 16-bit PCM)
TEAM_LICENSE = "CC0-1.0 (Team-generated OrbWeaver laboratory synthetic proxy)"


@dataclass(frozen=True)
class ClipSpec:
    clip_id: str
    committed_name: str | None
    session_id: str
    split: str  # "train" | "val"
    label: str  # "CLEAR" | "GROUND_TRAFFIC" | "DRONE"
    kind: str
    seed: int
    params: dict[str, Any]
    notes: str


def _apply_one_pole_hpf(samples: list[float], cutoff_hz: float, sr: int = SAMPLE_RATE_HZ) -> list[float]:
    """Simple 1st-order high-pass filter modeling Bluetooth/party speaker bass roll-off."""
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / sr
    alpha = rc / (rc + dt)
    out = [0.0] * len(samples)
    prev_x = 0.0
    prev_y = 0.0
    for i, x in enumerate(samples):
        y = alpha * (prev_y + x - prev_x)
        out[i] = y
        prev_x = x
        prev_y = y
    return out


def _apply_one_pole_lpf(samples: list[float], cutoff_hz: float, sr: int = SAMPLE_RATE_HZ) -> list[float]:
    rc = 1.0 / (2.0 * math.pi * cutoff_hz)
    dt = 1.0 / sr
    alpha = dt / (rc + dt)
    out = [0.0] * len(samples)
    y = 0.0
    for i, x in enumerate(samples):
        y = y + alpha * (x - y)
        out[i] = y
    return out


def _apply_lm358_chain(
    samples: list[float],
    rectify_mix: float,
    quantize_8bit: bool,
    rng: random.Random,
) -> list[float]:
    """Models Grove Sound Sensor v1.6 single-supply LM358 half-wave clipping + floating baseline."""
    out: list[float] = []
    for i, x in enumerate(samples):
        t = i / SAMPLE_RATE_HZ
        half_wave = max(0.0, x)
        mixed = (1.0 - rectify_mix) * x + rectify_mix * (1.85 * half_wave - 0.35 * abs(x))
        # Floating AC-coupled baseline drift (~0.4 Hz)
        val = mixed + 0.04 * math.sin(2.0 * math.pi * 0.4 * t) + rng.gauss(0.0, 0.008)
        if quantize_8bit:
            u8 = max(0, min(255, int(round(128.0 + val * 110.0))))
            val = (u8 - 128.0) / 128.0
        out.append(max(-0.98, min(0.98, val)))
    return out


def _synth_clear(rng: random.Random, params: dict[str, Any]) -> list[float]:
    """Broadband ambient room / fan / HVAC distractor (+ weak 50 Hz mains hum)."""
    noise_amp = float(params.get("noise_amp", 0.16))
    hum_50 = float(params.get("hum_50", 0.02))
    fan_mod_hz = float(params.get("fan_mod_hz", 1.2))
    pink = 0.0
    out: list[float] = []
    for i in range(NUM_SAMPLES):
        t = i / SAMPLE_RATE_HZ
        w = rng.gauss(0.0, 1.0)
        pink = 0.92 * pink + 0.08 * w
        env = 1.0 + 0.15 * math.sin(2.0 * math.pi * fan_mod_hz * t)
        val = noise_amp * env * (0.65 * w + 1.2 * pink)
        val += hum_50 * math.sin(2.0 * math.pi * 50.0 * t)
        out.append(val)
    if params.get("wind_gust", False):
        gust = _apply_one_pole_lpf([rng.gauss(0.0, 0.35) for _ in range(NUM_SAMPLES)], 240.0)
        for i in range(NUM_SAMPLES):
            t = i / SAMPLE_RATE_HZ
            bump = math.exp(-((t - 1.4) / 0.45) ** 2)
            out[i] += bump * gust[i]
    return out


def _synth_ground_traffic(rng: random.Random, params: dict[str, Any]) -> list[float]:
    """4-cylinder car / road traffic / moped proxy WITH realistic harmonics in 120..900 Hz."""
    f0_start = float(params["f0_start"])
    f0_end = float(params["f0_end"])
    f0_wobble = float(params.get("f0_wobble", 8.0))
    n_harm = int(params.get("n_harm", 5))
    road_amp = float(params.get("road_amp", 0.22))
    engine_amp = float(params.get("engine_amp", 0.18))
    gear_shift = bool(params.get("gear_shift", False))

    road_raw = [rng.gauss(0.0, road_amp) for _ in range(NUM_SAMPLES)]
    road_band = _apply_one_pole_lpf(road_raw, 1800.0)

    phase = rng.uniform(0.0, 2.0 * math.pi)
    out: list[float] = []
    for i in range(NUM_SAMPLES):
        t = i / SAMPLE_RATE_HZ
        frac = t / CLIP_DURATION_S
        if gear_shift and frac > 0.52:
            # Realistic RPM drop on upshift during acceleration
            f0 = f0_start + (f0_end - f0_start) * ((frac - 0.52) / 0.48) * 0.65
        else:
            f0 = f0_start + (f0_end - f0_start) * frac
        f0 += f0_wobble * math.sin(2.0 * math.pi * 0.85 * t)
        phase += 2.0 * math.pi * max(55.0, f0) / SAMPLE_RATE_HZ

        # Pass-by amplitude envelope
        pass_env = 0.65 + 0.55 * math.exp(-((t - 1.5) / 1.1) ** 2)
        eng = 0.0
        for h in range(1, n_harm + 1):
            eng += (1.0 / (h ** 0.85)) * math.sin(h * phase)
        val = engine_amp * pass_env * eng + road_band[i] + rng.gauss(0.0, 0.05)
        out.append(val)
    return out


def _synth_drone_proxy(rng: random.Random, params: dict[str, Any]) -> list[float]:
    """Synthetic HYPOTHETICAL piston-engine + 2-blade propeller Shahed-like harmonic proxy."""
    f0_base = float(params["f0_base"])
    doppler_hz = float(params.get("doppler_hz", -2.5))
    jitter_frac = float(params.get("jitter_frac", 0.008))
    n_harm = int(params.get("n_harm", 8))
    am_hz = float(params.get("am_hz", 8.0))
    noise_amp = float(params.get("noise_amp", 0.055))

    phase = rng.uniform(0.0, 2.0 * math.pi)
    out: list[float] = []
    for i in range(NUM_SAMPLES):
        t = i / SAMPLE_RATE_HZ
        frac = t / CLIP_DURATION_S
        # Smooth, sustained piston-engine fundamental with mild Doppler slope
        f0 = f0_base + doppler_hz * (frac - 0.5)
        f0 *= 1.0 + jitter_frac * math.sin(2.0 * math.pi * 0.45 * t)
        phase += 2.0 * math.pi * f0 / SAMPLE_RATE_HZ

        sig = 0.0
        for h in range(1, n_harm + 1):
            weight = 1.0 / (h ** 0.72)
            # Slight emphasis on 2nd-5th propeller harmonics
            if 2 <= h <= 5:
                weight *= 1.15
            sig += weight * math.sin(h * phase + 0.2 * h)
        am = 1.0 + 0.14 * math.sin(2.0 * math.pi * am_hz * t)
        val = 0.20 * am * sig + rng.gauss(0.0, noise_amp)
        out.append(val)
    return out


def _normalize_samples(samples: list[float], target_peak: float = 0.82) -> list[float]:
    peak = max((abs(s) for s in samples), default=1.0)
    if peak <= 1e-9:
        return samples
    scale = target_peak / peak
    return [max(-0.99, min(0.99, s * scale)) for s in samples]


def _write_wav_16bit_8k(path: Path, samples: list[float]) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    buf = bytearray()
    for s in samples:
        clamped = max(-1.0, min(1.0, s))
        buf.extend(struct.pack("<h", int(round(clamped * 32767.0))))
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE_HZ)
        wf.writeframes(bytes(buf))
    return path.stat().st_size


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build_clip_specs() -> list[ClipSpec]:
    """36 clips across 4 disjoint sessions (18 train, 18 held-out val; 12 per class)."""
    return [
        # ---- Session S01_TRAIN_REF (train: flat speaker-to-mic reference chain) ----
        ClipSpec("s01_clear_01", "s01_clear_ambient_fan.wav", "S01_TRAIN_REF", "train", "CLEAR", "clear", 101,
                 {"noise_amp": 0.16, "hum_50": 0.02, "fan_mod_hz": 1.1},
                 "Broadband room ambient + desk fan distractor (HYPOTHETICAL lab proxy)"),
        ClipSpec("s01_clear_02", None, "S01_TRAIN_REF", "train", "CLEAR", "clear", 102,
                 {"noise_amp": 0.14, "hum_50": 0.03, "fan_mod_hz": 0.7, "wind_gust": True},
                 "Room ambient + low-frequency wind gust proxy"),
        ClipSpec("s01_clear_03", None, "S01_TRAIN_REF", "train", "CLEAR", "clear", 103,
                 {"noise_amp": 0.20, "hum_50": 0.01, "fan_mod_hz": 1.6},
                 "Elevated HVAC broadband noise"),
        ClipSpec("s01_gt_01", "s01_ground_traffic_4cyl_pass.wav", "S01_TRAIN_REF", "train", "GROUND_TRAFFIC", "gt", 111,
                 {"f0_start": 95.0, "f0_end": 148.0, "f0_wobble": 10.0, "n_harm": 5, "road_amp": 0.24, "engine_amp": 0.18},
                 "4-cylinder car pass-by with harmonics in 120-900 Hz + road hiss (HYPOTHETICAL lab proxy)"),
        ClipSpec("s01_gt_02", None, "S01_TRAIN_REF", "train", "GROUND_TRAFFIC", "gt", 112,
                 {"f0_start": 108.0, "f0_end": 162.0, "f0_wobble": 9.0, "n_harm": 4, "road_amp": 0.26, "engine_amp": 0.16, "gear_shift": True},
                 "4-cylinder car accelerating with gear-shift RPM drop"),
        ClipSpec("s01_gt_03", None, "S01_TRAIN_REF", "train", "GROUND_TRAFFIC", "gt", 113,
                 {"f0_start": 136.0, "f0_end": 88.0, "f0_wobble": 12.0, "n_harm": 5, "road_amp": 0.22, "engine_amp": 0.19},
                 "Decelerating van / heavy vehicle harmonic sweep + tire noise"),
        ClipSpec("s01_drone_01", "s01_drone_piston_proxy_142hz.wav", "S01_TRAIN_REF", "train", "DRONE", "drone", 121,
                 {"f0_base": 142.0, "doppler_hz": -3.0, "jitter_frac": 0.008, "n_harm": 8, "am_hz": 8.0, "noise_amp": 0.05},
                 "Synthetic Shahed-like piston+propeller proxy f0~142 Hz (HYPOTHETICAL lab proxy)"),
        ClipSpec("s01_drone_02", None, "S01_TRAIN_REF", "train", "DRONE", "drone", 122,
                 {"f0_base": 118.0, "doppler_hz": -2.2, "jitter_frac": 0.009, "n_harm": 8, "am_hz": 6.5, "noise_amp": 0.055},
                 "Synthetic piston proxy f0~118 Hz with 8 harmonics"),
        ClipSpec("s01_drone_03", None, "S01_TRAIN_REF", "train", "DRONE", "drone", 123,
                 {"f0_base": 166.0, "doppler_hz": -3.5, "jitter_frac": 0.007, "n_harm": 7, "am_hz": 9.5, "noise_amp": 0.05},
                 "Synthetic 2-blade 5000 RPM proxy f0~166 Hz"),

        # ---- Session S02_TRAIN_NOISY (train: noisier room + mild LM358 asymmetry) ----
        ClipSpec("s02_clear_01", None, "S02_TRAIN_NOISY", "train", "CLEAR", "clear", 201,
                 {"noise_amp": 0.24, "hum_50": 0.05, "fan_mod_hz": 1.4},
                 "Noisy lab room with USB 50 Hz hum + fan"),
        ClipSpec("s02_clear_02", None, "S02_TRAIN_NOISY", "train", "CLEAR", "clear", 202,
                 {"noise_amp": 0.22, "hum_50": 0.04, "fan_mod_hz": 0.9, "wind_gust": True},
                 "Noisy room + wind gust + mild LM358 chain"),
        ClipSpec("s02_clear_03", None, "S02_TRAIN_NOISY", "train", "CLEAR", "clear", 203,
                 {"noise_amp": 0.19, "hum_50": 0.06, "fan_mod_hz": 2.1},
                 "High-floor ambient broadband"),
        ClipSpec("s02_gt_01", None, "S02_TRAIN_NOISY", "train", "GROUND_TRAFFIC", "gt", 211,
                 {"f0_start": 92.0, "f0_end": 144.0, "f0_wobble": 11.0, "n_harm": 5, "road_amp": 0.28, "engine_amp": 0.19},
                 "Car pass-by in noisy room with mild LM358 distortion"),
        ClipSpec("s02_gt_02", None, "S02_TRAIN_NOISY", "train", "GROUND_TRAFFIC", "gt", 212,
                 {"f0_start": 115.0, "f0_end": 168.0, "f0_wobble": 10.0, "n_harm": 4, "road_amp": 0.25, "engine_amp": 0.17, "gear_shift": True},
                 "Accelerating car gear-shift through noisy chain"),
        ClipSpec("s02_gt_03", None, "S02_TRAIN_NOISY", "train", "GROUND_TRAFFIC", "gt", 213,
                 {"f0_start": 142.0, "f0_end": 96.0, "f0_wobble": 13.0, "n_harm": 5, "road_amp": 0.24, "engine_amp": 0.18},
                 "Truck/tractor slowing down with unsteady firing rate"),
        ClipSpec("s02_drone_01", None, "S02_TRAIN_NOISY", "train", "DRONE", "drone", 221,
                 {"f0_base": 128.0, "doppler_hz": -2.8, "jitter_frac": 0.010, "n_harm": 8, "am_hz": 7.5, "noise_amp": 0.075},
                 "Synthetic piston proxy f0~128 Hz in elevated room noise"),
        ClipSpec("s02_drone_02", None, "S02_TRAIN_NOISY", "train", "DRONE", "drone", 222,
                 {"f0_base": 152.0, "doppler_hz": -2.0, "jitter_frac": 0.009, "n_harm": 8, "am_hz": 8.8, "noise_amp": 0.07},
                 "Synthetic piston proxy f0~152 Hz + mild LM358"),
        ClipSpec("s02_drone_03", None, "S02_TRAIN_NOISY", "train", "DRONE", "drone", 223,
                 {"f0_base": 104.0, "doppler_hz": -1.8, "jitter_frac": 0.010, "n_harm": 9, "am_hz": 6.0, "noise_amp": 0.07},
                 "Synthetic low-RPM piston proxy f0~104 Hz"),

        # ---- Session S03_VAL_SPEAKER_ROLLOFF (held-out val: speaker bass roll-off <135 Hz) ----
        ClipSpec("s03_clear_01", "s03_clear_room_hvac.wav", "S03_VAL_SPEAKER_ROLLOFF", "val", "CLEAR", "clear", 301,
                 {"noise_amp": 0.17, "hum_50": 0.02, "fan_mod_hz": 1.3},
                 "Held-out val ambient HVAC/room noise (HYPOTHETICAL lab proxy)"),
        ClipSpec("s03_clear_02", None, "S03_VAL_SPEAKER_ROLLOFF", "val", "CLEAR", "clear", 302,
                 {"noise_amp": 0.15, "hum_50": 0.03, "fan_mod_hz": 0.8, "wind_gust": True},
                 "Held-out val room + wind gust"),
        ClipSpec("s03_clear_03", None, "S03_VAL_SPEAKER_ROLLOFF", "val", "CLEAR", "clear", 303,
                 {"noise_amp": 0.21, "hum_50": 0.02, "fan_mod_hz": 1.9},
                 "Held-out val broadband fan distractor"),
        ClipSpec("s03_gt_01", "s03_ground_traffic_road_rev.wav", "S03_VAL_SPEAKER_ROLLOFF", "val", "GROUND_TRAFFIC", "gt", 311,
                 {"f0_start": 100.0, "f0_end": 156.0, "f0_wobble": 11.0, "n_harm": 5, "road_amp": 0.25, "engine_amp": 0.18},
                 "Held-out val 4-cylinder car revving through speaker LF roll-off (HYPOTHETICAL lab proxy)"),
        ClipSpec("s03_gt_02", None, "S03_VAL_SPEAKER_ROLLOFF", "val", "GROUND_TRAFFIC", "gt", 312,
                 {"f0_start": 112.0, "f0_end": 165.0, "f0_wobble": 9.5, "n_harm": 4, "road_amp": 0.27, "engine_amp": 0.16, "gear_shift": True},
                 "Held-out val car acceleration + gear shift"),
        ClipSpec("s03_gt_03", None, "S03_VAL_SPEAKER_ROLLOFF", "val", "GROUND_TRAFFIC", "gt", 313,
                 {"f0_start": 145.0, "f0_end": 94.0, "f0_wobble": 12.5, "n_harm": 5, "road_amp": 0.23, "engine_amp": 0.18},
                 "Held-out val decelerating diesel van + road noise"),
        ClipSpec("s03_drone_01", "s03_drone_piston_proxy_164hz.wav", "S03_VAL_SPEAKER_ROLLOFF", "val", "DRONE", "drone", 321,
                 {"f0_base": 164.0, "doppler_hz": -3.2, "jitter_frac": 0.008, "n_harm": 8, "am_hz": 9.0, "noise_amp": 0.055},
                 "Held-out val synthetic Shahed-like proxy f0~164 Hz + speaker roll-off (HYPOTHETICAL lab proxy)"),
        ClipSpec("s03_drone_02", None, "S03_VAL_SPEAKER_ROLLOFF", "val", "DRONE", "drone", 322,
                 {"f0_base": 122.0, "doppler_hz": -2.4, "jitter_frac": 0.009, "n_harm": 8, "am_hz": 7.0, "noise_amp": 0.06},
                 "Held-out val synthetic proxy f0~122 Hz (fundamental attenuated by speaker roll-off, HPS recovers missing f0)"),
        ClipSpec("s03_drone_03", None, "S03_VAL_SPEAKER_ROLLOFF", "val", "DRONE", "drone", 323,
                 {"f0_base": 146.0, "doppler_hz": -2.6, "jitter_frac": 0.008, "n_harm": 8, "am_hz": 8.2, "noise_amp": 0.06},
                 "Held-out val synthetic proxy f0~146 Hz + speaker roll-off"),

        # ---- Session S04_VAL_LM358_STRESS (held-out val: Grove LM358 8-bit clipping + hard negative) ----
        ClipSpec("s04_clear_01", None, "S04_VAL_LM358_STRESS", "val", "CLEAR", "clear", 401,
                 {"noise_amp": 0.18, "hum_50": 0.04, "fan_mod_hz": 1.2},
                 "Held-out LM358 8-bit ambient room noise"),
        ClipSpec("s04_clear_02", None, "S04_VAL_LM358_STRESS", "val", "CLEAR", "clear", 402,
                 {"noise_amp": 0.21, "hum_50": 0.03, "fan_mod_hz": 1.7, "wind_gust": True},
                 "Held-out LM358 8-bit fan + wind gust"),
        ClipSpec("s04_clear_03", None, "S04_VAL_LM358_STRESS", "val", "CLEAR", "clear", 403,
                 {"noise_amp": 0.16, "hum_50": 0.05, "fan_mod_hz": 0.6},
                 "Held-out LM358 8-bit room + 50 Hz USB hum"),
        ClipSpec("s04_gt_01", None, "S04_VAL_LM358_STRESS", "val", "GROUND_TRAFFIC", "gt", 411,
                 {"f0_start": 98.0, "f0_end": 152.0, "f0_wobble": 10.5, "n_harm": 5, "road_amp": 0.24, "engine_amp": 0.18},
                 "Held-out LM358 8-bit 4-cylinder car pass-by"),
        ClipSpec("s04_gt_02", None, "S04_VAL_LM358_STRESS", "val", "GROUND_TRAFFIC", "gt", 412,
                 {"f0_start": 138.0, "f0_end": 92.0, "f0_wobble": 11.5, "n_harm": 4, "road_amp": 0.26, "engine_amp": 0.17},
                 "Held-out LM358 8-bit decelerating road vehicle"),
        ClipSpec("s04_gt_03_hard_neg_moped", None, "S04_VAL_LM358_STRESS", "val", "GROUND_TRAFFIC", "gt", 413,
                 {"f0_start": 134.0, "f0_end": 136.5, "f0_wobble": 1.2, "n_harm": 7, "road_amp": 0.07, "engine_amp": 0.22},
                 "HARD NEGATIVE: steady 2-stroke moped/chainsaw idling near 135 Hz (demonstrates why single-node acoustics needs multi-node track velocity & CORINE masks)"),
        ClipSpec("s04_drone_01", None, "S04_VAL_LM358_STRESS", "val", "DRONE", "drone", 421,
                 {"f0_base": 136.0, "doppler_hz": -2.5, "jitter_frac": 0.009, "n_harm": 8, "am_hz": 7.8, "noise_amp": 0.065},
                 "Held-out LM358 8-bit synthetic piston proxy f0~136 Hz"),
        ClipSpec("s04_drone_02", None, "S04_VAL_LM358_STRESS", "val", "DRONE", "drone", 422,
                 {"f0_base": 158.0, "doppler_hz": -3.0, "jitter_frac": 0.008, "n_harm": 8, "am_hz": 8.5, "noise_amp": 0.065},
                 "Held-out LM358 8-bit synthetic piston proxy f0~158 Hz"),
        ClipSpec("s04_drone_03", None, "S04_VAL_LM358_STRESS", "val", "DRONE", "drone", 423,
                 {"f0_base": 112.0, "doppler_hz": -2.0, "jitter_frac": 0.009, "n_harm": 9, "am_hz": 6.8, "noise_amp": 0.065},
                 "Held-out LM358 8-bit synthetic piston proxy f0~112 Hz"),
    ]


def synthesize_clip(spec: ClipSpec) -> list[float]:
    rng = random.Random(spec.seed)
    if spec.kind == "clear":
        sig = _synth_clear(rng, spec.params)
    elif spec.kind == "gt":
        sig = _synth_ground_traffic(rng, spec.params)
    elif spec.kind == "drone":
        sig = _synth_drone_proxy(rng, spec.params)
    else:
        raise ValueError(f"Unknown clip kind: {spec.kind}")

    # Apply session-specific acoustic channel coloration (prevents train/val session leakage)
    if spec.session_id == "S02_TRAIN_NOISY":
        sig = _apply_lm358_chain(sig, rectify_mix=0.25, quantize_8bit=False, rng=rng)
    elif spec.session_id == "S03_VAL_SPEAKER_ROLLOFF":
        sig = _apply_one_pole_hpf(sig, cutoff_hz=135.0)
    elif spec.session_id == "S04_VAL_LM358_STRESS":
        sig = _apply_one_pole_hpf(sig, cutoff_hz=110.0)
        sig = _apply_lm358_chain(sig, rectify_mix=0.55, quantize_8bit=True, rng=rng)

    return _normalize_samples(sig, target_peak=0.80)


def build_synthetic_dataset(repo_root: Path) -> dict[str, Any]:
    audio_lab_dir = repo_root / "audio_lab"
    raw_dir = audio_lab_dir / "raw" / "dataset"
    committed_dir = audio_lab_dir / "committed"
    manifest_path = audio_lab_dir / "clips_manifest.json"
    csv_path = audio_lab_dir / "features_session_split.csv"

    specs = build_clip_specs()
    manifest_clips: list[dict[str, Any]] = []
    feature_rows: list[dict[str, Any]] = []

    for spec in specs:
        samples = synthesize_clip(spec)
        raw_wav = raw_dir / spec.session_id / f"{spec.clip_id}.wav"
        _write_wav_16bit_8k(raw_wav, samples)

        if spec.committed_name is not None:
            committed_wav = committed_dir / spec.committed_name
            size_bytes = _write_wav_16bit_8k(committed_wav, samples)
            if size_bytes >= MAX_COMMITTED_CLIP_BYTES:
                raise RuntimeError(f"Committed clip exceeds 1 MB: {committed_wav} ({size_bytes} B)")
            rel_path = f"audio_lab/committed/{spec.committed_name}"
            manifest_clips.append(
                {
                    "id": spec.clip_id,
                    "path": rel_path,
                    "class": spec.label,
                    "session_id": spec.session_id,
                    "split": spec.split,
                    "source": "team_synthetic_lab_proxy",
                    "provenance": "HYPOTHETICAL",
                    "license": TEAM_LICENSE,
                    "sha256": _sha256(committed_wav),
                    "duration_s": round(CLIP_DURATION_S, 2),
                    "sample_rate_hz": SAMPLE_RATE_HZ,
                    "bytes": size_bytes,
                    "notes": spec.notes,
                }
            )

        # Read back from the exact written WAV so feature extraction exercises the real WAV path
        wav_samples = read_wav_mono_8k(raw_wav)
        feats = extract_clip_features(wav_samples)
        feature_rows.append(
            {
                "clip_id": spec.clip_id,
                "file": spec.committed_name if spec.committed_name else f"{spec.clip_id}.wav",
                "session_id": spec.session_id,
                "split": spec.split,
                "label": spec.label,
                "provenance": "HYPOTHETICAL",
                "lab_only": True,
                "duration_s": round(len(wav_samples) / SAMPLE_RATE_HZ, 2),
                "f0_hz": "" if feats["f0_hz"] is None else feats["f0_hz"],
                "harmonic_count": feats["harmonic_count"],
                "harmonicity": feats["harmonicity"],
                "spectral_flatness": feats["spectral_flatness"],
                "f0_stability_hz": feats["f0_stability_hz"],
                "band_ratio": feats["band_ratio"],
                "frame_count": feats["frame_count"],
                "notes": spec.notes,
            }
        )

    manifest = {
        "schema_version": "1.0",
        "owner": "P3",
        "license_policy": (
            "Team-recorded or team-synthesized laboratory clips ONLY (<1 MB each). "
            "NEVER commit DroneAudioDataset, ESC-50, or third-party YouTube/news Shahed clips."
        ),
        "dataset_provenance": "HYPOTHETICAL",
        "ui_label": "Test de laborator pe clipuri proprii, separare pe sesiuni; nevalidat pe teren",
        "clips": manifest_clips,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    fieldnames = [
        "clip_id",
        "file",
        "session_id",
        "split",
        "label",
        "provenance",
        "lab_only",
        "duration_s",
        "f0_hz",
        "harmonic_count",
        "harmonicity",
        "spectral_flatness",
        "f0_stability_hz",
        "band_ratio",
        "frame_count",
        "notes",
    ]
    with csv_path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(feature_rows)

    errors = validate_clips_manifest(manifest_path, repo_root)
    if errors:
        raise RuntimeError(f"clips_manifest.json validation failed: {errors}")

    return {
        "total_clips": len(feature_rows),
        "committed_clips": len(manifest_clips),
        "csv_path": str(csv_path),
        "manifest_path": str(manifest_path),
    }


def ingest_recorded_csv(recorded_index_csv: Path, repo_root: Path) -> dict[str, Any]:
    """Ingests physical team-recorded WAVs listed in a local CSV (in audio_lab/raw/) into features_session_split.csv.

    Expected CSV columns: wav_path,clip_id,session_id,split,label,notes
    """
    csv_out = repo_root / "audio_lab" / "features_session_split.csv"
    rows: list[dict[str, Any]] = []
    with recorded_index_csv.open("r", encoding="utf-8", newline="") as fh:
        for rec in csv.DictReader(fh):
            wav_path = Path(rec["wav_path"])
            if not wav_path.is_absolute():
                wav_path = repo_root / wav_path
            samples = read_wav_mono_8k(wav_path)
            feats = extract_clip_features(samples)
            rows.append(
                {
                    "clip_id": rec["clip_id"],
                    "file": wav_path.name,
                    "session_id": rec["session_id"],
                    "split": rec["split"],
                    "label": rec["label"],
                    "provenance": "OBSERVED",
                    "lab_only": True,
                    "duration_s": round(len(samples) / SAMPLE_RATE_HZ, 2),
                    "f0_hz": "" if feats["f0_hz"] is None else feats["f0_hz"],
                    "harmonic_count": feats["harmonic_count"],
                    "harmonicity": feats["harmonicity"],
                    "spectral_flatness": feats["spectral_flatness"],
                    "f0_stability_hz": feats["f0_stability_hz"],
                    "band_ratio": feats["band_ratio"],
                    "frame_count": feats["frame_count"],
                    "notes": rec.get("notes", "Team-recorded speaker-to-mic lab clip"),
                }
            )
    if not rows:
        raise RuntimeError(f"No rows found in {recorded_index_csv}")
    with csv_out.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)
    return {"ingested_clips": len(rows), "csv_path": str(csv_out)}


def main() -> int:
    parser = argparse.ArgumentParser(
        description="OrbWeaver P3 session-split audio dataset & clips_manifest.json builder."
    )
    parser.add_argument(
        "--ingest-index",
        type=Path,
        help="Optional CSV index of physical team-recorded WAVs in audio_lab/raw/ to replace synthetic features.",
    )
    args = parser.parse_args()
    repo_root = Path(__file__).resolve().parents[1]

    if args.ingest_index:
        res = ingest_recorded_csv(args.ingest_index, repo_root)
        print(json.dumps(res, indent=2))
        return 0

    res = build_synthetic_dataset(repo_root)
    print(json.dumps(res, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
