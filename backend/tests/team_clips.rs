//! D-36 regression on P3's committed team proxy clips (`audio_lab/committed/`, all < 1 MB,
//! HYPOTHETICAL synthetic / speaker proxies — no third-party audio): each clip is replayed through
//! the live DSP + classifier exactly like `--source mic` (calibrated floor, k·MAD activity gate).

use std::path::{Path, PathBuf};

use orbweaver_backend::classifier::{LiveClassifier, Model};
use orbweaver_backend::dsp::{ClipRule, DspEngine, ACTIVE_MIN_BINS};
use orbweaver_contracts::ClassificationLabel;

fn clip(name: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../audio_lab/committed")
        .join(name)
}

/// Minimal RIFF/WAVE reader for P3's 8 kHz 16-bit mono PCM clips.
fn read_wav(path: &Path) -> Vec<f32> {
    let raw = std::fs::read(path).unwrap();
    assert_eq!(&raw[0..4], b"RIFF");
    assert_eq!(&raw[8..12], b"WAVE");
    let mut i = 12;
    let (mut rate, mut bits, mut channels) = (0u32, 0u16, 0u16);
    while i + 8 <= raw.len() {
        let id = &raw[i..i + 4];
        let len = u32::from_le_bytes(raw[i + 4..i + 8].try_into().unwrap()) as usize;
        let body = &raw[i + 8..(i + 8 + len).min(raw.len())];
        if id == b"fmt " {
            channels = u16::from_le_bytes(body[2..4].try_into().unwrap());
            rate = u32::from_le_bytes(body[4..8].try_into().unwrap());
            bits = u16::from_le_bytes(body[14..16].try_into().unwrap());
        } else if id == b"data" {
            assert_eq!((rate, bits, channels), (8_000, 16, 1), "{}", path.display());
            return (0..body.len() / 2)
                .map(|k| f32::from(i16::from_le_bytes([body[2 * k], body[2 * k + 1]])) / 32_768.0)
                .collect();
        }
        i += 8 + len + (len & 1);
    }
    panic!("no data chunk in {}", path.display());
}

/// Calibrate on the session's ambient clip, then classify the target clip (looped `loops` times,
/// as a speaker would replay it on stage). Returns the per-frame labels.
fn labels(calib: &str, target: &str, loops: usize) -> Vec<ClassificationLabel> {
    let mut dsp = DspEngine::new(ClipRule::Symmetric);
    let ambient = read_wav(&clip(calib));
    dsp.start_calibration(ambient.len() as f32 / 8_000.0 - 0.5);
    dsp.push_samples(&ambient);
    assert!(!dsp.is_calibrating());
    let sig: Vec<f32> = read_wav(&clip(target))
        .iter()
        .copied()
        .cycle()
        .take(24_000 * loops)
        .collect();
    let mut c = LiveClassifier::new("N07", Model::Baseline);
    dsp.push_samples(&sig)
        .iter()
        .map(|o| {
            c.observe(
                &o.full_power,
                Some(&o.noise_floor_db),
                o.active_bins >= ACTIVE_MIN_BINS,
            )
            .label
        })
        .collect()
}

fn share(ls: &[ClassificationLabel], l: ClassificationLabel) -> f64 {
    ls.iter().filter(|&&x| x == l).count() as f64 / ls.len().max(1) as f64
}

#[test]
fn team_proxy_clips_lock_to_their_class_without_flicker() {
    for (session, calib) in [
        ("s01", "s01_clear_ambient_fan.wav"),
        ("s03", "s03_clear_room_hvac.wav"),
    ] {
        for target in std::fs::read_dir(clip(""))
            .unwrap()
            .filter_map(|e| e.ok())
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with(session) && n.ends_with(".wav"))
        {
            let ls = labels(calib, &target, 3);
            let tail = &ls[ls.len() / 3..];
            let transitions = tail.windows(2).filter(|w| w[0] != w[1]).count();
            let expected = if target.contains("_drone_") {
                ClassificationLabel::Drone
            } else if target.contains("_ground_traffic_") {
                ClassificationLabel::GroundTraffic
            } else {
                ClassificationLabel::Clear
            };
            println!(
                "{target:<38} DRONE {:.2} TRAFFIC {:.2} CLEAR {:.2} transitions(tail) {transitions}",
                share(tail, ClassificationLabel::Drone),
                share(tail, ClassificationLabel::GroundTraffic),
                share(tail, ClassificationLabel::Clear),
            );
            // Lab separation on the team's own proxy clips (not field validation): after lock-on
            // the latched label is the clip's class and does not flicker.
            assert!(share(tail, expected) >= 0.95, "{target}: {tail:?}");
            assert_eq!(transitions, 0, "{target}: {tail:?}");
        }
    }
}
