/*
 * Compile-checks AND simulates firmware/orbweaver_node/orbweaver_node.ino on host Linux!
 * Verifies:
 *  - Exact 500,000 baud init + Timer1 8,000.000 Hz registers (OCR1A=249, prescaler 8)
 *  - Boot 0x03 HELLO frame
 *  - 8 kHz ISR(ADC_vect) ring buffer + interleaved A0/A6 10-bit sampling
 *  - Zero-copy 258-byte 0x01 AUDIO frame streaming with valid CRC-8
 *  - 10 Hz 0x02 STATUS frame streaming
 *  - Incoming 0x11 PING -> 0x03 HELLO reply and 0x10 ALERT -> LED D4 + buzzer D5 control
 */

#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <vector>

#define ORBWEAVER_DISABLE_U8X8 1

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

int main() {
  setup();

  // 1. Verify exact baud & Timer1 8 kHz CTC registers
  assert(g_mock_hw.baud == 500000UL);
  assert(OCR1A == 249 && OCR1B == 249);
  assert(TCCR1B == ((1 << WGM12) | (1 << CS11)));
  assert((ADMUX & (1 << ADLAR)) != 0);

  // Boot must emit a valid 4-byte 0x03 HELLO
  auto boot_frames = decode_all_tx(g_mock_hw.tx_bytes);
  assert(boot_frames.size() == 1);
  assert(boot_frames[0].type == ORBWEAVER_FRAME_HELLO);
  assert(boot_frames[0].payload.size() == 4);
  assert(boot_frames[0].payload[0] == ORBWEAVER_FW_MAJOR);
  assert(boot_frames[0].payload[1] == ORBWEAVER_FW_MINOR);
  g_mock_hw.tx_bytes.clear();

  // 2. Simulate 450 ADC ticks (triggers 1 audio frame of 256 samples + 1 interleaved pot A0 read)
  for (uint16_t i = 0; i < 450; i++) {
    ADCH = (uint8_t)(i & 0xFFU);
    ADC_vect();
    if (g_adc_state == 1) {
      // Simulate auxiliary 10-bit pot conversion completing 26 us later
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

  // 3. Advance 100 ms -> must emit 20-byte 0x02 STATUS with pot=777
  g_mock_hw.now_ms = 100;
  loop();
  auto status_frames = decode_all_tx(g_mock_hw.tx_bytes);
  assert(status_frames.size() == 1);
  assert(status_frames[0].type == ORBWEAVER_FRAME_STATUS);
  assert(status_frames[0].payload.size() == 20);
  assert(ow_get_u16_le(&status_frames[0].payload[1]) == 777);
  g_mock_hw.tx_bytes.clear();

  // 4. Send 0x11 PING and 0x10 ALERT (level=2 T1) from host
  uint8_t ping_w[10];
  uint16_t ping_n = orbweaver_encode_frame(ORBWEAVER_FRAME_PING, NULL, 0, ping_w, sizeof(ping_w));
  g_mock_hw.rx_bytes.insert(g_mock_hw.rx_bytes.end(), ping_w, ping_w + ping_n);

  uint8_t alert_p[10] = {2, 'T', '1', ' ', 'D', 'R', 'O', 'N', 'E', '!'};
  uint8_t alert_w[20];
  uint16_t alert_n =
      orbweaver_encode_frame(ORBWEAVER_FRAME_ALERT, alert_p, 10, alert_w, sizeof(alert_w));
  g_mock_hw.rx_bytes.insert(g_mock_hw.rx_bytes.end(), alert_w, alert_w + alert_n);

  g_mock_hw.now_ms = 1500; // phase 0 of T1 buzzer pulse -> buzzer ON
  loop();

  auto reply_frames = decode_all_tx(g_mock_hw.tx_bytes);
  assert(reply_frames.size() >= 1);
  assert(reply_frames[0].type == ORBWEAVER_FRAME_HELLO);
  assert(g_mock_hw.pin_val[PIN_LED] == HIGH);
  assert(g_mock_hw.buzzer_freq == 2200);

  // Advance to phase 200 ms -> buzzer OFF while LED stays ON
  g_mock_hw.now_ms = 1700;
  loop();
  assert(g_mock_hw.pin_val[PIN_LED] == HIGH);
  assert(g_mock_hw.buzzer_freq == 0);

  printf("PASS: firmware/tests/test_sketch_sim.cpp (full .ino compile & ISR simulation green)\n");
  return 0;
}
