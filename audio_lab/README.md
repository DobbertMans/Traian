# Audio Lab (`P3`)

- **License Firewall (`AGENTS.md` §4.4):** NEVER commit DroneAudioDataset, ESC-50, or third-party Shahed recordings (YouTube/news).
- Put raw local recordings and generated bench WAVs in git-ignored `audio_lab/raw/`.
- Commit only team-recorded laboratory clips `< 1 MB` in `audio_lab/committed/` AND register every clip in `audio_lab/clips_manifest.json` (or commit extracted feature CSVs only).
- Play clips through a large Bluetooth/party speaker (laptop speakers roll off below 150–400 Hz).

## Tools (`audio_lab/`)

| File | Purpose |
| :--- | :--- |
| `bench_test.py` | 500,000 baud binary serial client (`contracts/serial_protocol.md`), 200 Hz / 440 Hz 2,048-pt Hann FFT analyzer, `grove` vs `mic` go/no-go decision engine, local WAV tone generator (`--generate-tones`), and offline `HYPOTHETICAL` self-test (`--simulate`). |
| `bench_test_protocol.md` | Step-by-step 20-minute physical hardware bench-test runbook for the Seeeduino Lotus. |
| `feature_extractor.py` | Pure-Python 6-feature acoustic extractor matching `contracts/schemas/classification.schema.json` (`f0_hz`, `harmonic_count`, `harmonicity`, `spectral_flatness`, `f0_stability_hz`, `band_ratio`) + Guardrail 4 `clips_manifest.json` validator. |
| `tests/test_audio_lab.py` | Unit tests covering cross-language CRC-8/framing parity, FFT peak & LM358 harmonic detection, fallback decision logic, feature bounds, and firewall checks. |

## Quick Commands

```bash
# Run audio_lab unit tests (zero external deps beyond stdlib)
python3 audio_lab/tests/test_audio_lab.py

# Run offline HYPOTHETICAL bench-test self-check (no hardware required)
python3 audio_lab/bench_test.py --simulate

# Generate local 200 Hz, 440 Hz, and synthetic piston-proxy WAVs into git-ignored audio_lab/raw/
python3 audio_lab/bench_test.py --generate-tones

# Run physical 20-min bench test with flashed Seeeduino Lotus
python3 audio_lab/bench_test.py --port /dev/ttyUSB0 --duration 3.0 --report audio_lab/bench_test_report.md

# Validate clips_manifest.json against Guardrail 4
python3 audio_lab/feature_extractor.py --validate-manifest
```
