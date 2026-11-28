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
  orbweaver_pack_hello(0, 2, 0, ORBWEAVER_KIT_REV_2, payload);
  assert(payload[0] == 0 && payload[1] == 2 && payload[2] == 0 && payload[3] == 2);

  uint8_t wire[16];
  uint16_t n = orbweaver_encode_frame(ORBWEAVER_FRAME_HELLO, payload, 4, wire, sizeof(wire));
  assert(n == 10);
  assert(wire[0] == 0xA5 && wire[1] == 0x5A);
  assert(wire[2] == 0x03);
  assert(wire[3] == 0x04 && wire[4] == 0x00);
  assert(wire[5] == 0 && wire[6] == 2 && wire[7] == 0 && wire[8] == 2);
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
  uint16_t ping_len = orbweaver_encode_frame(ORBWEAVER_FRAME_PING, NULL, 0, ping_wire, sizeof(ping_wire));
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

  // Tamper detector: accel shock + light enclosure open + hold expiry
  OrbWeaverTamperDetector td;
  td.reset();
  for (uint32_t t = 0; t < 400; t += 100) {
    td.update_accel(0, 0, 1000, t);
  }
  assert(td.flags(400) == 0);

  // Tap board (600 mg spike) -> tamper_accel latched for 2500 ms
  td.update_accel(350, -300, 1000, 500);
  assert(td.flags(500) == ORBWEAVER_FLAG_TAMPER_ACCEL);
  assert(td.flags(2999) == ORBWEAVER_FLAG_TAMPER_ACCEL);
  assert(td.flags(3000) == 0);

  // Light enclosure closed (dark=20) then opened (light=400) -> tamper_light
  td.calibrate_light(20);
  td.update_light(30, 3100);
  assert(td.flags(3100) == 0);
  td.update_light(400, 3200);
  assert(td.flags(3200) == ORBWEAVER_FLAG_TAMPER_LIGHT);
  assert(td.flags(5800) == 0);
}

int main() {
  test_crc8_vectors();
  test_pack_hello_and_encode();
  test_pack_status_layout();
  test_rx_parser_alert_ping_and_errors();
  test_sensor_conversions_and_tamper();
  printf("PASS: firmware/tests/test_protocol.cpp (all 5 suites green)\n");
  return 0;
}
