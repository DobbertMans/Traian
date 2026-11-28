# OrbWeaver Grove Kit 200 Hz / 440 Hz Bench Test Report (`P3`)

> **PROVENANCE NOTICE (`HYPOTHETICAL` — Offline Simulation):** Physical Seeeduino Lotus hardware was not attached to this workstation during generation. Spectral numbers below come from `audio_lab/bench_test.py --simulate` (LM358 half-wave rectification + floating-baseline model) and MUST NOT be cited as physical `OBSERVED` bench measurements. Until Adelina runs the physical 20-minute speaker test on hardware and overwrites this file (`OBSERVED`), the Stop-Loss–safe provisional primary live FFT source is **`mic`** (laptop mic for FFT + Grove kit over USB for OLED, LED D4, buzzer D5, button D6, pot A0, tamper, and env sensors).

- **Timestamp (UTC):** `2026-11-28T20:06:59Z`
- **Provenance:** `HYPOTHETICAL`
- **Port / Mode:** `SIMULATED_LM358_HALF_WAVE` (`500000` baud 8N1)
- **Firmware / Kit Rev:** `{'fw_major': 0, 'fw_minor': 2, 'fw_patch': 0, 'kit_rev': 2}`
- **Bench Gate Result (`grove` vs `mic`):** **`grove`** (passed=`True`)
- **Active Demo Primary-Source Decision:** **`mic`**
- **Mandated Romanian Honesty Label (Annex B7):** *"Analiza audio: microfonul laptopului (prototip)"*
- **Decision Rationale:** All 200 Hz / 440 Hz SNR, frequency, and drop checks passed.

## Tone Spectral Results (2,048-pt Hann FFT @ 8 kHz, De-Meaned)

| Metric | 200 Hz Test | 440 Hz Test | Pass Criterion |
| :--- | ---: | ---: | :--- |
| Measured Peak (Hz) | 199.22 | 441.41 | ±8.0 Hz |
| Frequency Error (Hz) | -0.78 | +1.41 | ≤ ±8.0 Hz |
| Fundamental SNR (dB) | 51.93 | 51.41 | ≥ 12.0 dB |
| Harmonics SNR (dB) | `{'2f0': 43.89, '3f0': 2.41, '4f0': 30.86}` | `{'2f0': 44.26, '3f0': 2.95, '4f0': 29.51}` | Expect 2f0/3f0 from LM358 clipping |
| Peak-to-Peak (LSB) | 89 | 90 | > 20 LSB |
| Clip Ratio | 0.00% | 0.00% | < 25% |

## Serial Link & Peripherals

- **Audio Frames Received:** `74` (dropped: `0`, drop rate: `0.000%`, CRC errors: `0`)
- **STATUS Frames Received:** `1`
- **Latest STATUS Snapshot:** `{"button": 0, "pot": 512, "light": 120, "accel_x_mg": 4, "accel_y_mg": -8, "accel_z_mg": 1002, "temp_c": 21.5, "rh_pct": 48.0, "pressure_pa": 101320, "tamper_accel": false, "tamper_light": false, "flags": 0}`

## Physical Hardware Sign-Off Checklist (Seeeduino Lotus)

| Check | Expected (`contracts/serial_protocol.md`) | Status |
| :--- | :--- | :--- |
| Silkscreen pin verification (`A2`, `A0`, `A6`, `D4`, `D5`, `D6`, I2C, `kit_rev`) | Verified before flashing (`AGENTS.md` §4.9) | PENDING PHYSICAL BOARD |
| `0x11 PING` → `0x03 HELLO` (`fw 0.2.0`) | Valid CRC-8 frame at 500,000 baud 8N1 | SIMULATED ONLY (HYPOTHETICAL) |
| 8 kHz `0x01 AUDIO` zero-drop stream | `< 1%` dropped frames, `0` CRC errors | SIMULATED ONLY (HYPOTHETICAL) |
| Button `D6` calibration + Pot `A0` threshold (`k ∈ [1.5, 8.0]`) | Live `STATUS.button` / `STATUS.pot` updates | PENDING PHYSICAL BOARD |
| Board-tap tamper (`LIS3DHTR`) & light tamper (`A6`) | `STATUS.flags` bit 0 / bit 1 latched 2.5 s | PENDING PHYSICAL BOARD |
| Host `0x10 ALERT` → OLED SSD1315 (≤ 2 Hz), LED `D4`, buzzer `D5` | LED ON at `level >= 1`, chirp at `level >= 2` | PENDING PHYSICAL BOARD |

### Re-running on Physical Hardware (Overwrites with `OBSERVED` Measurements)

```bash
# 1. Generate local 200 Hz / 440 Hz / piston-proxy WAVs into git-ignored audio_lab/raw/
python3 audio_lab/bench_test.py --generate-tones

# 2. Flash firmware/orbweaver_node/orbweaver_node.ino (Board: Arduino Uno) and run live bench test
python3 audio_lab/bench_test.py --port /dev/ttyUSB0 --duration 3.0 --report audio_lab/bench_test_report.md

# 3. Optional: capture raw 8 kHz Grove WAV clip directly into git-ignored audio_lab/raw/
python3 audio_lab/bench_test.py --port /dev/ttyUSB0 --duration 4.0 --record-clip audio_lab/raw/grove_capture.wav
```
