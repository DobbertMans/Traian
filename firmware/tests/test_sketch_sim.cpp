/*
 * Compile-checks AND simulates firmware/orbweaver_node/orbweaver_node.ino on host Linux!
 * Verifies:
 *  - Exact 500,000 baud init, 400 kHz I2C + Wire.setWireTimeout(3000, true)
 *  - Clean boot self-test: 2x LED D4 blinks + immediate OLED "ORBWEAVER READY" / "500k BAUD"
 *  - Boot 0x03 HELLO frame (fw 0.2.1)
 *  - Zero delay() calls anywhere inside loop()
 *  - 8 kHz ISR(ADC_vect) ring buffer + interleaved A0/A6 10-bit sampling
 *  - Zero-copy 258-byte 0x01 AUDIO frame streaming with valid CRC-8
 *  - 10 Hz 0x02 STATUS with anti-jitter pot A0 filtering + debounced D6 button
 *  - Incoming 0x11 PING -> 0x03 HELLO and 0x10 ALERT 0->1->2->3->0 (OLED + LED + one-shot buzzer)
 *  - I2C bus timeout resilience (loose Grove module never blocks loop() or serial streaming)
 */

#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <vector>

#define ORBWEAVER_DISABLE_U8X8 1
#define ORBWEAVER_HOST_TEST 1

#include "Arduino.h"
#include "Wire.h"
#include "avr/io.h"

MockHardwareState g_mock_hw;
MockSerial Serial;
MockWire Wire;

volatile uint8_t TCCR1A = 0, TCCR1B = 0, TIFR1 = 0, DIDR0 = 0, ADMUX = 0, ADCSRA = 0, ADCSRB = 0,
                 ADCH = 0;
volatile uint16_t TCNT1 = 0, OCR1A = 0, OCR1B = 0, ADC = 0;

// Include the actual Arduino sketch directly!
#include "../../orbweaver_node/orbweaver_node.ino"

struct ParsedWireFrame {
  uint8_t type;
  std::vector<uint8_t> payload;
};

static std::vector<ParsedWireFrame> decode_all_tx(const std::vector<uint8_t> &bytes) {
  std::vector<ParsedWireFrame> out;
  size_t i = 0;
  while (i + 6 <= bytes.size()) {
    if (bytes[i] != 0xA5 || bytes[i + 1] != 0x5A) {
      i++;
      continue;
    }
    const uint8_t type = bytes[i + 2];
    const uint16_t len = (uint16_t)bytes[i + 3] | ((uint16_t)bytes[i + 4] << 8);
    assert(i + 6 + len <= bytes.size());
    const uint8_t expected_crc = orbweaver_crc8(&bytes[i + 2], (uint16_t)(3 + len));
    assert(bytes[i + 5 + len] == expected_crc);
    ParsedWireFrame f;
    f.type = type;
    f.payload.assign(bytes.begin() + i + 5, bytes.begin() + i + 5 + len);
    out.push_back(f);
    i += 6 + len;
  }
  return out;
}

static void push_rx_alert(uint8_t level, const char *text) {
  uint8_t payload[1 + ORBWEAVER_MAX_ALERT_TEXT_LEN];
  payload[0] = level;
  const size_t tlen = strlen(text);
  const uint16_t copy_len =
      (tlen > ORBWEAVER_MAX_ALERT_TEXT_LEN) ? ORBWEAVER_MAX_ALERT_TEXT_LEN : (uint16_t)tlen;
  memcpy(&payload[1], text, copy_len);
  uint8_t wire[32];
  const uint16_t n =
      orbweaver_encode_frame(ORBWEAVER_FRAME_ALERT, payload, (uint16_t)(1U + copy_len), wire,
                             sizeof(wire));
  assert(n > 0);
  g_mock_hw.rx_bytes.insert(g_mock_hw.rx_bytes.end(), wire, wire + n);
}

static void sim_adc_pot_sample(uint16_t pot_raw) {
  // Advance 400 audio ticks so ISR interleaves one auxiliary read; ensure it targets A0 (pot)
  g_aux_next_light = 0;
  g_aux_div_cnt = AUX_DIVISOR - 1U;
  ADCH = 128;
  ADC_vect();
  assert(g_adc_state == 1);
  ADC = pot_raw;
  ADC_vect();
  assert(g_adc_state == 0);
}

int main() {
  setup();

  // 1. Verify exact baud, 400 kHz I2C, Wire.setWireTimeout(3000, true), Timer1 8 kHz registers
  assert(g_mock_hw.baud == 500000UL);
  assert(Wire.clock_hz == 400000UL);
  assert(Wire.timeout_us == 3000UL);
  assert(Wire.reset_on_timeout == true);
  assert(OCR1A == 249 && OCR1B == 249);
  assert(TCCR1B == ((1 << WGM12) | (1 << CS11)));
  assert((ADMUX & (1 << ADLAR)) != 0);

  // 2. Verify boot self-test: 2x LED D4 blinks + OLED "ORBWEAVER READY" / "500k BAUD . WAITING"
  int led_highs = 0;
  int led_lows = 0;
  for (size_t i = 0; i < g_mock_hw.pin_transitions.size(); i++) {
    if (g_mock_hw.pin_transitions[i].first == PIN_LED) {
      if (g_mock_hw.pin_transitions[i].second == HIGH) led_highs++;
      if (g_mock_hw.pin_transitions[i].second == LOW) led_lows++;
    }
  }
  assert(led_highs == 2 && led_lows == 2);
  assert(g_mock_hw.pin_val[PIN_LED] == LOW);
  assert(g_mock_hw.oled_rows[0] == "ORBWEAVER READY");
  assert(g_mock_hw.oled_rows[2].find("500k BAUD") != std::string::npos);
  assert(g_mock_hw.oled_rows[2].find("WAITING") != std::string::npos);

  // Record setup() delay count; loop() MUST execute ZERO delay() calls!
  const uint32_t setup_delay_calls = g_mock_hw.delay_calls;

  // Boot must emit a valid 4-byte 0x03 HELLO
  auto boot_frames = decode_all_tx(g_mock_hw.tx_bytes);
  assert(boot_frames.size() == 1);
  assert(boot_frames[0].type == ORBWEAVER_FRAME_HELLO);
  assert(boot_frames[0].payload.size() == 4);
  assert(boot_frames[0].payload[0] == ORBWEAVER_FW_MAJOR);
  assert(boot_frames[0].payload[1] == ORBWEAVER_FW_MINOR);
  assert(boot_frames[0].payload[2] == ORBWEAVER_FW_PATCH);
  g_mock_hw.tx_bytes.clear();

  // 3. Simulate 450 ADC ticks (triggers 1 audio frame of 256 samples + 1 interleaved pot A0 read)
  for (uint16_t i = 0; i < 450; i++) {
    ADCH = (uint8_t)(i & 0xFFU);
    ADC_vect();
    if (g_adc_state == 1) {
      ADC = 777;
      ADC_vect();
      assert(g_adc_state == 0);
      assert((ADMUX & (1 << ADLAR)) != 0);
    }
  }
  loop();

  auto audio_frames = decode_all_tx(g_mock_hw.tx_bytes);
  assert(audio_frames.size() == 1);
  assert(audio_frames[0].type == ORBWEAVER_FRAME_AUDIO);
  assert(audio_frames[0].payload.size() == 258);
  assert(ow_get_u16_le(&audio_frames[0].payload[0]) == 0); // seq 0
  for (uint16_t s = 0; s < 256; s++) {
    assert(audio_frames[0].payload[2 + s] == (uint8_t)s);
  }
  g_mock_hw.tx_bytes.clear();

  // 4. Advance 100 ms -> must emit 20-byte 0x02 STATUS with initial pot=777
  g_mock_hw.now_ms += 100;
  loop();
  auto status_frames = decode_all_tx(g_mock_hw.tx_bytes);
  assert(status_frames.size() == 1);
  assert(status_frames[0].type == ORBWEAVER_FRAME_STATUS);
  assert(status_frames[0].payload.size() == 20);
  assert(ow_get_u16_le(&status_frames[0].payload[1]) == 777);
  g_mock_hw.tx_bytes.clear();

  // 5. Pot anti-jitter test in full sketch: +/-5 LSB noise over 6 STATUS ticks stays exact 777
  const uint16_t noisy_pots[6] = {782, 772, 781, 773, 780, 774};
  for (int i = 0; i < 6; i++) {
    sim_adc_pot_sample(noisy_pots[i]);
    g_mock_hw.now_ms += 100;
    loop();
    auto sf = decode_all_tx(g_mock_hw.tx_bytes);
    bool saw_status = false;
    for (size_t k = 0; k < sf.size(); k++) {
      if (sf[k].type == ORBWEAVER_FRAME_STATUS) {
        assert(ow_get_u16_le(&sf[k].payload[1]) == 777);
        saw_status = true;
      }
    }
    assert(saw_status);
    g_mock_hw.tx_bytes.clear();
  }

  // Deliberate knob turn to 300 converges cleanly
  uint16_t last_pot = 777;
  for (int i = 0; i < 20; i++) {
    sim_adc_pot_sample(300);
    g_mock_hw.now_ms += 100;
    loop();
    auto sf = decode_all_tx(g_mock_hw.tx_bytes);
    for (size_t k = 0; k < sf.size(); k++) {
      if (sf[k].type == ORBWEAVER_FRAME_STATUS) {
        last_pot = ow_get_u16_le(&sf[k].payload[1]);
      }
    }
    g_mock_hw.tx_bytes.clear();
  }
  assert(last_pot >= 300 && last_pot <= 305);

  // 6. Send 0x11 PING -> 0x03 HELLO reply
  uint8_t ping_w[10];
  uint16_t ping_n = orbweaver_encode_frame(ORBWEAVER_FRAME_PING, NULL, 0, ping_w, sizeof(ping_w));
  g_mock_hw.rx_bytes.insert(g_mock_hw.rx_bytes.end(), ping_w, ping_w + ping_n);
  loop();
  auto ping_reply = decode_all_tx(g_mock_hw.tx_bytes);
  assert(ping_reply.size() >= 1 && ping_reply[0].type == ORBWEAVER_FRAME_HELLO);
  g_mock_hw.tx_bytes.clear();

  // 7. Full ALERT level transition test: 0 -> 1 -> 2 -> 3 -> 0 (LED + non-intrusive buzzer + OLED)
  // 7a. Level 0 (CLEAR)
  push_rx_alert(0, "ASCULTARE");
  g_mock_hw.now_ms += 600;
  loop();
  assert(g_mock_hw.pin_val[PIN_LED] == LOW);
  assert(g_mock_hw.buzzer_freq == 0);
  assert(g_mock_hw.oled_rows[2].find("CLEAR") != std::string::npos);
  assert(g_mock_hw.oled_rows[4] == "ASCULTARE");

  // 7b. Level 1 (T0): LED ON, buzzer SILENT, OLED T0
  push_rx_alert(1, "T0 DETECTIE");
  g_mock_hw.now_ms += 600;
  loop();
  assert(g_mock_hw.pin_val[PIN_LED] == HIGH);
  assert(g_mock_hw.buzzer_freq == 0);
  assert(g_mock_hw.oled_rows[2].find("T0") != std::string::npos);
  assert(g_mock_hw.oled_rows[4] == "T0 DETECTIE");

  // 7c. Level 2 (T1): LED ON, single 120 ms chirp @ 2200 Hz, then SILENT forever
  push_rx_alert(2, "T1 CORELARE");
  g_mock_hw.now_ms += 600;
  loop();
  assert(g_mock_hw.pin_val[PIN_LED] == HIGH);
  assert(g_mock_hw.buzzer_freq == 2200);
  assert(g_mock_hw.oled_rows[2].find("T1") != std::string::npos);
  assert(g_mock_hw.oled_rows[4] == "T1 CORELARE");

  g_mock_hw.now_ms += 100; // +100 ms: still chirping
  loop();
  assert(g_mock_hw.buzzer_freq == 2200);

  g_mock_hw.now_ms += 30; // +130 ms: chirp finished -> OFF
  loop();
  assert(g_mock_hw.pin_val[PIN_LED] == HIGH);
  assert(g_mock_hw.buzzer_freq == 0);

  // Advance 2 seconds: buzzer MUST stay silent (no continuous/periodic beeping over mic!)
  g_mock_hw.now_ms += 2000;
  loop();
  assert(g_mock_hw.buzzer_freq == 0);

  // 7d. Level 3 (T2): LED ON, short double-chirp @ 2600 Hz (90 ON / 60 OFF / 90 ON), then SILENT
  push_rx_alert(3, "T2 TRASEU");
  g_mock_hw.now_ms += 600;
  loop();
  assert(g_mock_hw.pin_val[PIN_LED] == HIGH);
  assert(g_mock_hw.buzzer_freq == 2600);
  assert(g_mock_hw.oled_rows[2].find("T2") != std::string::npos);
  assert(g_mock_hw.oled_rows[4] == "T2 TRASEU");

  g_mock_hw.now_ms += 100; // in 60 ms gap
  loop();
  assert(g_mock_hw.buzzer_freq == 0);

  g_mock_hw.now_ms += 70; // in 2nd 90 ms pulse (t=+170 ms)
  loop();
  assert(g_mock_hw.buzzer_freq == 2600);

  g_mock_hw.now_ms += 100; // t=+270 ms: done -> SILENT forever
  loop();
  assert(g_mock_hw.buzzer_freq == 0);

  g_mock_hw.now_ms += 1500;
  loop();
  assert(g_mock_hw.buzzer_freq == 0);

  // 7e. Level 0 (CLEAR): LED OFF, buzzer OFF, OLED CLEAR
  push_rx_alert(0, "CLEAR OK");
  g_mock_hw.now_ms += 600;
  loop();
  assert(g_mock_hw.pin_val[PIN_LED] == LOW);
  assert(g_mock_hw.buzzer_freq == 0);
  assert(g_mock_hw.oled_rows[2].find("CLEAR") != std::string::npos);
  assert(g_mock_hw.oled_rows[4] == "CLEAR OK");

  // 8. I2C timeout fault injection: loose OLED cable must NOT hang loop() or stop STATUS streaming
  g_mock_hw.tx_bytes.clear();
  Wire.force_timeout = true;
  const uint32_t clears_before = Wire.timeout_clear_count;
  g_mock_hw.now_ms += 1100;
  loop();
  assert(Wire.timeout_clear_count > clears_before);
  assert(g_i2c_timeouts > 0);
  auto fault_frames = decode_all_tx(g_mock_hw.tx_bytes);
  bool status_still_sent = false;
  for (size_t k = 0; k < fault_frames.size(); k++) {
    if (fault_frames[k].type == ORBWEAVER_FRAME_STATUS) {
      status_still_sent = true;
    }
  }
  assert(status_still_sent);
  Wire.force_timeout = false;

  // 9. Verify ZERO delay() calls ever happened inside loop()
  assert(g_mock_hw.delay_calls == setup_delay_calls);

  printf("PASS: firmware/tests/test_sketch_sim.cpp (full .ino hardening & ISR simulation green)\n");
  return 0;
}
