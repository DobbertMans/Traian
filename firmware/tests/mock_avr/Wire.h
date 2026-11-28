// Minimal host mock of Wire.h
#ifndef MOCK_WIRE_H
#define MOCK_WIRE_H

#include <stdint.h>

class MockWire {
public:
  void begin() {}
  void setClock(uint32_t) {}
  void beginTransmission(uint8_t addr) { last_addr_ = addr; }
  size_t write(uint8_t) { return 1; }
  uint8_t endTransmission(bool = true) {
    // Pretend DHT20 (0x38), LIS3DH (0x19), OLED (0x3C) are absent unless mocked
    return 2; // NACK
  }
  uint8_t requestFrom(uint8_t, uint8_t) { return 0; }
  int available() { return 0; }
  int read() { return 0; }

private:
  uint8_t last_addr_ = 0;
};

extern MockWire Wire;

#endif
