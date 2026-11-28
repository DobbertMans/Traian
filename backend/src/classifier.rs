//! Explainable lab classifier: `CLEAR | GROUND_TRAFFIC | DRONE` (`lab_only: true`, `MODELED`).
//!
//! **Features** are a 1:1 Rust port of P3's `audio_lab/feature_extractor.py`
//! (`extract_frame_features`), so live features match the clip features the model is trained on:
//! `f0_hz` (order-4 Harmonic Product Spectrum, 80–500 Hz), `harmonic_count` and `harmonicity`
//! (above-floor peaks on integer multiples of f0), `spectral_flatness` (Wiener entropy 80–1200 Hz),
//! `band_ratio` (power 80–1000 Hz / 1000–4000 Hz), plus `f0_stability_hz` (std-dev of f0 over a
//! rolling ~2 s window, as P3 does per clip).
//!
//! **Models** — never an opaque fused risk score; every feature is published next to the label:
//! - [`Model::Baseline`]: transparent physics priors (stable harmonic series in the piston-engine
//!   band ⇒ DRONE; harmonic but unstable f0 — revving, gear changes — ⇒ GROUND_TRAFFIC; cars *do*
//!   have harmonics, the separation is f0 stability). Works before any clip exists.
//! - [`Model::Centroid`]: nearest-centroid on standardised features, trained on P3's session-split
//!   clips by `cargo run -p orbweaver-backend --bin train_classifier` and loaded with `--model`.

use std::collections::VecDeque;
use std::path::Path;

use orbweaver_contracts::{
    Classification, ClassificationFeatures, ClassificationLabel, Provenance, SAMPLE_RATE_HZ,
};
use serde::{Deserialize, Serialize};

use crate::dsp::N_FFT;

pub const CLASSIFIER_LABEL: &str =
    "Test de laborator pe clipuri proprii, separare pe sesiuni; nevalidat pe teren";
pub const BASELINE_MODEL_VERSION: &str = "baseline-physics-v1";
pub const FEATURE_NAMES: [&str; 6] = [
    "f0_hz",
    "harmonic_count",
    "harmonicity",
    "spectral_flatness",
    "f0_stability_hz",
    "band_ratio",
];
/// Rolling window for `f0_stability_hz` (frames at 7.8 Hz ≈ 2 s).
pub const STABILITY_FRAMES: usize = 16;

const BIN_HZ: f64 = SAMPLE_RATE_HZ as f64 / N_FFT as f64;
/// Our DSP normalises by `2 / Σw`; P3 by `2 / N`. Σw = N/2 for Hann → power × 0.25.
const P3_POWER_SCALE: f64 = 0.25;

/// Single-frame features (P3 `extract_frame_features`).
#[derive(Debug, Clone, PartialEq)]
pub struct FrameFeatures {
    pub f0_hz: Option<f64>,
    pub harmonic_count: u32,
    pub harmonicity: f64,
    pub spectral_flatness: f64,
    pub band_ratio: f64,
}

fn median(v: &mut [f64]) -> f64 {
    v.sort_by(f64::total_cmp);
    let n = v.len();
    if n == 0 {
        return 0.0;
    }
    if n % 2 == 1 {
        v[n / 2]
    } else {
        0.5 * (v[n / 2 - 1] + v[n / 2])
    }
}

fn round_to(x: f64, digits: i32) -> f64 {
    let m = 10f64.powi(digits);
    (x * m).round() / m
}

/// Port of P3 `extract_frame_features` on a full-resolution (N/2+1) power spectrum.
pub fn extract_frame_features(full_power: &[f32]) -> FrameFeatures {
    let power: Vec<f64> = full_power
        .iter()
        .map(|&p| f64::from(p) * P3_POWER_SCALE)
        .collect();
    let db: Vec<f64> = power.iter().map(|p| 10.0 * p.max(1e-12).log10()).collect();
    let n = power.len();
    let idx = |hz: f64| (hz / BIN_HZ).round() as usize;

    let b_lo = idx(80.0).max(1);
    let b_hi = idx(1200.0).min(n - 2);
    let b_1k = idx(1000.0).min(n - 1);

    let mut band_db: Vec<f64> = db[b_lo..=b_hi].to_vec();
    let band_max = band_db.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let med = median(&mut band_db);
    let mut dev: Vec<f64> = db[b_lo..=b_hi].iter().map(|v| (v - med).abs()).collect();
    let mad = median(&mut dev);
    let dyn_floor = band_max - 42.0;
    let thresh = (med + 4.0 * mad.max(0.5)).max(dyn_floor);

    let peaks: Vec<usize> = (b_lo..=b_hi)
        .filter(|&b| db[b] > thresh && db[b] >= db[b - 1] && db[b] >= db[b + 1])
        .collect();

    let f0_lo = idx(80.0).max(1);
    let f0_hi = ((n - 1) / 4).min(idx(500.0));
    let mut best: Option<(f64, usize)> = None;
    for b in f0_lo..=f0_hi {
        let prod =
            power[b].sqrt() * power[2 * b].sqrt() * power[3 * b].sqrt() * power[4 * b].sqrt();
        // Python `max` keeps the first maximum.
        if best.is_none_or(|(p, _)| prod > p) {
            best = Some((prod, b));
        }
    }

    let mut f0_hz = None;
    let mut harmonic_count = 0u32;
    let mut harmonicity = 0.0;
    if let (false, Some((hps_prod, hps_b))) = (peaks.is_empty(), best) {
        let (best_prod, mut best_b) = if peaks.len() == 1 && (f0_lo..=f0_hi).contains(&peaks[0]) {
            (power[peaks[0]], peaks[0])
        } else {
            (hps_prod, hps_b)
        };
        let mut fund_above = db[best_b] > thresh;
        let h2_above = 2 * best_b < n && db[2 * best_b] > thresh;
        let h3_above = 3 * best_b < n && db[3 * best_b] > thresh;
        if !fund_above && h2_above && !h3_above {
            best_b *= 2;
            fund_above = true;
        }
        let has_prominence = best_prod > 0.0 && (fund_above || (h2_above && h3_above));
        if has_prominence {
            let f0 = round_to(best_b as f64 * BIN_HZ, 2);
            let mut matched_peaks = 0usize;
            let mut matched = [false; 11];
            for &pk in &peaks {
                let pk_hz = pk as f64 * BIN_HZ;
                let m = (pk_hz / f0).round() as i64;
                if (1..=10).contains(&m)
                    && (pk_hz - m as f64 * f0).abs() <= (1.5 * BIN_HZ).max(0.03 * m as f64 * f0)
                {
                    matched_peaks += 1;
                    matched[m as usize] = true;
                }
            }
            f0_hz = Some(f0);
            harmonic_count = matched.iter().filter(|&&m| m).count() as u32;
            harmonicity = round_to(matched_peaks as f64 / peaks.len() as f64, 4);
        }
    }

    let band_p: Vec<f64> = power[b_lo..=b_hi].iter().map(|p| p.max(1e-12)).collect();
    let arith = band_p.iter().sum::<f64>() / band_p.len() as f64;
    let geom = (band_p.iter().map(|p| p.ln()).sum::<f64>() / band_p.len() as f64).exp();
    let spectral_flatness = (geom / arith.max(1e-12)).clamp(0.0, 1.0);

    let low_e: f64 = power[b_lo..=b_1k].iter().sum();
    let high_e: f64 = power[b_1k + 1..].iter().sum();
    let band_ratio = low_e / high_e.max(1e-12);

    FrameFeatures {
        f0_hz,
        harmonic_count,
        harmonicity: round_to(harmonicity, 4),
        spectral_flatness: round_to(spectral_flatness, 4),
        band_ratio: round_to(band_ratio, 4),
    }
}

/// Rolling aggregation → contract `ClassificationFeatures` (adds `f0_stability_hz`).
#[derive(Debug, Default)]
pub struct FeatureTracker {
    f0_history: VecDeque<f64>,
}

impl FeatureTracker {
    pub fn push(&mut self, f: &FrameFeatures) -> ClassificationFeatures {
        match f.f0_hz {
            Some(f0) => {
                if self.f0_history.len() == STABILITY_FRAMES {
                    self.f0_history.pop_front();
                }
                self.f0_history.push_back(f0);
            }
            // Losing the tone breaks the stability run.
            None => self.f0_history.clear(),
        }
        let n = self.f0_history.len();
        let stability = if n >= 2 {
            let mean = self.f0_history.iter().sum::<f64>() / n as f64;
            (self
                .f0_history
                .iter()
                .map(|x| (x - mean).powi(2))
                .sum::<f64>()
                / n as f64)
                .sqrt()
        } else {
            0.0
        };
        ClassificationFeatures {
            f0_hz: f.f0_hz,
            harmonic_count: f.harmonic_count,
            harmonicity: f.harmonicity,
            spectral_flatness: f.spectral_flatness,
            f0_stability_hz: round_to(stability, 3),
            band_ratio: f.band_ratio,
        }
    }

    /// Frames of continuous f0 history (stability is meaningless with fewer than ~4).
    pub fn history_len(&self) -> usize {
        self.f0_history.len()
    }
}

pub fn feature_vector(f: &ClassificationFeatures) -> [f64; 6] {
    [
        f.f0_hz.unwrap_or(0.0),
        f64::from(f.harmonic_count),
        f.harmonicity,
        f.spectral_flatness,
        f.f0_stability_hz,
        f.band_ratio.clamp(1e-6, 1e3).log10(), // ratio spans decades → log
    ]
}

/// Trained nearest-centroid model (JSON written by `train_classifier`).
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct CentroidModel {
    pub model_version: String,
    pub features: Vec<String>,
    pub mean: Vec<f64>,
    pub std: Vec<f64>,
    /// Label → standardised centroid.
    pub centroids: Vec<(ClassificationLabel, Vec<f64>)>,
    /// Session-split evaluation (rows = true, cols = predicted; order CLEAR, GROUND_TRAFFIC, DRONE).
    pub confusion_matrix: [[u32; 3]; 3],
    pub sessions: Vec<String>,
    pub n_clips: usize,
}

impl CentroidModel {
    pub fn load(path: &Path) -> Result<Self, String> {
        let raw = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
        let m: Self = serde_json::from_str(&raw).map_err(|e| format!("{}: {e}", path.display()))?;
        if m.features != FEATURE_NAMES
            || m.mean.len() != 6
            || m.std.len() != 6
            || m.centroids.is_empty()
            || m.centroids.iter().any(|(_, c)| c.len() != 6)
        {
            return Err(format!(
                "{}: model does not match the 6-feature contract",
                path.display()
            ));
        }
        Ok(m)
    }

    fn standardise(&self, x: &[f64; 6]) -> [f64; 6] {
        let mut z = [0.0; 6];
        for i in 0..6 {
            z[i] = (x[i] - self.mean[i]) / self.std[i].max(1e-9);
        }
        z
    }

    /// Returns `(label, score)`: score = d₂ / (d₁ + d₂) margin between nearest and runner-up.
    pub fn predict(&self, f: &ClassificationFeatures) -> (ClassificationLabel, f64) {
        let z = self.standardise(&feature_vector(f));
        let mut d: Vec<(f64, ClassificationLabel)> = self
            .centroids
            .iter()
            .map(|(l, c)| {
                (
                    c.iter()
                        .zip(z)
                        .map(|(a, b)| (a - b).powi(2))
                        .sum::<f64>()
                        .sqrt(),
                    *l,
                )
            })
            .collect();
        d.sort_by(|a, b| a.0.total_cmp(&b.0));
        let score = match d.get(1) {
            Some(second) => second.0 / (d[0].0 + second.0).max(1e-9),
            None => 1.0,
        };
        (d[0].1, score.clamp(0.0, 1.0))
    }
}

/// P3's standardised multinomial logistic regression (`audio_lab/confusion_matrix.json` →
/// `exported_model`, produced by `audio_lab/eval_classifier.py`, session-split evaluated).
#[derive(Debug, Clone, Deserialize, PartialEq)]
pub struct LogRegModel {
    #[serde(skip)]
    pub model_version: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub classes: Vec<ClassificationLabel>,
    pub feature_names: Vec<String>,
    pub band_ratio_transform: String,
    pub means: Vec<f64>,
    pub stds: Vec<f64>,
    pub weights: Vec<Vec<f64>>,
    pub biases: Vec<f64>,
}

pub const P3_FEATURE_NAMES: [&str; 7] = [
    "has_f0",
    "f0_hz_or_0",
    "harmonic_count",
    "harmonicity",
    "spectral_flatness",
    "f0_stability_hz",
    "log1p_band_ratio",
];

impl LogRegModel {
    /// Parse P3's `confusion_matrix.json` (requires `lab_only: true`).
    pub fn from_p3_json(raw: &str) -> Result<Self, String> {
        #[derive(Deserialize)]
        struct P3File {
            model_version: String,
            lab_only: bool,
            exported_model: LogRegModel,
        }
        let f: P3File = serde_json::from_str(raw).map_err(|e| e.to_string())?;
        let mut m = f.exported_model;
        m.model_version = f.model_version;
        let k = m.classes.len();
        if !f.lab_only
            || m.kind != "standardized_multinomial_logreg"
            || m.band_ratio_transform != "log1p"
            || m.feature_names != P3_FEATURE_NAMES
            || m.means.len() != 7
            || m.stds.len() != 7
            || m.weights.len() != k
            || m.biases.len() != k
            || m.weights.iter().any(|w| w.len() != 7)
        {
            return Err("P3 exported_model does not match the expected 7-feature logreg".into());
        }
        Ok(m)
    }

    /// Mirrors `eval_classifier.predict_logreg`: returns `(label, max softmax probability)`.
    pub fn predict(&self, f: &ClassificationFeatures) -> (ClassificationLabel, f64) {
        let x = [
            if f.f0_hz.is_some() { 1.0 } else { 0.0 },
            f.f0_hz.unwrap_or(0.0),
            f64::from(f.harmonic_count),
            f.harmonicity,
            f.spectral_flatness,
            f.f0_stability_hz,
            f.band_ratio.max(0.0).ln_1p(),
        ];
        let z: Vec<f64> = (0..7)
            .map(|j| (x[j] - self.means[j]) / self.stds[j])
            .collect();
        let logits: Vec<f64> = self
            .weights
            .iter()
            .zip(&self.biases)
            .map(|(w, b)| b + w.iter().zip(&z).map(|(a, b)| a * b).sum::<f64>())
            .collect();
        let max = logits.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let exp: Vec<f64> = logits.iter().map(|l| (l - max).exp()).collect();
        let sum: f64 = exp.iter().sum();
        let (best, p) = exp
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .map(|(i, e)| (i, e / sum))
            .expect("non-empty");
        (self.classes[best], p)
    }
}

#[derive(Debug, Clone)]
pub enum Model {
    Baseline,
    Centroid(CentroidModel),
    LogReg(LogRegModel),
}

impl Model {
    /// Load `--model`: P3 `confusion_matrix.json` (logreg) or a `train_classifier` centroid JSON.
    pub fn load(path: &Path) -> Result<Self, String> {
        let raw = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
        if raw.contains("\"exported_model\"") {
            return LogRegModel::from_p3_json(&raw)
                .map(Model::LogReg)
                .map_err(|e| format!("{}: {e}", path.display()));
        }
        CentroidModel::load(path).map(Model::Centroid)
    }
}

/// Soft criterion: 1 when comfortably satisfied, 0.5 at the boundary, 0 when clearly violated.
fn soft_le(value: f64, limit: f64, scale: f64) -> f64 {
    (0.5 + (limit - value) / scale).clamp(0.0, 1.0)
}

fn soft_ge(value: f64, limit: f64, scale: f64) -> f64 {
    (0.5 + (value - limit) / scale).clamp(0.0, 1.0)
}

/// Physics baseline priors (design choices, not per-class tuning on data — see D-26).
pub mod baseline {
    pub const F0_MIN_HZ: f64 = 80.0;
    pub const F0_MAX_HZ: f64 = 300.0;
    pub const MIN_HARMONICS: u32 = 3;
    pub const MIN_HARMONICITY: f64 = 0.5;
    pub const MAX_FLATNESS: f64 = 0.4;
    /// Constant-rpm cruise ⇒ steady f0; revving road vehicles drift more.
    pub const MAX_STABILITY_HZ: f64 = 3.0;
    pub const MIN_STABILITY_FRAMES: usize = 4;
}

impl Model {
    pub fn version(&self) -> &str {
        match self {
            Model::Baseline => BASELINE_MODEL_VERSION,
            Model::Centroid(m) => &m.model_version,
            Model::LogReg(m) => &m.model_version,
        }
    }

    /// `active` = the live spectrum exceeds `median + k·MAD` in the analysis band (pot-controlled).
    pub fn classify(
        &self,
        f: &ClassificationFeatures,
        stability_frames: usize,
        active: bool,
    ) -> (ClassificationLabel, f64) {
        use baseline::*;
        if !active {
            // Nothing above the live noise threshold: clear, regardless of shape.
            return (ClassificationLabel::Clear, 0.9);
        }
        match self {
            Model::Centroid(m) => return m.predict(f),
            Model::LogReg(m) => return m.predict(f),
            Model::Baseline => {}
        }
        let f0 = f.f0_hz.unwrap_or(0.0);
        let tonal = [
            f.f0_hz.map_or(0.0, |_| 1.0),
            soft_ge(
                f64::from(f.harmonic_count),
                f64::from(MIN_HARMONICS) - 0.5,
                2.0,
            ),
            soft_ge(f.harmonicity, MIN_HARMONICITY, 0.4),
            soft_le(f.spectral_flatness, MAX_FLATNESS, 0.4),
        ];
        let is_tonal = f.f0_hz.is_some()
            && f.harmonic_count >= MIN_HARMONICS
            && f.harmonicity >= MIN_HARMONICITY
            && f.spectral_flatness <= MAX_FLATNESS;
        if !is_tonal {
            let tonal_score = tonal.iter().sum::<f64>() / tonal.len() as f64;
            return (
                ClassificationLabel::Clear,
                (1.0 - tonal_score).clamp(0.5, 1.0),
            );
        }
        let in_band = (F0_MIN_HZ..=F0_MAX_HZ).contains(&f0);
        let stable =
            stability_frames >= MIN_STABILITY_FRAMES && f.f0_stability_hz <= MAX_STABILITY_HZ;
        let drone_terms = [
            tonal.iter().sum::<f64>() / tonal.len() as f64,
            soft_ge(f0, F0_MIN_HZ, 40.0).min(soft_le(f0, F0_MAX_HZ, 80.0)),
            soft_le(f.f0_stability_hz, MAX_STABILITY_HZ, 4.0),
        ];
        let drone_score = drone_terms.iter().sum::<f64>() / drone_terms.len() as f64;
        if in_band && stable {
            (ClassificationLabel::Drone, drone_score.clamp(0.5, 1.0))
        } else {
            (
                ClassificationLabel::GroundTraffic,
                (1.0 - drone_score).clamp(0.5, 1.0),
            )
        }
    }
}

/// Live classifier for one node.
#[derive(Debug)]
pub struct LiveClassifier {
    pub model: Model,
    tracker: FeatureTracker,
    node_id: String,
}

impl LiveClassifier {
    pub fn new(node_id: &str, model: Model) -> Self {
        Self {
            model,
            tracker: FeatureTracker::default(),
            node_id: node_id.to_string(),
        }
    }

    pub fn classify_frame(&mut self, full_power: &[f32], active: bool) -> Classification {
        let frame = extract_frame_features(full_power);
        let features = self.tracker.push(&frame);
        let (label, score) = self
            .model
            .classify(&features, self.tracker.history_len(), active);
        Classification {
            node_id: self.node_id.clone(),
            label,
            score: round_to(score, 3),
            features,
            model_version: self.model.version().to_string(),
            lab_only: true,
            provenance: Provenance::Modeled,
            ui_label: Some(CLASSIFIER_LABEL.to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dsp::{ClipRule, DspEngine, FS};

    fn engine_frames(sig: &[f32]) -> Vec<crate::dsp::SpectrumOutput> {
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        dsp.push_samples(sig)
    }

    fn harmonic(f0: impl Fn(f32) -> f32, n_harm: usize, secs: f32, noise: f32) -> Vec<f32> {
        let mut phase = vec![0.0f32; n_harm];
        let mut seed = 99u64;
        (0..(secs * FS) as usize)
            .map(|i| {
                let t = i as f32 / FS;
                let mut x = 0.0;
                for (h, ph) in phase.iter_mut().enumerate() {
                    *ph += 2.0 * std::f32::consts::PI * f0(t) * (h + 1) as f32 / FS;
                    x += 0.2 / (h + 1) as f32 * ph.sin();
                }
                seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
                x + ((seed >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * noise
            })
            .collect()
    }

    #[test]
    fn single_tone_f0_matches_p3_rule() {
        let frames = engine_frames(&harmonic(|_| 200.0, 1, 1.0, 0.0));
        let f = extract_frame_features(&frames.last().unwrap().full_power);
        let f0 = f.f0_hz.unwrap();
        assert!((f0 - 200.0).abs() <= BIN_HZ, "{f0}");
        assert_eq!(f.harmonic_count, 1);
    }

    #[test]
    fn harmonic_series_detects_f0_and_harmonics() {
        let frames = engine_frames(&harmonic(|_| 120.0, 6, 1.0, 0.01));
        let f = extract_frame_features(&frames.last().unwrap().full_power);
        assert!(
            (f.f0_hz.unwrap() - 120.0).abs() <= 2.0 * BIN_HZ,
            "{:?}",
            f.f0_hz
        );
        assert!(f.harmonic_count >= 4, "{}", f.harmonic_count);
        assert!(f.harmonicity >= 0.6);
        assert!(f.spectral_flatness < 0.2);
        assert!(f.band_ratio > 10.0);
    }

    #[test]
    fn white_noise_is_flat_and_not_tonal() {
        let frames = engine_frames(&harmonic(|_| 120.0, 0, 1.0, 0.5));
        let f = extract_frame_features(&frames.last().unwrap().full_power);
        assert!(f.spectral_flatness > 0.4, "{}", f.spectral_flatness);
    }

    fn run(sig: &[f32], model: Model) -> Vec<Classification> {
        let mut c = LiveClassifier::new("N07", model);
        engine_frames(sig)
            .iter()
            .map(|o| c.classify_frame(&o.full_power, true))
            .collect()
    }

    #[test]
    fn baseline_separates_stable_drone_from_revving_vehicle_and_noise() {
        // Stable 110 Hz harmonic series (constant-rpm cruise).
        let drone = run(&harmonic(|_| 110.0, 6, 3.0, 0.01), Model::Baseline);
        let last = drone.last().unwrap();
        last.validate().unwrap();
        assert_eq!(
            last.label,
            ClassificationLabel::Drone,
            "{:?}",
            last.features
        );
        assert!(last.features.f0_stability_hz <= 3.0);

        // Car revving: harmonics present (cars DO have harmonics) but f0 sweeps 90→180 Hz.
        let car = run(
            &harmonic(|t| 90.0 + 30.0 * t, 6, 3.0, 0.01),
            Model::Baseline,
        );
        let last = car.last().unwrap();
        assert_eq!(
            last.label,
            ClassificationLabel::GroundTraffic,
            "{:?}",
            last.features
        );
        assert!(last.features.harmonic_count >= 3);

        let noise = run(&harmonic(|_| 0.0, 0, 3.0, 0.5), Model::Baseline);
        assert!(noise.iter().all(|c| c.label == ClassificationLabel::Clear));
    }

    #[test]
    fn inactive_threshold_forces_clear_and_dto_is_honest() {
        let mut c = LiveClassifier::new("N07", Model::Baseline);
        let frames = engine_frames(&harmonic(|_| 110.0, 6, 3.0, 0.01));
        let out = frames
            .iter()
            .map(|o| c.classify_frame(&o.full_power, false))
            .last()
            .unwrap();
        assert_eq!(out.label, ClassificationLabel::Clear);
        assert!(out.lab_only);
        assert_eq!(out.provenance, Provenance::Modeled);
        assert_eq!(out.model_version, BASELINE_MODEL_VERSION);
        assert_eq!(out.ui_label.as_deref(), Some(CLASSIFIER_LABEL));
    }

    #[test]
    fn p3_logreg_matches_p3_eval_on_its_own_csv_rows() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("..");
        let Model::LogReg(m) = Model::load(&root.join("audio_lab/confusion_matrix.json")).unwrap()
        else {
            panic!("expected logreg");
        };
        assert_eq!(m.model_version, "lab-v0.2-session-split");
        let csv =
            std::fs::read_to_string(root.join("audio_lab/features_session_split.csv")).unwrap();
        let mut lines = csv.lines();
        let hdr: Vec<&str> = lines.next().unwrap().split(',').collect();
        let col = |n: &str| hdr.iter().position(|h| *h == n).unwrap();
        let (mut ok, mut n) = (0, 0);
        for line in lines.filter(|l| !l.is_empty()) {
            let c: Vec<&str> = line.split(',').collect();
            if c[col("split")] != "val" {
                continue;
            }
            let f = ClassificationFeatures {
                f0_hz: c[col("f0_hz")].parse().ok(),
                harmonic_count: c[col("harmonic_count")].parse().unwrap(),
                harmonicity: c[col("harmonicity")].parse().unwrap(),
                spectral_flatness: c[col("spectral_flatness")].parse().unwrap(),
                f0_stability_hz: c[col("f0_stability_hz")].parse().unwrap(),
                band_ratio: c[col("band_ratio")].parse().unwrap(),
            };
            let truth: ClassificationLabel =
                serde_json::from_value(serde_json::Value::String(c[col("label")].into())).unwrap();
            let (pred, p) = m.predict(&f);
            assert!((0.0..=1.0).contains(&p));
            n += 1;
            ok += usize::from(pred == truth);
        }
        // P3 reports 17/18 (94.44 %) held-out accuracy for this exact model.
        assert_eq!((ok, n), (17, 18));
    }

    #[test]
    fn centroid_model_predicts_nearest_and_rejects_bad_files() {
        let m = CentroidModel {
            model_version: "lab-test".into(),
            features: FEATURE_NAMES.iter().map(|s| s.to_string()).collect(),
            mean: vec![0.0; 6],
            std: vec![1.0; 6],
            centroids: vec![
                (ClassificationLabel::Clear, vec![0.0; 6]),
                (
                    ClassificationLabel::Drone,
                    vec![110.0, 6.0, 0.9, 0.1, 1.0, 1.5],
                ),
            ],
            confusion_matrix: [[1, 0, 0], [0, 0, 0], [0, 0, 1]],
            sessions: vec!["s1".into()],
            n_clips: 2,
        };
        let f = ClassificationFeatures {
            f0_hz: Some(108.0),
            harmonic_count: 6,
            harmonicity: 0.85,
            spectral_flatness: 0.12,
            f0_stability_hz: 1.2,
            band_ratio: 30.0,
        };
        let (label, score) = m.predict(&f);
        assert_eq!(label, ClassificationLabel::Drone);
        assert!(score > 0.9);

        let dir = std::env::temp_dir().join(format!("ow-model-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let good = dir.join("m.json");
        std::fs::write(&good, serde_json::to_string(&m).unwrap()).unwrap();
        assert_eq!(CentroidModel::load(&good).unwrap(), m);
        let bad = dir.join("bad.json");
        std::fs::write(&bad, r#"{"model_version":"x","features":[],"mean":[],"std":[],"centroids":[],"confusion_matrix":[[0,0,0],[0,0,0],[0,0,0]],"sessions":[],"n_clips":0}"#).unwrap();
        assert!(CentroidModel::load(&bad).is_err());
        std::fs::remove_dir_all(dir).ok();
    }
}
