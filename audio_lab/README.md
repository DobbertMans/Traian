# Audio Lab (`P3`)

- **License Firewall (`AGENTS.md` §4.4):** NEVER commit DroneAudioDataset, ESC-50, or third-party Shahed recordings (YouTube/news).
- Put raw local recordings and generated bench WAVs in git-ignored `audio_lab/raw/`.
- Commit only team-recorded laboratory clips `< 1 MB` in `audio_lab/committed/` AND register every clip in `audio_lab/clips_manifest.json` (or commit extracted feature CSVs only).
- Play clips through a large Bluetooth/party speaker (laptop speakers roll off below 150–400 Hz).

## Tools & Gate 2 Artifacts (`audio_lab/`)

| File | Purpose |
| :--- | :--- |
| `bench_test.py` | 500,000 baud binary serial client (`contracts/serial_protocol.md`), 200 Hz / 440 Hz 2,048-pt Hann FFT analyzer, `grove` vs `mic` go/no-go decision engine, direct Grove WAV clip capture (`--record-clip`), local WAV tone generator (`--generate-tones`), and offline `HYPOTHETICAL` self-test (`--simulate`). |
| `bench_test_protocol.md` | Step-by-step 20-minute physical hardware bench-test runbook for the Seeeduino Lotus. |
| `bench_test_report.md` | Bench test report with SNR/clipping metrics, `grove` vs `mic` primary-source decision, and hardware sign-off checklist (currently `HYPOTHETICAL` offline simulation; overwrite with `--port` on physical kit). |
| `feature_extractor.py` | Pure-Python 6-feature acoustic extractor matching `contracts/schemas/classification.schema.json` (`f0_hz`, `harmonic_count`, `harmonicity`, `spectral_flatness`, `f0_stability_hz`, `band_ratio`, with HPS octave-doubling guard) + Guardrail 4 `clips_manifest.json` validator. |
| `build_dataset.py` | Deterministic 4-session lab dataset builder (36 clips across disjoint `train` / `val` sessions; writes raw WAVs to git-ignored `audio_lab/raw/`, 6 representative `< 1 MB` clips to `audio_lab/committed/`, updates `clips_manifest.json` & `features_session_split.csv`, plus `--ingest-index` for physical recordings). |
| `eval_classifier.py` | Pure-Python session-split classifier evaluator (strict zero-leakage check, standardized multinomial logistic regression + k-NN `k=5` cross-check) exporting `confusion_matrix.json` + model weights for `P2`. |
| `clips_manifest.json` | Guardrail 4 manifest of committed `< 1 MB` lab clips with SHA-256 hashes, session IDs, provenance, and licenses. |
| `features_session_split.csv` | Extracted 6-feature session-split dataset (`18 train` / `18 val`, 3 classes, zero session leakage). |
| `confusion_matrix.json` | Held-out session-split confusion matrix (`lab_only: true`, `provenance: "MODELED"`), hard-negative report, and exported logistic regression parameters for `P2` / `P6`. |
| `tests/test_audio_lab.py` | Unit tests covering cross-language CRC-8/framing parity, FFT peak & LM358 harmonic detection, fallback decision logic, feature bounds, HPS octave guard, firewall checks, and session-split evaluation parity. |

## Quick Commands

```bash
# Run audio_lab unit tests (zero external deps beyond stdlib)
python3 audio_lab/tests/test_audio_lab.py

# Run offline HYPOTHETICAL bench-test self-check (no hardware required)
python3 audio_lab/bench_test.py --simulate --report audio_lab/bench_test_report.md

# Rebuild session-split dataset, clips_manifest.json, features CSV, and confusion_matrix.json
python3 audio_lab/build_dataset.py && python3 audio_lab/eval_classifier.py

# Generate local 200 Hz, 440 Hz, and synthetic piston-proxy WAVs into git-ignored audio_lab/raw/
python3 audio_lab/bench_test.py --generate-tones

# Run physical 20-min bench test with flashed Seeeduino Lotus (overwrites report with OBSERVED)
python3 audio_lab/bench_test.py --port /dev/ttyUSB0 --duration 3.0 --report audio_lab/bench_test_report.md

# Validate clips_manifest.json against Guardrail 4
python3 audio_lab/feature_extractor.py --validate-manifest
```
