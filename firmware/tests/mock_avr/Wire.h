// Minimal host mock of Wire.h (includes AVR Wire timeout API for resilience testing)
#ifndef MOCK_WIRE_H
#define MOCK_WIRE_H

#include <stddef.h>
#include <stdint.h>

#define WIRE_HAS_TIMEOUT 1

class MockWire {
public:
  bool oled_ack = true;
  bool force_timeout = false;
  uint32_t clock_hz = 100000UL;
  uint32_t timeout_us = 0UL;
  bool reset_on_timeout = false;
  bool timeout_flag = false;
  uint32_t timeout_clear_count = 0UL;
  uint32_t tx_count = 0UL;

  void begin() {}
  void setClock(uint32_t hz) { clock_hz = hz; }
  void setWireTimeout(uint32_t timeout, bool reset_with_timeout) {
    timeout_us = timeout;
    reset_on_timeout = reset_with_timeout;
  }
  bool getWireTimeoutFlag() const { return timeout_flag; }
  void clearWireTimeoutFlag() {
    timeout_flag = false;
    timeout_clear_count++;
  }

  void beginTransmission(uint8_t addr) { last_addr_ = addr; }
  size_t write(uint8_t) { return 1; }
  uint8_t endTransmission(bool = true) {
    tx_count++;
    if (force_timeout) {
      timeout_flag = true;
      return 5; // AVR Wire timeout error code
    }
    if (oled_ack && last_addr_ == 0x3C) {
      return 0; // ACK OLED
    }
    return 2; // NACK for other absent devices unless mocked
  }
  uint8_t requestFrom(uint8_t, uint8_t) {
    if (force_timeout) {
      timeout_flag = true;
    }
    return 0;
  }
  int available() { return 0; }
  int read() { return 0; }

private:
  uint8_t last_addr_ = 0;
};

extern MockWire Wire;

#endif
