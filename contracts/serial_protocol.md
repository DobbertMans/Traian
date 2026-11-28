# OrbWeaver Serial Wire Protocol (`P3` Firmware ↔ `P2` Rust Backend)

> **Frozen Contract (Annex B5).** Owned by `P1`. Never modify frame layout, baud rate, or CRC polynomial without `P1` approval and matching updates in `firmware/`, `backend/`, and `contracts/`.

## 1. Physical Link Parameters

- **Board:** Seeeduino Lotus (ATmega328P @ 16 MHz, 2 KB SRAM, CP2102N USB-serial) — Grove Beginner Kit for Arduino.
- **Baud rate:** **`500,000` baud, 8N1** (`0%` UBRR clock error at 16 MHz; do **NOT** use 115,200 or 230,400 baud).
- **Byte order:** Little-endian (`LE`) for all multi-byte integers.
- **Audio DSP rule:** All 2,048-point FFT, de-meaning, noise-floor/MAD thresholding, and classification run on the **host Rust backend**, never on the ATmega328P.

## 2. Frame Structure

```text
+------+------+------+--------+--------+------------------+------+
| 0xA5 | 0x5A | type | len_lo | len_hi | payload[0..len]  | crc8 |
+------+------+------+--------+--------+------------------+------+
  2 bytes      1 B    2 bytes (u16 LE)   len bytes          1 B
```

- **Sync preamble:** `0xA5 0x5A`
- **`type` (`u8`):** Frame type identifier (see Sections 3–4).
- **`len` (`u16` LE):** Byte length of `payload` (max 512 bytes).
- **`crc8` (`u8`):** CRC-8 with polynomial **`0x07`** (init `0x00`, MSB-first, no reflect, final XOR `0x00`) computed over `[type, len_lo, len_hi, payload...]`.

```c
// Reference CRC-8 (poly 0x07)
uint8_t orbweaver_crc8(const uint8_t *data, uint16_t len) {
  uint8_t crc = 0x00;
  for (uint16_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (uint8_t b = 0; b < 8; b++) {
      crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x07) : (uint8_t)(crc << 1);
    }
  }
  return crc;
}
```

## 3. Board → Host Frames

### `0x01 AUDIO` (~31.25 Hz, ~8.2 kB/s)
- **Length:** `258` bytes
- **Payload:**
  - `seq` (`u16` LE): monotonic frame sequence counter (wraps at 65535)
  - `samples[256]` (`uint8[256]`): 8-bit unsigned ADC samples (top 8 bits of 10-bit ADC via `ADLAR=1`) sampled on pin **A2** at **8,000 Hz** via timer-driven ISR ring buffer (32 ms/frame).

### `0x02 STATUS` (10 Hz)
- **Length:** `20` bytes
- **Payload:**
  - `button` (`u8`): `0` = released, `1` = pressed (pin **D6**, triggers calibration)
  - `pot` (`u16` LE): raw 10-bit ADC `0..1023` (pin **A0**, maps to threshold multiplier `k`)
  - `light` (`u16` LE): raw 10-bit ADC `0..1023` (pin **A6**, enclosure-open tamper check)
  - `accel_x_mg` (`i16` LE): LIS3DHTR X acceleration in mg
  - `accel_y_mg` (`i16` LE): LIS3DHTR Y acceleration in mg
  - `accel_z_mg` (`i16` LE): LIS3DHTR Z acceleration in mg
  - `temp_c_x10` (`i16` LE): temperature × 10 in °C (e.g., `185` = 18.5 °C)
  - `rh_x10` (`u16` LE): relative humidity × 10 in % (e.g., `620` = 62.0 %)
  - `pressure_pa` (`u32` LE): atmospheric pressure in Pa (`0` if sensor absent)
  - `flags` (`u8`): bit 0 = `tamper_accel`, bit 1 = `tamper_light`, bits 2–7 = reserved (`0`)

### `0x03 HELLO` (on boot and in reply to `0x11 PING`)
- **Length:** `4` bytes
- **Payload:**
  - `fw_major` (`u8`), `fw_minor` (`u8`), `fw_patch` (`u8`)
  - `kit_rev` (`u8`): `1` = older kit (DHT11 on D3 + BMP280), `2` = newer kit (DHT20 I2C + SPA06-003 I2C)

## 4. Host → Board Frames

### `0x10 ALERT`
- **Length:** `1 + text_len` bytes (`text_len <= 20`)
- **Payload:**
  - `level` (`u8`): `0` = CLEAR, `1` = T0, `2` = T1, `3` = T2 (LED **D4** ON at `level >= 1`; buzzer **D5** short pulse pattern at `level >= 2`)
  - `text` (`utf8/ascii`, `0..20` bytes): short status line rendered on OLED 0.96" I2C (SSD1315)

### `0x11 PING`
- **Length:** `0` bytes (board replies with `0x03 HELLO`)

## 5. Timing & Pin Map Constraints (Verify Board Silkscreen)

| Peripheral | Pin / Bus | Notes |
| :--- | :--- | :--- |
| Sound sensor (electret + 2× LM358) | **A2** | AC-coupled, half-wave clipped; de-mean in backend |
| Button (calibrate) | **D6** | Active high on Grove Beginner Kit |
| Rotary potentiometer (`k`) | **A0** | 0..1023 → mapped to `k` in `[1.5, 8.0]` |
| LED | **D4** | ON when `ALERT level >= 1` |
| Buzzer | **D5** | Pattern when `ALERT level >= 2` |
| Light sensor | **A6** | Enclosure tamper light check |
| OLED 0.96" (SSD1315) | **I2C** | Use U8g2 page mode / U8x8; **redraw ≤ 2 Hz and NEVER inside ISR** |
| 3-axis Accel (LIS3DHTR) | **I2C** | Board tap tamper detection |
| Temp / RH (DHT20 or DHT11) | **I2C** / **D3** | Detect kit revision on boot |
| Pressure (SPA06-003 / BMP280) | **I2C** | Send `0` if absent |
