# Firmware — Seeeduino Lotus (`P3`)

- **Wire contract:** [`contracts/serial_protocol.md`](../contracts/serial_protocol.md) (`500,000` baud 8N1, `0xA5 0x5A`, CRC-8 poly `0x07`).
- **Hardware target:** Grove Beginner Kit for Arduino — Seeeduino Lotus (ATmega328P @ 16 MHz, 2 KB SRAM, CP2102N USB-serial).
- **Important:** Verify board silkscreen pins before flashing (`AGENTS.md` §4.9).

## Architecture (`firmware/orbweaver_node/`)

| File | Role |
| :--- | :--- |
| `orbweaver_node/orbweaver_protocol.h` | Pure C++11 / AVR-safe binary framing, CRC-8 (`0x07`), `STATUS`/`HELLO` packers, streaming RX parser (`ALERT`/`PING`), sensor math, pot `A0` anti-jitter EMA+hysteresis filter, one-shot transition buzzer FSM, and speaker-vibration-hardened tamper detector (host-testable via `g++`). |
| `orbweaver_node/orbweaver_node.ino` | Stage-hardened Seeeduino Lotus sketch (`v0.2.1`): `Wire.setWireTimeout(3000, true)` I2C lockup protection + per-sensor fault backoff, 2 KB SRAM PROGMEM budget (~900 B free headroom), boot self-test (2× LED `D4` blink + OLED `"ORBWEAVER READY"` / `"500k BAUD . WAITING"`), Timer1 CTC 8,000.000 Hz `ADC_vect` ISR ring buffer (512 B, zero-copy TX), interleaved 10 Hz `A0` pot + `A6` light sampling, 10 Hz `0x02 STATUS`, non-blocking I2C drivers (LIS3DHTR 50 Hz ODR, DHT20, SPA06-003, BMP280), `0x10 ALERT` (LED D4, one-shot non-blocking Timer2 buzzer D5, OLED SSD1315 ≤ 2 Hz outside ISR), and `0x11 PING` → `0x03 HELLO`. |
| `tests/test_protocol.cpp` | Host unit tests covering wire bytes, CRC-8, RX parser edge cases, pot anti-jitter, buzzer level transitions (`0→1→2→3→0`), speaker-vibration-resistant tamper detection, and SRAM struct budgets. |
| `tests/test_sketch_sim.cpp` | Full `.ino` host compile & simulation test verifying boot self-test, `Wire.setWireTimeout`, zero `delay()` in `loop()`, ISR ring buffer, pot anti-jitter, `0→1→2→3→0` ALERT transitions, and I2C timeout resilience. |

## Key Engineering Choices

1. **500,000 baud 8N1:** 0% UBRR clock error at 16 MHz (unlike 115,200 / 230,400 baud). Link load for 8 kHz 8-bit `AUDIO` + 10 Hz `STATUS` is ~8.5 kB/s (~17% of the 50 kB/s capacity).
2. **Timer1 Auto-Triggered ADC + Interleaved `A0`/`A6`:**
   - Timer1 CTC (`prescaler 8`, `OCR1A = OCR1B = 249`) triggers `A2` (`ADLAR = 1`) at exact `8,000.000 Hz` with ADC prescaler 32 (`500 kHz` ADC clock, `26 µs` per conversion).
   - Every 400 audio ticks (`20 Hz`), `ADC_vect` performs a single 10-bit conversion on `A0` (pot) or `A6` (light) in the remaining `95 µs` before the next tick (`> 60 µs` margin), avoiding any `analogRead()` collision with the audio ISR.
   - `AVCC` (5 V) is retained across all channels so `A0` and `A6` (0–5 V) do not clip and no AREF settling glitch occurs.
3. **Zero External Libraries Required (Optional `U8g2`):**
   - LIS3DHTR (`0x19`), DHT20 (`0x38`), SPA06-003 (`0x77`/`0x76`), and BMP280 (`0x77`/`0x76`) are driven directly over `<Wire.h>` at 400 kHz with **zero `delay()` calls**, preventing audio ring-buffer overruns.
   - Kit revision (`kit_rev = 1` vs `2`) is auto-detected on boot and reported in `0x03 HELLO`.
   - If the `U8g2` library is installed in Arduino IDE (`<U8x8lib.h>`), the sketch automatically uses `U8x8` (zero framebuffer); otherwise it falls back to a built-in minimal `Wire.h` SSD1315/SSD1306 5×7 PROGMEM text driver.

## Flashing the Seeeduino Lotus

1. Connect the Grove Beginner Kit via USB (install Silicon Labs CP210x driver if needed).
2. Open `firmware/orbweaver_node/orbweaver_node.ino` in Arduino IDE (or `arduino-cli`):
   - **Board:** `Arduino Uno` (`arduino:avr:uno`)
   - **Port:** `/dev/ttyUSB0` (Linux) or `/dev/cu.usbserial-*` (macOS)
   - *(Optional)* Install **U8g2** from Library Manager for `U8x8` OLED fonts (the sketch also compiles without it).
3. Upload (verify 2× LED `D4` blinks + OLED `"ORBWEAVER READY"` immediately on USB connect), then run the 10-second peripheral verifier or 20-minute bench test from repo root:
   ```bash
   # Fast 10-second live peripheral check (HELLO, ~10 Hz STATUS, sensors, ALERT 0->1->2->0)
   python3 audio_lab/bench_test.py --port auto --verify-peripherals

   # Full 200 Hz / 440 Hz speaker bench test
   python3 audio_lab/bench_test.py --port /dev/ttyUSB0
   ```

## Running Firmware Host Tests

```bash
g++ -std=c++11 -Wall -Wextra -Werror -Ifirmware/orbweaver_node \
  firmware/tests/test_protocol.cpp -o /tmp/test_orbweaver_protocol && /tmp/test_orbweaver_protocol
g++ -std=c++11 -Wall -Wextra -Werror -Ifirmware/tests/mock_avr -Ifirmware/orbweaver_node \
  firmware/tests/test_sketch_sim.cpp -o /tmp/test_orbweaver_sketch_sim && /tmp/test_orbweaver_sketch_sim
```
