// Minimal host mock of Arduino.h for compile & ISR simulation testing of orbweaver_node.ino
#ifndef MOCK_ARDUINO_H
#define MOCK_ARDUINO_H

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <string>
#include <utility>
#include <vector>

static const uint8_t INPUT = 0;
static const uint8_t OUTPUT = 1;
static const uint8_t LOW = 0;
static const uint8_t HIGH = 1;
static const uint8_t A0 = 14;
static const uint8_t A2 = 16;
static const uint8_t A6 = 20;

struct MockHardwareState {
  uint32_t now_ms = 0;
  uint8_t pin_val[32] = {0};
  uint16_t buzzer_freq = 0;
  uint32_t baud = 0;
  uint32_t delay_calls = 0;
  uint32_t delay_total_ms = 0;
  std::vector<std::pair<uint8_t, uint8_t>> pin_transitions;
  std::vector<uint8_t> tx_bytes;
  std::vector<uint8_t> rx_bytes;
  size_t rx_pos = 0;
  std::string oled_rows[8];
  uint32_t oled_row_writes = 0;
};

extern MockHardwareState g_mock_hw;

inline void pinMode(uint8_t, uint8_t) {}
inline void digitalWrite(uint8_t pin, uint8_t val) {
  if (pin < 32) {
    if (g_mock_hw.pin_val[pin] != val) {
      g_mock_hw.pin_transitions.push_back(std::make_pair(pin, val));
    }
    g_mock_hw.pin_val[pin] = val;
  }
}
inline int digitalRead(uint8_t pin) { return (pin < 32) ? g_mock_hw.pin_val[pin] : 0; }
inline uint32_t millis() { return g_mock_hw.now_ms; }
inline void delay(unsigned long ms) {
  g_mock_hw.delay_calls++;
  g_mock_hw.delay_total_ms += (uint32_t)ms;
  g_mock_hw.now_ms += (uint32_t)ms;
}
inline void tone(uint8_t, unsigned int freq) { g_mock_hw.buzzer_freq = (uint16_t)freq; }
inline void noTone(uint8_t) { g_mock_hw.buzzer_freq = 0; }

#if defined(ORBWEAVER_HOST_TEST)
inline void orbweaver_test_on_oled_row(uint8_t row, const char *line) {
  if (row < 8U && line != NULL) {
    g_mock_hw.oled_rows[row] = line;
    g_mock_hw.oled_row_writes++;
  }
}
#endif

class MockSerial {
public:
  void begin(uint32_t baud) { g_mock_hw.baud = baud; }
  int available() { return (int)(g_mock_hw.rx_bytes.size() - g_mock_hw.rx_pos); }
  int read() {
    if (g_mock_hw.rx_pos >= g_mock_hw.rx_bytes.size()) return -1;
    return g_mock_hw.rx_bytes[g_mock_hw.rx_pos++];
  }
  size_t write(uint8_t b) {
    g_mock_hw.tx_bytes.push_back(b);
    return 1;
  }
  size_t write(const uint8_t *buf, size_t len) {
    g_mock_hw.tx_bytes.insert(g_mock_hw.tx_bytes.end(), buf, buf + len);
    return len;
  }
};

extern MockSerial Serial;

#endif
