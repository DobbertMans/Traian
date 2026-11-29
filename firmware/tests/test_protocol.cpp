/*
 * Host unit tests for firmware/orbweaver_node/orbweaver_protocol.h
 * Compile & run:
 *   g++ -std=c++11 -Wall -Wextra -Werror -Ifirmware/orbweaver_node \
 *     firmware/tests/test_protocol.cpp -o /tmp/test_orbweaver_protocol && /tmp/test_orbweaver_protocol
 */

#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "orbweaver_protocol.h"

static void test_crc8_vectors() {
  // Standard CRC-8/SMBUS (poly 0x07, init 0x00, no reflect, xorout 0x00)
  const uint8_t check_str[9] = {'1', '2', '3', '4', '5', '6', '7', '8', '9'};
  assert(orbweaver_crc8(check_str, 9) == 0xF4);

  // Empty buffer -> 0x00
  assert(orbweaver_crc8(check_str, 0) == 0x00);

  // Incremental == one-shot
  const uint8_t hdr[3] = {ORBWEAVER_FRAME_PING, 0x00, 0x00};
  uint8_t inc = orbweaver_crc8_update(0x00, hdr[0]);
  inc = orbweaver_crc8_update(inc, hdr[1]);
  inc = orbweaver_crc8_update(inc, hdr[2]);
  assert(inc == orbweaver_crc8(hdr, 3));
}

static void test_pack_hello_and_encode() {
  uint8_t payload[ORBWEAVER_HELLO_PAYLOAD_LEN];
  orbweaver_pack_hello(0, 2, 1, ORBWEAVER_KIT_REV_2, payload);
  assert(payload[0] == 0 && payload[1] == 2 && payload[2] == 1 && payload[3] == 2);

  uint8_t wire[16];
  uint16_t n = orbweaver_encode_frame(ORBWEAVER_FRAME_HELLO, payload, 4, wire, sizeof(wire));
  assert(n == 10);
  assert(wire[0] == 0xA5 && wire[1] == 0x5A);
  assert(wire[2] == 0x03);
  assert(wire[3] == 0x04 && wire[4] == 0x00);
  assert(wire[5] == 0 && wire[6] == 2 && wire[7] == 1 && wire[8] == 2);
  assert(wire[9] == orbweaver_crc8(&wire[2], 7));
}

static void test_pack_status_layout() {
  OrbWeaverStatusPayload st;
  st.button = 1;
  st.pot = 1023;
  st.light = 450;
  st.accel_x_mg = -125;
  st.accel_y_mg = 42;
  st.accel_z_mg = 1004;
  st.temp_c_x10 = 185; // 18.5 C
  st.rh_x10 = 620;     // 62.0 %
  st.pressure_pa = 101325UL;
  st.flags = 0xFF; // reserved bits 2-7 must be masked to 0

  uint8_t buf[ORBWEAVER_STATUS_PAYLOAD_LEN];
  orbweaver_pack_status(st, buf);

  assert(buf[0] == 1);
  assert(ow_get_u16_le(&buf[1]) == 1023);
  assert(ow_get_u16_le(&buf[3]) == 450);
  assert((int16_t)ow_get_u16_le(&buf[5]) == -125);
  assert((int16_t)ow_get_u16_le(&buf[7]) == 42);
  assert((int16_t)ow_get_u16_le(&buf[9]) == 1004);
  assert((int16_t)ow_get_u16_le(&buf[11]) == 185);
  assert(ow_get_u16_le(&buf[13]) == 620);
  uint32_t p = (uint32_t)buf[15] | ((uint32_t)buf[16] << 8) | ((uint32_t)buf[17] << 16) |
               ((uint32_t)buf[18] << 24);
  assert(p == 101325UL);
  assert(buf[19] == 0x03);
}

static void test_rx_parser_alert_ping_and_errors() {
  OrbWeaverRxParser parser;
  OrbWeaverRxFrame frame;

  // 1. Garbage prefix + double 0xA5 + valid 0x11 PING
  uint8_t ping_wire[10];
  uint16_t ping_len =
      orbweaver_encode_frame(ORBWEAVER_FRAME_PING, NULL, 0, ping_wire, sizeof(ping_wire));
  assert(ping_len == 6);

  const uint8_t garbage[4] = {0x00, 0xFF, 0xA5, 0xA5};
  for (uint8_t i = 0; i < 4; i++) {
    assert(!parser.feed(garbage[i], frame));
  }
  bool got = false;
  for (uint16_t i = 1; i < ping_len; i++) { // start at 0x5A because last garbage byte was 0xA5
    if (parser.feed(ping_wire[i], frame)) {
      got = true;
    }
  }
  assert(got);
  assert(frame.type == ORBWEAVER_FRAME_PING);
  assert(frame.len == 0);

  // 2. Valid 0x10 ALERT with non-printable char sanitized
  uint8_t alert_payload[15];
  alert_payload[0] = 2; // T1
  memcpy(&alert_payload[1], "DRONE\x01" "f0=172Hz", 14);
  uint8_t alert_wire[32];
  uint16_t alert_len =
      orbweaver_encode_frame(ORBWEAVER_FRAME_ALERT, alert_payload, 15, alert_wire, sizeof(alert_wire));
  assert(alert_len == 21);

  got = false;
  for (uint16_t i = 0; i < alert_len; i++) {
    if (parser.feed(alert_wire[i], frame)) {
      got = true;
    }
  }
  assert(got);
  OrbWeaverAlertCmd cmd;
  assert(orbweaver_decode_alert(frame, cmd));
  assert(cmd.level == 2);
  assert(cmd.text_len == 14);
  assert(strcmp(cmd.text, "DRONE f0=172Hz") == 0);

  // 3. Corrupted CRC must be rejected
  alert_wire[alert_len - 1] ^= 0x01;
  got = false;
  for (uint16_t i = 0; i < alert_len; i++) {
    if (parser.feed(alert_wire[i], frame)) {
      got = true;
    }
  }
  assert(!got);
  assert(parser.bad_crc_count() == 1);

  // 4. Oversized payload length (> ORBWEAVER_MAX_RX_PAYLOAD) must be rejected cleanly
  const uint8_t oversize[5] = {0xA5, 0x5A, 0x10, 0xFF, 0x01}; // len = 511
  for (uint8_t i = 0; i < 5; i++) {
    assert(!parser.feed(oversize[i], frame));
  }
  assert(parser.bad_len_count() == 1);

  // 5. Invalid alert level (> 3) rejected by decoder
  frame.type = ORBWEAVER_FRAME_ALERT;
  frame.len = 1;
  frame.payload[0] = 4;
  assert(!orbweaver_decode_alert(frame, cmd));
}

static void test_pot_filter_debounce_and_anti_jitter() {
  OrbWeaverPotFilter pf;
  pf.reset();
  assert(!pf.initialized());

  // 1. First reading snaps immediately with zero warm-up lag
  assert(pf.update(512) == 512);
  assert(pf.initialized());

  // 2. Typical +/- 6 LSB ADC / USB 5V rail jitter must produce ZERO output change
  //    so the pot never steals k from the UI sensitivity slider (backend takeover = 8 counts)
  const uint16_t jitter_seq[] = {516, 507, 518, 506, 515, 508, 517, 509, 514, 510, 516, 508};
  for (size_t i = 0; i < sizeof(jitter_seq) / sizeof(jitter_seq[0]); i++) {
    assert(pf.update(jitter_seq[i]) == 512);
  }

  // 3. Single-sample transient glitch (+16 LSB for 1 tick, then back) must be absorbed
  assert(pf.update(528) == 512);
  assert(pf.update(512) == 512);

  // 4. Intentional knob turn from 512 -> 720 must track smoothly and converge within 15 ticks
  uint16_t v = 512;
  for (int i = 0; i < 20; i++) {
    v = pf.update(720);
  }
  assert(v >= 716 && v <= 720);

  // 5. Turning to endpoints snaps cleanly to exact 0 (k=1.5) and 1023 (k=8.0)
  for (int i = 0; i < 30; i++) {
    v = pf.update(1);
  }
  assert(v == 0);
  assert(orbweaver_pot_to_k_x10(v) == 15);

  for (int i = 0; i < 40; i++) {
    v = pf.update(1022);
  }
  assert(v == 1023);
  assert(orbweaver_pot_to_k_x10(v) == 80);
}

static void test_buzzer_controller_level_transitions() {
  OrbWeaverBuzzerController bz;
  bz.reset();
  assert(!bz.is_active());
  assert(bz.desired_freq_hz(0) == 0);

  // 0 -> 1 (T0): LED only, buzzer must stay completely silent
  bz.on_alert_level(1, 100);
  assert(!bz.is_active());
  assert(bz.desired_freq_hz(100) == 0);
  assert(bz.desired_freq_hz(150) == 0);

  // 1 -> 2 (T1): single 120 ms chirp @ 2200 Hz, then silent forever
  bz.on_alert_level(2, 1000);
  assert(bz.is_active());
  assert(bz.desired_freq_hz(1000) == OrbWeaverBuzzerController::FREQ_T1_HZ);
  assert(bz.desired_freq_hz(1119) == OrbWeaverBuzzerController::FREQ_T1_HZ);
  assert(bz.desired_freq_hz(1120) == 0);
  assert(!bz.is_active());
  // Must NOT repeat periodically at 2500 ms or 5000 ms (keeps mic clean!)
  assert(bz.desired_freq_hz(2500) == 0);
  assert(bz.desired_freq_hz(5000) == 0);

  // 2 -> 2 (text update at same level): must NOT re-chirp
  bz.on_alert_level(2, 6000);
  assert(!bz.is_active());
  assert(bz.desired_freq_hz(6010) == 0);

  // 2 -> 3 (T2): double short chirp @ 2600 Hz (90 ms ON / 60 ms OFF / 90 ms ON), then silent
  bz.on_alert_level(3, 10000);
  assert(bz.is_active());
  assert(bz.desired_freq_hz(10000) == OrbWeaverBuzzerController::FREQ_T2_HZ);
  assert(bz.desired_freq_hz(10089) == OrbWeaverBuzzerController::FREQ_T2_HZ);
  assert(bz.desired_freq_hz(10090) == 0);
  assert(bz.desired_freq_hz(10149) == 0);
  assert(bz.desired_freq_hz(10150) == OrbWeaverBuzzerController::FREQ_T2_HZ);
  assert(bz.desired_freq_hz(10239) == OrbWeaverBuzzerController::FREQ_T2_HZ);
  assert(bz.desired_freq_hz(10240) == 0);
  assert(!bz.is_active());
  assert(bz.desired_freq_hz(15000) == 0);

  // 3 -> 2 (de-escalation): must NOT re-chirp
  bz.on_alert_level(2, 16000);
  assert(!bz.is_active());
  assert(bz.desired_freq_hz(16010) == 0);

  // 2 -> 0 (CLEAR): silent
  bz.on_alert_level(0, 17000);
  assert(!bz.is_active());
  assert(bz.desired_freq_hz(17010) == 0);

  // Direct jump 0 -> 3 cancelled mid-chirp by 3 -> 0 must stop immediately
  bz.on_alert_level(3, 20000);
  assert(bz.desired_freq_hz(20020) == OrbWeaverBuzzerController::FREQ_T2_HZ);
  bz.on_alert_level(0, 20030);
  assert(!bz.is_active());
  assert(bz.desired_freq_hz(20030) == 0);
}

static void test_sensor_conversions_and_tamper() {
  // Pot -> k * 10 in [15, 80]
  assert(orbweaver_pot_to_k_x10(0) == 15);
  assert(orbweaver_pot_to_k_x10(1023) == 80);
  assert(orbweaver_pot_to_k_x10(512) == 48);

  // LIS3DHTR +/-2g raw -> mg
  assert(orbweaver_lis3dh_raw_to_mg(16384) == 1000);
  assert(orbweaver_lis3dh_raw_to_mg(-16384) == -1000);
  assert(orbweaver_lis3dh_raw_to_mg(0) == 0);

  // DHT20 conversion: RH = 50.0% (0x80000), T = 25.0 C (0x60000)
  const uint8_t dht_mid[6] = {0x80, 0x00, 0x06, 0x00, 0x00, 0x00};
  int16_t t_x10 = 0;
  uint16_t rh_x10 = 0;
  orbweaver_dht20_convert(dht_mid, t_x10, rh_x10);
  assert(rh_x10 == 500);
  assert(t_x10 == 250);

  // Speed of sound at 20.0 C -> ~343.4 m/s (3434)
  assert(orbweaver_speed_of_sound_x10(200) == 3434);
  assert(orbweaver_speed_of_sound_x10(0) == 3313);

  // Tamper detector: warm up resting baseline at (0, 0, 1000) mg
  OrbWeaverTamperDetector td;
  td.reset();
  for (uint32_t t = 0; t < 400; t += 100) {
    td.update_accel(0, 0, 1000, t);
  }
  assert(td.flags(400) == 0);

  // 1. Speaker-on-table vibration (+/-180 mg on all 3 axes; L1=540 mg, Euclidean=312 mg)
  //    MUST NOT false-trigger tamper!
  for (uint32_t i = 0; i < 20; i++) {
    const int16_t s = (i % 2 == 0) ? 180 : -180;
    td.update_accel(s, (int16_t)-s, (int16_t)(1000 + s), 500 + i * 100);
    assert(td.flags(500 + i * 100) == 0);
  }

  // 2. Single stray 480 mg resonance spike MUST NOT false-trigger tamper
  td.update_accel(300, -300, 1220, 2600); // Euclidean ~478 mg < 650 mg
  assert(td.flags(2600) == 0);

  // 3. Intentional finger tap on PCB (750 mg Z shock) -> immediate TAMPER_ACCEL latched 2500 ms
  td.update_accel(120, -80, 1750, 3000);
  assert(td.flags(3000) == ORBWEAVER_FLAG_TAMPER_ACCEL);
  assert(td.flags(5499) == ORBWEAVER_FLAG_TAMPER_ACCEL);
  assert(td.flags(5500) == 0);

  // 4. Sustained board lift/tilt (Z drops 600 mg for 2 consecutive 100 ms samples) -> TAMPER_ACCEL
  td.update_accel(300, 100, 400, 6000); // sample 1 (Euclidean ~678 or tilt_dz=600)
  // Reset cleanly and test pure tilt (< 650 mg Euclidean, >= 550 mg Z drop) over 2 samples:
  td.reset();
  for (uint32_t t = 0; t < 400; t += 100) {
    td.update_accel(0, 0, 1000, t);
  }
  td.update_accel(100, 0, 430, 500); // tilt_dz=570, Euclidean=579 < 650 -> sample 1 (not yet)
  assert(td.flags(500) == 0);
  td.update_accel(100, 0, 430, 600); // sample 2 -> sustained lift confirmed!
  assert(td.flags(600) == ORBWEAVER_FLAG_TAMPER_ACCEL);
  assert(td.flags(3100) == 0);

  // 5. Button D6 press suppression prevents false accel tamper during physical button click
  td.suppress_accel(4000, 500);
  td.update_accel(0, 0, 1950, 4100); // 950 mg jolt during D6 press -> ignored
  assert(td.flags(4100) == 0);
  td.update_accel(0, 0, 1800, 4600); // 800 mg tap after suppression expires -> triggers
  assert(td.flags(4600) == ORBWEAVER_FLAG_TAMPER_ACCEL);
  assert(td.flags(7200) == 0);

  // 6. Light enclosure closed (dark=20) then opened (light=400) -> tamper_light
  td.calibrate_light(20);
  td.update_light(30, 7300);
  assert(td.flags(7300) == 0);
  td.update_light(400, 7400);
  assert(td.flags(7400) == ORBWEAVER_FLAG_TAMPER_LIGHT);
  assert(td.flags(10000) == 0);
}

static void test_sram_struct_budgets() {
  // Ensure helper state machines stay tiny on 2 KB SRAM ATmega328P
  static_assert(sizeof(OrbWeaverPotFilter) <= 12, "Pot filter must stay <= 12 B");
  static_assert(sizeof(OrbWeaverBuzzerController) <= 12, "Buzzer FSM must stay <= 12 B");
  static_assert(sizeof(OrbWeaverTamperDetector) <= 40, "Tamper detector must stay <= 40 B");
  static_assert(sizeof(OrbWeaverRxParser) <= 56, "RX parser must stay <= 56 B");
}

int main() {
  test_crc8_vectors();
  test_pack_hello_and_encode();
  test_pack_status_layout();
  test_rx_parser_alert_ping_and_errors();
  test_pot_filter_debounce_and_anti_jitter();
  test_buzzer_controller_level_transitions();
  test_sensor_conversions_and_tamper();
  test_sram_struct_budgets();
  printf("PASS: firmware/tests/test_protocol.cpp (all 8 suites green)\n");
  return 0;
}
