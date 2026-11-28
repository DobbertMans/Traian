# Firmware — Seeeduino Lotus (`P3`)

- Wire protocol: [`contracts/serial_protocol.md`](../contracts/serial_protocol.md) (`500,000` baud 8N1, `0xA5 0x5A`, CRC-8 `0x07`).
- Verify board silkscreen pins before flashing (see `AGENTS.md` §4.9).
- **Gate 1 Deliverable:** 20-minute 200 Hz / 440 Hz bench test deciding primary live input (`grove` vs `mic`) + working 8 kHz timer ISR streaming sketch.
