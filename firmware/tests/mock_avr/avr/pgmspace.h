// Minimal host mock of avr/pgmspace.h
#ifndef MOCK_AVR_PGMSPACE_H
#define MOCK_AVR_PGMSPACE_H

#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define PROGMEM
#define PSTR(s) (s)
typedef const char *PGM_P;

inline uint8_t pgm_read_byte(const uint8_t *addr) { return *addr; }
#define snprintf_P snprintf
#define strncpy_P strncpy
#define strcpy_P strcpy

#endif
