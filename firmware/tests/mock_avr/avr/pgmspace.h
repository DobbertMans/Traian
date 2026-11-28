// Minimal host mock of avr/pgmspace.h
#ifndef MOCK_AVR_PGMSPACE_H
#define MOCK_AVR_PGMSPACE_H

#include <stdint.h>
#define PROGMEM
inline uint8_t pgm_read_byte(const uint8_t *addr) { return *addr; }

#endif
