//! Grove (Seeeduino Lotus) serial wire protocol — host side.
//!
//! Implements `contracts/serial_protocol.md` (frozen, Annex B5):
//! `0xA5 0x5A | type | len_lo | len_hi | payload[len] | crc8`, CRC-8 poly `0x07`
//! (init `0x00`, MSB-first, no reflect, no final XOR) over `[type, len_lo, len_hi, payload..]`,
//! 500,000 baud 8N1, little-endian multi-byte fields.
//!
//! The parser is a byte-at-a-time state machine that resynchronises on the preamble after any
//! CRC or length error, so a cable glitch or mid-frame start never wedges the stream.

use std::io::Read;
use std::time::Duration;

pub const PREAMBLE: [u8; 2] = [0xA5, 0x5A];
pub const MAX_PAYLOAD_LEN: usize = 512;

pub const TYPE_AUDIO: u8 = 0x01;
pub const TYPE_STATUS: u8 = 0x02;
pub const TYPE_HELLO: u8 = 0x03;
pub const TYPE_ALERT: u8 = 0x10;
pub const TYPE_PING: u8 = 0x11;

pub const AUDIO_SAMPLES_PER_FRAME: usize = 256;
pub const AUDIO_PAYLOAD_LEN: usize = 2 + AUDIO_SAMPLES_PER_FRAME;
pub const STATUS_PAYLOAD_LEN: usize = 20;
pub const HELLO_PAYLOAD_LEN: usize = 4;
pub const ALERT_MAX_TEXT_LEN: usize = 20;

/// CRC-8, polynomial `0x07`, init `0x00`, MSB-first, no reflection, no final XOR.
pub fn crc8(data: &[u8]) -> u8 {
    let mut crc: u8 = 0x00;
    for &byte in data {
        crc ^= byte;
        for _ in 0..8 {
            crc = if crc & 0x80 != 0 {
                (crc << 1) ^ 0x07
            } else {
                crc << 1
            };
        }
    }
    crc
}

/// A CRC-verified raw frame.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawFrame {
    pub frame_type: u8,
    pub payload: Vec<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AudioFrame {
    pub seq: u16,
    pub samples: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StatusFrame {
    pub button: bool,
    pub pot: u16,
    pub light: u16,
    pub accel_x_mg: i16,
    pub accel_y_mg: i16,
    pub accel_z_mg: i16,
    pub temp_c_x10: i16,
    pub rh_x10: u16,
    pub pressure_pa: u32,
    pub flags: u8,
}

impl StatusFrame {
    pub fn tamper_accel(&self) -> bool {
        self.flags & 0b01 != 0
    }

    pub fn tamper_light(&self) -> bool {
        self.flags & 0b10 != 0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HelloFrame {
    pub fw_major: u8,
    pub fw_minor: u8,
    pub fw_patch: u8,
    pub kit_rev: u8,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BoardFrame {
    Audio(AudioFrame),
    Status(StatusFrame),
    Hello(HelloFrame),
    /// CRC-valid frame with an unknown type or unexpected length (kept for diagnostics).
    Unknown(RawFrame),
}

impl BoardFrame {
    pub fn decode(raw: RawFrame) -> Self {
        let p = &raw.payload;
        match (raw.frame_type, p.len()) {
            (TYPE_AUDIO, AUDIO_PAYLOAD_LEN) => BoardFrame::Audio(AudioFrame {
                seq: u16::from_le_bytes([p[0], p[1]]),
                samples: p[2..].to_vec(),
            }),
            (TYPE_STATUS, STATUS_PAYLOAD_LEN) => BoardFrame::Status(StatusFrame {
                button: p[0] != 0,
                pot: u16::from_le_bytes([p[1], p[2]]),
                light: u16::from_le_bytes([p[3], p[4]]),
                accel_x_mg: i16::from_le_bytes([p[5], p[6]]),
                accel_y_mg: i16::from_le_bytes([p[7], p[8]]),
                accel_z_mg: i16::from_le_bytes([p[9], p[10]]),
                temp_c_x10: i16::from_le_bytes([p[11], p[12]]),
                rh_x10: u16::from_le_bytes([p[13], p[14]]),
                pressure_pa: u32::from_le_bytes([p[15], p[16], p[17], p[18]]),
                flags: p[19],
            }),
            (TYPE_HELLO, HELLO_PAYLOAD_LEN) => BoardFrame::Hello(HelloFrame {
                fw_major: p[0],
                fw_minor: p[1],
                fw_patch: p[2],
                kit_rev: p[3],
            }),
            _ => BoardFrame::Unknown(raw),
        }
    }
}

/// Encode any frame (`type`, `payload`) with preamble, LE length, and CRC-8.
pub fn encode_frame(frame_type: u8, payload: &[u8]) -> Vec<u8> {
    assert!(
        payload.len() <= MAX_PAYLOAD_LEN,
        "payload exceeds {MAX_PAYLOAD_LEN} bytes"
    );
    let len = payload.len() as u16;
    let mut out = Vec::with_capacity(payload.len() + 6);
    out.extend_from_slice(&PREAMBLE);
    out.push(frame_type);
    out.extend_from_slice(&len.to_le_bytes());
    out.extend_from_slice(payload);
    let crc = crc8(&out[2..]);
    out.push(crc);
    out
}

/// Host → board `0x10 ALERT` (`level`: 0 = CLEAR, 1 = T0, 2 = T1, 3 = T2).
/// Text is reduced to printable ASCII (OLED font) and truncated to 20 bytes.
pub fn encode_alert(level: u8, text: &str) -> Vec<u8> {
    let mut payload = Vec::with_capacity(1 + ALERT_MAX_TEXT_LEN);
    payload.push(level.min(3));
    payload.extend(
        text.chars()
            .map(|c| {
                if c.is_ascii_graphic() || c == ' ' {
                    c as u8
                } else {
                    b'?'
                }
            })
            .take(ALERT_MAX_TEXT_LEN),
    );
    encode_frame(TYPE_ALERT, &payload)
}

/// Host → board `0x11 PING` (board replies with `0x03 HELLO`).
pub fn encode_ping() -> Vec<u8> {
    encode_frame(TYPE_PING, &[])
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct ParserStats {
    pub frames_ok: u64,
    pub crc_errors: u64,
    pub length_errors: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ParseState {
    Sync0,
    Sync1,
    Type,
    LenLo,
    LenHi,
    Payload,
    Crc,
}

/// Streaming, resynchronising frame parser.
#[derive(Debug)]
pub struct FrameParser {
    state: ParseState,
    frame_type: u8,
    len: usize,
    len_lo: u8,
    payload: Vec<u8>,
    pub stats: ParserStats,
}

impl Default for FrameParser {
    fn default() -> Self {
        Self::new()
    }
}

impl FrameParser {
    pub fn new() -> Self {
        Self {
            state: ParseState::Sync0,
            frame_type: 0,
            len: 0,
            len_lo: 0,
            payload: Vec::with_capacity(MAX_PAYLOAD_LEN),
            stats: ParserStats::default(),
        }
    }

    /// Feed one byte; returns a CRC-verified frame when one completes.
    pub fn push(&mut self, byte: u8) -> Option<RawFrame> {
        match self.state {
            ParseState::Sync0 => {
                if byte == PREAMBLE[0] {
                    self.state = ParseState::Sync1;
                }
            }
            ParseState::Sync1 => {
                self.state = match byte {
                    b if b == PREAMBLE[1] => ParseState::Type,
                    b if b == PREAMBLE[0] => ParseState::Sync1,
                    _ => ParseState::Sync0,
                };
            }
            ParseState::Type => {
                self.frame_type = byte;
                self.state = ParseState::LenLo;
            }
            ParseState::LenLo => {
                self.len_lo = byte;
                self.state = ParseState::LenHi;
            }
            ParseState::LenHi => {
                self.len = u16::from_le_bytes([self.len_lo, byte]) as usize;
                self.payload.clear();
                if self.len > MAX_PAYLOAD_LEN {
                    self.stats.length_errors += 1;
                    self.state = ParseState::Sync0;
                } else if self.len == 0 {
                    self.state = ParseState::Crc;
                } else {
                    self.state = ParseState::Payload;
                }
            }
            ParseState::Payload => {
                self.payload.push(byte);
                if self.payload.len() == self.len {
                    self.state = ParseState::Crc;
                }
            }
            ParseState::Crc => {
                self.state = ParseState::Sync0;
                let len = self.len as u16;
                let mut crc_input = Vec::with_capacity(self.len + 3);
                crc_input.push(self.frame_type);
                crc_input.extend_from_slice(&len.to_le_bytes());
                crc_input.extend_from_slice(&self.payload);
                if crc8(&crc_input) == byte {
                    self.stats.frames_ok += 1;
                    return Some(RawFrame {
                        frame_type: self.frame_type,
                        payload: std::mem::take(&mut self.payload),
                    });
                }
                self.stats.crc_errors += 1;
            }
        }
        None
    }

    /// Feed a chunk of bytes, collecting every completed frame.
    pub fn push_slice(&mut self, bytes: &[u8]) -> Vec<RawFrame> {
        bytes.iter().filter_map(|&b| self.push(b)).collect()
    }
}

/// Tracks the 16-bit wrapping AUDIO `seq` and counts dropped frames.
#[derive(Debug, Default)]
pub struct SeqTracker {
    last: Option<u16>,
    pub dropped: u64,
}

impl SeqTracker {
    /// Returns the number of frames missed before `seq` (0 when contiguous).
    pub fn observe(&mut self, seq: u16) -> u16 {
        let gap = match self.last {
            Some(prev) => seq.wrapping_sub(prev).wrapping_sub(1),
            None => 0,
        };
        // A huge "gap" is a board reboot (seq reset) rather than real loss.
        let gap = if gap > 1024 { 0 } else { gap };
        self.dropped += u64::from(gap);
        self.last = Some(seq);
        gap
    }
}

/// Open the Grove serial port at the frozen 500,000 baud 8N1 setting.
pub fn open_port(path: &str) -> Result<Box<dyn serialport::SerialPort>, serialport::Error> {
    serialport::new(path, orbweaver_contracts::SERIAL_BAUD)
        .data_bits(serialport::DataBits::Eight)
        .parity(serialport::Parity::None)
        .stop_bits(serialport::StopBits::One)
        .flow_control(serialport::FlowControl::None)
        .timeout(Duration::from_millis(200))
        .open()
}

/// Blocking read loop: parse frames and hand each decoded frame to `on_frame`.
/// Returns when the port errors (e.g. USB unplugged) or `on_frame` returns `false`.
pub fn read_loop<R: Read>(
    reader: &mut R,
    mut on_frame: impl FnMut(BoardFrame) -> bool,
) -> std::io::Result<()> {
    let mut parser = FrameParser::new();
    let mut buf = [0u8; 1024];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::UnexpectedEof,
                    "serial port closed",
                ))
            }
            Ok(n) => {
                for raw in parser.push_slice(&buf[..n]) {
                    if !on_frame(BoardFrame::decode(raw)) {
                        return Ok(());
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::TimedOut => continue,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crc8_matches_reference_check_value() {
        // CRC-8/SMBUS (poly 0x07, init 0, no reflect, no xorout) check value for "123456789".
        assert_eq!(crc8(b"123456789"), 0xF4);
        assert_eq!(crc8(&[]), 0x00);
    }

    fn audio_payload(seq: u16) -> Vec<u8> {
        let mut p = seq.to_le_bytes().to_vec();
        p.extend((0..AUDIO_SAMPLES_PER_FRAME).map(|i| (i % 256) as u8));
        p
    }

    #[test]
    fn roundtrip_audio_frame() {
        let bytes = encode_frame(TYPE_AUDIO, &audio_payload(42));
        assert_eq!(bytes.len(), 2 + 1 + 2 + AUDIO_PAYLOAD_LEN + 1);
        let mut parser = FrameParser::new();
        let frames = parser.push_slice(&bytes);
        assert_eq!(frames.len(), 1);
        match BoardFrame::decode(frames[0].clone()) {
            BoardFrame::Audio(a) => {
                assert_eq!(a.seq, 42);
                assert_eq!(a.samples.len(), AUDIO_SAMPLES_PER_FRAME);
                assert_eq!(a.samples[255], 255);
            }
            other => panic!("expected audio, got {other:?}"),
        }
    }

    #[test]
    fn decodes_status_little_endian_fields() {
        let mut p = vec![1u8];
        p.extend(512u16.to_le_bytes());
        p.extend(700u16.to_le_bytes());
        p.extend((-15i16).to_le_bytes());
        p.extend(8i16.to_le_bytes());
        p.extend(1003i16.to_le_bytes());
        p.extend(185i16.to_le_bytes());
        p.extend(620u16.to_le_bytes());
        p.extend(101_620u32.to_le_bytes());
        p.push(0b10);
        let mut parser = FrameParser::new();
        let frames = parser.push_slice(&encode_frame(TYPE_STATUS, &p));
        let BoardFrame::Status(s) = BoardFrame::decode(frames[0].clone()) else {
            panic!("expected status");
        };
        assert!(s.button);
        assert_eq!(s.pot, 512);
        assert_eq!(s.light, 700);
        assert_eq!(s.accel_x_mg, -15);
        assert_eq!(s.accel_z_mg, 1003);
        assert_eq!(s.temp_c_x10, 185);
        assert_eq!(s.rh_x10, 620);
        assert_eq!(s.pressure_pa, 101_620);
        assert!(!s.tamper_accel());
        assert!(s.tamper_light());
    }

    #[test]
    fn resyncs_after_garbage_and_corrupted_crc() {
        let good1 = encode_frame(TYPE_HELLO, &[1, 2, 3, 2]);
        let mut bad = encode_frame(TYPE_AUDIO, &audio_payload(7));
        let last = bad.len() - 1;
        bad[last] ^= 0xFF; // corrupt CRC
        let good2 = encode_frame(TYPE_AUDIO, &audio_payload(8));

        let mut stream = vec![0x00, 0xA5, 0x13, 0xA5, 0xA5];
        stream.extend(&good1);
        stream.extend(&bad);
        stream.extend([0x5A, 0xFF]);
        stream.extend(&good2);

        let mut parser = FrameParser::new();
        let frames = parser.push_slice(&stream);
        assert_eq!(frames.len(), 2);
        assert_eq!(frames[0].frame_type, TYPE_HELLO);
        assert_eq!(frames[1].frame_type, TYPE_AUDIO);
        assert_eq!(parser.stats.crc_errors, 1);
    }

    #[test]
    fn rejects_oversized_length() {
        let mut parser = FrameParser::new();
        let frames = parser.push_slice(&[0xA5, 0x5A, TYPE_AUDIO, 0x01, 0x02, 0x00]);
        assert!(frames.is_empty());
        assert_eq!(parser.stats.length_errors, 1);
    }

    #[test]
    fn alert_and_ping_encoding() {
        let alert = encode_alert(2, "T1 DRONĂ – foarte lung text aici");
        let mut parser = FrameParser::new();
        let frames = parser.push_slice(&alert);
        assert_eq!(frames[0].frame_type, TYPE_ALERT);
        assert_eq!(frames[0].payload.len(), 1 + ALERT_MAX_TEXT_LEN);
        assert_eq!(frames[0].payload[0], 2);
        assert!(frames[0].payload[1..].iter().all(u8::is_ascii));

        assert_eq!(
            encode_ping(),
            vec![0xA5, 0x5A, TYPE_PING, 0, 0, crc8(&[TYPE_PING, 0, 0])]
        );
        let frames = parser.push_slice(&encode_ping());
        assert_eq!(frames[0].frame_type, TYPE_PING);
        assert!(frames[0].payload.is_empty());
    }

    #[test]
    fn seq_tracker_counts_gaps_and_wraps() {
        let mut t = SeqTracker::default();
        assert_eq!(t.observe(65534), 0);
        assert_eq!(t.observe(65535), 0);
        assert_eq!(t.observe(0), 0);
        assert_eq!(t.observe(3), 2);
        assert_eq!(t.dropped, 2);
        assert_eq!(t.observe(40_000), 0); // reboot, not loss
    }

    #[test]
    fn read_loop_stops_on_eof() {
        let bytes = encode_frame(TYPE_HELLO, &[1, 0, 0, 1]);
        let mut cursor = std::io::Cursor::new(bytes);
        let mut seen = Vec::new();
        let res = read_loop(&mut cursor, |f| {
            seen.push(f);
            true
        });
        assert!(res.is_err());
        assert!(matches!(seen[0], BoardFrame::Hello(h) if h.kit_rev == 1));
    }
}
