//! Host-side acoustic DSP (never on the ATmega328P — `contracts/serial_protocol.md` §1).
//!
//! Pipeline per hop (`docs/research/notes/demo_kit_fezabilitate.md` §3):
//! 8 kHz samples → 2,048-pt window, **de-mean** → Hann → `rustfft` → dBFS magnitude
//! (1,024 bins, 3.9 Hz) → **512-bin peak-hold decimation** (7.8 Hz/bin, 0–4 kHz) →
//! EMA smoothing → per-bin **noise floor = median**, **threshold = median + k·MAD** with MAD
//! clamped to [`MIN_MAD_DB`, `MAX_MAD_DB`] (D-44: crowd noise must not inflate the threshold).
//!
//! The noise floor is *rolling*: a ring of recent raw (unsmoothed) frames, updated only with
//! frames that do not exceed the floor gate (`median + 3·MAD`, independent of k) in the analysis
//! band — frozen as soon as ≥ 2 smoothed band bins exceed it (D-40) — so a persistent drone tone
//! is not absorbed into the floor. A calibration run (button D6 / `POST /api/calibrate`) clears the ring
//! and forcibly records 5–10 s of room sound. Only the noise floor and the class boundaries are
//! learned; the analysis band and frame length are design priors.
//!
//! Privacy (Guardrail 5): raw samples live only in this in-memory window and are overwritten every
//! hop; only the 512-bin spectra leave this module.

use std::collections::VecDeque;
use std::sync::Arc;

use orbweaver_contracts::{FFT_SIZE, SAMPLE_RATE_HZ, SPECTRUM_BINS};
use rustfft::num_complex::Complex32;
use rustfft::{Fft, FftPlanner};

pub const N_FFT: usize = FFT_SIZE as usize;
pub const FS: f32 = SAMPLE_RATE_HZ as f32;
/// 50 % overlap → one spectrum every 128 ms (~7.8 frames/s).
pub const HOP: usize = N_FFT / 2;
pub const BIN_HZ: f32 = FS / 2.0 / SPECTRUM_BINS as f32;
/// Analysis band used for exceedance gating (design prior, research §3).
///
/// D-36: widened from 80–1000 Hz to 80–3500 Hz. Piston-engine / propeller combs have strong
/// harmonics up to ~3 kHz, and a clip replayed through a phone/laptop speaker loses most energy
/// below ~180 Hz, so a 1 kHz ceiling both missed such signals and absorbed them into the floor.
pub const BAND_LO_HZ: f32 = 80.0;
pub const BAND_HI_HZ: f32 = 3_500.0;
/// Bins above threshold inside the band before a frame counts as "active".
pub const ACTIVE_MIN_BINS: usize = 3;
/// The rolling floor only learns from a frame when fewer than this fraction of the band's bins
/// exceed the gate threshold (at k = 3 pure noise already exceeds ~0.5 % of raw bins, so a fixed
/// 3-bin gate over the 438-bin band would freeze the floor).
pub const FLOOR_GATE_FRACTION: f32 = 0.03;
/// The floor-update gate is `median + K_FLOOR_GATE·MAD`, **independent of the pot / slider k**
/// (D-40; D-36 used `max(k, 3)`): a very sensitive k = 1.5 never stops the floor from tracking slow
/// room-noise changes, and a desensitised k = 6–8 can no longer let a moderate drone line (which
/// is then below the detection threshold) be learned as "room noise" — turning the pot back down
/// would otherwise leave the drone invisible.
pub const K_FLOOR_GATE: f32 = 3.0;
/// D-40: the rolling floor is frozen while at least this many smoothed band bins (80–3500 Hz)
/// exceed the floor gate — a long drone clip at moderate volume is never absorbed gradually.
pub const FLOOR_FREEZE_MIN_BINS: usize = 2;
/// Rolling noise-floor memory.
pub const ROLLING_SECONDS: f32 = 10.0;
/// EMA time constant for the displayed / compared spectrum.
pub const EMA_TAU_S: f32 = 0.5;
/// MAD floor so digital silence does not collapse the threshold onto the floor.
pub const MIN_MAD_DB: f32 = 0.5;
/// D-44: MAD ceiling. In a hall with dozens of people talking the per-bin MAD of the raw
/// spectrum reaches 4–5 dB (measured on the hall recording at 1.8–3 kHz), so `median + 3·MAD`
/// sat 12–15 dB above the floor and a speaker-played drone at +7..10 dB never made the frame
/// `active`. Capping MAD keeps `k` a real dB scale: k = 3 ⇒ ≤ 9 dB, k ∈ [1.5, 8] ⇒ ≤ 4.5–24 dB.
pub const MAX_MAD_DB: f32 = 3.0;
/// Fraction of rail samples in a window that raises the `clipped` badge.
pub const CLIP_FRACTION: f32 = 0.005;
pub const DB_FLOOR: f32 = -140.0;

pub const K_MIN: f32 = 1.5;
pub const K_MAX: f32 = 8.0;
pub const K_DEFAULT: f32 = 3.0;

/// Potentiometer A0 (`0..1023`) → `k ∈ [1.5, 8.0]` (`contracts/serial_protocol.md` §5).
pub fn pot_to_k(pot: u16) -> f32 {
    let t = f32::from(pot.min(1023)) / 1023.0;
    K_MIN + t * (K_MAX - K_MIN)
}

/// FFT resolution before decimation (3.9 Hz).
pub const FFT_BIN_HZ: f32 = FS / N_FFT as f32;

/// Output bin `b` holds FFT bins `2b` and `2b + 1` (peak-hold).
pub fn hz_to_bin(hz: f32) -> usize {
    ((hz.max(0.0) / FFT_BIN_HZ).round() as usize / 2).min(SPECTRUM_BINS - 1)
}

/// Centre frequency of output bin `b` (midpoint of its two FFT bins).
pub fn bin_to_hz(b: usize) -> f32 {
    (2 * b) as f32 * FFT_BIN_HZ + FFT_BIN_HZ / 2.0
}

/// Grove ADC byte (top 8 bits of the 10-bit A2 sample) → roughly `[-1, 1]` full scale.
/// The DC offset is irrelevant: every window is de-meaned before the FFT.
pub fn grove_sample_to_f32(s: u8) -> f32 {
    (f32::from(s) - 127.5) / 127.5
}

/// What counts as a rail/clipped sample for a given source.
#[derive(Debug, Clone, Copy)]
pub enum ClipRule {
    /// Grove LM358 chain: negative half-cycles are clipped at 0 V by design (research §1), so only
    /// the upper rail (ADC ≥ 254) is a saturation event worth flagging.
    GroveUpperRail,
    /// Laptop mic: symmetric full-scale `|x| ≥ 0.99`.
    Symmetric,
}

impl ClipRule {
    fn is_clipped(self, x: f32) -> bool {
        match self {
            ClipRule::GroveUpperRail => x >= grove_sample_to_f32(254),
            ClipRule::Symmetric => x.abs() >= 0.99,
        }
    }
}

#[derive(Debug, Clone)]
pub struct SpectrumOutput {
    pub magnitudes_db: Vec<f32>,
    pub noise_floor_db: Vec<f32>,
    pub threshold_db: Vec<f32>,
    pub k: f32,
    pub clipped: bool,
    /// Bins above threshold inside the 80–3500 Hz analysis band.
    pub active_bins: usize,
    /// Frequency of the strongest bin above threshold in the band, if any.
    pub peak_hz: Option<f32>,
    pub calibrating: bool,
    /// Unsmoothed full-resolution power spectrum (1,025 bins, 3.9 Hz) for feature extraction.
    /// In-memory only; never serialised (Guardrail 5).
    pub full_power: Vec<f32>,
}

#[derive(Debug, Clone)]
struct FloorStats {
    median: Vec<f32>,
    mad: Vec<f32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CalibrationEvent {
    Started,
    Finished,
}

pub struct DspEngine {
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    /// Last `N_FFT` samples (time order).
    ring: VecDeque<f32>,
    clip_flags: VecDeque<bool>,
    clip_rule: ClipRule,
    since_hop: usize,
    /// Samples received, saturating at `N_FFT` (warm-up: no output until the window is real audio).
    filled: usize,
    scratch: Vec<Complex32>,
    ema_power: Option<Vec<f32>>,
    ema_alpha: f32,
    history: VecDeque<Vec<f32>>,
    history_cap: usize,
    stats: Option<FloorStats>,
    calib_remaining: usize,
    k: f32,
    band: (usize, usize),
    reference_band_floor_db: Option<f32>,
    pending_events: Vec<CalibrationEvent>,
}

impl DspEngine {
    pub fn new(clip_rule: ClipRule) -> Self {
        let mut planner = FftPlanner::<f32>::new();
        let fft = planner.plan_fft_forward(N_FFT);
        // Periodic Hann window.
        let window = (0..N_FFT)
            .map(|n| 0.5 - 0.5 * (2.0 * std::f32::consts::PI * n as f32 / N_FFT as f32).cos())
            .collect();
        let hop_s = HOP as f32 / FS;
        let frames_per_s = 1.0 / hop_s;
        Self {
            fft,
            window,
            ring: VecDeque::from(vec![0.0; N_FFT]),
            clip_flags: VecDeque::from(vec![false; N_FFT]),
            clip_rule,
            since_hop: 0,
            filled: 0,
            scratch: vec![Complex32::new(0.0, 0.0); N_FFT],
            ema_power: None,
            ema_alpha: 1.0 - (-hop_s / EMA_TAU_S).exp(),
            history: VecDeque::new(),
            history_cap: (ROLLING_SECONDS * frames_per_s).ceil() as usize,
            stats: None,
            calib_remaining: 0,
            k: K_DEFAULT,
            band: (hz_to_bin(BAND_LO_HZ), hz_to_bin(BAND_HI_HZ)),
            reference_band_floor_db: None,
            pending_events: Vec::new(),
        }
    }

    pub fn k(&self) -> f32 {
        self.k
    }

    pub fn set_k(&mut self, k: f32) {
        self.k = k.clamp(K_MIN, K_MAX);
    }

    pub fn is_calibrating(&self) -> bool {
        self.calib_remaining > 0
    }

    pub fn frames_per_second() -> f32 {
        FS / HOP as f32
    }

    /// Start a fresh noise-floor calibration of `seconds` (clears the rolling floor).
    pub fn start_calibration(&mut self, seconds: f32) {
        let frames = (seconds.max(0.5) * Self::frames_per_second()).ceil() as usize;
        self.history.clear();
        self.history_cap = self
            .history_cap
            .max(frames)
            .max((ROLLING_SECONDS * Self::frames_per_second()).ceil() as usize);
        self.calib_remaining = frames;
        self.pending_events.push(CalibrationEvent::Started);
    }

    /// Calibration state transitions since the last call (for OLED / `system` messages).
    pub fn take_events(&mut self) -> Vec<CalibrationEvent> {
        std::mem::take(&mut self.pending_events)
    }

    /// Mean noise floor (dB) across the analysis band right now minus the value at the end of the
    /// last calibration. `None` before the first calibration finishes.
    pub fn band_floor_delta_db(&self) -> Option<f32> {
        let reference = self.reference_band_floor_db?;
        let current = self.band_floor_mean_db()?;
        Some(current - reference)
    }

    /// Mean noise floor (dB) across the 80–3500 Hz analysis band.
    pub fn band_floor_mean_db(&self) -> Option<f32> {
        let stats = self.stats.as_ref()?;
        let (lo, hi) = self.band;
        let slice = &stats.median[lo..=hi];
        Some(slice.iter().sum::<f32>() / slice.len() as f32)
    }

    /// Push normalised samples (8 kHz, ~[-1, 1]); returns one output per completed hop once the
    /// first full 2,048-sample window has arrived.
    pub fn push_samples(&mut self, samples: &[f32]) -> Vec<SpectrumOutput> {
        let mut out = Vec::new();
        for &x in samples {
            self.ring.pop_front();
            self.ring.push_back(x);
            self.clip_flags.pop_front();
            self.clip_flags.push_back(self.clip_rule.is_clipped(x));
            self.since_hop += 1;
            self.filled = (self.filled + 1).min(N_FFT);
            if self.since_hop >= HOP {
                self.since_hop = 0;
                if self.filled == N_FFT {
                    out.push(self.process_window());
                }
            }
        }
        out
    }

    /// Raw (unsmoothed) 512-bin power spectrum (full-scale sine ≈ 1.0) of the current window.
    /// Returns `(decimated 512-bin power, full-resolution N/2+1 power)`.
    fn raw_power_spectrum(&mut self) -> (Vec<f32>, Vec<f32>) {
        let mean = self.ring.iter().sum::<f32>() / N_FFT as f32;
        for (i, (&x, &w)) in self.ring.iter().zip(&self.window).enumerate() {
            self.scratch[i] = Complex32::new((x - mean) * w, 0.0);
        }
        self.fft.process(&mut self.scratch);

        // Amplitude normalisation: a full-scale sine reads ≈ 0 dBFS.
        let window_sum: f32 = self.window.iter().sum();
        let scale = 2.0 / window_sum;
        let full: Vec<f32> = self.scratch[..=N_FFT / 2]
            .iter()
            .map(|c| (c.norm() * scale).powi(2))
            .collect();
        let ratio = N_FFT / 2 / SPECTRUM_BINS; // 2 FFT bins per output bin
        let decimated = (0..SPECTRUM_BINS)
            .map(|b| {
                full[b * ratio..(b + 1) * ratio]
                    .iter()
                    .copied()
                    .fold(0.0f32, f32::max)
            })
            .collect();
        (decimated, full)
    }

    fn process_window(&mut self) -> SpectrumOutput {
        let (raw_power, full_power) = self.raw_power_spectrum();
        let raw_db: Vec<f32> = raw_power.iter().map(|&p| power_to_db(p)).collect();

        let ema = match self.ema_power.take() {
            None => raw_power.clone(),
            Some(prev) => prev
                .iter()
                .zip(&raw_power)
                .map(|(&e, &p)| e + self.ema_alpha * (p - e))
                .collect(),
        };
        let smooth_db: Vec<f32> = ema.iter().map(|&p| power_to_db(p)).collect();
        self.ema_power = Some(ema);

        let clip_count = self.clip_flags.iter().filter(|&&c| c).count();
        let clipped = clip_count as f32 / N_FFT as f32 >= CLIP_FRACTION;

        let calibrating = self.calib_remaining > 0;
        if calibrating {
            self.push_history(raw_db.clone());
            self.calib_remaining -= 1;
            self.recompute_stats();
            if self.calib_remaining == 0 {
                self.reference_band_floor_db = self.band_floor_mean_db();
                self.pending_events.push(CalibrationEvent::Finished);
            }
        } else if self.stats.is_none() {
            self.push_history(raw_db.clone());
            self.recompute_stats();
        }

        let stats = self.stats.as_ref().expect("stats populated above");
        let threshold: Vec<f32> = stats
            .median
            .iter()
            .zip(&stats.mad)
            .map(|(&m, &d)| m + self.k * d)
            .collect();

        let (lo, hi) = self.band;
        let mut active_bins = 0usize;
        let mut peak: Option<(usize, f32)> = None;
        for b in lo..=hi {
            let excess = smooth_db[b] - threshold[b];
            if excess > 0.0 {
                active_bins += 1;
                if peak.is_none_or(|(_, e)| excess > e) {
                    peak = Some((b, excess));
                }
            }
        }

        // Rolling update gated on both the *raw* and the smoothed frame so detections never leak
        // into the floor (the raw gate catches onsets before the EMA has risen).
        if !calibrating {
            let gate = |b: usize| stats.median[b] + K_FLOOR_GATE * stats.mad[b];
            let raw_active = (lo..=hi).filter(|&b| raw_db[b] > gate(b)).count();
            let smooth_active = (lo..=hi).filter(|&b| smooth_db[b] > gate(b)).count();
            let raw_limit =
                ACTIVE_MIN_BINS.max((FLOOR_GATE_FRACTION * (hi - lo + 1) as f32).round() as usize);
            if raw_active < raw_limit && smooth_active < FLOOR_FREEZE_MIN_BINS {
                self.push_history(raw_db);
                self.recompute_stats();
            }
        }

        let stats = self.stats.as_ref().expect("stats populated above");
        SpectrumOutput {
            magnitudes_db: round_vec(&smooth_db),
            noise_floor_db: round_vec(&stats.median),
            threshold_db: round_vec(&threshold),
            k: (self.k * 100.0).round() / 100.0,
            clipped,
            active_bins,
            peak_hz: if active_bins >= ACTIVE_MIN_BINS {
                peak.map(|(b, _)| bin_to_hz(b))
            } else {
                None
            },
            calibrating,
            full_power,
        }
    }

    fn push_history(&mut self, frame: Vec<f32>) {
        while self.history.len() >= self.history_cap {
            self.history.pop_front();
        }
        self.history.push_back(frame);
    }

    fn recompute_stats(&mut self) {
        if self.history.is_empty() {
            return;
        }
        let n = self.history.len();
        let mut column = vec![0.0f32; n];
        let mut median = Vec::with_capacity(SPECTRUM_BINS);
        let mut mad = Vec::with_capacity(SPECTRUM_BINS);
        for b in 0..SPECTRUM_BINS {
            for (i, frame) in self.history.iter().enumerate() {
                column[i] = frame[b];
            }
            let m = median_in_place(&mut column);
            for v in column.iter_mut() {
                *v = (*v - m).abs();
            }
            let d = median_in_place(&mut column).clamp(MIN_MAD_DB, MAX_MAD_DB);
            median.push(m);
            mad.push(d);
        }
        self.stats = Some(FloorStats { median, mad });
    }
}

fn power_to_db(p: f32) -> f32 {
    if p <= 0.0 {
        DB_FLOOR
    } else {
        (10.0 * p.log10()).max(DB_FLOOR)
    }
}

fn round_vec(v: &[f32]) -> Vec<f32> {
    v.iter().map(|x| (x * 100.0).round() / 100.0).collect()
}

fn median_in_place(v: &mut [f32]) -> f32 {
    v.sort_unstable_by(f32::total_cmp);
    let n = v.len();
    if n % 2 == 1 {
        v[n / 2]
    } else {
        0.5 * (v[n / 2 - 1] + v[n / 2])
    }
}

/// Streaming resampler for the laptop-mic fallback: windowed-sinc (Blackman) anti-alias low-pass
/// at the device rate + linear interpolation to 8 kHz.
///
/// D-36: the tap count scales with the device rate so the transition band is ~800 Hz wide
/// (≈ 331 taps at 48 kHz, 305 at 44.1 kHz; never fewer than 127). With the cut-off at 3.6 kHz the
/// response is flat (< 1 dB) to ~3.2 kHz and ≥ 60 dB down by 4.4 kHz, so the whole 80–3500 Hz
/// analysis band of the 8 kHz contract is clean and alias-free (the old 101-tap / 3.4 kHz filter
/// rolled off from ~2.3 kHz).
pub struct Resampler {
    taps: Vec<f32>,
    hist: VecDeque<f32>,
    step: f64,
    t: f64,
    prev: f32,
}

impl Resampler {
    pub const CUTOFF_HZ: f32 = 3_600.0;
    pub const TRANSITION_HZ: f32 = 800.0;
    pub const MIN_TAPS: usize = 127;

    /// Odd tap count for a Blackman window whose main lobe spans [`Self::TRANSITION_HZ`].
    pub fn tap_count(input_rate_hz: u32) -> usize {
        let n = (5.5 * input_rate_hz as f32 / Self::TRANSITION_HZ).ceil() as usize;
        n.max(Self::MIN_TAPS) | 1
    }

    pub fn new(input_rate_hz: u32) -> Self {
        let n_taps = Self::tap_count(input_rate_hz);
        let fc = Self::CUTOFF_HZ / input_rate_hz as f32;
        let mid = (n_taps - 1) as f32 / 2.0;
        let mut taps: Vec<f32> = (0..n_taps)
            .map(|i| {
                let x = i as f32 - mid;
                let sinc = if x == 0.0 {
                    2.0 * fc
                } else {
                    (2.0 * std::f32::consts::PI * fc * x).sin() / (std::f32::consts::PI * x)
                };
                let a = 2.0 * std::f32::consts::PI * i as f32 / (n_taps - 1) as f32;
                let blackman = 0.42 - 0.5 * a.cos() + 0.08 * (2.0 * a).cos();
                sinc * blackman
            })
            .collect();
        let gain: f32 = taps.iter().sum();
        for t in taps.iter_mut() {
            *t /= gain;
        }
        Self {
            taps,
            hist: VecDeque::from(vec![0.0; n_taps]),
            step: f64::from(input_rate_hz) / f64::from(SAMPLE_RATE_HZ),
            t: 0.0,
            prev: 0.0,
        }
    }

    pub fn process(&mut self, input: &[f32], out: &mut Vec<f32>) {
        for &x in input {
            self.hist.pop_front();
            self.hist.push_back(x);
            let y: f32 = self.hist.iter().zip(&self.taps).map(|(a, b)| a * b).sum();
            while self.t <= 1.0 {
                out.push(self.prev + (y - self.prev) * self.t as f32);
                self.t += self.step;
            }
            self.t -= 1.0;
            self.prev = y;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(freq: f32, amp: f32, n: usize, offset: usize) -> Vec<f32> {
        (0..n)
            .map(|i| amp * (2.0 * std::f32::consts::PI * freq * (i + offset) as f32 / FS).sin())
            .collect()
    }

    /// Deterministic LCG noise in [-amp, amp].
    fn noise(n: usize, amp: f32, seed: &mut u64) -> Vec<f32> {
        (0..n)
            .map(|_| {
                *seed = seed
                    .wrapping_mul(6_364_136_223_846_793_005)
                    .wrapping_add(1_442_695_040_888_963_407);
                ((*seed >> 33) as f32 / (1u64 << 31) as f32 * 2.0 - 1.0) * amp
            })
            .collect()
    }

    #[test]
    fn pot_maps_to_k_range() {
        assert!((pot_to_k(0) - 1.5).abs() < 1e-6);
        assert!((pot_to_k(1023) - 8.0).abs() < 1e-6);
        assert!((pot_to_k(2000) - 8.0).abs() < 1e-6);
        assert!(pot_to_k(512) > 4.7 && pot_to_k(512) < 4.8);
    }

    #[test]
    fn emits_512_bin_frames_every_hop() {
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        // Warm-up: the first hop (window half zeros) is not emitted.
        let outs = dsp.push_samples(&vec![0.0; HOP * 4 + 10]);
        assert_eq!(outs.len(), 3);
        for o in &outs {
            assert_eq!(o.magnitudes_db.len(), SPECTRUM_BINS);
            assert_eq!(o.noise_floor_db.len(), SPECTRUM_BINS);
            assert_eq!(o.threshold_db.len(), SPECTRUM_BINS);
            assert!(o.magnitudes_db.iter().all(|v| v.is_finite()));
        }
    }

    #[test]
    fn tone_peaks_at_its_bin_and_dc_offset_is_removed() {
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        // 200 Hz tone riding on a large DC offset (Grove ADC baseline). 3 s so the start-up
        // zero→offset step has decayed out of the 0.5 s EMA.
        let sig: Vec<f32> = tone(200.0, 0.5, (3.0 * FS) as usize, 0)
            .into_iter()
            .map(|x| x + 0.4)
            .collect();
        let out = dsp.push_samples(&sig).pop().unwrap();
        let (peak_bin, peak_db) = out
            .magnitudes_db
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(i, v)| (i, *v))
            .unwrap();
        assert_eq!(peak_bin, hz_to_bin(200.0));
        // 0.5 amplitude ≈ -6 dBFS.
        assert!((peak_db + 6.0).abs() < 1.5, "peak {peak_db} dB");
        assert!(out.magnitudes_db[0] < peak_db - 40.0, "DC not removed");
    }

    #[test]
    fn calibrated_floor_detects_tone_above_threshold_and_not_noise() {
        let mut seed = 7u64;
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        dsp.set_k(4.0);
        dsp.start_calibration(5.0);
        let calib = noise((5.5 * FS) as usize, 0.01, &mut seed);
        let outs = dsp.push_samples(&calib);
        assert!(outs.iter().any(|o| o.calibrating));
        assert!(!dsp.is_calibrating());
        assert_eq!(
            dsp.take_events(),
            vec![CalibrationEvent::Started, CalibrationEvent::Finished]
        );

        // More of the same noise: nothing active.
        let quiet = dsp.push_samples(&noise((2.0 * FS) as usize, 0.01, &mut seed));
        assert!(quiet.iter().all(|o| o.active_bins < ACTIVE_MIN_BINS));
        assert!(quiet.iter().all(|o| o.peak_hz.is_none()));

        // Harmonic "engine-like" signal: f0 = 120 Hz + harmonics, well above the noise floor.
        let n = (3.0 * FS) as usize;
        let mut sig = noise(n, 0.01, &mut seed);
        for h in 1..=5 {
            for (s, t) in sig.iter_mut().zip(tone(120.0 * h as f32, 0.05, n, 0)) {
                *s += t;
            }
        }
        let loud = dsp.push_samples(&sig);
        let last = loud.last().unwrap();
        assert!(last.active_bins >= ACTIVE_MIN_BINS, "{}", last.active_bins);
        let peak = last.peak_hz.unwrap();
        assert!(
            (1..=5).any(|h| (peak - 120.0 * h as f32).abs() < 2.0 * BIN_HZ),
            "peak {peak}"
        );
        // Gated rolling floor: the tone must not have been absorbed.
        let b = hz_to_bin(240.0);
        assert!(last.noise_floor_db[b] < last.magnitudes_db[b] - 10.0);
        assert!((dsp.band_floor_delta_db().unwrap()).abs() < 1.0);
    }

    #[test]
    fn higher_k_raises_threshold() {
        let mut seed = 1u64;
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        dsp.start_calibration(2.0);
        dsp.push_samples(&noise((2.5 * FS) as usize, 0.01, &mut seed));
        dsp.set_k(1.5);
        let lo = dsp
            .push_samples(&noise(HOP, 0.01, &mut seed))
            .pop()
            .unwrap();
        dsp.set_k(8.0);
        let hi = dsp
            .push_samples(&noise(HOP, 0.01, &mut seed))
            .pop()
            .unwrap();
        let b = hz_to_bin(300.0);
        assert!(hi.threshold_db[b] > lo.threshold_db[b]);
        assert_eq!(hi.k, 8.0);
    }

    #[test]
    fn clip_detection_per_source() {
        let mut dsp = DspEngine::new(ClipRule::GroveUpperRail);
        let rail: Vec<f32> = (0..N_FFT)
            .map(|i| grove_sample_to_f32(if i % 50 == 0 { 255 } else { 0 }))
            .collect();
        assert!(dsp.push_samples(&rail).last().unwrap().clipped);

        let mut dsp = DspEngine::new(ClipRule::GroveUpperRail);
        let floor_only = vec![grove_sample_to_f32(0); N_FFT];
        assert!(!dsp.push_samples(&floor_only).last().unwrap().clipped);

        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        assert!(dsp.push_samples(&vec![-1.0; N_FFT]).last().unwrap().clipped);
    }

    #[test]
    fn wideband_gate_detects_2_5_khz_comb_and_keeps_it_out_of_the_floor() {
        // D-36: a speaker-replayed signal with its energy at 2–3 kHz must count as active.
        let mut seed = 21u64;
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        dsp.start_calibration(4.0);
        dsp.push_samples(&noise((4.5 * FS) as usize, 0.01, &mut seed));
        let n = (3.0 * FS) as usize;
        let mut sig = noise(n, 0.01, &mut seed);
        for f in [2_500.0, 3_000.0] {
            for (s, t) in sig.iter_mut().zip(tone(f, 0.05, n, 0)) {
                *s += t;
            }
        }
        let outs = dsp.push_samples(&sig);
        let last = outs.last().unwrap();
        assert!(last.active_bins >= ACTIVE_MIN_BINS, "{}", last.active_bins);
        let peak = last.peak_hz.unwrap();
        assert!(
            (peak - 2_500.0).abs() < 2.0 * BIN_HZ || (peak - 3_000.0).abs() < 2.0 * BIN_HZ,
            "peak {peak}"
        );
        let b = hz_to_bin(2_500.0);
        assert!(last.noise_floor_db[b] < last.magnitudes_db[b] - 10.0);
        assert!(dsp.band_floor_delta_db().unwrap().abs() < 1.0);
    }

    #[test]
    fn hall_noise_cannot_inflate_mad_and_a_moderate_line_still_goes_active() {
        // D-44: crowd noise whose level swings ±8 dB during calibration inflates the per-bin MAD
        // to 4–5 dB; the ceiling keeps k = 3 at ≤ 9 dB over the floor so a line ~+12 dB above
        // the hall still makes the frame active.
        let mut seed = 31u64;
        let n = (6.0 * FS) as usize;
        let swing = |i: usize| {
            10f32.powf(8.0 * (2.0 * std::f32::consts::PI * 0.6 * i as f32 / FS).sin() / 20.0)
        };
        let calib: Vec<f32> = noise(n, 0.02, &mut seed)
            .iter()
            .enumerate()
            .map(|(i, x)| x * swing(i))
            .collect();
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        dsp.set_k(3.0);
        dsp.start_calibration(5.5);
        let out = dsp.push_samples(&calib).pop().unwrap();
        let (lo, hi) = (hz_to_bin(BAND_LO_HZ), hz_to_bin(BAND_HI_HZ));
        let spread: Vec<f32> = (lo..=hi)
            .map(|b| out.threshold_db[b] - out.noise_floor_db[b])
            .collect();
        assert!(
            spread.iter().all(|&d| d <= 3.0 * MAX_MAD_DB + 0.02),
            "{spread:?}"
        );
        assert!(
            spread.iter().any(|&d| d >= 3.0 * MAX_MAD_DB - 0.02),
            "swinging noise should hit the cap"
        );

        let n = (3.0 * FS) as usize;
        let mut sig: Vec<f32> = noise(n, 0.02, &mut seed);
        for (s, t) in sig.iter_mut().zip(tone(2_400.0, 0.02, n, 0)) {
            *s += t;
        }
        let last = dsp.push_samples(&sig).pop().unwrap();
        assert!(last.active_bins >= ACTIVE_MIN_BINS, "{}", last.active_bins);
    }

    #[test]
    fn resampler_48k_preserves_tone_and_rejects_alias() {
        let fs_in = 48_000.0;
        let mk = |f: f32| -> Vec<f32> {
            (0..48_000)
                .map(|i| (2.0 * std::f32::consts::PI * f * i as f32 / fs_in).sin())
                .collect()
        };
        let rms = |v: &[f32]| (v.iter().map(|x| x * x).sum::<f32>() / v.len() as f32).sqrt();

        let mut out = Vec::new();
        Resampler::new(48_000).process(&mk(440.0), &mut out);
        assert!((out.len() as i64 - 8_000).abs() <= 2, "len {}", out.len());
        assert!((rms(&out[200..]) - std::f32::consts::FRAC_1_SQRT_2).abs() < 0.05);

        // 6 kHz would alias to 2 kHz without the low-pass.
        let mut out = Vec::new();
        Resampler::new(48_000).process(&mk(6_000.0), &mut out);
        assert!(rms(&out[200..]) < 0.01);

        // D-36: flat through the analysis band (3 kHz within 1 dB) and 4.4 kHz (→ 3.6 kHz alias)
        // rejected.
        assert_eq!(Resampler::tap_count(48_000), 331);
        let mut out = Vec::new();
        Resampler::new(48_000).process(&mk(3_000.0), &mut out);
        let db = 20.0 * (rms(&out[400..]) / std::f32::consts::FRAC_1_SQRT_2).log10();
        assert!(db.abs() < 1.0, "3 kHz passband {db} dB");
        let mut out = Vec::new();
        Resampler::new(48_000).process(&mk(4_400.0), &mut out);
        assert!(rms(&out[400..]) < 0.01, "{}", rms(&out[400..]));

        let mut out = Vec::new();
        Resampler::new(44_100).process(&vec![0.0; 44_100], &mut out);
        assert!((out.len() as i64 - 8_000).abs() <= 2);
    }
}
