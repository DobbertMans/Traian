"""OrbWeaver Audio Lab Feature Extractor & Clips Manifest Validator (Station P3).

Pure Python 3 (stdlib only) so it runs offline without external dependencies.
Computes the 6 explainable acoustic features defined in
`contracts/schemas/classification.schema.json`:
  - f0_hz (Harmonic Product Spectrum fundamental in 80..500 Hz, or None)
  - harmonic_count (above-floor peaks aligned with integer multiples of f0)
  - harmonicity (fraction of above-floor peaks matching f0 harmonics, in [0, 1])
  - spectral_flatness (Wiener entropy in 80..1200 Hz, in [0, 1])
  - f0_stability_hz (std-dev of tracked f0 across frames in a clip, >= 0)
  - band_ratio (power 80..1000 Hz / power 1000..4000 Hz, >= 0)

Also enforces Guardrail 4 (Audio License Firewall — AGENTS.md §4.4).
"""

from __future__ import annotations

import argparse
import cmath
import csv
import hashlib
import json
import math
import statistics
import struct
import wave
from pathlib import Path
from typing import Any, Sequence

SAMPLE_RATE_HZ = 8_000
FFT_SIZE = 2_048
HOP_SIZE = 512
SPECTRUM_BINS = 512
MAX_COMMITTED_CLIP_BYTES = 1_048_576  # strict < 1 MB (AGENTS.md §4.4)

FORBIDDEN_DATASET_TOKENS = (
    "droneaudiodataset",
    "esc-50",
    "esc50",
    "youtube",
    "youtu.be",
    "kyiv independent",
)


def _bit_reverse_permute(buf: list[complex]) -> None:
    n = len(buf)
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            buf[i], buf[j] = buf[j], buf[i]


def fft_radix2(x: Sequence[float]) -> list[complex]:
    """Iterative radix-2 Cooley-Tukey FFT (len(x) must be a power of 2)."""
    n = len(x)
    if n == 0 or (n & (n - 1)) != 0:
        raise ValueError(f"FFT length must be a power of 2, got {n}")
    buf = [complex(float(v), 0.0) for v in x]
    _bit_reverse_permute(buf)

    length = 2
    while length <= n:
        half = length // 2
        angle = -2.0 * math.pi / length
        w_step = cmath.exp(1j * angle)
        for start in range(0, n, length):
            w = 1.0 + 0.0j
            for k in range(half):
                u = buf[start + k]
                v = buf[start + k + half] * w
                buf[start + k] = u + v
                buf[start + k + half] = u - v
                w *= w_step
        length <<= 1
    return buf


def hann_window(n: int) -> list[float]:
    if n <= 1:
        return [1.0] * n
    return [0.5 * (1.0 - math.cos(2.0 * math.pi * i / (n - 1))) for i in range(n)]


_HANN_2048 = hann_window(FFT_SIZE)


def compute_spectrum_power_and_db(
    samples: Sequence[float],
    fft_size: int = FFT_SIZE,
) -> tuple[list[float], list[float]]:
    """De-means `samples`, applies Hann window, returns (power[0..N/2], db[0..N/2])."""
    if len(samples) < fft_size:
        raise ValueError(f"Need at least {fft_size} samples, got {len(samples)}")
    seg = [float(s) for s in samples[:fft_size]]
    mean = sum(seg) / fft_size
    win = _HANN_2048 if fft_size == FFT_SIZE else hann_window(fft_size)
    windowed = [(seg[i] - mean) * win[i] for i in range(fft_size)]
    spec = fft_radix2(windowed)

    half = fft_size // 2 + 1
    scale = 2.0 / fft_size
    power: list[float] = []
    db: list[float] = []
    for k in range(half):
        mag = abs(spec[k]) * scale
        p = mag * mag
        power.append(p)
        db.append(10.0 * math.log10(max(p, 1e-12)))
    return power, db


def decimate_to_512_bins(db_bins: Sequence[float]) -> list[float]:
    """Decimates 1,025 rfft bins (0..4 kHz) into 512 display bins (~7.8 Hz/bin)."""
    n_in = len(db_bins)
    out: list[float] = []
    for i in range(SPECTRUM_BINS):
        lo = int(i * (n_in - 1) / SPECTRUM_BINS)
        hi = max(lo + 1, int((i + 1) * (n_in - 1) / SPECTRUM_BINS))
        out.append(max(db_bins[lo:hi]))
    return out


def extract_frame_features(
    samples: Sequence[float],
    sample_rate_hz: int = SAMPLE_RATE_HZ,
    fft_size: int = FFT_SIZE,
    k_mad: float = 4.0,
) -> dict[str, Any]:
    """Extracts single-frame features aligned with classification.schema.json."""
    power, db = compute_spectrum_power_and_db(samples, fft_size=fft_size)
    bin_hz = sample_rate_hz / fft_size

    b_lo = max(1, int(round(80.0 / bin_hz)))
    b_hi = min(len(power) - 2, int(round(1200.0 / bin_hz)))
    b_1k = min(len(power) - 1, int(round(1000.0 / bin_hz)))

    band_db = db[b_lo : b_hi + 1]
    med = statistics.median(band_db)
    mad = statistics.median([abs(v - med) for v in band_db])
    # Guard against ultra-quiet synthetic/digital noise floors (-110 dB) exposing 16-bit quantization ripples
    dyn_floor = max(band_db) - 42.0
    thresh = max(med + k_mad * max(mad, 0.5), dyn_floor)

    # Local spectral peaks above adaptive floor in 80..1200 Hz
    peaks: list[int] = []
    for b in range(b_lo, b_hi + 1):
        if db[b] > thresh and db[b] >= db[b - 1] and db[b] >= db[b + 1]:
            peaks.append(b)

    # Harmonic Product Spectrum (order 4) for f0 in 80..500 Hz
    f0_lo = max(1, int(round(80.0 / bin_hz)))
    f0_hi = min((len(power) - 1) // 4, int(round(500.0 / bin_hz)))
    hps_scores: list[tuple[float, int]] = []
    for b in range(f0_lo, f0_hi + 1):
        prod = math.sqrt(power[b]) * math.sqrt(power[2 * b]) * math.sqrt(power[3 * b]) * math.sqrt(
            power[4 * b]
        )
        hps_scores.append((prod, b))

    f0_hz: float | None = None
    harmonic_count = 0
    harmonicity = 0.0
    if peaks and hps_scores:
        if len(peaks) == 1 and f0_lo <= peaks[0] <= f0_hi:
            # Pure single tone: pick the peak directly instead of HPS subharmonics
            best_b = peaks[0]
            best_prod = power[best_b]
        else:
            best_prod, best_b = max(hps_scores, key=lambda x: x[0])
            # Octave-doubling guard: if HPS landed on 2*f0 or 3*f0 while true f0 & odd harmonics
            # are prominent above threshold, step down to the true fundamental.
            for div in (2, 3):
                sub_b = int(round(best_b / div))
                if f0_lo <= sub_b <= f0_hi and 3 * sub_b < len(db):
                    sub_lo = max(1, sub_b - 1)
                    sub_hi = min(len(db) - 1, sub_b + 1)
                    cand_b = max(range(sub_lo, sub_hi + 1), key=lambda k: db[k])
                    h2_b = min(len(db) - 1, 2 * cand_b)
                    h3_b = min(len(db) - 1, 3 * cand_b)
                    sub_fund_ok = db[cand_b] > thresh
                    sub_odd_ok = max(db[max(1, h3_b - 1) : min(len(db), h3_b + 2)]) > thresh
                    sub_even_ok = max(db[max(1, h2_b - 1) : min(len(db), h2_b + 2)]) > thresh
                    if sub_fund_ok and sub_odd_ok and sub_even_ok:
                        best_b = cand_b
                        break
        fund_above = db[best_b] > thresh
        h2_above = 2 * best_b < len(db) and db[2 * best_b] > thresh
        h3_above = 3 * best_b < len(db) and db[3 * best_b] > thresh
        if not fund_above and h2_above and not h3_above:
            best_b = 2 * best_b
            fund_above = True
        has_prominence = best_prod > 0.0 and (fund_above or (h2_above and h3_above))
        if has_prominence:
            cand_f0 = round(best_b * bin_hz, 2)
            matched_peaks = 0
            matched_harmonics: set[int] = set()
            for pk in peaks:
                pk_hz = pk * bin_hz
                m = int(round(pk_hz / cand_f0))
                if 1 <= m <= 10 and abs(pk_hz - m * cand_f0) <= max(1.5 * bin_hz, 0.03 * m * cand_f0):
                    matched_peaks += 1
                    matched_harmonics.add(m)
            harmonic_count = len(matched_harmonics)
            if harmonic_count > 0:
                f0_hz = cand_f0
                harmonicity = round(matched_peaks / len(peaks), 4)

    # Spectral flatness (Wiener entropy) in 80..1200 Hz
    band_p = [max(p, 1e-12) for p in power[b_lo : b_hi + 1]]
    arith_mean = sum(band_p) / len(band_p)
    geom_mean = math.exp(sum(math.log(p) for p in band_p) / len(band_p))
    spectral_flatness = min(1.0, max(0.0, geom_mean / max(arith_mean, 1e-12)))

    # Band energy ratio: [80..1000 Hz] / [1000..4000 Hz]
    low_e = sum(power[b_lo : b_1k + 1])
    high_e = sum(power[b_1k + 1 :])
    band_ratio = low_e / max(high_e, 1e-12)

    return {
        "f0_hz": f0_hz,
        "harmonic_count": harmonic_count,
        "harmonicity": round(harmonicity, 4),
        "spectral_flatness": round(spectral_flatness, 4),
        "band_ratio": round(band_ratio, 4),
        "noise_floor_med_db": round(med, 2),
        "noise_floor_mad_db": round(mad, 2),
    }


def extract_clip_features(
    samples: Sequence[float],
    sample_rate_hz: int = SAMPLE_RATE_HZ,
    fft_size: int = FFT_SIZE,
    hop_size: int = HOP_SIZE,
) -> dict[str, Any]:
    """Aggregates frame features over a multi-frame clip and computes `f0_stability_hz`."""
    if len(samples) < fft_size:
        raise ValueError(f"Clip too short ({len(samples)} < {fft_size})")

    frames: list[dict[str, Any]] = []
    for start in range(0, len(samples) - fft_size + 1, hop_size):
        frames.append(
            extract_frame_features(
                samples[start : start + fft_size],
                sample_rate_hz=sample_rate_hz,
                fft_size=fft_size,
            )
        )

    f0_vals = [f["f0_hz"] for f in frames if f["f0_hz"] is not None]
    f0_med = round(statistics.median(f0_vals), 2) if f0_vals else None
    f0_stab = round(statistics.pstdev(f0_vals), 3) if len(f0_vals) >= 2 else 0.0

    return {
        "f0_hz": f0_med,
        "harmonic_count": int(round(statistics.median([f["harmonic_count"] for f in frames]))),
        "harmonicity": round(statistics.median([f["harmonicity"] for f in frames]), 4),
        "spectral_flatness": round(
            statistics.median([f["spectral_flatness"] for f in frames]), 4
        ),
        "f0_stability_hz": f0_stab,
        "band_ratio": round(statistics.median([f["band_ratio"] for f in frames]), 4),
        "frame_count": len(frames),
    }


def read_wav_mono_8k(wav_path: Path) -> list[float]:
    """Reads an uncompressed PCM WAV (8-bit or 16-bit) and downsamples linearly to 8 kHz."""
    with wave.open(str(wav_path), "rb") as wf:
        n_ch = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        sr = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)

    if sampwidth == 1:
        vals = [(b - 128) / 128.0 for b in raw]
    elif sampwidth == 2:
        total = len(raw) // 2
        ints = struct.unpack(f"<{total}h", raw)
        vals = [v / 32768.0 for v in ints]
    else:
        raise ValueError(f"Unsupported WAV sample width: {sampwidth} bytes")

    if n_ch > 1:
        mono = [sum(vals[i : i + n_ch]) / n_ch for i in range(0, len(vals), n_ch)]
    else:
        mono = vals

    if sr == SAMPLE_RATE_HZ:
        return mono

    # Simple linear resampling to 8 kHz for offline WAV inspection
    out_len = int(len(mono) * SAMPLE_RATE_HZ / sr)
    if out_len <= 1:
        return mono
    ratio = sr / SAMPLE_RATE_HZ
    out: list[float] = []
    max_idx = len(mono) - 1
    for i in range(out_len):
        pos = i * ratio
        idx = int(pos)
        frac = pos - idx
        if idx >= max_idx:
            out.append(mono[max_idx])
        else:
            out.append(mono[idx] * (1.0 - frac) + mono[idx + 1] * frac)
    return out


def validate_clips_manifest(manifest_path: Path, repo_root: Path) -> list[str]:
    """Validates `audio_lab/clips_manifest.json` against AGENTS.md §4.4 firewall."""
    errors: list[str] = []
    data = json.loads(manifest_path.read_text(encoding="utf-8"))
    if "clips" not in data or not isinstance(data["clips"], list):
        return ["clips_manifest.json must contain a 'clips' array"]

    for idx, clip in enumerate(data["clips"]):
        rel = clip.get("path", "")
        if not rel.startswith("audio_lab/committed/"):
            errors.append(f"clip[{idx}]: path must start with 'audio_lab/committed/', got '{rel}'")
            continue
        full = repo_root / rel
        if not full.exists():
            errors.append(f"clip[{idx}]: file missing on disk: {rel}")
            continue
        raw = full.read_bytes()
        if len(raw) >= MAX_COMMITTED_CLIP_BYTES:
            errors.append(f"clip[{idx}]: exceeds 1 MB limit ({len(raw)} bytes): {rel}")
        expected_sha = clip.get("sha256", "")
        actual_sha = hashlib.sha256(raw).hexdigest()
        if expected_sha and expected_sha != actual_sha:
            errors.append(f"clip[{idx}]: sha256 mismatch for {rel}")

        meta_blob = " ".join(
            str(clip.get(k, "")) for k in ("source", "license", "notes", "path")
        ).lower()
        for tok in FORBIDDEN_DATASET_TOKENS:
            if tok in meta_blob:
                errors.append(f"clip[{idx}]: forbidden dataset/source token '{tok}' in {rel}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(
        description="OrbWeaver P3 Audio Lab feature extractor & clips_manifest validator."
    )
    parser.add_argument("--wav", type=Path, help="Extract 6 features from a single WAV file.")
    parser.add_argument("--csv-out", type=Path, help="Optional CSV output path.")
    parser.add_argument("--label", default="UNLABELED", help="Class label for CSV row.")
    parser.add_argument("--session", default="S01", help="Recording session ID (for session-split).")
    parser.add_argument(
        "--validate-manifest",
        action="store_true",
        help="Validate audio_lab/clips_manifest.json against Guardrail 4.",
    )
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parents[1]
    if args.validate_manifest:
        errs = validate_clips_manifest(repo_root / "audio_lab" / "clips_manifest.json", repo_root)
        if errs:
            for e in errs:
                print(f"ERROR: {e}")
            return 1
        print("OK: audio_lab/clips_manifest.json passed Guardrail 4 checks.")
        return 0

    if args.wav:
        samples = read_wav_mono_8k(args.wav)
        feats = extract_clip_features(samples)
        row = {
            "file": args.wav.name,
            "session_id": args.session,
            "label": args.label,
            "provenance": "MODELED",
            "lab_only": True,
            **feats,
        }
        print(json.dumps(row, indent=2))
        if args.csv_out:
            write_header = not args.csv_out.exists()
            with args.csv_out.open("a", newline="", encoding="utf-8") as fh:
                writer = csv.DictWriter(fh, fieldnames=list(row.keys()))
                if write_header:
                    writer.writeheader()
                writer.writerow(row)
        return 0

    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
