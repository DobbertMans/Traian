/*
 * OrbWeaver Sensor Node Firmware (Seeeduino Lotus / ATmega328P @ 16 MHz, 2 KB SRAM)
 * Station P3 (Adelina) — Hardened Stage-Ready Firmware (v0.2.1)
 *
 * Frozen Wire Contract: contracts/serial_protocol.md
 * - 500,000 baud 8N1 (0% UBRR clock error at 16 MHz; NEVER 115200/230400)
 * - Frame: 0xA5 0x5A | type (u8) | len (u16 LE) | payload | crc8 (poly 0x07)
 * - Board -> Host:
 *     0x01 AUDIO  (258 B, ~31.25 Hz): seq (u16 LE) + 256 x uint8 ADC samples @ 8 kHz (A2, ADLAR=1)
 *     0x02 STATUS ( 20 B,  10.00 Hz): button D6, filtered pot A0, light A6, LIS3DHTR accel,
 *                                     temp/RH/pressure, tamper flags
 *     0x03 HELLO  (  4 B, boot/PING): fw_major, fw_minor, fw_patch, auto-detected kit_rev (1 or 2)
 * - Host -> Board:
 *     0x10 ALERT  (1 + 0..20 B): level (0=CLEAR,1=T0,2=T1,3=T2) + ASCII OLED line
 *     0x11 PING   (0 B)        : board replies with 0x03 HELLO
 *
 * Hardware Pin Map (verify board silkscreen before flashing — AGENTS.md §4.9):
 *   A2  = Grove Sound Sensor v1.6 (electret + 2x LM358, half-wave clipped, AC-coupled)
 *   A0  = Rotary Potentiometer (EMA + 5-count hysteresis -> maps to k in [1.5, 8.0])
 *   A6  = Light Sensor LS-06 (enclosure-open tamper)
 *   D4  = Red LED (2x boot self-test blink; ON when ALERT level >= 1)
 *   D5  = Passive Buzzer (non-blocking one-shot chirp via Timer2 tone() on transition to T1/T2)
 *   D6  = Calibration Button (active high, 30 ms debounce + accel-tamper press blanking)
 *   D3  = DHT11 fallback pin on Kit Rev 1 (only if I2C DHT20 absent)
 *   I2C = OLED 0.96" SSD1315 (0x3C, redraw <= 2 Hz, NEVER inside ISR),
 *         LIS3DHTR Accel (0x19/0x18, 50 Hz ODR), DHT20 Temp/RH (0x38),
 *         SPA06-003 / BMP280 Pressure (0x77/0x76)
 *
 * ATmega328P 2,048 B SRAM Budget Audit:
 *   - Arduino Core (Serial 128 B + Wire/TWI ~176 B + timer/tone ~66 B) : ~370 B
 *   - 8 kHz ISR audio ring buffer (g_audio_ring[512])                  :  512 B
 *   - ISR scalars, sensors, pressure union (24 B), RX parser (43 B),
 *     tamper (28 B), pot filter (6 B), buzzer FSM (8 B), alert/btn     : ~190 B
 *   - OLED strings & format literals: 100% PROGMEM / PSTR (0 B SRAM)   :    0 B
 *   - Optional U8x8 state (0 B when using built-in PROGMEM driver)     :   ~65 B
 *   ---------------------------------------------------------------------------
 *   Total static SRAM : ~1,072 B (built-in OLED) / ~1,137 B (U8x8)
 *   Free SRAM headroom: ~976 B (built-in) / ~911 B (U8x8) — well above 450-500 B target
 *                       even during peak stack + ISR nesting (~120 B combined).
 *
 * Stage Resilience Hardening:
 *   - Wire.setWireTimeout(3000, true) + per-sensor fault backoff prevents any loose Grove I2C
 *     module from hanging loop() or stalling the 500k baud serial stream.
 *   - Zero delay() calls anywhere inside loop() (boot LED self-test runs in setup() before
 *     Timer1 starts).
 *   - Hybrid mode (--source mic --port auto) compatible: 0x02 STATUS and 0x10 ALERT operate
 *     independently of whether the host consumes or discards 0x01 AUDIO frames.
 */

#include <Arduino.h>
#include <Wire.h>
#include <avr/interrupt.h>
#include <avr/io.h>
#include <avr/pgmspace.h>

#include "orbweaver_protocol.h"

#if defined(__has_include)
#if __has_include(<U8x8lib.h>) && !defined(ORBWEAVER_DISABLE_U8X8)
#define ORBWEAVER_HAVE_U8X8 1
#include <U8x8lib.h>
#else
#define ORBWEAVER_HAVE_U8X8 0
#endif
#else
#define ORBWEAVER_HAVE_U8X8 0
#endif

// ---------------------------------------------------------------------------
// Hardware Pins, ADC Channels & I2C Addresses
// ---------------------------------------------------------------------------

static const uint8_t PIN_DHT11 = 3;
static const uint8_t PIN_LED = 4;
static const uint8_t PIN_BUZZER = 5;
static const uint8_t PIN_BUTTON = 6;

static const uint8_t ADC_CH_POT = 0;   // A0
static const uint8_t ADC_CH_MIC = 2;   // A2
static const uint8_t ADC_CH_LIGHT = 6; // A6

static const uint8_t I2C_ADDR_OLED = 0x3C;
static const uint8_t I2C_ADDR_LIS3DH_PRI = 0x19;
static const uint8_t I2C_ADDR_LIS3DH_ALT = 0x18;
static const uint8_t I2C_ADDR_DHT20 = 0x38;
static const uint8_t I2C_ADDR_PRESS_PRI = 0x77;
static const uint8_t I2C_ADDR_PRESS_ALT = 0x76;

static const uint32_t I2C_TIMEOUT_US = 3000UL;
static const uint32_t I2C_SENSOR_BACKOFF_MS = 2000UL;
static const uint32_t I2C_OLED_BACKOFF_MS = 5000UL;
static const uint8_t I2C_FAULT_LIMIT = 3U;

// ---------------------------------------------------------------------------
// 8 kHz Audio Ring Buffer & Interleaved Auxiliary ADC State (ISR-owned)
// ---------------------------------------------------------------------------

static const uint16_t AUDIO_RING_SIZE = 512U;
static const uint16_t AUDIO_RING_MASK = AUDIO_RING_SIZE - 1U;
static const uint16_t AUX_DIVISOR = 400U; // 8000 Hz / 400 = 20 Hz -> 10 Hz pot + 10 Hz light

static volatile uint8_t g_audio_ring[AUDIO_RING_SIZE];
static volatile uint16_t g_audio_head = 0;
static volatile uint16_t g_audio_tail = 0;
static volatile uint16_t g_audio_overruns = 0;

static volatile uint16_t g_latest_pot = 512;
static volatile uint16_t g_latest_light = 0;
static volatile uint8_t g_adc_state = 0;      // 0 = MIC (A2), 1 = AUX (A0/A6)
static volatile uint8_t g_aux_next_light = 0; // toggles 0 (pot) <-> 1 (light)
static volatile uint16_t g_aux_div_cnt = 0;

ISR(ADC_vect) {
  if (g_adc_state == 0) {
    // Mic sample (8-bit ADLAR=1 on A2)
    const uint8_t sample = ADCH;
    // CRITICAL: clear OCF1B so Timer1 CompB auto-trigger re-arms for the next 125 us tick.
    TIFR1 = (1 << OCF1B);

    const uint16_t head = g_audio_head;
    const uint16_t used = (uint16_t)(head - g_audio_tail);
    if (used < AUDIO_RING_SIZE) {
      g_audio_ring[head & AUDIO_RING_MASK] = sample;
      g_audio_head = (uint16_t)(head + 1U);
    } else {
      g_audio_overruns++;
    }

    g_aux_div_cnt++;
    if (g_aux_div_cnt >= AUX_DIVISOR) {
      g_aux_div_cnt = 0;
      const uint8_t ch = g_aux_next_light ? ADC_CH_LIGHT : ADC_CH_POT;
      // Temporarily switch to 10-bit right-adjusted manual conversion (~26 us @ 500 kHz ADC clock)
      ADCSRA &= (uint8_t)~(1 << ADATE);
      ADMUX = (uint8_t)((1 << REFS0) | ch);
      g_adc_state = 1;
      ADCSRA |= (1 << ADSC);
    }
  } else {
    // Auxiliary 10-bit conversion finished (~56 us into the 125 us frame, >60 us margin left)
    const uint16_t val = ADC;
    if (g_aux_next_light) {
      g_latest_light = val;
    } else {
      g_latest_pot = val;
    }
    g_aux_next_light ^= 1U;

    // Restore A2 8-bit ADLAR=1 and re-arm Timer1 Compare Match B auto-trigger
    ADMUX = (uint8_t)((1 << REFS0) | (1 << ADLAR) | ADC_CH_MIC);
    TIFR1 = (1 << OCF1B);
    g_adc_state = 0;
    ADCSRA |= (1 << ADATE);
  }
}

static void start_audio_timer_adc() {
  cli();
  TCCR1A = 0;
  TCCR1B = 0;
  TCNT1 = 0;

  // CTC mode (WGM12=1), prescaler 8 (CS11=1): 16 MHz / (8 * (249 + 1)) = 8,000.000 Hz exact
  OCR1A = 249;
  OCR1B = 249;
  TIFR1 = (1 << OCF1B) | (1 << OCF1A);

  // Disable digital input buffers on A0 and A2 to minimize switching noise
  DIDR0 = (uint8_t)((1 << ADC2D) | (1 << ADC0D));

  // AVCC (5 V) reference, ADLAR=1 (top 8 bits in ADCH), channel A2
  ADMUX = (uint8_t)((1 << REFS0) | (1 << ADLAR) | ADC_CH_MIC);
  // Auto-trigger source: Timer/Counter1 Compare Match B (ADTS2=1, ADTS1=0, ADTS0=1)
  ADCSRB = (uint8_t)((1 << ADTS2) | (1 << ADTS0));
  // Enable ADC, Auto-Trigger, ADC Interrupt, Prescaler 32 (500 kHz ADC clock -> 26 us/conv)
  ADCSRA = (uint8_t)((1 << ADEN) | (1 << ADATE) | (1 << ADIE) | (1 << ADPS2) | (1 << ADPS0));

  // Start Timer1
  TCCR1B = (uint8_t)((1 << WGM12) | (1 << CS11));
  sei();
}

// ---------------------------------------------------------------------------
// I2C Low-Level Helpers (Timeout-Protected, Non-Blocking, Zero External Libs)
// ---------------------------------------------------------------------------

static uint16_t g_i2c_timeouts = 0;

static bool i2c_check_and_clear_timeout() {
#if defined(WIRE_HAS_TIMEOUT)
  if (Wire.getWireTimeoutFlag()) {
    Wire.clearWireTimeoutFlag();
    g_i2c_timeouts++;
    return true;
  }
#endif
  return false;
}

static void i2c_drain_rx() {
  while (Wire.available() > 0) {
    (void)Wire.read();
  }
}

static bool i2c_probe(uint8_t addr) {
  Wire.beginTransmission(addr);
  const uint8_t err = Wire.endTransmission();
  const bool timed_out = i2c_check_and_clear_timeout();
  return (err == 0U) && !timed_out;
}

static bool i2c_write_reg(uint8_t addr, uint8_t reg, uint8_t val) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  Wire.write(val);
  const uint8_t err = Wire.endTransmission();
  const bool timed_out = i2c_check_and_clear_timeout();
  return (err == 0U) && !timed_out;
}

static bool i2c_read_regs(uint8_t addr, uint8_t reg, uint8_t *buf, uint8_t len) {
  Wire.beginTransmission(addr);
  Wire.write(reg);
  const uint8_t err = Wire.endTransmission(false);
  if (i2c_check_and_clear_timeout() || err != 0U) {
    return false;
  }
  const uint8_t got = Wire.requestFrom(addr, len);
  if (i2c_check_and_clear_timeout() || got != len) {
    i2c_drain_rx();
    return false;
  }
  for (uint8_t i = 0; i < len; i++) {
    buf[i] = (uint8_t)Wire.read();
  }
  return true;
}

// ---------------------------------------------------------------------------
// Sensor State: LIS3DHTR (Accel), DHT20 (Temp/RH), SPA06-003 / BMP280 (Pressure)
// ---------------------------------------------------------------------------

static uint8_t g_kit_rev = ORBWEAVER_KIT_REV_2;

// LIS3DHTR accelerometer (50 Hz ODR internal LPF attenuates 100-300 Hz speaker buzz)
static uint8_t g_lis3dh_addr = 0;
static uint8_t g_lis3dh_err_cnt = 0;
static uint32_t g_lis3dh_backoff_until_ms = 0;
static int16_t g_accel_x_mg = 0;
static int16_t g_accel_y_mg = 0;
static int16_t g_accel_z_mg = 1000;

static void init_lis3dh() {
  const uint8_t addrs[2] = {I2C_ADDR_LIS3DH_PRI, I2C_ADDR_LIS3DH_ALT};
  for (uint8_t i = 0; i < 2; i++) {
    uint8_t who = 0;
    if (i2c_read_regs(addrs[i], 0x0F, &who, 1) && who == 0x33) {
      g_lis3dh_addr = addrs[i];
      // CTRL_REG1: 50 Hz ODR (0x40), normal mode, X/Y/Z enabled (0x07) -> ~25 Hz anti-alias LPF
      (void)i2c_write_reg(g_lis3dh_addr, 0x20, 0x47);
      // CTRL_REG4: BDU=1, +/-2g full scale
      (void)i2c_write_reg(g_lis3dh_addr, 0x23, 0x80);
      return;
    }
  }
}

static bool read_lis3dh(uint32_t now_ms) {
  if (g_lis3dh_addr == 0) {
    return false;
  }
  if (g_lis3dh_err_cnt >= I2C_FAULT_LIMIT &&
      (int32_t)(now_ms - g_lis3dh_backoff_until_ms) < 0) {
    return false;
  }
  uint8_t raw[6];
  // Auto-increment bit 0x80 on OUT_X_L (0x28)
  if (!i2c_read_regs(g_lis3dh_addr, 0x28 | 0x80, raw, 6)) {
    if (g_lis3dh_err_cnt < 255U) {
      g_lis3dh_err_cnt++;
    }
    if (g_lis3dh_err_cnt >= I2C_FAULT_LIMIT) {
      g_lis3dh_backoff_until_ms = now_ms + I2C_SENSOR_BACKOFF_MS;
    }
    return false;
  }
  g_lis3dh_err_cnt = 0;
  const int16_t rx = (int16_t)ow_get_u16_le(&raw[0]);
  const int16_t ry = (int16_t)ow_get_u16_le(&raw[2]);
  const int16_t rz = (int16_t)ow_get_u16_le(&raw[4]);
  g_accel_x_mg = orbweaver_lis3dh_raw_to_mg(rx);
  g_accel_y_mg = orbweaver_lis3dh_raw_to_mg(ry);
  g_accel_z_mg = orbweaver_lis3dh_raw_to_mg(rz);
  return true;
}

// DHT20 (I2C 0x38, non-blocking 2-phase state machine with fault backoff)
static bool g_has_dht20 = false;
static bool g_dht20_measuring = false;
static uint32_t g_dht20_trigger_ms = 0;
static int16_t g_temp_c_x10 = 200; // safe fallback 20.0 C until first reading
static uint16_t g_rh_x10 = 500;    // safe fallback 50.0 % until first reading

static void init_dht20() {
  if (!i2c_probe(I2C_ADDR_DHT20)) {
    g_has_dht20 = false;
    return;
  }
  g_has_dht20 = true;
  // Standard AHT20/DHT20 status check
  const uint8_t got = Wire.requestFrom(I2C_ADDR_DHT20, (uint8_t)1);
  if (!i2c_check_and_clear_timeout() && got == 1) {
    const uint8_t status = (uint8_t)Wire.read();
    if ((status & 0x18U) != 0x18U) {
      Wire.beginTransmission(I2C_ADDR_DHT20);
      Wire.write(0xBE);
      Wire.write(0x08);
      Wire.write(0x00);
      (void)Wire.endTransmission();
      (void)i2c_check_and_clear_timeout();
    }
  } else {
    i2c_drain_rx();
  }
}

static void poll_dht20(uint32_t now_ms) {
  if (!g_has_dht20) {
    return;
  }
  if (!g_dht20_measuring) {
    if ((uint32_t)(now_ms - g_dht20_trigger_ms) >= 1000UL) {
      // Always advance trigger timestamp so an I2C fault never tight-loops retries
      g_dht20_trigger_ms = now_ms;
      Wire.beginTransmission(I2C_ADDR_DHT20);
      Wire.write(0xAC);
      Wire.write(0x33);
      Wire.write(0x00);
      const uint8_t err = Wire.endTransmission();
      if (!i2c_check_and_clear_timeout() && err == 0U) {
        g_dht20_measuring = true;
      }
    }
  } else if ((uint32_t)(now_ms - g_dht20_trigger_ms) >= 85UL) {
    g_dht20_measuring = false;
    const uint8_t got = Wire.requestFrom(I2C_ADDR_DHT20, (uint8_t)7);
    if (!i2c_check_and_clear_timeout() && got == 7) {
      const uint8_t status = (uint8_t)Wire.read();
      uint8_t data6[6];
      for (uint8_t i = 0; i < 6; i++) {
        data6[i] = (uint8_t)Wire.read();
      }
      if ((status & 0x80U) == 0U) {
        orbweaver_dht20_convert(data6, g_temp_c_x10, g_rh_x10);
      }
    } else {
      i2c_drain_rx();
    }
  }
}

// Pressure sensor: SPA06-003 (Kit Rev 2) or BMP280 (Kit Rev 1) — union saves 22 B SRAM
enum PressureKind : uint8_t { PRESS_NONE = 0, PRESS_SPA06 = 1, PRESS_BMP280 = 2 };

static PressureKind g_press_kind = PRESS_NONE;
static uint8_t g_press_addr = 0;
static uint32_t g_pressure_pa = 0;

struct Spa06Cal {
  int32_t c00, c10;
  int16_t c0, c1, c01, c11, c20, c21, c30;
};

struct Bmp280Cal {
  uint16_t dig_T1;
  int16_t dig_T2, dig_T3;
  uint16_t dig_P1;
  int16_t dig_P2, dig_P3, dig_P4, dig_P5, dig_P6, dig_P7, dig_P8, dig_P9;
};

union PressureCal {
  Spa06Cal spa;
  Bmp280Cal bmp;
};
static PressureCal g_press_cal;

static int32_t sign_extend(uint32_t val, uint8_t bits) {
  const uint32_t mask = 1UL << (bits - 1U);
  return (val & mask) ? (int32_t)(val | (~0UL << bits)) : (int32_t)val;
}

static void init_pressure_sensor() {
  const uint8_t addrs[2] = {I2C_ADDR_PRESS_PRI, I2C_ADDR_PRESS_ALT};
  for (uint8_t i = 0; i < 2; i++) {
    const uint8_t addr = addrs[i];
    if (!i2c_probe(addr)) {
      continue;
    }
    // Check SPA06-003 / SPL06 PROD_ID at 0x0D (high nibble 0x10)
    uint8_t id = 0;
    if (i2c_read_regs(addr, 0x0D, &id, 1) && ((id & 0xF0U) == 0x10U)) {
      uint8_t c[18];
      if (i2c_read_regs(addr, 0x10, c, 18)) {
        g_press_cal.spa.c0 = (int16_t)sign_extend(((uint32_t)c[0] << 4) | (c[1] >> 4), 12);
        g_press_cal.spa.c1 = (int16_t)sign_extend((((uint32_t)c[1] & 0x0FUL) << 8) | c[2], 12);
        g_press_cal.spa.c00 =
            sign_extend(((uint32_t)c[3] << 12) | ((uint32_t)c[4] << 4) | (c[5] >> 4), 20);
        g_press_cal.spa.c10 =
            sign_extend((((uint32_t)c[5] & 0x0FUL) << 16) | ((uint32_t)c[6] << 8) | c[7], 20);
        g_press_cal.spa.c01 = (int16_t)(((uint16_t)c[8] << 8) | c[9]);
        g_press_cal.spa.c11 = (int16_t)(((uint16_t)c[10] << 8) | c[11]);
        g_press_cal.spa.c20 = (int16_t)(((uint16_t)c[12] << 8) | c[13]);
        g_press_cal.spa.c21 = (int16_t)(((uint16_t)c[14] << 8) | c[15]);
        g_press_cal.spa.c30 = (int16_t)(((uint16_t)c[16] << 8) | c[17]);

        // 1 Hz, 2x oversampling pressure (kP = 1572864), 1 Hz 1x ext temp (kT = 524288)
        (void)i2c_write_reg(addr, 0x06, 0x01);
        (void)i2c_write_reg(addr, 0x07, 0x80);
        (void)i2c_write_reg(addr, 0x09, 0x00);
        (void)i2c_write_reg(addr, 0x08, 0x07); // Continuous P & T
        g_press_kind = PRESS_SPA06;
        g_press_addr = addr;
        return;
      }
    }
    // Check BMP280 chip ID at 0xD0 == 0x58
    if (i2c_read_regs(addr, 0xD0, &id, 1) && id == 0x58U) {
      uint8_t c[24];
      if (i2c_read_regs(addr, 0x88, c, 24)) {
        g_press_cal.bmp.dig_T1 = ow_get_u16_le(&c[0]);
        g_press_cal.bmp.dig_T2 = (int16_t)ow_get_u16_le(&c[2]);
        g_press_cal.bmp.dig_T3 = (int16_t)ow_get_u16_le(&c[4]);
        g_press_cal.bmp.dig_P1 = ow_get_u16_le(&c[6]);
        g_press_cal.bmp.dig_P2 = (int16_t)ow_get_u16_le(&c[8]);
        g_press_cal.bmp.dig_P3 = (int16_t)ow_get_u16_le(&c[10]);
        g_press_cal.bmp.dig_P4 = (int16_t)ow_get_u16_le(&c[12]);
        g_press_cal.bmp.dig_P5 = (int16_t)ow_get_u16_le(&c[14]);
        g_press_cal.bmp.dig_P6 = (int16_t)ow_get_u16_le(&c[16]);
        g_press_cal.bmp.dig_P7 = (int16_t)ow_get_u16_le(&c[18]);
        g_press_cal.bmp.dig_P8 = (int16_t)ow_get_u16_le(&c[20]);
        g_press_cal.bmp.dig_P9 = (int16_t)ow_get_u16_le(&c[22]);

        (void)i2c_write_reg(addr, 0xF5, 0xA0); // 1000 ms standby, filter off
        (void)i2c_write_reg(addr, 0xF4, 0x27); // 1x T, 1x P, normal mode
        g_press_kind = PRESS_BMP280;
        g_press_addr = addr;
        return;
      }
    }
  }
}

static void poll_pressure() {
  if (g_press_kind == PRESS_NONE) {
    g_pressure_pa = 0;
    return;
  }
  uint8_t raw[6];
  if (g_press_kind == PRESS_SPA06) {
    if (!i2c_read_regs(g_press_addr, 0x00, raw, 6)) {
      return;
    }
    const int32_t p_raw = sign_extend(((uint32_t)raw[0] << 16) | ((uint32_t)raw[1] << 8) | raw[2], 24);
    const int32_t t_raw = sign_extend(((uint32_t)raw[3] << 16) | ((uint32_t)raw[4] << 8) | raw[5], 24);
    const float p_sc = (float)p_raw / 1572864.0f;
    const float t_sc = (float)t_raw / 524288.0f;
    const float p_pa = (float)g_press_cal.spa.c00 +
                       p_sc * ((float)g_press_cal.spa.c10 +
                               p_sc * ((float)g_press_cal.spa.c20 + p_sc * (float)g_press_cal.spa.c30)) +
                       t_sc * (float)g_press_cal.spa.c01 +
                       t_sc * p_sc * ((float)g_press_cal.spa.c11 + p_sc * (float)g_press_cal.spa.c21);
    if (p_pa >= 30000.0f && p_pa <= 120000.0f) {
      g_pressure_pa = (uint32_t)(p_pa + 0.5f);
    }
    if (!g_has_dht20) {
      const float t_c = (float)g_press_cal.spa.c0 * 0.5f + (float)g_press_cal.spa.c1 * t_sc;
      if (t_c > -40.0f && t_c < 85.0f) {
        g_temp_c_x10 = (int16_t)(t_c * 10.0f);
      }
    }
  } else if (g_press_kind == PRESS_BMP280) {
    if (!i2c_read_regs(g_press_addr, 0xF7, raw, 6)) {
      return;
    }
    const int32_t adc_P = (int32_t)(((uint32_t)raw[0] << 12) | ((uint32_t)raw[1] << 4) | (raw[2] >> 4));
    const int32_t adc_T = (int32_t)(((uint32_t)raw[3] << 12) | ((uint32_t)raw[4] << 4) | (raw[5] >> 4));

    int32_t var1 = ((((adc_T >> 3) - ((int32_t)g_press_cal.bmp.dig_T1 << 1))) *
                    ((int32_t)g_press_cal.bmp.dig_T2)) >> 11;
    int32_t var2 = (((((adc_T >> 4) - ((int32_t)g_press_cal.bmp.dig_T1)) *
                      ((adc_T >> 4) - ((int32_t)g_press_cal.bmp.dig_T1))) >> 12) *
                    ((int32_t)g_press_cal.bmp.dig_T3)) >> 14;
    const int32_t t_fine = var1 + var2;
    if (!g_has_dht20) {
      const int32_t t_c_x100 = (t_fine * 5 + 128) >> 8;
      g_temp_c_x10 = (int16_t)(t_c_x100 / 10);
    }

    int32_t p1 = (t_fine >> 1) - 64000L;
    int32_t p2 = (((p1 >> 2) * (p1 >> 2)) >> 11) * ((int32_t)g_press_cal.bmp.dig_P6);
    p2 = p2 + ((p1 * ((int32_t)g_press_cal.bmp.dig_P5)) << 1);
    p2 = (p2 >> 2) + (((int32_t)g_press_cal.bmp.dig_P4) << 16);
    p1 = (((g_press_cal.bmp.dig_P3 * (((p1 >> 2) * (p1 >> 2)) >> 13)) >> 3) +
          ((((int32_t)g_press_cal.bmp.dig_P2) * p1) >> 1)) >> 18;
    p1 = (((32768L + p1) * ((int32_t)g_press_cal.bmp.dig_P1)) >> 15);
    if (p1 != 0) {
      uint32_t p = (uint32_t)(((int32_t)1048576L - adc_P) - (p2 >> 12)) * 3125UL;
      p = (p < 0x80000000UL) ? ((p << 1) / (uint32_t)p1) : ((p / (uint32_t)p1) * 2UL);
      p1 = (((int32_t)g_press_cal.bmp.dig_P9) * ((int32_t)(((p >> 3) * (p >> 3)) >> 13))) >> 12;
      p2 = (((int32_t)(p >> 2)) * ((int32_t)g_press_cal.bmp.dig_P8)) >> 13;
      p = (uint32_t)((int32_t)p + ((p1 + p2 + g_press_cal.bmp.dig_P7) >> 4));
      if (p >= 30000UL && p <= 120000UL) {
        g_pressure_pa = p;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// OLED 0.96" I2C (SSD1315/SSD1306) — Rate-Limited <= 2 Hz, NEVER inside ISR
// All fixed strings reside in Flash (PROGMEM / PSTR) to preserve 2 KB SRAM.
// ---------------------------------------------------------------------------

static bool g_oled_present = false;
static bool g_oled_dirty = true;
static uint32_t g_last_oled_ms = 0;
static uint32_t g_oled_backoff_until_ms = 0;

#if ORBWEAVER_HAVE_U8X8
static U8X8_SSD1306_128X64_NONAME_HW_I2C g_u8x8(U8X8_PIN_NONE);
#else
// Minimal zero-RAM SSD1315/SSD1306 I2C 5x7 ASCII font (0x20..0x5F uppercase + digits + punctuation)
static const uint8_t FONT5X7_BASIC[][5] PROGMEM = {
    {0x00,0x00,0x00,0x00,0x00}, // ' ' 0x20
    {0x00,0x00,0x5F,0x00,0x00}, // '!'
    {0x00,0x07,0x00,0x07,0x00}, // '"'
    {0x14,0x7F,0x14,0x7F,0x14}, // '#'
    {0x24,0x2A,0x7F,0x2A,0x12}, // '$'
    {0x23,0x13,0x08,0x64,0x62}, // '%'
    {0x36,0x49,0x55,0x22,0x50}, // '&'
    {0x00,0x05,0x03,0x00,0x00}, // '''
    {0x00,0x1C,0x22,0x41,0x00}, // '('
    {0x00,0x41,0x22,0x1C,0x00}, // ')'
    {0x14,0x08,0x3E,0x08,0x14}, // '*'
    {0x08,0x08,0x3E,0x08,0x08}, // '+'
    {0x00,0x50,0x30,0x00,0x00}, // ','
    {0x08,0x08,0x08,0x08,0x08}, // '-'
    {0x00,0x60,0x60,0x00,0x00}, // '.'
    {0x20,0x10,0x08,0x04,0x02}, // '/'
    {0x3E,0x51,0x49,0x45,0x3E}, // '0'
    {0x00,0x42,0x7F,0x40,0x00}, // '1'
    {0x42,0x61,0x51,0x49,0x46}, // '2'
    {0x21,0x41,0x45,0x4B,0x31}, // '3'
    {0x18,0x14,0x12,0x7F,0x10}, // '4'
    {0x27,0x45,0x45,0x45,0x39}, // '5'
    {0x3C,0x4A,0x49,0x49,0x30}, // '6'
    {0x01,0x71,0x09,0x05,0x03}, // '7'
    {0x36,0x49,0x49,0x49,0x36}, // '8'
    {0x06,0x49,0x49,0x29,0x1E}, // '9'
    {0x00,0x36,0x36,0x00,0x00}, // ':'
    {0x00,0x56,0x36,0x00,0x00}, // ';'
    {0x08,0x14,0x22,0x41,0x00}, // '<'
    {0x14,0x14,0x14,0x14,0x14}, // '='
    {0x00,0x41,0x22,0x14,0x08}, // '>'
    {0x02,0x01,0x51,0x09,0x06}, // '?'
    {0x32,0x49,0x79,0x41,0x3E}, // '@'
    {0x7E,0x11,0x11,0x11,0x7E}, // 'A'
    {0x7F,0x49,0x49,0x49,0x36}, // 'B'
    {0x3E,0x41,0x41,0x41,0x22}, // 'C'
    {0x7F,0x41,0x41,0x22,0x1C}, // 'D'
    {0x7F,0x49,0x49,0x49,0x41}, // 'E'
    {0x7F,0x09,0x09,0x09,0x01}, // 'F'
    {0x3E,0x41,0x49,0x49,0x7A}, // 'G'
    {0x7F,0x08,0x08,0x08,0x7F}, // 'H'
    {0x00,0x41,0x7F,0x41,0x00}, // 'I'
    {0x20,0x40,0x41,0x3F,0x01}, // 'J'
    {0x7F,0x08,0x14,0x22,0x41}, // 'K'
    {0x7F,0x40,0x40,0x40,0x40}, // 'L'
    {0x7F,0x02,0x0C,0x02,0x7F}, // 'M'
    {0x7F,0x04,0x08,0x10,0x7F}, // 'N'
    {0x3E,0x41,0x41,0x41,0x3E}, // 'O'
    {0x7F,0x09,0x09,0x09,0x06}, // 'P'
    {0x3E,0x41,0x51,0x21,0x5E}, // 'Q'
    {0x7F,0x09,0x19,0x29,0x46}, // 'R'
    {0x46,0x49,0x49,0x49,0x31}, // 'S'
    {0x01,0x01,0x7F,0x01,0x01}, // 'T'
    {0x3F,0x40,0x40,0x40,0x3F}, // 'U'
    {0x1F,0x20,0x40,0x20,0x1F}, // 'V'
    {0x3F,0x40,0x38,0x40,0x3F}, // 'W'
    {0x63,0x14,0x08,0x14,0x63}, // 'X'
    {0x07,0x08,0x70,0x08,0x07}, // 'Y'
    {0x61,0x51,0x49,0x45,0x43}, // 'Z'
    {0x00,0x7F,0x41,0x41,0x00}, // '['
    {0x02,0x04,0x08,0x10,0x20}, // '\'
    {0x00,0x41,0x41,0x7F,0x00}, // ']'
    {0x04,0x02,0x01,0x02,0x04}, // '^'
    {0x40,0x40,0x40,0x40,0x40}, // '_'
};

static bool ssd_cmd(uint8_t c) {
  Wire.beginTransmission(I2C_ADDR_OLED);
  Wire.write(0x00);
  Wire.write(c);
  const uint8_t err = Wire.endTransmission();
  const bool timed_out = i2c_check_and_clear_timeout();
  return (err == 0U) && !timed_out;
}

static bool ssd_init_minimal() {
  static const uint8_t init_seq[] PROGMEM = {
      0xAE, 0xD5, 0x80, 0xA8, 0x3F, 0xD3, 0x00, 0x40, 0x8D, 0x14, 0x20, 0x02,
      0xA1, 0xC8, 0xDA, 0x12, 0x81, 0xCF, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0xAF};
  for (uint8_t i = 0; i < sizeof(init_seq); i++) {
    if (!ssd_cmd(pgm_read_byte(&init_seq[i]))) {
      return false;
    }
  }
  // Clear all 8 pages
  for (uint8_t p = 0; p < 8; p++) {
    if (!ssd_cmd((uint8_t)(0xB0 + p)) || !ssd_cmd(0x00) || !ssd_cmd(0x10)) {
      return false;
    }
    for (uint8_t chunk = 0; chunk < 8; chunk++) {
      Wire.beginTransmission(I2C_ADDR_OLED);
      Wire.write(0x40);
      for (uint8_t k = 0; k < 16; k++) {
        Wire.write(0x00);
      }
      const uint8_t err = Wire.endTransmission();
      if (i2c_check_and_clear_timeout() || err != 0U) {
        return false;
      }
    }
  }
  return true;
}

// Renders up to 21 chars in 5-char I2C batches (31 B <= 32 B Wire buffer -> 4x lower latency).
// Aborts immediately on I2C NACK/timeout so a loose OLED cable can never stall loop().
static bool ssd_draw_line_minimal(uint8_t page, const char *text) {
  if (!ssd_cmd((uint8_t)(0xB0 + (page & 0x07U))) || !ssd_cmd(0x00) || !ssd_cmd(0x10)) {
    return false;
  }
  bool ended = false;
  uint8_t col_char = 0;
  while (col_char < 21U) {
    const uint8_t batch = (uint8_t)((21U - col_char > 5U) ? 5U : (21U - col_char));
    Wire.beginTransmission(I2C_ADDR_OLED);
    Wire.write(0x40);
    for (uint8_t b = 0; b < batch; b++) {
      char ch = ' ';
      if (!ended) {
        ch = text[col_char + b];
        if (ch == '\0') {
          ended = true;
          ch = ' ';
        }
      }
      if (ch >= 'a' && ch <= 'z') {
        ch = (char)(ch - 'a' + 'A');
      }
      const uint8_t idx = (ch >= 0x20 && ch <= 0x5F) ? (uint8_t)(ch - 0x20) : 0U;
      for (uint8_t j = 0; j < 5; j++) {
        Wire.write(pgm_read_byte(&FONT5X7_BASIC[idx][j]));
      }
      Wire.write(0x00);
    }
    const uint8_t err = Wire.endTransmission();
    if (i2c_check_and_clear_timeout() || err != 0U) {
      return false;
    }
    col_char = (uint8_t)(col_char + batch);
  }
  return true;
}
#endif

static void init_oled() {
  if (!i2c_probe(I2C_ADDR_OLED)) {
    g_oled_present = false;
    return;
  }
#if ORBWEAVER_HAVE_U8X8
  g_u8x8.begin();
  g_u8x8.setFlipMode(1);
  g_u8x8.setFont(u8x8_font_chroma48medium8_r);
  g_u8x8.clear();
  g_oled_present = !i2c_check_and_clear_timeout();
#else
  g_oled_present = ssd_init_minimal();
#endif
}

static bool oled_print_row(uint8_t row, const char *line) {
#if defined(ORBWEAVER_HOST_TEST)
  orbweaver_test_on_oled_row(row, line);
#endif
  if (!g_oled_present) {
    return false;
  }
#if ORBWEAVER_HAVE_U8X8
  char padded[17];
  uint8_t i = 0;
  while (i < 16 && line[i] != '\0') {
    padded[i] = line[i];
    i++;
  }
  while (i < 16) {
    padded[i++] = ' ';
  }
  padded[16] = '\0';
  g_u8x8.drawString(0, row, padded);
  return !i2c_check_and_clear_timeout();
#else
  return ssd_draw_line_minimal(row, line);
#endif
}

static bool oled_print_row_P(uint8_t row, PGM_P pstr) {
  char buf[22];
  strncpy_P(buf, pstr, sizeof(buf) - 1U);
  buf[sizeof(buf) - 1U] = '\0';
  return oled_print_row(row, buf);
}

// ---------------------------------------------------------------------------
// Application State: Serial Protocol, Pot Filter, Button, Buzzer, Alert, Tamper
// ---------------------------------------------------------------------------

static uint16_t g_audio_seq = 0;
static uint32_t g_last_status_ms = 0;
static uint32_t g_last_env_ms = 0;

static OrbWeaverRxParser g_rx_parser;
static OrbWeaverTamperDetector g_tamper;
static OrbWeaverPotFilter g_pot_filter;
static OrbWeaverBuzzerController g_buzzer;

static bool g_host_seen = false;
static uint8_t g_alert_level = 0;
static char g_alert_text[ORBWEAVER_MAX_ALERT_TEXT_LEN + 1];

static uint8_t g_button_debounced = 0;
static uint8_t g_button_last_raw = 0;
static uint32_t g_button_change_ms = 0;

static bool g_buzzer_on = false;
static uint16_t g_buzzer_freq = 0;

// ---------------------------------------------------------------------------
// Serial Frame Transmission
// ---------------------------------------------------------------------------

static void send_frame(uint8_t type, const uint8_t *payload, uint16_t len) {
  uint8_t hdr[3] = {type, (uint8_t)(len & 0xFFU), (uint8_t)((len >> 8) & 0xFFU)};
  uint8_t crc = orbweaver_crc8(hdr, 3);
  if (len > 0 && payload != NULL) {
    crc = orbweaver_crc8_buf(crc, payload, len);
  }
  Serial.write(ORBWEAVER_SYNC_0);
  Serial.write(ORBWEAVER_SYNC_1);
  Serial.write(hdr, 3);
  if (len > 0 && payload != NULL) {
    Serial.write(payload, len);
  }
  Serial.write(crc);
}

static void send_hello() {
  uint8_t payload[ORBWEAVER_HELLO_PAYLOAD_LEN];
  orbweaver_pack_hello(ORBWEAVER_FW_MAJOR, ORBWEAVER_FW_MINOR, ORBWEAVER_FW_PATCH, g_kit_rev,
                       payload);
  send_frame(ORBWEAVER_FRAME_HELLO, payload, ORBWEAVER_HELLO_PAYLOAD_LEN);
}

// Streams a 258-byte 0x01 AUDIO frame directly from the ISR ring buffer (zero extra 258 B copy).
static void drain_audio_frames() {
  cli();
  const uint16_t head = g_audio_head;
  sei();

  uint16_t tail = g_audio_tail;
  while ((uint16_t)(head - tail) >= ORBWEAVER_AUDIO_SAMPLES) {
    uint8_t hdr[3] = {ORBWEAVER_FRAME_AUDIO, (uint8_t)(ORBWEAVER_AUDIO_PAYLOAD_LEN & 0xFFU),
                      (uint8_t)((ORBWEAVER_AUDIO_PAYLOAD_LEN >> 8) & 0xFFU)};
    uint8_t seq_le[2];
    ow_put_u16_le(seq_le, g_audio_seq);

    const uint16_t start_idx = tail & AUDIO_RING_MASK;
    const uint16_t first_len =
        (start_idx + ORBWEAVER_AUDIO_SAMPLES <= AUDIO_RING_SIZE)
            ? ORBWEAVER_AUDIO_SAMPLES
            : (uint16_t)(AUDIO_RING_SIZE - start_idx);
    const uint16_t second_len = (uint16_t)(ORBWEAVER_AUDIO_SAMPLES - first_len);

    // Safe to cast away volatile for the committed slice [tail..tail+256)
    const uint8_t *slice1 = (const uint8_t *)&g_audio_ring[start_idx];
    const uint8_t *slice2 = (const uint8_t *)&g_audio_ring[0];

    uint8_t crc = orbweaver_crc8(hdr, 3);
    crc = orbweaver_crc8_buf(crc, seq_le, 2);
    crc = orbweaver_crc8_buf(crc, slice1, first_len);
    if (second_len > 0) {
      crc = orbweaver_crc8_buf(crc, slice2, second_len);
    }

    Serial.write(ORBWEAVER_SYNC_0);
    Serial.write(ORBWEAVER_SYNC_1);
    Serial.write(hdr, 3);
    Serial.write(seq_le, 2);
    Serial.write(slice1, first_len);
    if (second_len > 0) {
      Serial.write(slice2, second_len);
    }
    Serial.write(crc);

    tail = (uint16_t)(tail + ORBWEAVER_AUDIO_SAMPLES);
    // Atomic 16-bit update on 8-bit AVR (ISR reads g_audio_tail)
    cli();
    g_audio_tail = tail;
    sei();
    g_audio_seq++;
  }
}

// ---------------------------------------------------------------------------
// Incoming Host Command Handling (0x10 ALERT, 0x11 PING) & Non-Blocking Buzzer
// ---------------------------------------------------------------------------

static void buzzer_apply(uint16_t freq_hz) {
  if (freq_hz == 0U) {
    if (g_buzzer_on) {
      noTone(PIN_BUZZER);
      g_buzzer_on = false;
      g_buzzer_freq = 0U;
    }
    return;
  }
  if (!g_buzzer_on || g_buzzer_freq != freq_hz) {
    tone(PIN_BUZZER, freq_hz);
    g_buzzer_on = true;
    g_buzzer_freq = freq_hz;
  }
}

static void update_buzzer(uint32_t now_ms) {
  // Arduino tone() uses Timer2 on ATmega328P, leaving Timer1 free for 8 kHz ADC sampling.
  buzzer_apply(g_buzzer.desired_freq_hz(now_ms));
}

static void poll_serial_rx() {
  OrbWeaverRxFrame rx_frame;
  while (Serial.available() > 0) {
    const uint8_t b = (uint8_t)Serial.read();
    if (!g_rx_parser.feed(b, rx_frame)) {
      continue;
    }
    if (rx_frame.type == ORBWEAVER_FRAME_PING && rx_frame.len == 0) {
      g_host_seen = true;
      send_hello();
    } else if (rx_frame.type == ORBWEAVER_FRAME_ALERT) {
      OrbWeaverAlertCmd cmd;
      if (orbweaver_decode_alert(rx_frame, cmd)) {
        const uint32_t now_ms = millis();
        g_host_seen = true;
        g_alert_level = cmd.level;
        memcpy(g_alert_text, cmd.text, (size_t)cmd.text_len + 1U);
        digitalWrite(PIN_LED, (g_alert_level >= 1U) ? HIGH : LOW);
        g_buzzer.on_alert_level(g_alert_level, now_ms);
        update_buzzer(now_ms);
        g_oled_dirty = true;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// OLED Boot Splash & Rate-Limited Live Telemetry (<= 2 Hz, Outside ISR)
// ---------------------------------------------------------------------------

static void oled_show_boot_banner() {
  if (!g_oled_present) {
    return;
  }
  char line[22];
  (void)oled_print_row_P(0, PSTR("ORBWEAVER READY"));
#if ORBWEAVER_HAVE_U8X8
  // U8x8 8x8 font fits 16 cols/row: keep both lines clean without truncation
  (void)oled_print_row_P(2, PSTR("500k BAUD"));
  (void)oled_print_row_P(4, PSTR("WAITING HOST..."));
#else
  // Built-in 5x7 font fits 21 cols/row
  (void)oled_print_row_P(2, PSTR("500k BAUD . WAITING"));
  (void)oled_print_row_P(4, PSTR("READY FOR USB HOST"));
#endif
  snprintf_P(line, sizeof(line), PSTR("R%u A:%c D:%c P:%c"), (unsigned)g_kit_rev,
             (g_lis3dh_addr != 0U) ? 'Y' : '-', g_has_dht20 ? 'Y' : '-',
             (g_press_kind != PRESS_NONE) ? 'Y' : '-');
  (void)oled_print_row(6, line);
}

static void update_oled(uint32_t now_ms, uint16_t pot_filtered, uint8_t flags) {
  // Strict <= 2 Hz redraw rate (minimum 500 ms interval), NEVER inside ISR.
  if (!g_oled_present) {
    return;
  }
  if ((int32_t)(now_ms - g_oled_backoff_until_ms) < 0) {
    return;
  }
  const uint32_t elapsed = (uint32_t)(now_ms - g_last_oled_ms);
  if (elapsed < 500UL) {
    return;
  }
  if (!g_oled_dirty && elapsed < 1000UL) {
    return;
  }
  g_last_oled_ms = now_ms;
  g_oled_dirty = false;

  char line[22];
  const uint8_t k_x10 = orbweaver_pot_to_k_x10(pot_filtered);

  // Row 0: Ready splash until host connects, then product + kit revision
  bool ok = true;
  if (!g_host_seen) {
    ok = oled_print_row_P(0, PSTR("ORBWEAVER READY"));
  } else {
    snprintf_P(line, sizeof(line), PSTR("OrbWeaver R%u"), (unsigned)g_kit_rev);
    ok = oled_print_row(0, line);
  }
  if (!ok) {
    g_oled_backoff_until_ms = now_ms + I2C_OLED_BACKOFF_MS;
    return;
  }
  drain_audio_frames();
  poll_serial_rx();

  // Row 2: Waiting banner (before host) or live Alert Tier + filtered pot k value
  if (!g_host_seen) {
#if ORBWEAVER_HAVE_U8X8
    ok = oled_print_row_P(2, PSTR("500k BAUD WAIT"));
#else
    ok = oled_print_row_P(2, PSTR("500k BAUD . WAITING"));
#endif
  } else {
    PGM_P tier_pstr = PSTR("CLEAR");
    if (g_alert_level == 1U) {
      tier_pstr = PSTR("T0");
    } else if (g_alert_level == 2U) {
      tier_pstr = PSTR("T1");
    } else if (g_alert_level >= 3U) {
      tier_pstr = PSTR("T2");
    }
    char tier_buf[6];
    strncpy_P(tier_buf, tier_pstr, sizeof(tier_buf) - 1U);
    tier_buf[sizeof(tier_buf) - 1U] = '\0';
    snprintf_P(line, sizeof(line), PSTR("%-5s k=%u.%u"), tier_buf, (unsigned)(k_x10 / 10U),
               (unsigned)(k_x10 % 10U));
    ok = oled_print_row(2, line);
  }
  if (!ok) {
    g_oled_backoff_until_ms = now_ms + I2C_OLED_BACKOFF_MS;
    return;
  }
  drain_audio_frames();
  poll_serial_rx();

  // Row 4: Pot readout while waiting for host, or Host ALERT text once connected
  if (!g_host_seen) {
    snprintf_P(line, sizeof(line), PSTR("WAIT HOST k=%u.%u"), (unsigned)(k_x10 / 10U),
               (unsigned)(k_x10 % 10U));
    ok = oled_print_row(4, line);
  } else {
    ok = oled_print_row(4, g_alert_text);
  }
  if (!ok) {
    g_oled_backoff_until_ms = now_ms + I2C_OLED_BACKOFF_MS;
    return;
  }
  drain_audio_frames();
  poll_serial_rx();

  // Row 6: Tamper / Calibrating banner or Environment (Temp + speed of sound c)
  if (flags != 0U) {
    if ((flags & ORBWEAVER_FLAG_TAMPER_ACCEL) && (flags & ORBWEAVER_FLAG_TAMPER_LIGHT)) {
      ok = oled_print_row_P(6, PSTR("TAMPER:ACC LGT"));
    } else if (flags & ORBWEAVER_FLAG_TAMPER_ACCEL) {
      ok = oled_print_row_P(6, PSTR("TAMPER:ACC"));
    } else {
      ok = oled_print_row_P(6, PSTR("TAMPER:LGT"));
    }
  } else if (g_button_debounced) {
    ok = oled_print_row_P(6, PSTR("CALIBRATING..."));
  } else {
    const uint16_t c_x10 = orbweaver_speed_of_sound_x10(g_temp_c_x10);
    const char sign = (g_temp_c_x10 < 0) ? '-' : '+';
    const uint16_t t_abs = (uint16_t)((g_temp_c_x10 < 0) ? -g_temp_c_x10 : g_temp_c_x10);
    snprintf_P(line, sizeof(line), PSTR("T%c%u.%u c=%um/s"), sign, (unsigned)(t_abs / 10U),
               (unsigned)(t_abs % 10U), (unsigned)(c_x10 / 10U));
    ok = oled_print_row(6, line);
  }
  if (!ok) {
    g_oled_backoff_until_ms = now_ms + I2C_OLED_BACKOFF_MS;
    return;
  }
  drain_audio_frames();
  poll_serial_rx();
}

// ---------------------------------------------------------------------------
// Boot LED Self-Test (runs ONCE in setup() BEFORE Timer1 ADC starts)
// ---------------------------------------------------------------------------

static void boot_led_selftest() {
  for (uint8_t i = 0; i < 2U; i++) {
    digitalWrite(PIN_LED, HIGH);
    delay(80);
    digitalWrite(PIN_LED, LOW);
    delay(80);
  }
}

// ---------------------------------------------------------------------------
// Arduino setup() & loop()
// ---------------------------------------------------------------------------

void setup() {
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_BUTTON, INPUT);
  pinMode(PIN_DHT11, INPUT);
  digitalWrite(PIN_LED, LOW);
  noTone(PIN_BUZZER);

  strncpy_P(g_alert_text, PSTR("WAITING"), sizeof(g_alert_text) - 1U);
  g_alert_text[sizeof(g_alert_text) - 1U] = '\0';

  Serial.begin(ORBWEAVER_BAUD);
  Wire.begin();
  Wire.setClock(400000UL); // 400 kHz Fast Mode I2C minimizes loop() latency
#if defined(WIRE_HAS_TIMEOUT)
  // 3 ms hardware TWI timeout with automatic bus reset prevents lockup on loose Grove cables
  Wire.setWireTimeout(I2C_TIMEOUT_US, true);
#endif

  g_tamper.reset();
  g_pot_filter.reset();
  g_buzzer.reset();
  g_rx_parser.reset();
  g_host_seen = false;
  g_alert_level = 0U;
  g_buzzer_on = false;
  g_buzzer_freq = 0U;
  g_lis3dh_err_cnt = 0U;
  g_lis3dh_backoff_until_ms = 0UL;
  g_oled_backoff_until_ms = 0UL;

  init_lis3dh();
  init_dht20();
  init_pressure_sensor();

  // Auto-detect kit revision from present I2C peripherals
  if (g_has_dht20 || g_press_kind == PRESS_SPA06) {
    g_kit_rev = ORBWEAVER_KIT_REV_2;
  } else {
    g_kit_rev = ORBWEAVER_KIT_REV_1;
  }

  // Immediate visual readiness on USB connect: OLED splash + 2 short LED D4 blinks
  init_oled();
  oled_show_boot_banner();
  boot_led_selftest();

  send_hello();

  // Start jitter-free 8 kHz Timer1 -> ADC sampling on A2 (+ 10 Hz A0/A6)
  start_audio_timer_adc();

  const uint32_t now_ms = millis();
  g_last_status_ms = now_ms;
  g_last_env_ms = now_ms;
  g_last_oled_ms = now_ms; // Preserve boot banner on OLED for >= 500 ms (<= 2 Hz rule)
  g_oled_dirty = false;
}

void loop() {
  // 1. Highest priority: drain 8 kHz audio ring buffer -> 0x01 AUDIO frames (~31.25 Hz)
  drain_audio_frames();

  // 2. Parse incoming 0x10 ALERT / 0x11 PING frames without blocking
  poll_serial_rx();

  const uint32_t now_ms = millis();

  // 3. Debounce calibration button D6 (30 ms debounce + accel-tamper blanking during press)
  const uint8_t btn_raw = (digitalRead(PIN_BUTTON) == HIGH) ? 1U : 0U;
  if (btn_raw != g_button_last_raw) {
    g_button_last_raw = btn_raw;
    g_button_change_ms = now_ms;
  } else if ((uint32_t)(now_ms - g_button_change_ms) >= 30UL && btn_raw != g_button_debounced) {
    g_button_debounced = btn_raw;
    if (g_button_debounced) {
      cli();
      const uint16_t light_snap = g_latest_light;
      sei();
      g_tamper.calibrate_light(light_snap);
      g_tamper.suppress_accel(now_ms, 500UL);
    } else {
      g_tamper.suppress_accel(now_ms, 300UL);
    }
    g_oled_dirty = true;
  }

  // 4. Non-blocking one-shot transition buzzer (D5)
  update_buzzer(now_ms);

  // 5. Non-blocking DHT20 measurement state machine (~1 Hz)
  poll_dht20(now_ms);

  // 6. Pressure sensor poll (~1 Hz)
  if ((uint32_t)(now_ms - g_last_env_ms) >= 1000UL) {
    g_last_env_ms = now_ms;
    poll_pressure();
  }

  // 7. 10 Hz 0x02 STATUS frame (every 100 ms — active in both Grove and hybrid mic modes)
  if ((uint32_t)(now_ms - g_last_status_ms) >= 100UL) {
    g_last_status_ms = now_ms;

    cli();
    const uint16_t pot_raw = g_latest_pot;
    const uint16_t light_raw = g_latest_light;
    sei();

    const uint16_t pot_filtered = g_pot_filter.update(pot_raw);

    if (read_lis3dh(now_ms)) {
      g_tamper.update_accel(g_accel_x_mg, g_accel_y_mg, g_accel_z_mg, now_ms);
    }
    g_tamper.update_light(light_raw, now_ms);
    const uint8_t flags = g_tamper.flags(now_ms);

    OrbWeaverStatusPayload st;
    st.button = g_button_debounced;
    st.pot = pot_filtered;
    st.light = light_raw;
    st.accel_x_mg = g_accel_x_mg;
    st.accel_y_mg = g_accel_y_mg;
    st.accel_z_mg = g_accel_z_mg;
    st.temp_c_x10 = g_temp_c_x10;
    st.rh_x10 = g_rh_x10;
    st.pressure_pa = g_pressure_pa;
    st.flags = flags;

    uint8_t status_buf[ORBWEAVER_STATUS_PAYLOAD_LEN];
    orbweaver_pack_status(st, status_buf);
    send_frame(ORBWEAVER_FRAME_STATUS, status_buf, ORBWEAVER_STATUS_PAYLOAD_LEN);

    // 8. Rate-limited OLED update (<= 2 Hz, outside ISR)
    update_oled(now_ms, pot_filtered, flags);
  }
}
