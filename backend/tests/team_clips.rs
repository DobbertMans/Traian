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

// ── D-44: the same team clips inside a noisy hackathon hall ─────────────────────────────────

fn lcg(seed: &mut u64) -> f32 {
    *seed = seed
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1_442_695_040_888_963_407);
    (*seed >> 40) as f32 / (1u64 << 24) as f32
}

/// Compact crowd babble: overlapping voices (gliding f0, moving formants) + speech-shaped noise
/// with a slow ±6 dB swing. Synthetic and deterministic — no recorded audio is used.
fn crowd(samples: usize, talkers: usize, seed: u64) -> Vec<f32> {
    let fs = 8_000.0f32;
    let two_pi = 2.0 * std::f32::consts::PI;
    let mut out = vec![0.0f32; samples];
    let mut rng = seed;
    for _ in 0..talkers {
        let level = 0.4 + 0.6 * lcg(&mut rng);
        let mut start = (lcg(&mut rng) * 0.4 * fs) as usize;
        while start < samples {
            let len = ((0.08 + 0.22 * lcg(&mut rng)) * fs) as usize;
            let f_start = 90.0 + 170.0 * lcg(&mut rng);
            let glide = 0.85 + 0.3 * lcg(&mut rng);
            let formants = [
                (300.0 + 600.0 * lcg(&mut rng), 110.0f32),
                (900.0 + 1600.0 * lcg(&mut rng), 180.0),
            ];
            let mut phase = 0.0f32;
            for i in 0..len.min(samples - start) {
                let u = i as f32 / len as f32;
                let f0 = f_start * (1.0 + (glide - 1.0) * u);
                phase = (phase + two_pi * f0 / fs) % two_pi;
                let mut x = 0.0;
                let mut h = 1;
                while (h as f32) * f0 < 3_600.0 {
                    let fh = h as f32 * f0;
                    let g: f32 = formants
                        .iter()
                        .map(|&(c, bw)| (-((fh - c) / bw).powi(2)).exp())
                        .sum::<f32>()
                        + 0.04;
                    x += g / (1.0 + fh / 800.0) * (h as f32 * phase).sin();
                    h += 1;
                }
                out[start + i] += level * (std::f32::consts::PI * u).sin() * x;
            }
            start += len + ((0.03 + 0.17 * lcg(&mut rng)) * fs) as usize;
        }
    }
    let mut lp = 0.0f32;
    for (i, x) in out.iter_mut().enumerate() {
        lp += 0.25 * ((lcg(&mut rng) - 0.5) - lp);
        let swing = 10f32.powf(6.0 * (two_pi * 0.17 * i as f32 / fs).sin() / 20.0);
        *x = (*x * 0.12 + lp * 0.9) * swing;
    }
    out
}

fn rms(v: &[f32]) -> f32 {
    (v.iter().map(|x| x * x).sum::<f32>() / v.len().max(1) as f32).sqrt()
}

/// Calibrate on (ambient clip + crowd), then classify (target clip looped + crowd) where the
/// crowd's RMS is `crowd_db` relative to the target clip's RMS.
fn hall_labels(
    calib: &str,
    target: &str,
    loops: usize,
    crowd_db: f32,
    seed: u64,
) -> Vec<ClassificationLabel> {
    let sig: Vec<f32> = read_wav(&clip(target))
        .iter()
        .copied()
        .cycle()
        .take(24_000 * loops)
        .collect();
    let gain = rms(&sig) * 10f32.powf(crowd_db / 20.0);
    let scale = |c: Vec<f32>| -> Vec<f32> {
        let r = rms(&c).max(1e-9);
        c.into_iter().map(|x| x * gain / r).collect()
    };
    let ambient = read_wav(&clip(calib));
    let crowd_cal = scale(crowd(ambient.len(), 8, seed));
    let calib_sig: Vec<f32> = ambient.iter().zip(&crowd_cal).map(|(a, b)| a + b).collect();
    let crowd_sig = scale(crowd(sig.len(), 8, seed + 1));
    let mixed: Vec<f32> = sig.iter().zip(&crowd_sig).map(|(a, b)| a + b).collect();

    let mut dsp = DspEngine::new(ClipRule::Symmetric);
    dsp.start_calibration(calib_sig.len() as f32 / 8_000.0 - 0.5);
    dsp.push_samples(&calib_sig);
    let mut c = LiveClassifier::new("N07", Model::Baseline);
    dsp.push_samples(&mixed)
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

#[test]
fn team_drone_clips_lock_inside_a_noisy_hall_and_the_crowd_alone_never_alarms() {
    for (calib, drone, traffic) in [
        (
            "s01_clear_ambient_fan.wav",
            "s01_drone_piston_proxy_142hz.wav",
            "s01_ground_traffic_4cyl_pass.wav",
        ),
        (
            "s03_clear_room_hvac.wav",
            "s03_drone_piston_proxy_164hz.wav",
            "s03_ground_traffic_road_rev.wav",
        ),
    ] {
        // Crowd at the same broadband RMS as the drone clip (0 dB).
        let ls = hall_labels(calib, drone, 4, 0.0, 5);
        let tail = &ls[ls.len() / 3..];
        let transitions = tail.windows(2).filter(|w| w[0] != w[1]).count();
        println!(
            "{drone:<38} in hall: DRONE {:.2} transitions(tail) {transitions}",
            share(tail, ClassificationLabel::Drone)
        );
        assert!(
            share(tail, ClassificationLabel::Drone) >= 0.95,
            "{drone}: {tail:?}"
        );
        assert_eq!(transitions, 0, "{drone}: {tail:?}");

        for other in [calib, traffic] {
            let ls = hall_labels(calib, other, 4, 0.0, 9);
            assert!(
                !ls.contains(&ClassificationLabel::Drone),
                "{other} in hall: {ls:?}"
            );
        }
    }
}

/// D-45 offline diagnostic on a real hall recording (never committed): set
/// `ORBWEAVER_HALL_WAV=/tmp/hall_test.wav` (8 kHz mono PCM16), optional `ORBWEAVER_CALIB_S`
/// (default 4) and `ORBWEAVER_K` (default 3.0), then
/// `cargo test -p orbweaver-backend --test team_clips diag_real_hall -- --ignored --nocapture`.
#[test]
#[ignore = "needs a local hall recording in /tmp"]
fn diag_real_hall_recording() {
    let Ok(path) = std::env::var("ORBWEAVER_HALL_WAV") else {
        return;
    };
    let calib_s: f32 = std::env::var("ORBWEAVER_CALIB_S")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(4.0);
    let k: f32 = std::env::var("ORBWEAVER_K")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3.0);
    let audio = read_wav(Path::new(&path));
    let n_cal = (calib_s * 8_000.0) as usize;
    let mut dsp = DspEngine::new(ClipRule::Symmetric);
    dsp.set_k(k);
    dsp.start_calibration(calib_s - 0.5);
    dsp.push_samples(&audio[..n_cal]);
    let mut c = LiveClassifier::new("N07", Model::Baseline);
    let fps = DspEngine::frames_per_second();
    for (i, o) in dsp.push_samples(&audio[n_cal..]).iter().enumerate() {
        let active = o.active_bins >= ACTIVE_MIN_BINS;
        let cl = c.observe(&o.full_power, Some(&o.noise_floor_db), active);
        let d = c.last_debug();
        let f = |x: Option<f64>| x.map_or("   -".to_string(), |v| format!("{v:4.0}"));
        println!(
            "t={:5.2} act={:3} inst={} sc={:.2} h={:2} | pers={} sc={:.2} h={:2} hy={:.2} ton={} sp={:5.1} lsp={:5.1} | cont={:.2} smo={:.2} lvl={:4.1} lock={:?} raw={:?} -> {:?}",
            calib_s + i as f32 / fps,
            o.active_bins,
            f(d.inst_f0),
            d.inst_comb,
            d.inst_harmonics,
            f(d.pers_f0),
            d.pers_comb,
            d.pers_harmonics,
            d.pers_harmonicity,
            u8::from(d.pers_tonal),
            d.persist_spread_hz,
            d.live_spread_hz,
            d.continuity,
            d.smoothness,
            d.level_swing_db.min(99.0),
            d.lock_harmonics,
            d.raw.map(|r| format!("{r:?}")).unwrap_or_default(),
            cl.label
        );
    }
}
