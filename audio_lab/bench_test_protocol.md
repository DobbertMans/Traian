# 20-Minute Grove Kit 200 Hz / 440 Hz Bench Test Runbook (`P3`)

> **Goal (Gate 1 — `PLAN.md`):** Decide honestly whether the primary live FFT source is `grove` (Grove Sound Sensor v1.6 on A2 → 8 kHz serial) or `mic` (laptop microphone fallback, keeping the Grove kit as physical node UI + env/tamper pack).

## 0. Pre-Flight Silkscreen & Hardware Check (3 min)

Verify silkscreen labels on the physical Grove Beginner Kit for Arduino (`AGENTS.md` §4.9):
- [ ] Sound sensor on **A2** (`LM358`, AC-coupled, half-wave clipped)
- [ ] Rotary potentiometer on **A0**
- [ ] Light sensor on **A6**
- [ ] LED on **D4**, passive buzzer on **D5**, button on **D6**
- [ ] OLED 0.96" (`SSD1315`) & LIS3DHTR accelerometer on **I2C**
- [ ] Check Temp/RH & Pressure silkscreen:
  - Post-Oct 2025 (**Kit Rev 2**): **DHT20** (I2C `0x38`) + **SPA06-003** (I2C `0x77`)
  - Older (**Kit Rev 1**): **DHT11** (D3) + **BMP280** (I2C `0x77`)
  - Firmware auto-detects and reports `kit_rev` in `0x03 HELLO`.

## 1. Flash Firmware & Generate Local Test Tones (5 min)

1. Open [`firmware/orbweaver_node/orbweaver_node.ino`](../firmware/orbweaver_node/orbweaver_node.ino) in Arduino IDE (`Board: Arduino Uno`, `Port: /dev/ttyUSB0` or `/dev/cu.usbserial-*`) and upload.
   - *(Optional)* Install `U8g2` library for U8x8 OLED fonts; the sketch also compiles cleanly with zero external libraries using its built-in minimal SSD1315 driver.
2. Generate local pure-tone WAVs into **git-ignored** `audio_lab/raw/`:
   ```bash
   python3 audio_lab/bench_test.py --generate-tones
   ```
   *(Never move raw recordings out of `audio_lab/raw/` unless trimmed `< 1 MB` and registered in `audio_lab/clips_manifest.json`.)*

## 2. Run Automated 200 Hz / 440 Hz Bench Test (8 min)

Place a **Bluetooth or party speaker** (NOT laptop speakers, which roll off below 150–400 Hz) **10–20 cm** from the Grove sound sensor capsule at loud playback (~75–85 dB SPL).

```bash
python3 audio_lab/bench_test.py --port /dev/ttyUSB0 --duration 3.0 --report audio_lab/bench_test_report.md
```

The CLI automatically:
1. Sends `0x11 PING` and verifies `0x03 HELLO` (`fw 0.2.0`, `kit_rev`).
2. Sends `0x10 ALERT` frames to confirm **LED D4**, **buzzer D5**, and **OLED SSD1315** text updates.
3. Captures 3 s of `0x01 AUDIO` during `200 Hz` playback and 3 s during `440 Hz` playback.
4. Measures serial drop rate (`seq` gaps), CRC errors, clipping fraction, fundamental peak accuracy, SNR above noise floor, and LM358 half-wave clipping harmonics (`2f0`, `3f0`, `4f0`).
5. Logs live `0x02 STATUS` (press **D6**, turn **A0**, tap board for **LIS3DHTR** tamper, cover/uncover **A6** for light tamper).

## 3. Go / No-Go Decision Rule (4 min)

| Criterion | Pass (`primary_source = grove`) | Fallback (`primary_source = mic`) |
| :--- | :--- | :--- |
| Serial audio drop rate | `< 1%` | `≥ 1%` |
| 200 Hz & 440 Hz peak error | `≤ ±8 Hz` | `> ±8 Hz` |
| Fundamental SNR above median floor | `≥ 12 dB` | `< 12 dB` |
| ADC hard-clipping ratio | `< 25%` | `≥ 25%` |

- **If PASS:** Run `P2` backend with `--source grove --port <PORT>` and display the mandated Romanian honesty label:
  > *"Microfon analogic ieftin (LM358); în producție: MEMS I2S"*
- **If FALLBACK:** Run `P2` backend with `--source mic` (laptop mic for FFT + Grove kit over USB for OLED, LED, buzzer, button, pot, tamper, and temp/RH/pressure) and display:
  > *"Analiza audio: microfonul laptopului (prototip)"*
- Record the measured `OBSERVED` decision in `DECISIONS.md` (`D-XX`) and commit `audio_lab/bench_test_report.md`.
