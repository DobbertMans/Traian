/*
 * OrbWeaver Binary Serial Wire Protocol & Pure Logic Helpers
 * Owned by P3 (Adelina) — Firmware & Audio Lab.
 *
 * Frozen wire contract: contracts/serial_protocol.md
 * - 500,000 baud 8N1 (0% UBRR clock error at 16 MHz)
 * - Frame: 0xA5 0x5A | type (u8) | len (u16 LE) | payload[0..len] | crc8 (poly 0x07)
 * - Pure C++11 / AVR-safe header: zero heap allocation, zero STL, host-testable with g++.
 */

#ifndef ORBWEAVER_PROTOCOL_H
#define ORBWEAVER_PROTOCOL_H

#include <stddef.h>
#include <stdint.h>
#include <string.h>

// Firmware semantic version (reported in 0x03 HELLO)
static const uint8_t ORBWEAVER_FW_MAJOR = 0;
static const uint8_t ORBWEAVER_FW_MINOR = 2;
static const uint8_t ORBWEAVER_FW_PATCH = 1;

// Wire constants (contracts/serial_protocol.md)
static const uint32_t ORBWEAVER_BAUD = 500000UL;
static const uint16_t ORBWEAVER_SAMPLE_RATE_HZ = 8000U;

static const uint8_t ORBWEAVER_SYNC_0 = 0xA5;
static const uint8_t ORBWEAVER_SYNC_1 = 0x5A;

// Board -> Host frame types
static const uint8_t ORBWEAVER_FRAME_AUDIO = 0x01;
static const uint8_t ORBWEAVER_FRAME_STATUS = 0x02;
static const uint8_t ORBWEAVER_FRAME_HELLO = 0x03;

// Host -> Board frame types
static const uint8_t ORBWEAVER_FRAME_ALERT = 0x10;
static const uint8_t ORBWEAVER_FRAME_PING = 0x11;

// Exact payload lengths
static const uint16_t ORBWEAVER_AUDIO_SAMPLES = 256U;
static const uint16_t ORBWEAVER_AUDIO_PAYLOAD_LEN = 258U;
static const uint16_t ORBWEAVER_STATUS_PAYLOAD_LEN = 20U;
static const uint16_t ORBWEAVER_HELLO_PAYLOAD_LEN = 4U;
static const uint8_t ORBWEAVER_MAX_ALERT_TEXT_LEN = 20U;
static const uint16_t ORBWEAVER_MAX_RX_PAYLOAD = 32U;

// STATUS flags bitmask
static const uint8_t ORBWEAVER_FLAG_TAMPER_ACCEL = 0x01;
static const uint8_t ORBWEAVER_FLAG_TAMPER_LIGHT = 0x02;

// Kit revision codes reported in HELLO
static const uint8_t ORBWEAVER_KIT_REV_1 = 1; // DHT11 (D3) + BMP280 (I2C)
static const uint8_t ORBWEAVER_KIT_REV_2 = 2; // DHT20 (I2C) + SPA06-003 (I2C)

// ---------------------------------------------------------------------------
// CRC-8 (poly 0x07, init 0x00, MSB-first, no reflect, final XOR 0x00)
// ---------------------------------------------------------------------------

static inline uint8_t orbweaver_crc8_update(uint8_t crc, uint8_t byte) {
  crc ^= byte;
  for (uint8_t b = 0; b < 8; b++) {
    crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x07) : (uint8_t)(crc << 1);
  }
  return crc;
}

static inline uint8_t orbweaver_crc8_buf(uint8_t crc, const uint8_t *data, uint16_t len) {
  for (uint16_t i = 0; i < len; i++) {
    crc = orbweaver_crc8_update(crc, data[i]);
  }
  return crc;
}

static inline uint8_t orbweaver_crc8(const uint8_t *data, uint16_t len) {
  return orbweaver_crc8_buf(0x00, data, len);
}

// ---------------------------------------------------------------------------
// Little-endian integer helpers
// ---------------------------------------------------------------------------

static inline void ow_put_u16_le(uint8_t *dst, uint16_t v) {
  dst[0] = (uint8_t)(v & 0xFFU);
  dst[1] = (uint8_t)((v >> 8) & 0xFFU);
}

static inline void ow_put_i16_le(uint8_t *dst, int16_t v) {
  ow_put_u16_le(dst, (uint16_t)v);
}

static inline void ow_put_u32_le(uint8_t *dst, uint32_t v) {
  dst[0] = (uint8_t)(v & 0xFFUL);
  dst[1] = (uint8_t)((v >> 8) & 0xFFUL);
  dst[2] = (uint8_t)((v >> 16) & 0xFFUL);
  dst[3] = (uint8_t)((v >> 24) & 0xFFUL);
}

static inline uint16_t ow_get_u16_le(const uint8_t *src) {
  return (uint16_t)src[0] | ((uint16_t)src[1] << 8);
}

// ---------------------------------------------------------------------------
// Board -> Host payload packers
// ---------------------------------------------------------------------------

struct OrbWeaverStatusPayload {
  uint8_t button;       // 0 = released, 1 = pressed (D6)
  uint16_t pot;         // 0..1023 (A0)
  uint16_t light;       // 0..1023 (A6)
  int16_t accel_x_mg;   // LIS3DHTR X in mg
  int16_t accel_y_mg;   // LIS3DHTR Y in mg
  int16_t accel_z_mg;   // LIS3DHTR Z in mg
  int16_t temp_c_x10;   // Temperature * 10 in degC
  uint16_t rh_x10;      // Relative humidity * 10 in %
  uint32_t pressure_pa; // Pressure in Pa (0 if absent)
  uint8_t flags;        // bit 0 = tamper_accel, bit 1 = tamper_light, bits 2-7 = 0
};

static inline void orbweaver_pack_status(const OrbWeaverStatusPayload &s,
                                         uint8_t out[ORBWEAVER_STATUS_PAYLOAD_LEN]) {
  const uint16_t pot_clamped = (s.pot > 1023U) ? 1023U : s.pot;
  const uint16_t light_clamped = (s.light > 1023U) ? 1023U : s.light;
  out[0] = (s.button != 0) ? 1U : 0U;
  ow_put_u16_le(&out[1], pot_clamped);
  ow_put_u16_le(&out[3], light_clamped);
  ow_put_i16_le(&out[5], s.accel_x_mg);
  ow_put_i16_le(&out[7], s.accel_y_mg);
  ow_put_i16_le(&out[9], s.accel_z_mg);
  ow_put_i16_le(&out[11], s.temp_c_x10);
  ow_put_u16_le(&out[13], s.rh_x10);
  ow_put_u32_le(&out[15], s.pressure_pa);
  out[19] = (uint8_t)(s.flags & (ORBWEAVER_FLAG_TAMPER_ACCEL | ORBWEAVER_FLAG_TAMPER_LIGHT));
}

static inline void orbweaver_pack_hello(uint8_t fw_major,
                                        uint8_t fw_minor,
                                        uint8_t fw_patch,
                                        uint8_t kit_rev,
                                        uint8_t out[ORBWEAVER_HELLO_PAYLOAD_LEN]) {
  out[0] = fw_major;
  out[1] = fw_minor;
  out[2] = fw_patch;
  out[3] = kit_rev;
}

// Encodes a complete framed packet into `out_buf` (must hold len + 6 bytes).
// Returns total wire length (len + 6), or 0 if `out_cap` is insufficient.
static inline uint16_t orbweaver_encode_frame(uint8_t type,
                                              const uint8_t *payload,
                                              uint16_t len,
                                              uint8_t *out_buf,
                                              uint16_t out_cap) {
  if ((uint32_t)len + 6UL > (uint32_t)out_cap) {
    return 0;
  }
  out_buf[0] = ORBWEAVER_SYNC_0;
  out_buf[1] = ORBWEAVER_SYNC_1;
  out_buf[2] = type;
  out_buf[3] = (uint8_t)(len & 0xFFU);
  out_buf[4] = (uint8_t)((len >> 8) & 0xFFU);
  uint8_t crc = orbweaver_crc8(&out_buf[2], 3);
  if (len > 0 && payload != NULL) {
    memcpy(&out_buf[5], payload, len);
    crc = orbweaver_crc8_buf(crc, payload, len);
  }
  out_buf[5 + len] = crc;
  return (uint16_t)(len + 6U);
}

// ---------------------------------------------------------------------------
// Host -> Board streaming RX parser (non-blocking, bounded SRAM)
// ---------------------------------------------------------------------------

struct OrbWeaverRxFrame {
  uint8_t type;
  uint16_t len;
  uint8_t payload[ORBWEAVER_MAX_RX_PAYLOAD];
};

class OrbWeaverRxParser {
public:
  OrbWeaverRxParser() { reset(); }

  void reset() {
    state_ = WAIT_SYNC_0;
    type_ = 0;
    len_ = 0;
    pos_ = 0;
    crc_ = 0;
  }

  // Feed one incoming byte. Returns true when a CRC-verified frame is written into `out`.
  bool feed(uint8_t byte, OrbWeaverRxFrame &out) {
    switch (state_) {
      case WAIT_SYNC_0:
        if (byte == ORBWEAVER_SYNC_0) {
          state_ = WAIT_SYNC_1;
        }
        return false;

      case WAIT_SYNC_1:
        if (byte == ORBWEAVER_SYNC_1) {
          state_ = READ_TYPE;
        } else if (byte == ORBWEAVER_SYNC_0) {
          state_ = WAIT_SYNC_1; // Stay synced on 0xA5 0xA5 0x5A
        } else {
          state_ = WAIT_SYNC_0;
        }
        return false;

      case READ_TYPE:
        type_ = byte;
        crc_ = orbweaver_crc8_update(0x00, byte);
        state_ = READ_LEN_LO;
        return false;

      case READ_LEN_LO:
        len_ = byte;
        crc_ = orbweaver_crc8_update(crc_, byte);
        state_ = READ_LEN_HI;
        return false;

      case READ_LEN_HI:
        len_ |= ((uint16_t)byte << 8);
        crc_ = orbweaver_crc8_update(crc_, byte);
        if (len_ > ORBWEAVER_MAX_RX_PAYLOAD) {
          bad_len_count_++;
          reset();
          return false;
        }
        pos_ = 0;
        state_ = (len_ == 0) ? READ_CRC : READ_PAYLOAD;
        return false;

      case READ_PAYLOAD:
        buf_[pos_++] = byte;
        crc_ = orbweaver_crc8_update(crc_, byte);
        if (pos_ >= len_) {
          state_ = READ_CRC;
        }
        return false;

      case READ_CRC: {
        const bool ok = (byte == crc_);
        if (ok) {
          out.type = type_;
          out.len = len_;
          if (len_ > 0) {
            memcpy(out.payload, buf_, len_);
          }
        } else {
          bad_crc_count_++;
        }
        reset();
        return ok;
      }
    }
    reset();
    return false;
  }

  uint16_t bad_crc_count() const { return bad_crc_count_; }
  uint16_t bad_len_count() const { return bad_len_count_; }

private:
  enum State : uint8_t {
    WAIT_SYNC_0 = 0,
    WAIT_SYNC_1,
    READ_TYPE,
    READ_LEN_LO,
    READ_LEN_HI,
    READ_PAYLOAD,
    READ_CRC
  };

  State state_;
  uint8_t type_;
  uint16_t len_;
  uint16_t pos_;
  uint8_t crc_;
  uint8_t buf_[ORBWEAVER_MAX_RX_PAYLOAD];
  uint16_t bad_crc_count_ = 0;
  uint16_t bad_len_count_ = 0;
};

struct OrbWeaverAlertCmd {
  uint8_t level; // 0 = CLEAR, 1 = T0, 2 = T1, 3 = T2
  uint8_t text_len;
  char text[ORBWEAVER_MAX_ALERT_TEXT_LEN + 1];
};

static inline bool orbweaver_decode_alert(const OrbWeaverRxFrame &frame, OrbWeaverAlertCmd &out) {
  if (frame.type != ORBWEAVER_FRAME_ALERT) {
    return false;
  }
  if (frame.len < 1U || frame.len > (uint16_t)(1U + ORBWEAVER_MAX_ALERT_TEXT_LEN)) {
    return false;
  }
  const uint8_t level = frame.payload[0];
  if (level > 3U) {
    return false;
  }
  out.level = level;
  out.text_len = (uint8_t)(frame.len - 1U);
  for (uint8_t i = 0; i < out.text_len; i++) {
    const uint8_t c = frame.payload[1U + i];
    out.text[i] = (c >= 0x20U && c <= 0x7EU) ? (char)c : ' ';
  }
  out.text[out.text_len] = '\0';
  return true;
}

// ---------------------------------------------------------------------------
// Sensor Conversion & Tamper Detection Helpers (Integer-Only, AVR-Safe)
// ---------------------------------------------------------------------------

// Maps raw 10-bit pot reading (0..1023) to k * 10 in [15, 80] (i.e. k in [1.5, 8.0]).
static inline uint8_t orbweaver_pot_to_k_x10(uint16_t pot_raw) {
  if (pot_raw > 1023U) {
    pot_raw = 1023U;
  }
  // 15 + round(pot_raw * 65 / 1023)
  return (uint8_t)(15U + (((uint32_t)pot_raw * 65UL + 511UL) / 1023UL));
}

// Converts LIS3DHTR 16-bit left-justified signed reading (+/-2g full scale) to mg.
// +1g = +16384 -> (16384 * 125) >> 11 = 1000 mg exact.
static inline int16_t orbweaver_lis3dh_raw_to_mg(int16_t raw16) {
  return (int16_t)(((int32_t)raw16 * 125L) >> 11);
}

// Converts 6 data bytes (bytes 1..6 after status byte) from DHT20 into temp_c_x10 and rh_x10.
static inline void orbweaver_dht20_convert(const uint8_t data6[6],
                                           int16_t &temp_c_x10,
                                           uint16_t &rh_x10) {
  const uint32_t raw_rh =
      ((uint32_t)data6[0] << 12) | ((uint32_t)data6[1] << 4) | ((uint32_t)data6[2] >> 4);
  const uint32_t raw_t =
      (((uint32_t)(data6[2] & 0x0FU)) << 16) | ((uint32_t)data6[3] << 8) | (uint32_t)data6[4];
  uint32_t rh = (uint32_t)(((uint64_t)raw_rh * 1000ULL) >> 20);
  if (rh > 1000UL) {
    rh = 1000UL;
  }
  rh_x10 = (uint16_t)rh;
  temp_c_x10 = (int16_t)((int32_t)(((uint64_t)raw_t * 2000ULL) >> 20) - 500L);
}

// Standard linear speed-of-sound approximation: c ≈ 331.3 + 0.606 * T(°C), returned in m/s * 10.
static inline uint16_t orbweaver_speed_of_sound_x10(int16_t temp_c_x10) {
  int32_t c_x10 = 3313L + ((int32_t)temp_c_x10 * 606L) / 1000L;
  if (c_x10 < 2900L) {
    c_x10 = 2900L;
  }
  if (c_x10 > 3800L) {
    c_x10 = 3800L;
  }
  return (uint16_t)c_x10;
}

// ---------------------------------------------------------------------------
// Potentiometer A0 Anti-Jitter Filter (EMA alpha=1/4 + Deadband Hysteresis)
// Prevents 10-bit ADC / USB 5V rail noise from stealing k from the UI slider
// (backend POT_TAKEOVER_COUNTS = 8; firmware deadband = 5 counts).
// ---------------------------------------------------------------------------

class OrbWeaverPotFilter {
public:
  static const uint16_t HYSTERESIS_COUNTS = 5U;
  static const uint16_t RAIL_SNAP_MARGIN = 2U;

  void reset() {
    initialized_ = false;
    ema_x4_ = 0;
    output_ = 512U;
  }

  uint16_t update(uint16_t raw) {
    if (raw > 1023U) {
      raw = 1023U;
    }
    if (!initialized_) {
      initialized_ = true;
      ema_x4_ = (uint16_t)(raw << 2);
      output_ = raw;
      return output_;
    }

    // Integer EMA with alpha = 1/4: ema_x4 <- ema_x4 - round(ema_x4 / 4) + raw
    ema_x4_ = (uint16_t)(ema_x4_ - ((ema_x4_ + 2U) >> 2) + raw);
    uint16_t filtered = (uint16_t)((ema_x4_ + 2U) >> 2);
    if (filtered <= RAIL_SNAP_MARGIN) {
      filtered = 0U;
    } else if (filtered >= (uint16_t)(1023U - RAIL_SNAP_MARGIN)) {
      filtered = 1023U;
    }

    const uint16_t diff =
        (filtered >= output_) ? (uint16_t)(filtered - output_) : (uint16_t)(output_ - filtered);
    if (diff >= HYSTERESIS_COUNTS || (filtered == 0U && output_ != 0U) ||
        (filtered == 1023U && output_ != 1023U)) {
      output_ = filtered;
    }
    return output_;
  }

  uint16_t value() const { return output_; }
  bool initialized() const { return initialized_; }

private:
  bool initialized_ = false;
  uint16_t ema_x4_ = 0;
  uint16_t output_ = 512U;
};

// ---------------------------------------------------------------------------
// Non-Blocking One-Shot Transition Buzzer Controller (Pin D5, Timer2 tone())
// Emits a single short chirp on escalation into T1 (level 2) or T2 (level 3)
// and then stays silent so the buzzer never drowns out the microphone on stage.
// ---------------------------------------------------------------------------

class OrbWeaverBuzzerController {
public:
  static const uint16_t FREQ_T1_HZ = 2200U;
  static const uint16_t FREQ_T2_HZ = 2600U;
  static const uint16_t T1_CHIRP_MS = 120U;
  static const uint16_t T2_PULSE_MS = 90U;
  static const uint16_t T2_GAP_MS = 60U;
  static const uint16_t T2_TOTAL_MS = 240U; // 90 ms ON + 60 ms OFF + 90 ms ON

  void reset() {
    last_level_ = 0U;
    pattern_ = PAT_NONE;
    start_ms_ = 0UL;
  }

  void on_alert_level(uint8_t new_level, uint32_t now_ms) {
    if (new_level < 2U) {
      pattern_ = PAT_NONE;
    } else if (new_level == 2U && last_level_ < 2U) {
      pattern_ = PAT_T1_ONCE;
      start_ms_ = now_ms;
    } else if (new_level >= 3U && last_level_ < 3U) {
      pattern_ = PAT_T2_ONCE;
      start_ms_ = now_ms;
    }
    last_level_ = new_level;
  }

  // Returns desired tone frequency in Hz, or 0 when buzzer must be silent.
  uint16_t desired_freq_hz(uint32_t now_ms) {
    if (pattern_ == PAT_NONE) {
      return 0U;
    }
    const uint32_t dt = (uint32_t)(now_ms - start_ms_);
    if (pattern_ == PAT_T1_ONCE) {
      if (dt < T1_CHIRP_MS) {
        return FREQ_T1_HZ;
      }
      pattern_ = PAT_NONE;
      return 0U;
    }
    if (pattern_ == PAT_T2_ONCE) {
      if (dt < T2_PULSE_MS) {
        return FREQ_T2_HZ;
      }
      if (dt < (uint32_t)(T2_PULSE_MS + T2_GAP_MS)) {
        return 0U;
      }
      if (dt < T2_TOTAL_MS) {
        return FREQ_T2_HZ;
      }
      pattern_ = PAT_NONE;
      return 0U;
    }
    return 0U;
  }

  bool is_active() const { return pattern_ != PAT_NONE; }

private:
  enum Pattern : uint8_t { PAT_NONE = 0, PAT_T1_ONCE = 1, PAT_T2_ONCE = 2 };

  uint8_t last_level_ = 0U;
  Pattern pattern_ = PAT_NONE;
  uint32_t start_ms_ = 0UL;
};

// ---------------------------------------------------------------------------
// Tamper Detector (LIS3DHTR Accel Shock/Tilt + Light Sensor A6 Enclosure Open)
// Uses Euclidean squared shock threshold (650 mg) and 2-sample tilt confirmation
// to reject speaker-on-table vibration while catching intentional taps & lifts.
// ---------------------------------------------------------------------------

class OrbWeaverTamperDetector {
public:
  static const int32_t ACCEL_SHOCK_THRESH_MG = 650L;
  static const int32_t ACCEL_SHOCK_THRESH_SQ = ACCEL_SHOCK_THRESH_MG * ACCEL_SHOCK_THRESH_MG;
  static const int32_t ACCEL_QUIET_TRACK_SQ = 250L * 250L;
  static const int16_t ACCEL_TILT_THRESH_MG = 550;
  static const uint8_t ACCEL_TILT_CONFIRM_SAMPLES = 2U;
  static const uint16_t LIGHT_OPEN_DELTA = 180U;
  static const uint32_t LATCH_HOLD_MS = 2500UL;

  void reset() {
    accel_init_count_ = 0;
    bx_ = by_ = bz_ = 0;
    z_ref_ = 1000;
    tilt_streak_ = 0;
    accel_latch_until_ms_ = 0;
    accel_latched_ = false;
    accel_suppress_until_ms_ = 0;
    accel_suppressed_ = false;
    light_initialized_ = false;
    light_baseline_ = 0;
    light_latch_until_ms_ = 0;
    light_latched_ = false;
  }

  // Temporarily blank accel tamper (e.g. during physical D6 calibration button press).
  void suppress_accel(uint32_t now_ms, uint32_t duration_ms) {
    const uint32_t target = now_ms + duration_ms;
    if (!accel_suppressed_ || (int32_t)(target - accel_suppress_until_ms_) > 0) {
      accel_suppress_until_ms_ = target;
    }
    accel_suppressed_ = true;
    tilt_streak_ = 0;
  }

  void update_accel(int16_t ax_mg, int16_t ay_mg, int16_t az_mg, uint32_t now_ms) {
    if (accel_init_count_ < 4) {
      if (accel_init_count_ == 0) {
        bx_ = ax_mg;
        by_ = ay_mg;
        bz_ = az_mg;
      } else {
        bx_ = (int16_t)((bx_ + ax_mg) / 2);
        by_ = (int16_t)((by_ + ay_mg) / 2);
        bz_ = (int16_t)((bz_ + az_mg) / 2);
      }
      z_ref_ = bz_;
      accel_init_count_++;
      return;
    }

    if (accel_suppressed_) {
      if ((int32_t)(now_ms - accel_suppress_until_ms_) < 0) {
        return;
      }
      accel_suppressed_ = false;
    }

    const int32_t dx = (int32_t)ax_mg - (int32_t)bx_;
    const int32_t dy = (int32_t)ay_mg - (int32_t)by_;
    const int32_t dz = (int32_t)az_mg - (int32_t)bz_;
    const int32_t d2 = dx * dx + dy * dy + dz * dz;
    const int32_t tilt_dz = abs_i32((int32_t)az_mg - (int32_t)z_ref_);

    if (tilt_dz >= ACCEL_TILT_THRESH_MG) {
      if (tilt_streak_ < 255U) {
        tilt_streak_++;
      }
    } else {
      tilt_streak_ = 0;
    }

    if (d2 >= ACCEL_SHOCK_THRESH_SQ || tilt_streak_ >= ACCEL_TILT_CONFIRM_SAMPLES) {
      accel_latched_ = true;
      accel_latch_until_ms_ = now_ms + LATCH_HOLD_MS;
    } else if (d2 < ACCEL_QUIET_TRACK_SQ && tilt_streak_ == 0) {
      // Gently track baseline only while genuinely undisturbed (immune to speaker vibration)
      bx_ = (int16_t)(bx_ + ((ax_mg - bx_) / 8));
      by_ = (int16_t)(by_ + ((ay_mg - by_) / 8));
      bz_ = (int16_t)(bz_ + ((az_mg - bz_) / 8));
    }
  }

  void calibrate_light(uint16_t light_raw) {
    light_baseline_ = (light_raw > 1023U) ? 1023U : light_raw;
    light_initialized_ = true;
    light_latched_ = false;
  }

  void update_light(uint16_t light_raw, uint32_t now_ms) {
    if (light_raw > 1023U) {
      light_raw = 1023U;
    }
    if (!light_initialized_) {
      light_baseline_ = light_raw;
      light_initialized_ = true;
      return;
    }
    // If light jumps sharply above baseline (box opened / flash on sensor) -> tamper
    if (light_raw > (uint16_t)(light_baseline_ + LIGHT_OPEN_DELTA)) {
      light_latched_ = true;
      light_latch_until_ms_ = now_ms + LATCH_HOLD_MS;
    } else if ((uint16_t)(light_raw + 120U) < light_baseline_) {
      // Enclosure darkened (e.g. cardboard box placed over kit) -> smoothly arm dark baseline
      light_baseline_ = (uint16_t)((light_baseline_ * 3UL + light_raw) / 4UL);
    }
  }

  uint8_t flags(uint32_t now_ms) {
    uint8_t f = 0;
    if (accel_latched_) {
      if ((int32_t)(now_ms - accel_latch_until_ms_) < 0) {
        f |= ORBWEAVER_FLAG_TAMPER_ACCEL;
      } else {
        accel_latched_ = false;
      }
    }
    if (light_latched_) {
      if ((int32_t)(now_ms - light_latch_until_ms_) < 0) {
        f |= ORBWEAVER_FLAG_TAMPER_LIGHT;
      } else {
        light_latched_ = false;
      }
    }
    return f;
  }

private:
  static inline int32_t abs_i32(int32_t v) { return (v < 0) ? -v : v; }

  uint8_t accel_init_count_ = 0;
  uint8_t tilt_streak_ = 0;
  int16_t bx_ = 0, by_ = 0, bz_ = 0, z_ref_ = 1000;
  uint32_t accel_latch_until_ms_ = 0;
  uint32_t accel_suppress_until_ms_ = 0;
  bool accel_latched_ = false;
  bool accel_suppressed_ = false;

  bool light_initialized_ = false;
  uint16_t light_baseline_ = 0;
  uint32_t light_latch_until_ms_ = 0;
  bool light_latched_ = false;
};

#endif // ORBWEAVER_PROTOCOL_H
