// Minimal host mock of avr/interrupt.h
#ifndef MOCK_AVR_INTERRUPT_H
#define MOCK_AVR_INTERRUPT_H

#define ISR(vec) void vec(void)
inline void cli() {}
inline void sei() {}

#endif
