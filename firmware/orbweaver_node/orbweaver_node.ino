/*
 * OrbWeaver Sensor Node Firmware Skeleton (Seeeduino Lotus / ATmega328P @ 16 MHz)
 * Owned by P3 after Day 0.
 *
 * Wire contract: contracts/serial_protocol.md
 * - 500,000 baud 8N1 (0% clock error at 16 MHz; never 115200/230400)
 * - Frame: 0xA5 0x5A | type u8 | len u16 LE | payload | crc8 (poly 0x07)
 * - Pin map (verify on board silkscreen):
 *     A2 = Sound sensor (8 kHz timer ISR -> 256-sample 8-bit ring buffer)
 *     D6 = Calibration button
 *     A0 = Rotary pot (threshold k)
 *     D4 = LED (ON when ALERT level >= 1)
 *     D5 = Buzzer (pattern when ALERT level >= 2)
 *     A6 = Light sensor (enclosure tamper)
 *     I2C = OLED SSD1315 (redraw <= 2 Hz, NEVER inside ISR), LIS3DHTR accel, DHT20/SPA06
 */

#include <Arduino.h>

static const uint8_t SYNC_0 = 0xA5;
static const uint8_t SYNC_1 = 0x5A;
static const uint8_t FRAME_AUDIO = 0x01;
static const uint8_t FRAME_STATUS = 0x02;
static const uint8_t FRAME_HELLO = 0x03;
static const uint8_t FRAME_ALERT = 0x10;
static const uint8_t FRAME_PING = 0x11;

static const uint8_t PIN_MIC = A2;
static const uint8_t PIN_POT = A0;
static const uint8_t PIN_LIGHT = A6;
static const uint8_t PIN_LED = 4;
static const uint8_t PIN_BUZZER = 5;
static const uint8_t PIN_BUTTON = 6;

static uint8_t orbweaver_crc8(const uint8_t *data, uint16_t len) {
  uint8_t crc = 0x00;
  for (uint16_t i = 0; i < len; i++) {
    crc ^= data[i];
    for (uint8_t b = 0; b < 8; b++) {
      crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x07) : (uint8_t)(crc << 1);
    }
  }
  return crc;
}

static void send_frame(uint8_t type, const uint8_t *payload, uint16_t len) {
  uint8_t hdr[3] = {type, (uint8_t)(len & 0xFF), (uint8_t)((len >> 8) & 0xFF)};
  uint8_t crc = orbweaver_crc8(hdr, 3);
  for (uint16_t i = 0; i < len; i++) {
    crc ^= payload[i];
    for (uint8_t b = 0; b < 8; b++) {
      crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x07) : (uint8_t)(crc << 1);
    }
  }
  Serial.write(SYNC_0);
  Serial.write(SYNC_1);
  Serial.write(hdr, 3);
  if (len > 0) {
    Serial.write(payload, len);
  }
  Serial.write(crc);
}

static void send_hello() {
  const uint8_t payload[4] = {0, 1, 0, 2}; // fw 0.1.0, kit_rev=2 (verify silkscreen)
  send_frame(FRAME_HELLO, payload, sizeof(payload));
}

void setup() {
  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_BUTTON, INPUT);
  Serial.begin(500000);
  send_hello();
  // TODO(P3): configure Timer1/Timer2 @ 8 kHz for ADLAR=1 sampling on A2 into ISR ring buffer
  // TODO(P3): init I2C sensors (LIS3DHTR, DHT20/DHT11, SPA06/BMP280) and U8x8 OLED (<= 2 Hz)
}

void loop() {
  // TODO(P3): drain 256-sample audio frames -> send_frame(FRAME_AUDIO, ...)
  // TODO(P3): send 10 Hz FRAME_STATUS and parse incoming FRAME_ALERT / FRAME_PING
  (void)FRAME_AUDIO;
  (void)FRAME_STATUS;
  (void)FRAME_ALERT;
  (void)FRAME_PING;
  (void)PIN_MIC;
  (void)PIN_POT;
  (void)PIN_LIGHT;
}
