//! Hardware-free end-to-end check of the Grove path: a byte stream encoded exactly per
//! `contracts/serial_protocol.md` (HELLO, 10 Hz STATUS, 31.25 Hz AUDIO, a corrupted frame, a seq
//! gap) → `serial::read_loop` → `LivePipeline` → frozen-contract envelopes.

use std::sync::Arc;

use orbweaver_backend::dsp::{self, ClipRule};
use orbweaver_backend::live::{LivePipeline, LiveShared};
use orbweaver_backend::serial::{self, TYPE_AUDIO, TYPE_HELLO, TYPE_STATUS};
use orbweaver_contracts::{AudioSource, EnvReading, SpectrumFrame, WsEnvelope, WsMessageType};
use tokio::sync::broadcast;

fn status_payload(button: u8, pot: u16) -> Vec<u8> {
    let mut p = vec![button];
    p.extend(pot.to_le_bytes());
    p.extend(600u16.to_le_bytes());
    for v in [0i16, 0, 1000, 185] {
        p.extend(v.to_le_bytes());
    }
    p.extend(620u16.to_le_bytes());
    p.extend(101_325u32.to_le_bytes());
    p.push(0);
    p
}

/// Board stream: `quiet_s` of low noise, then `loud_s` of a 120 Hz harmonic series.
fn board_stream(quiet_s: f32, loud_s: f32) -> Vec<u8> {
    let mut out = serial::encode_frame(TYPE_HELLO, &[0, 1, 0, 2]);
    let frames = ((quiet_s + loud_s) * 8000.0 / 256.0) as usize;
    let mut lcg = 12_345u64;
    let mut n = 0usize;
    for seq in 0..frames {
        if seq == 100 {
            continue; // simulated USB loss of one frame → seq gap
        }
        let mut p = (seq as u16).to_le_bytes().to_vec();
        for _ in 0..256 {
            let t = n as f32 / 8000.0;
            lcg = lcg.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            let mut x = ((lcg >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * 0.06;
            if t > quiet_s {
                x += (1..=5)
                    .map(|h| {
                        0.12 / h as f32 * (2.0 * std::f32::consts::PI * 120.0 * h as f32 * t).sin()
                    })
                    .sum::<f32>();
            }
            p.push((127.5 + 127.5 * x).clamp(0.0, 255.0) as u8);
            n += 1;
        }
        let mut f = serial::encode_frame(TYPE_AUDIO, &p);
        if seq == 50 {
            let last = f.len() - 1;
            f[last] ^= 0x5A; // corrupted CRC: must be dropped, stream must resync
        }
        out.extend(f);
        if seq % 3 == 0 {
            out.extend(serial::encode_frame(TYPE_STATUS, &status_payload(0, 700)));
        }
    }
    out
}

#[test]
fn grove_byte_stream_produces_valid_live_envelopes_and_detects_tone() {
    let shared = Arc::new(LiveShared::new(AudioSource::Grove));
    let (tx, mut rx) = broadcast::channel(4096);
    let mut pipeline = LivePipeline::new(
        AudioSource::Grove,
        ClipRule::GroveUpperRail,
        shared.clone(),
        tx,
    );

    let mut stream = std::io::Cursor::new(board_stream(7.0, 3.0));
    let _ = serial::read_loop(&mut stream, |frame| {
        pipeline.on_board_frame(frame);
        true
    });
    assert_eq!(
        pipeline.dropped_audio_frames(),
        2,
        "frame 50 (bad CRC) + frame 100 (missing)"
    );
    assert!(
        !shared.is_calibrating(),
        "5 s start-up calibration must have finished"
    );

    let mut spectra = Vec::new();
    let mut env = None;
    while let Ok(line) = rx.try_recv() {
        assert!(!line.contains("raw_audio"));
        let e: WsEnvelope = serde_json::from_str(&line).unwrap();
        e.validate().unwrap();
        match e.msg_type {
            WsMessageType::SpectrumFrame => {
                let f: SpectrumFrame = serde_json::from_value(e.payload).unwrap();
                f.validate().unwrap();
                spectra.push(f);
            }
            WsMessageType::EnvReading => {
                env = Some(serde_json::from_value::<EnvReading>(e.payload).unwrap())
            }
            _ => {}
        }
    }

    // ~10 s at 7.8 frames/s.
    assert!(spectra.len() > 70, "{}", spectra.len());
    let k_expected = (dsp::pot_to_k(700) * 100.0).round() / 100.0;
    assert!(spectra
        .iter()
        .skip(5)
        .all(|f| (f.k - k_expected).abs() < 1e-6));

    let over = |f: &SpectrumFrame| {
        (dsp::hz_to_bin(dsp::BAND_LO_HZ)..=dsp::hz_to_bin(dsp::BAND_HI_HZ))
            .filter(|&b| f.magnitudes_db[b] > f.threshold_db[b])
            .count()
    };
    // Quiet stretch after calibration (5–7 s) stays below threshold; the tone clearly exceeds it.
    let quiet = &spectra[45..52];
    assert!(
        quiet.iter().all(|f| over(f) < dsp::ACTIVE_MIN_BINS),
        "{:?}",
        quiet.iter().map(over).collect::<Vec<_>>()
    );
    let loud = spectra.last().unwrap();
    assert!(over(loud) >= 5, "{}", over(loud));
    let b120 = dsp::hz_to_bin(120.0);
    assert!(loud.magnitudes_db[b120] > loud.threshold_db[b120]);

    let env = env.expect("env_reading from STATUS");
    assert!((env.temp_c - 18.5).abs() < 1e-9);
    assert!((env.rh_pct - 62.0).abs() < 1e-9);
    assert!(env.est_range_km > 0.0);
}
