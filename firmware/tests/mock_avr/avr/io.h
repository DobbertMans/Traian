// Minimal host mock of avr/io.h
#ifndef MOCK_AVR_IO_H
#define MOCK_AVR_IO_H

#include <stdint.h>

extern volatile uint8_t TCCR1A, TCCR1B, TIFR1, DIDR0, ADMUX, ADCSRA, ADCSRB, ADCH;
extern volatile uint16_t TCNT1, OCR1A, OCR1B, ADC;

static const uint8_t WGM12 = 3;
static const uint8_t CS11 = 1;
static const uint8_t OCF1A = 1;
static const uint8_t OCF1B = 2;
static const uint8_t ADC0D = 0;
static const uint8_t ADC2D = 2;
static const uint8_t REFS0 = 6;
static const uint8_t ADLAR = 5;
static const uint8_t ADTS0 = 0;
static const uint8_t ADTS2 = 2;
static const uint8_t ADPS0 = 0;
static const uint8_t ADPS2 = 2;
static const uint8_t ADIE = 3;
static const uint8_t ADATE = 5;
static const uint8_t ADSC = 6;
static const uint8_t ADEN = 7;

#endif
