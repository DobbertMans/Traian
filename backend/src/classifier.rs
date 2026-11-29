//! Explainable lab classifier: `CLEAR | GROUND_TRAFFIC | DRONE` (`lab_only: true`, `MODELED`).
//!
//! **Live features (baseline, D-36)** — [`analyze_comb`]: a wideband harmonic-comb search
//! (f0 70–1200 Hz on a quarter-bin grid, peaks 80–3600 Hz, harmonics minus inter-harmonics
//! scoring, P3 octave-doubling guard, parabolic sub-bin refinement). It is run on both the live
//! frame and a **temporal-persistence spectrum** (per-bin 25th percentile of the last ≈ 2 s, D-40):
//! speech and other short bursts vanish from the latter while an engine / propeller comb stays.
//! A clip replayed through a small speaker (fundamental attenuated, harmonics 2×–8× strong) is
//! still found because the comb, not the fundamental bin, carries the evidence.
//!
//! **P3 parity (D-30)** — [`extract_frame_features`] remains a 1:1 Rust port of P3's
//! `audio_lab/feature_extractor.py` and feeds the `--model` logreg / centroid paths.
//!
//! **Temporal logic** — f0 tracking tolerant to short dropouts and octave jumps (robust
//! 1.4826·MAD spread), then a hysteresis state machine (EMA evidence share, entry confirmation,
//! lower exit threshold, minimum dwell) so a continuous source holds its label instead of
//! flickering every 128 ms. **D-40** separates DRONE *acquisition* (full tonal + stability
//! evidence) from DRONE *maintenance*: a [`track_lock`] on the locked comb's own harmonics, which
//! ignores every other peak (the presenter's voice) and releases [`hysteresis::DRONE_HOLD_S`]
//! after the comb leaves the persistence spectrum.
//!
//! **Models** — never an opaque fused risk score; every feature is published next to the label:
//! - [`Model::Baseline`]: transparent physics priors (stable harmonic series ⇒ DRONE; harmonic but
//!   drifting f0 — revving, gear changes — ⇒ GROUND_TRAFFIC; cars *do* have harmonics, the
//!   separation is f0 stability). Works before any clip exists.
//! - [`Model::Centroid`]: nearest-centroid on standardised features, trained on P3's session-split
//!   clips by `cargo run -p orbweaver-backend --bin train_classifier` and loaded with `--model`.
//! - [`Model::LogReg`]: P3's `lab-v0.2` standardised logistic regression (`--model`).

use std::collections::VecDeque;
use std::path::Path;

use orbweaver_contracts::{
    Classification, ClassificationFeatures, ClassificationLabel, Provenance, SAMPLE_RATE_HZ,
};
use serde::{Deserialize, Serialize};

use crate::dsp::{FS, HOP, N_FFT};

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

// ─────────────────────────────────────────────────────────────────────────────────────────────
// Wideband live analysis (D-36): harmonic comb 70–1200 Hz f0 / peaks 80–3600 Hz, temporal
// persistence spectrum, dropout- and octave-tolerant f0 tracking, hysteresis + dwell latch.
// ─────────────────────────────────────────────────────────────────────────────────────────────

/// Peak / harmonic-comb search band (Hz) — the full useful band of the 8 kHz contract.
pub const PEAK_LO_HZ: f64 = 80.0;
pub const PEAK_HI_HZ: f64 = 3_600.0;
/// Fundamental search range (Hz): piston firing and propeller blade-pass frequencies, including
/// small-UAV proxies whose f0 sits well above the old 300 / 500 Hz ceilings.
pub const F0_LO_HZ: f64 = 70.0;
pub const F0_HI_HZ: f64 = 1_200.0;
/// Harmonics scored per f0 candidate (a fixed cap lets low and high f0 compete fairly).
pub const COMB_HARMONICS: usize = 10;
/// D-44: harmonics scored per f0 candidate are the best run of `COMB_WINDOW` consecutive
/// harmonics anywhere up to 3.6 kHz (at most `COMB_SPAN` harmonics). In a crowded hall the low
/// harmonics of a speaker-played drone are buried under speech; only e.g. h9–h15 (1.8–3 kHz)
/// stand out. A fixed `1..=COMB_HARMONICS` window then scored the true f0 ≈ 0.1 and its
/// multiples (3×, 4×, 5×, 6× f0) won — exactly what the hall recording showed.
pub const COMB_WINDOW: usize = COMB_HARMONICS;
pub const COMB_SPAN: usize = 24;
/// Selection-only tie-break: prefer the candidate whose comb explains more salient lines.
const COMB_EXPLAIN_BONUS: f64 = 0.03;
/// D-45: selection weight `sqrt(w / COMB_WINDOW)` for a comb scored on only `w` harmonics. A
/// short comb (f0 ≥ 1.2 kHz → ≤ 3 harmonics below 3.6 kHz) averages its contrast over 3 lines,
/// so any three strong lines of a dense low-f0 series line up with *some* high multiple: in the
/// real hall recording the ≈ 98 Hz drone (h1–h18 present) lost to 9×/10×/11× f0 (≈ 880–1090 Hz,
/// 3 lines, score 0.6–0.74 vs 0.45–0.71) in ≈ 40 % of frames. Fewer lines ⇒ less evidence.
const fn comb_evidence_weight_sq(w: usize) -> f64 {
    w as f64 / COMB_WINDOW as f64
}
/// Harmonics counted for the published `harmonic_count`.
pub const MAX_COUNTED_HARMONICS: usize = 16;
/// Frames in the temporal-persistence spectrum (7.8 frames/s → ≈ 2.0 s, D-40).
pub const PERSISTENCE_FRAMES: usize = 16;
/// Per-bin quantile of the persistence spectrum (D-40: 0.35 → 0.25): a line must be present in
/// ≥ 75 % of the last ≈ 2 s. Speech — syllable/consonant pauses, formants and pitch that move
/// every syllable — drops out of it even when the presenter talks continuously, while the
/// never-pausing harmonic comb of a piston engine / propeller survives.
pub const PERSISTENCE_QUANTILE: f64 = 0.25;
/// Frames needed before the persistence spectrum replaces the live frame.
pub const PERSISTENCE_MIN_FRAMES: usize = 4;
/// f0 history for `f0_stability_hz` (7.8 frames/s → ≈ 2 s).
pub const STABILITY_FRAMES: usize = 16;
/// Missing-f0 frames tolerated before the f0 history is reset (≈ 0.5 s).
pub const F0_GRACE_FRAMES: usize = 4;

const LOCAL_FLOOR_HALF_BINS: usize = 24; // ±94 Hz running-median floor (handles spectral tilt)
const PEAK_MIN_PROMINENCE_DB: f64 = 8.0;
const SALIENCE_FULL_DB: f64 = 26.0;
const DYNAMIC_RANGE_DB: f64 = 50.0;
const CALIBRATED_FLOOR_MARGIN_DB: f64 = 0.0;
/// Relative frequency pooling (max over ±1.5 % of f, ≥ ±1 bin, D-40) applied to each frame before
/// the persistence quantile, so a line whose f0 wanders slowly (rpm wobble, Doppler — the team's
/// 142 / 164 Hz piston proxies drift 2–3 % over 3 s) still counts as persistent.
const PERSISTENCE_POOL_REL: f64 = 0.015;
/// A harmonic line is "clear" when it stands this far above the calibrated room floor (D-40).
const CLEAR_LINE_OVER_FLOOR_DB: f64 = 5.0;
/// The persistent evidence is `min(live, gain · persistence)`: narrow live peaks (precise f0),
/// but only where energy has been present for most of the last ≈ 1.5 s.
const PERSISTENCE_GATE_GAIN: f32 = 2.0;
/// Harmonic position tolerance (relative to the harmonic frequency), at least ±1 FFT bin.
const HARMONIC_TOLERANCE: f64 = 0.010;
const F0_GRID_STEP_BINS: f64 = 0.25;
/// Relative tolerance for treating a 2× / 0.5× f0 jump as an octave error.
const OCTAVE_FOLD_TOLERANCE: f64 = 0.03;
/// D-45: integer harmonic ratios folded back onto the tracked f0 (2×, 3×, ½, ⅓): picking the
/// 2nd / 3rd harmonic (or a sub-harmonic) of the same series is not an rpm change and must not
/// inflate the spread that separates a steady drone from a revving engine.
const HARMONIC_FOLD_RATIOS: [f64; 4] = [2.0, 3.0, 0.5, 1.0 / 3.0];

/// Wideband harmonic-comb analysis of one power spectrum (live frame or persistence spectrum).
#[derive(Debug, Clone, PartialEq)]
pub struct CombAnalysis {
    /// Sub-bin fundamental (parabolic interpolation over the matched harmonics).
    pub f0_hz: Option<f64>,
    /// Mean salience on the harmonics minus mean salience half-way between them, in [-1, 1].
    /// Sub-octave candidates lose half their harmonics; super-octave candidates are penalised by
    /// the energy they skip — so the comb rejects octave errors without HPS's low-f0 cut-off.
    pub comb_score: f64,
    pub harmonic_count: u32,
    /// Matched harmonics ≥ [`CLEAR_LINE_OVER_FLOOR_DB`] above the calibrated room floor (all
    /// matched harmonics when no calibration exists). Lets the tonal rule tolerate extra
    /// (speech / clip-noise) peaks that dilute `harmonicity` while the comb itself is clear.
    pub clear_harmonics: u32,
    /// Salience-weighted fraction of spectral peaks that sit on the comb.
    pub harmonicity: f64,
    pub spectral_flatness: f64,
    pub band_ratio: f64,
}

impl CombAnalysis {
    fn empty(spectral_flatness: f64, band_ratio: f64) -> Self {
        Self {
            f0_hz: None,
            comb_score: 0.0,
            harmonic_count: 0,
            clear_harmonics: 0,
            harmonicity: 0.0,
            spectral_flatness,
            band_ratio,
        }
    }

    /// A weaker harmonic series (engine-like): enough for a road vehicle's comb, which is often
    /// partly masked by broadband tyre / wind noise.
    pub fn is_engine_like(&self) -> bool {
        use baseline::*;
        self.f0_hz
            .is_some_and(|f0| (F0_MIN_HZ..=F0_MAX_HZ).contains(&f0))
            && self.comb_score >= MIN_ENGINE_COMB_SCORE
            && self.harmonic_count >= MIN_HARMONICS
            && self.spectral_flatness <= MAX_FLATNESS
    }

    /// A clear harmonic series with its fundamental in the 70–1200 Hz search band.
    ///
    /// D-40: `harmonicity ≥ 0.5` is not required when ≥ 3 clear harmonic lines stand above the
    /// calibrated room floor — then `harmonicity ≥ 0.25` suffices, because in a room with a
    /// speaker and a presenter the extra peaks (voice, clip broadband noise) dilute the share of
    /// peaks on the comb without removing the comb.
    pub fn is_tonal(&self) -> bool {
        use baseline::*;
        let harmonic_enough = self.harmonicity >= MIN_HARMONICITY
            || (self.clear_harmonics >= MIN_CLEAR_HARMONICS
                && self.harmonicity >= MIN_HARMONICITY_WITH_CLEAR_COMB);
        self.f0_hz
            .is_some_and(|f0| (F0_MIN_HZ..=F0_MAX_HZ).contains(&f0))
            && self.comb_score >= MIN_COMB_SCORE
            && self.harmonic_count >= MIN_HARMONICS
            && harmonic_enough
            && self.spectral_flatness <= MAX_FLATNESS
    }
}

fn tolerance_bins(f_hz: f64) -> isize {
    ((HARMONIC_TOLERANCE * f_hz / BIN_HZ).round() as isize).max(1)
}

struct SalienceMap {
    sal: Vec<f64>,
    db: Vec<f64>,
}

impl SalienceMap {
    /// Strongest salient peak within tolerance of `f_hz` → `(salience, bin)`.
    fn near(&self, f_hz: f64) -> (f64, usize) {
        let c = (f_hz / BIN_HZ).round() as isize;
        let t = tolerance_bins(f_hz);
        let last = self.sal.len() as isize - 1;
        let mut best = (0.0, 0usize);
        for b in (c - t).max(0)..=(c + t).min(last) {
            let v = self.sal[b as usize];
            if v > best.0 {
                best = (v, b as usize);
            }
        }
        best
    }

    /// Best windowed comb contrast for `f0` → `(score, lines on the whole comb)`: the mean of
    /// (salience on harmonics − salience half-way between them) over the best run of
    /// [`COMB_WINDOW`] consecutive harmonics (D-44). Sub-octaves still lose half their lines and
    /// super-octaves are still penalised by the lines they skip, inside every window.
    fn comb_score_lines(&self, f0: f64) -> (f64, usize) {
        let h_all = ((PEAK_HI_HZ / f0).floor() as usize).clamp(1, COMB_SPAN);
        let w = h_all.min(COMB_WINDOW);
        let on: Vec<f64> = (1..=h_all).map(|h| self.near(h as f64 * f0).0).collect();
        let between: Vec<f64> = (1..=h_all)
            .map(|h| {
                if h < h_all {
                    self.near((h as f64 + 0.5) * f0).0
                } else {
                    0.0
                }
            })
            .collect();
        let mut best = f64::NEG_INFINITY;
        for s in 0..=(h_all - w) {
            let on_sum: f64 = on[s..s + w].iter().sum();
            let between_sum: f64 = between[s..s + w - 1].iter().sum();
            best = best.max((on_sum - between_sum) / w as f64);
        }
        (best, on.iter().filter(|&&v| v > 0.0).count())
    }

    fn comb_score(&self, f0: f64) -> f64 {
        self.comb_score_lines(f0).0
    }

    /// Parabolic sub-bin refinement: salience·h weighted mean of `f_h / h` over matched harmonics.
    fn refine_f0(&self, f0: f64) -> f64 {
        let h_n = ((PEAK_HI_HZ / f0).floor() as usize).clamp(1, MAX_COUNTED_HARMONICS);
        let (mut wsum, mut fsum) = (0.0, 0.0);
        for h in 1..=h_n {
            let (v, b) = self.near(h as f64 * f0);
            if v <= 0.0 || b == 0 || b + 1 >= self.db.len() {
                continue;
            }
            let (a, c, g) = (self.db[b - 1], self.db[b], self.db[b + 1]);
            let den = a - 2.0 * c + g;
            let delta = if den.abs() > 1e-9 {
                (0.5 * (a - g) / den).clamp(-0.5, 0.5)
            } else {
                0.0
            };
            let w = v * h as f64;
            wsum += w;
            fsum += w * (b as f64 + delta) * BIN_HZ / h as f64;
        }
        if wsum > 0.0 {
            fsum / wsum
        } else {
            f0
        }
    }
}

/// Running median of `db[lo..=hi]` over ±[`LOCAL_FLOOR_HALF_BINS`] (index 0 ↔ bin `lo`).
fn local_median_floor(db: &[f64], lo: usize, hi: usize) -> Vec<f64> {
    let mut out = Vec::with_capacity(hi - lo + 1);
    let mut buf = Vec::with_capacity(2 * LOCAL_FLOOR_HALF_BINS + 1);
    for b in lo..=hi {
        let a = b.saturating_sub(LOCAL_FLOOR_HALF_BINS).max(lo);
        let z = (b + LOCAL_FLOOR_HALF_BINS).min(hi);
        buf.clear();
        buf.extend_from_slice(&db[a..=z]);
        let m = buf.len() / 2;
        let (_, med, _) = buf.select_nth_unstable_by(m, f64::total_cmp);
        out.push(*med);
    }
    out
}

/// Wideband harmonic-comb features on a full-resolution (N/2+1) power spectrum.
///
/// `calibrated_floor_db` is the DSP's 512-bin rolling noise floor (same dB scale, output bin =
/// FFT bin / 2): stationary room lines (fans, mains hum) learned during calibration are not
/// counted as peaks.
pub fn analyze_comb(full_power: &[f32], calibrated_floor_db: Option<&[f32]>) -> CombAnalysis {
    let n = full_power.len();
    let power: Vec<f64> = full_power
        .iter()
        .map(|&p| f64::from(p).max(1e-14))
        .collect();
    let db: Vec<f64> = power.iter().map(|p| 10.0 * p.log10()).collect();
    let idx = |hz: f64| ((hz / BIN_HZ).round() as usize).min(n.saturating_sub(1));
    let b_lo = idx(PEAK_LO_HZ).max(1);
    let b_hi = idx(PEAK_HI_HZ).min(n.saturating_sub(2));
    let b_1k = idx(1000.0);
    if n < 8 || b_hi <= b_lo {
        return CombAnalysis::empty(1.0, 0.0);
    }

    let band_p = &power[b_lo..=b_hi];
    let arith = band_p.iter().sum::<f64>() / band_p.len() as f64;
    let geom = (band_p.iter().map(|p| p.ln()).sum::<f64>() / band_p.len() as f64).exp();
    let spectral_flatness = round_to((geom / arith.max(1e-14)).clamp(0.0, 1.0), 4);
    let low_e: f64 = power[b_lo..=b_1k].iter().sum();
    let high_e: f64 = power[b_1k + 1..].iter().sum();
    let band_ratio = round_to(low_e / high_e.max(1e-14), 4);

    let floor = local_median_floor(&db, b_lo, b_hi);
    let band_max = db[b_lo..=b_hi]
        .iter()
        .copied()
        .fold(f64::NEG_INFINITY, f64::max);
    let mut sal = vec![0.0; n];
    let cal_at = |b: usize| {
        calibrated_floor_db
            .and_then(|cal| cal.get(b / 2))
            .map(|&c| f64::from(c))
    };
    for b in b_lo..=b_hi {
        let mut fl = floor[b - b_lo];
        if let Some(c) = cal_at(b) {
            fl = fl.max(c + CALIBRATED_FLOOR_MARGIN_DB);
        }
        let prominence = db[b] - fl;
        if db[b] >= db[b - 1]
            && db[b] >= db[b + 1]
            && db[b] > band_max - DYNAMIC_RANGE_DB
            && prominence > PEAK_MIN_PROMINENCE_DB
        {
            sal[b] = (prominence / SALIENCE_FULL_DB).min(1.0);
        }
    }
    let map = SalienceMap { sal, db };

    // Exhaustive comb search on a quarter-bin f0 grid.
    let step = F0_GRID_STEP_BINS * BIN_HZ;
    let mut best: Option<(f64, f64, f64)> = None; // (selection key, score, f0)
    let mut f0 = F0_LO_HZ;
    while f0 <= F0_HI_HZ {
        let (score, lines) = map.comb_score_lines(f0);
        let w = ((PEAK_HI_HZ / f0).floor() as usize).clamp(1, COMB_WINDOW);
        let key = score * comb_evidence_weight_sq(w).sqrt()
            + COMB_EXPLAIN_BONUS * (lines.min(10) as f64 / 10.0);
        if best.is_none_or(|(k, _, _)| key > k + 1e-9) {
            best = Some((key, score, f0));
        }
        f0 += step;
    }
    let Some((mut score, mut f0)) = best.filter(|&(_, s, _)| s > 0.0).map(|(_, s, f)| (s, f))
    else {
        return CombAnalysis::empty(spectral_flatness, band_ratio);
    };

    // P3 octave-doubling guard (`audio_lab/feature_extractor.py`), generalised: odd harmonics
    // absent while even ones are present ⇒ the search locked one octave low.
    let sum_at = |f0: f64, hs: &[f64]| -> f64 {
        hs.iter()
            .filter(|&&h| h * f0 <= PEAK_HI_HZ)
            .map(|&h| map.near(h * f0).0)
            .sum()
    };
    if sum_at(f0, &[1.0, 3.0, 5.0]) == 0.0 && sum_at(f0, &[2.0, 4.0]) > 0.0 && 2.0 * f0 <= F0_HI_HZ
    {
        f0 *= 2.0;
        score = map.comb_score(f0);
    }

    let f0 = map.refine_f0(f0);
    let h_n = ((PEAK_HI_HZ / f0).floor() as usize).clamp(1, MAX_COUNTED_HARMONICS);
    let matched: Vec<usize> = (1..=h_n)
        .map(|h| map.near(h as f64 * f0))
        .filter(|&(v, _)| v > 0.0)
        .map(|(_, b)| b)
        .collect();
    let harmonic_count = matched.len() as u32;
    let clear_harmonics = matched
        .iter()
        .filter(|&&b| cal_at(b).is_none_or(|c| map.db[b] >= c + CLEAR_LINE_OVER_FLOOR_DB))
        .count() as u32;
    let (mut on_comb, mut total) = (0.0, 0.0);
    for (b, &v) in map.sal.iter().enumerate() {
        if v <= 0.0 {
            continue;
        }
        total += v;
        let hz = b as f64 * BIN_HZ;
        let m = (hz / f0).round();
        if (1.0..=MAX_COUNTED_HARMONICS as f64).contains(&m)
            && ((hz - m * f0) / BIN_HZ).abs() <= tolerance_bins(m * f0) as f64
        {
            on_comb += v;
        }
    }
    CombAnalysis {
        f0_hz: Some(f0),
        comb_score: round_to(score.clamp(-1.0, 1.0), 4),
        harmonic_count,
        clear_harmonics,
        harmonicity: round_to(if total > 0.0 { on_comb / total } else { 0.0 }, 4),
        spectral_flatness,
        band_ratio,
    }
}

/// Ring of recent full-resolution spectra → per-bin quantile ("persistence") spectrum.
#[derive(Debug, Default)]
struct PersistenceBuffer {
    frames: VecDeque<Vec<f32>>,
}

impl PersistenceBuffer {
    fn push(&mut self, p: &[f32]) {
        if self.frames.front().is_some_and(|f| f.len() != p.len()) {
            self.frames.clear();
        }
        if self.frames.len() == PERSISTENCE_FRAMES {
            self.frames.pop_front();
        }
        let n = p.len();
        let pooled = (0..n)
            .map(|b| {
                let w = ((PERSISTENCE_POOL_REL * b as f64).round() as usize).max(1);
                p[b.saturating_sub(w)..=(b + w).min(n - 1)]
                    .iter()
                    .copied()
                    .fold(0.0f32, f32::max)
            })
            .collect();
        self.frames.push_back(pooled);
    }

    fn len(&self) -> usize {
        self.frames.len()
    }

    fn quantile_spectrum(&self, q: f64) -> Vec<f32> {
        let m = self.frames.len();
        let n_bins = self.frames.front().map_or(0, Vec::len);
        let pos = q.clamp(0.0, 1.0) * (m.saturating_sub(1)) as f64;
        let i = pos.floor() as usize;
        let j = (i + 1).min(m.saturating_sub(1));
        let frac = (pos - i as f64) as f32;
        let mut col = vec![0.0f32; m];
        (0..n_bins)
            .map(|b| {
                for (c, f) in col.iter_mut().zip(&self.frames) {
                    *c = f[b];
                }
                col.sort_unstable_by(f32::total_cmp);
                col[i] + (col[j] - col[i]) * frac
            })
            .collect()
    }
}

/// f0 history tolerant to short dropouts and octave jumps; robust spread (1.4826·MAD).
#[derive(Debug, Default, Clone)]
pub struct F0Tracker {
    hist: VecDeque<f64>,
    misses: usize,
}

impl F0Tracker {
    pub fn push(&mut self, f0: Option<f64>) {
        let Some(mut f) = f0 else {
            self.misses += 1;
            if self.misses > F0_GRACE_FRAMES {
                self.hist.clear();
            }
            return;
        };
        self.misses = 0;
        if let Some(m) = self.median() {
            // A harmonic / octave pick is not an rpm change: fold it back before it reaches the
            // spread (D-36 octaves, D-45 also 3× and ⅓).
            if let Some(r) = HARMONIC_FOLD_RATIOS
                .iter()
                .find(|&&r| (f / (r * m) - 1.0).abs() < OCTAVE_FOLD_TOLERANCE)
            {
                f /= r;
            }
        }
        if self.hist.len() == STABILITY_FRAMES {
            self.hist.pop_front();
        }
        self.hist.push_back(f);
    }

    pub fn len(&self) -> usize {
        self.hist.len()
    }

    pub fn is_empty(&self) -> bool {
        self.hist.is_empty()
    }

    pub fn median(&self) -> Option<f64> {
        if self.hist.is_empty() {
            return None;
        }
        let mut v: Vec<f64> = self.hist.iter().copied().collect();
        Some(median(&mut v))
    }

    /// Robust f0 spread: 1.4826 · MAD (≈ std-dev for Gaussian jitter, insensitive to a single
    /// outlier frame — unlike the plain std-dev used before D-36).
    pub fn spread_hz(&self) -> f64 {
        if self.hist.len() < 2 {
            return 0.0;
        }
        let m = self.median().unwrap_or(0.0);
        let mut dev: Vec<f64> = self.hist.iter().map(|x| (x - m).abs()).collect();
        1.4826 * median(&mut dev)
    }

    /// D-45: robust f0 excursion over the window, `p90 − p10` (after harmonic folding). A revving
    /// engine glides monotonically (excursion ≈ rate × 2 s, while its MAD only sees a quarter of
    /// it); isolated mis-picked frames (< 10 % of the window) do not move it.
    pub fn excursion_hz(&self) -> f64 {
        if self.hist.len() < 2 {
            return 0.0;
        }
        let mut v: Vec<f64> = self.hist.iter().copied().collect();
        v.sort_unstable_by(f64::total_cmp);
        let at = |q: f64| v[((q * (v.len() - 1) as f64).round() as usize).min(v.len() - 1)];
        at(0.9) - at(0.1)
    }

    /// D-45: the part of the f0 motion travelled in *glides* — Σ |Δf0| over consecutive history
    /// steps of ≤ [`baseline::MAX_FRAME_F0_STEP_REL`]. A revving engine covers its whole
    /// excursion this way; a jump (source onset after room clutter, a syllable boundary, a
    /// mis-picked comb) contributes nothing.
    pub fn glide_hz(&self) -> f64 {
        self.hist
            .iter()
            .zip(self.hist.iter().skip(1))
            .filter(|(&a, &b)| (b / a - 1.0).abs() <= baseline::MAX_FRAME_F0_STEP_REL)
            .map(|(&a, &b)| (b - a).abs())
            .sum()
    }
}

/// Physics baseline priors (design choices, not per-class tuning on data — see D-26 / D-36).
pub mod baseline {
    pub const F0_MIN_HZ: f64 = super::F0_LO_HZ;
    pub const F0_MAX_HZ: f64 = super::F0_HI_HZ;
    pub const MIN_HARMONICS: u32 = 3;
    pub const MIN_HARMONICITY: f64 = 0.5;
    /// D-40: relaxed harmonicity when ≥ [`MIN_CLEAR_HARMONICS`] lines clear the room floor.
    pub const MIN_CLEAR_HARMONICS: u32 = 3;
    pub const MIN_HARMONICITY_WITH_CLEAR_COMB: f64 = 0.25;
    pub const MIN_COMB_SCORE: f64 = 0.3;
    /// Weaker comb accepted for the GROUND_TRAFFIC (engine-like) path.
    pub const MIN_ENGINE_COMB_SCORE: f64 = 0.12;
    pub const MAX_FLATNESS: f64 = 0.45;
    /// Constant-rpm cruise ⇒ steady f0; revving road vehicles drift more. Robust spread limit is
    /// `max(6 Hz, 5 % of f0)` (D-40; D-36 had 4 Hz / 2.5 %): tolerates real Doppler and slight
    /// rpm variation of a passing drone, still far tighter than a revving engine (tens of Hz per
    /// second) or a voice whose pitch jumps by tens of percent between syllables.
    pub const MAX_STABILITY_HZ: f64 = 6.0;
    pub const MAX_STABILITY_REL: f64 = 0.05;
    pub const MIN_STABILITY_FRAMES: usize = 4;
    /// Live frames (≈ 1.8 s) of which ≥ 70 % must be tonal before a drifting comb counts as an
    /// engine (GROUND_TRAFFIC) rather than speech (short voiced syllables with gaps).
    pub const TONAL_CONTINUITY_FRAMES: usize = 14;
    pub const MIN_TONAL_CONTINUITY: f64 = 0.7;
    /// Largest frame-to-frame f0 step (128 ms, octave-folded) that still counts as a glide, and
    /// the share of glide steps required: a revving engine glides, speech jumps.
    pub const MAX_FRAME_F0_STEP_REL: f64 = 0.06;
    pub const MIN_F0_SMOOTHNESS: f64 = 0.55;

    pub fn stability_limit_hz(f0: f64) -> f64 {
        MAX_STABILITY_HZ.max(MAX_STABILITY_REL * f0)
    }

    /// D-45: GROUND_TRAFFIC needs a clearly *drifting* f0: not steady (`1.4826·MAD >
    /// max(6 Hz, 5 %)`) **and** a robust excursion over ≈ 2 s (`p90 − p10`,
    /// [`super::F0Tracker::excursion_hz`]) above `max(12 Hz, 10 % of f0)`, at least half of it
    /// travelled in glides ([`MIN_GLIDE_SHARE`]). A drone with a little
    /// Doppler, speaker wobble or a not-yet-settled persistence f0 falls in the dead band between
    /// the two limits and stays CLEAR — it can never become traffic.
    /// D-45: an engine is a *sustained* source: its in-band level (80–3600 Hz) varies by
    /// ≤ 2.4 dB (p90 − p10 over ≈ 1.8 s) on every team traffic / drone clip, while speech —
    /// syllables and pauses — swings by tens of dB. GROUND_TRAFFIC requires a level swing ≤ this.
    pub const MAX_ENGINE_LEVEL_SWING_DB: f64 = 6.0;
    pub const MIN_TRAFFIC_DRIFT_HZ: f64 = 12.0;
    pub const MIN_TRAFFIC_DRIFT_REL: f64 = 0.10;

    /// D-45: share of the excursion that must be covered by frame-to-frame glides — the drift
    /// must be *continuous* (rpm sweep), not a jump.
    pub const MIN_GLIDE_SHARE: f64 = 0.5;

    pub fn traffic_drift_limit_hz(f0: f64) -> f64 {
        MIN_TRAFFIC_DRIFT_HZ.max(MIN_TRAFFIC_DRIFT_REL * f0)
    }
}

/// Temporal smoothing of the label (classification state machine, D-36).
pub mod hysteresis {
    /// EMA time constant of the per-class evidence share.
    pub const EMA_TAU_S: f64 = 0.6;
    /// Enter DRONE after this many consecutive DRONE frames (≈ 0.5 s) or a high smoothed share.
    pub const DRONE_ENTER_FRAMES: usize = 4;
    pub const DRONE_ENTER_P: f64 = 0.6;
    /// `--model` paths: leave DRONE only when the smoothed share fell below this **and** no
    /// DRONE evidence was seen for [`DRONE_HOLD_S`]. The baseline leaves DRONE only when the
    /// track lock ([`super::track_lock`]) has been lost for [`DRONE_HOLD_S`].
    pub const DRONE_EXIT_P: f64 = 0.25;
    pub const DRONE_HOLD_S: f64 = 2.0;
    pub const TRAFFIC_ENTER_FRAMES: usize = 4;
    pub const TRAFFIC_ENTER_P: f64 = 0.55;
    pub const TRAFFIC_EXIT_P: f64 = 0.3;
    pub const TRAFFIC_HOLD_S: f64 = 1.0;
}

/// DRONE **track lock** (D-40). Acquisition (entering DRONE) needs the full tonal + stability
/// evidence; *maintaining* DRONE only asks whether the locked comb is still there: ≥
/// `LOCK_MIN_HARMONICS` of `1×..24×` `locked_f0` (80–3600 Hz, f0 re-searched within ±8 % and
/// followed by a slow EMA for Doppler, never more than ±8 % from the acquisition f0) stand as
/// lines ≥ `LOCK_LINE_DB` above both of their spectral flanks and the calibrated room floor in a
/// strict persistence spectrum (per-bin 10th percentile of the last ≈ 2 s). Peaks anywhere else —
/// the presenter's voice, clip broadband noise — are ignored, so talking over the clip cannot
/// unlock it, while stopping the clip removes `m·locked_f0` from the persistence spectrum within
/// ≈ 0.3 s and releases DRONE after [`hysteresis::DRONE_HOLD_S`].
///
/// The continuously-averaged (EMA) spectrum is deliberately *not* used for the lock: continuous
/// speech lives in it and would keep a lock alive after the drone stopped.
pub mod track_lock {
    pub const LOCK_SEARCH_REL: f64 = 0.08;
    /// Per-bin quantile of the last ≈ 2 s used for the lock: a line must be present in ≈ 90 % of
    /// the frames. A drone under loud speech passes (speech only *adds* energy on its lines);
    /// speech syllables — even with short pauses — and a stopped clip do not.
    pub const LOCK_QUANTILE: f64 = 0.10;
    /// D-44: all harmonics up to 3.6 kHz count (a hall-played drone may only show h9–h15).
    pub const LOCK_MAX_HARMONIC: usize = super::COMB_SPAN;
    pub const LOCK_MIN_HARMONICS: u32 = 3;
    pub const LOCK_LINE_DB: f64 = 4.0;
    /// Flank offset for the line-contrast test: ±4 % of the harmonic frequency, at least 4 FFT
    /// bins (outside the Hann main lobe + pooling), at most 0.45·f0 (stay between harmonics).
    pub const LOCK_FLANK_REL: f64 = 0.04;
    pub const LOCK_FLANK_MIN_BINS: f64 = 4.0;
    pub const LOCK_FLANK_MAX_F0: f64 = 0.45;
    /// EMA weight of the re-searched f0 per frame (≈ 0.6 s time constant at 7.8 frames/s).
    pub const LOCK_F0_EMA: f64 = 0.2;
}

/// Result of one track-lock check.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct TrackLock {
    pub f0_hz: f64,
    pub harmonics: u32,
}

/// Count the harmonics of `f0` (±8 % search) present in the persistence spectrum `q`.
pub fn check_track_lock(
    q: &[f32],
    calibrated_floor_db: Option<&[f32]>,
    locked_f0: f64,
) -> Option<TrackLock> {
    use track_lock::*;
    let n = q.len();
    let idx = |hz: f64| ((hz / BIN_HZ).round() as usize).min(n.saturating_sub(1));
    let b_lo = idx(PEAK_LO_HZ).max(1);
    let b_hi = idx(PEAK_HI_HZ).min(n.saturating_sub(2));
    if n < 8 || b_hi <= b_lo || locked_f0 <= 0.0 {
        return None;
    }
    let db: Vec<f64> = q
        .iter()
        .map(|&p| 10.0 * f64::from(p).max(1e-14).log10())
        .collect();
    let cal = |b: usize| {
        calibrated_floor_db
            .and_then(|c| c.get(b / 2))
            .map_or(f64::NEG_INFINITY, |&c| f64::from(c))
    };
    // Mean dB over ±1 bin around `b` (a flank sample).
    let flank = |b: isize| -> f64 {
        let (a, z) = ((b - 1).max(0) as usize, ((b + 1) as usize).min(n - 1));
        db[a..=z].iter().sum::<f64>() / (z - a + 1) as f64
    };
    // → (lines present, summed excess dB, h-weighted Σ f_line / h, Σ h).
    let present = |f0: f64| -> (u32, f64, f64, f64) {
        let (mut count, mut excess, mut fsum, mut wsum) = (0u32, 0.0, 0.0, 0.0);
        for h in 1..=LOCK_MAX_HARMONIC {
            let f = h as f64 * f0;
            if !(PEAK_LO_HZ..=PEAK_HI_HZ).contains(&f) {
                continue;
            }
            let c = (f / BIN_HZ).round() as isize;
            let t = tolerance_bins(f);
            let Some((line, b)) = ((c - t).max(b_lo as isize)..=(c + t).min(b_hi as isize))
                .map(|b| (db[b as usize], b))
                .max_by(|x, y| x.0.total_cmp(&y.0))
            else {
                continue;
            };
            // A comb *line*, not a slope: above both flanks (a formant edge or broadband
            // speech is higher on one side) and above the calibrated room floor.
            let d = (LOCK_FLANK_REL * f / BIN_HZ)
                .clamp(LOCK_FLANK_MIN_BINS, LOCK_FLANK_MAX_F0 * f0 / BIN_HZ)
                .round() as isize;
            let sides = flank(b - d).max(flank(b + d));
            let over = (line - sides).min(line - cal(b as usize)) - LOCK_LINE_DB;
            if over >= 0.0 {
                count += 1;
                excess += over;
                fsum += b as f64 * BIN_HZ; // = h · (f_line / h)
                wsum += h as f64;
            }
        }
        (count, excess, fsum, wsum)
    };
    let step = F0_GRID_STEP_BINS * BIN_HZ;
    let mut f = locked_f0 * (1.0 - LOCK_SEARCH_REL);
    let mut best: Option<(u32, f64, f64)> = None;
    while f <= locked_f0 * (1.0 + LOCK_SEARCH_REL) {
        let (count, excess, fsum, wsum) = present(f);
        if best.is_none_or(|(c, e, _)| count > c || (count == c && excess > e + 1e-9)) {
            // Many grid candidates hit the same line bins: report the f0 the lines imply.
            best = Some((count, excess, if wsum > 0.0 { fsum / wsum } else { f }));
        }
        f += step;
    }
    best.filter(|&(c, _, _)| c >= LOCK_MIN_HARMONICS)
        .map(|(harmonics, _, f0_hz)| TrackLock { f0_hz, harmonics })
}

impl Model {
    pub fn version(&self) -> &str {
        match self {
            Model::Baseline => BASELINE_MODEL_VERSION,
            Model::Centroid(m) => &m.model_version,
            Model::LogReg(m) => &m.model_version,
        }
    }
}

const LABELS: [ClassificationLabel; 3] = [
    ClassificationLabel::Clear,
    ClassificationLabel::GroundTraffic,
    ClassificationLabel::Drone,
];

fn label_index(l: ClassificationLabel) -> usize {
    LABELS.iter().position(|&x| x == l).unwrap_or(0)
}

/// Per-frame internals of the baseline classifier, for offline diagnostics (D-45). Not published
/// on `/ws/live` (the contract DTO stays unchanged).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct FrameDebug {
    pub inst_f0: Option<f64>,
    pub inst_comb: f64,
    pub inst_harmonics: u32,
    pub pers_f0: Option<f64>,
    pub pers_comb: f64,
    pub pers_harmonics: u32,
    pub pers_harmonicity: f64,
    pub pers_tonal: bool,
    pub persist_spread_hz: f64,
    pub live_spread_hz: f64,
    pub continuity: f64,
    pub smoothness: f64,
    pub level_swing_db: f64,
    pub raw: Option<ClassificationLabel>,
    pub lock_harmonics: Option<u32>,
}

/// Live classifier for one node: per-frame physical evidence → hysteresis state machine.
///
/// Every published `Classification` still carries the six independent physical features; the
/// `score` is the smoothed share of recent frames that supported the published label — not a
/// fused risk score.
#[derive(Debug)]
pub struct LiveClassifier {
    pub model: Model,
    node_id: String,
    persistence: PersistenceBuffer,
    persist_f0: F0Tracker,
    live_f0: F0Tracker,
    tonal_recent: VecDeque<bool>,
    smooth_recent: VecDeque<bool>,
    prev_live_f0: Option<f64>,
    state: ClassificationLabel,
    /// EMA evidence share per class (CLEAR, GROUND_TRAFFIC, DRONE).
    share: [f64; 3],
    streak: (ClassificationLabel, usize),
    frames_since_drone: usize,
    frames_since_traffic: usize,
    /// D-40 track lock: fundamental of the comb that put us in DRONE (EMA-followed).
    locked_f0: Option<f64>,
    /// f0 at acquisition: the lock never wanders more than ±8 % from it.
    anchor_f0: f64,
    lock_f0: F0Tracker,
    frames_since_lock: usize,
    ema_alpha: f64,
    drone_hold_frames: usize,
    traffic_hold_frames: usize,
    /// In-band level (dB) of the last [`baseline::TONAL_CONTINUITY_FRAMES`] live frames (D-45).
    level_recent: VecDeque<f64>,
    debug: FrameDebug,
}

impl LiveClassifier {
    pub fn new(node_id: &str, model: Model) -> Self {
        let frame_s = HOP as f64 / f64::from(FS);
        Self {
            model,
            node_id: node_id.to_string(),
            persistence: PersistenceBuffer::default(),
            persist_f0: F0Tracker::default(),
            live_f0: F0Tracker::default(),
            tonal_recent: VecDeque::new(),
            smooth_recent: VecDeque::new(),
            prev_live_f0: None,
            state: ClassificationLabel::Clear,
            share: [1.0, 0.0, 0.0],
            streak: (ClassificationLabel::Clear, 0),
            frames_since_drone: usize::MAX / 2,
            frames_since_traffic: usize::MAX / 2,
            locked_f0: None,
            anchor_f0: 0.0,
            lock_f0: F0Tracker::default(),
            frames_since_lock: usize::MAX / 2,
            ema_alpha: 1.0 - (-frame_s / hysteresis::EMA_TAU_S).exp(),
            drone_hold_frames: (hysteresis::DRONE_HOLD_S / frame_s).round() as usize,
            traffic_hold_frames: (hysteresis::TRAFFIC_HOLD_S / frame_s).round() as usize,
            level_recent: VecDeque::new(),
            debug: FrameDebug::default(),
        }
    }

    /// Internals of the last observed frame (offline diagnostics only).
    pub fn last_debug(&self) -> &FrameDebug {
        &self.debug
    }

    /// Current (latched) label.
    pub fn state(&self) -> ClassificationLabel {
        self.state
    }

    /// Back-compat helper: one frame without a calibrated floor.
    pub fn classify_frame(&mut self, full_power: &[f32], active: bool) -> Classification {
        self.observe(full_power, None, active)
    }

    /// Feed **every** spectrum (7.8 frames/s). `active` = the live spectrum exceeds
    /// `median + k·MAD` in the analysis band (pot / UI slider); `calibrated_floor_db` = the DSP's
    /// 512-bin noise floor.
    pub fn observe(
        &mut self,
        full_power: &[f32],
        calibrated_floor_db: Option<&[f32]>,
        active: bool,
    ) -> Classification {
        self.persistence.push(full_power);
        let ready = self.persistence.len() >= PERSISTENCE_MIN_FRAMES;
        let q = ready.then(|| self.persistence.quantile_spectrum(PERSISTENCE_QUANTILE));
        let persistent: Vec<f32> = match &q {
            Some(q) => q
                .iter()
                .zip(full_power)
                .map(|(&q, &live)| live.min(PERSISTENCE_GATE_GAIN * q))
                .collect(),
            None => full_power.to_vec(),
        };
        let baseline = matches!(self.model, Model::Baseline);
        // Track lock (baseline only): checked while DRONE is latched, on the strict (q10)
        // persistence spectrum, around the locked fundamental only — the rest of the spectrum
        // (speech) is ignored. The k·MAD activity gate still applies: a lowered sensitivity
        // (pot / slider) releases the lock.
        let lock = match (baseline && active && ready, self.locked_f0) {
            (true, Some(f0)) => {
                let q_lock = self
                    .persistence
                    .quantile_spectrum(track_lock::LOCK_QUANTILE);
                check_track_lock(&q_lock, calibrated_floor_db, f0)
            }
            _ => None,
        };
        let (raw, mut features) = if baseline {
            self.baseline_evidence(full_power, &persistent, calibrated_floor_db, active, lock)
        } else {
            self.model_evidence(&persistent, active)
        };
        let was_drone = self.state == ClassificationLabel::Drone;
        let label = self.update_state(raw, baseline.then_some(lock.is_some()));
        if baseline {
            match (was_drone, label == ClassificationLabel::Drone, lock) {
                (_, false, _) => {
                    self.locked_f0 = None;
                    self.lock_f0 = F0Tracker::default();
                }
                (false, true, _) => {
                    // Lock on the comb that satisfied acquisition.
                    self.locked_f0 = self.persist_f0.median().or(features.f0_hz);
                    self.anchor_f0 = self.locked_f0.unwrap_or(0.0);
                    self.lock_f0 = self.persist_f0.clone();
                    self.frames_since_lock = 0;
                }
                (true, true, Some(l)) => {
                    use track_lock::*;
                    let f = self.locked_f0.unwrap_or(l.f0_hz);
                    let (lo, hi) = (
                        self.anchor_f0 * (1.0 - LOCK_SEARCH_REL),
                        self.anchor_f0 * (1.0 + LOCK_SEARCH_REL),
                    );
                    self.locked_f0 = Some((f + LOCK_F0_EMA * (l.f0_hz - f)).clamp(lo, hi));
                    self.lock_f0.push(Some(l.f0_hz));
                    // While locked, f0 / harmonic_count / f0_stability describe the locked comb.
                    features.f0_hz = self.locked_f0.map(|f| round_to(f, 2));
                    features.harmonic_count = l.harmonics;
                    features.f0_stability_hz = round_to(self.lock_f0.spread_hz(), 3);
                }
                (true, true, None) => {}
            }
        }
        Classification {
            node_id: self.node_id.clone(),
            label,
            score: round_to(self.share[label_index(label)].clamp(0.0, 1.0), 3),
            features,
            model_version: self.model.version().to_string(),
            lab_only: true,
            provenance: Provenance::Modeled,
            ui_label: Some(CLASSIFIER_LABEL.to_string()),
        }
    }

    /// Transparent physics rules on the live frame and the persistence spectrum.
    fn baseline_evidence(
        &mut self,
        live: &[f32],
        persistent: &[f32],
        floor: Option<&[f32]>,
        active: bool,
        lock: Option<TrackLock>,
    ) -> (ClassificationLabel, ClassificationFeatures) {
        use baseline::*;
        let inst = analyze_comb(live, floor);
        let pers = analyze_comb(persistent, floor);
        let inst_tonal = inst.is_tonal();
        let inst_engine = inst.is_engine_like();
        let pers_tonal = pers.is_tonal();
        let live_f0 = inst.f0_hz.filter(|_| inst_engine);
        self.live_f0.push(live_f0);
        self.persist_f0.push(pers.f0_hz.filter(|_| pers_tonal));
        // Engine continuity: an engine-like comb in most frames, with f0 moving smoothly from
        // frame to frame (a revving engine glides; speech jumps between syllables and pauses).
        let smooth = match (self.prev_live_f0, live_f0) {
            (Some(a), Some(b)) => {
                let r = b / a;
                [1.0, 2.0, 0.5]
                    .iter()
                    .any(|k| (r / k - 1.0).abs() <= MAX_FRAME_F0_STEP_REL)
            }
            _ => false,
        };
        self.prev_live_f0 = live_f0;
        for (ring, v) in [
            (&mut self.tonal_recent, inst_engine),
            (&mut self.smooth_recent, smooth),
        ] {
            if ring.len() == TONAL_CONTINUITY_FRAMES {
                ring.pop_front();
            }
            ring.push_back(v);
        }
        let frac = |ring: &VecDeque<bool>| {
            ring.iter().filter(|&&t| t).count() as f64 / TONAL_CONTINUITY_FRAMES as f64
        };
        let continuity = frac(&self.tonal_recent);
        let smoothness = frac(&self.smooth_recent);
        let level_swing_db = self.push_level(live);

        let steady = |t: &F0Tracker| {
            t.len() >= MIN_STABILITY_FRAMES
                && t.spread_hz() <= stability_limit_hz(t.median().unwrap_or(0.0))
        };
        let drifting = |t: &F0Tracker| {
            t.len() >= MIN_STABILITY_FRAMES
                && t.spread_hz() > stability_limit_hz(t.median().unwrap_or(0.0))
                && t.excursion_hz() > traffic_drift_limit_hz(t.median().unwrap_or(0.0))
                && t.glide_hz() >= MIN_GLIDE_SHARE * t.excursion_hz()
        };
        // A tonal persistent comb that is not (yet) clearly drifting is a drone candidate whose
        // f0 has not settled, and a held track lock is a drone: neither is ever traffic (D-45).
        let drone_candidate = pers_tonal && !drifting(&self.persist_f0);
        let raw = if !active {
            ClassificationLabel::Clear
        } else if pers_tonal && steady(&self.persist_f0) {
            ClassificationLabel::Drone
        } else if !drone_candidate
            && lock.is_none()
            && level_swing_db <= MAX_ENGINE_LEVEL_SWING_DB
            && continuity >= MIN_TONAL_CONTINUITY
            && smoothness >= MIN_F0_SMOOTHNESS
            && (drifting(&self.live_f0) || (pers_tonal && drifting(&self.persist_f0)))
        {
            ClassificationLabel::GroundTraffic
        } else {
            ClassificationLabel::Clear
        };

        self.debug = FrameDebug {
            inst_f0: inst.f0_hz,
            inst_comb: inst.comb_score,
            inst_harmonics: inst.harmonic_count,
            pers_f0: pers.f0_hz,
            pers_comb: pers.comb_score,
            pers_harmonics: pers.harmonic_count,
            pers_harmonicity: pers.harmonicity,
            pers_tonal,
            persist_spread_hz: self.persist_f0.spread_hz(),
            live_spread_hz: self.live_f0.spread_hz(),
            continuity,
            smoothness,
            level_swing_db,
            raw: Some(raw),
            lock_harmonics: lock.map(|l| l.harmonics),
        };

        let (src, tracker) = if lock.is_some() {
            // Track lock held: publish the locked comb's own f0 stability (D-40).
            (&pers, &self.lock_f0)
        } else if pers_tonal || !(inst_tonal || inst_engine) {
            (&pers, &self.persist_f0)
        } else {
            (&inst, &self.live_f0)
        };
        let features = ClassificationFeatures {
            f0_hz: src.f0_hz.map(|f| round_to(f, 2)),
            harmonic_count: src.harmonic_count,
            harmonicity: src.harmonicity,
            spectral_flatness: src.spectral_flatness,
            f0_stability_hz: round_to(tracker.spread_hz(), 3),
            band_ratio: src.band_ratio,
        };
        (raw, features)
    }

    /// Pushes this frame's 80–3600 Hz level and returns the robust level swing (p90 − p10, dB)
    /// over the last ≈ 1.8 s; `+∞` until the window is full (no traffic before that).
    fn push_level(&mut self, live: &[f32]) -> f64 {
        let lo = ((PEAK_LO_HZ / BIN_HZ).round() as usize).min(live.len());
        let hi = ((PEAK_HI_HZ / BIN_HZ).round() as usize).min(live.len());
        let p: f64 = live[lo..hi].iter().map(|&v| f64::from(v)).sum();
        if self.level_recent.len() == baseline::TONAL_CONTINUITY_FRAMES {
            self.level_recent.pop_front();
        }
        self.level_recent.push_back(10.0 * p.max(1e-14).log10());
        if self.level_recent.len() < baseline::TONAL_CONTINUITY_FRAMES {
            return f64::INFINITY;
        }
        let mut v: Vec<f64> = self.level_recent.iter().copied().collect();
        v.sort_unstable_by(f64::total_cmp);
        let at = |q: f64| v[(q * (v.len() - 1) as f64).round() as usize];
        at(0.9) - at(0.1)
    }

    /// `--model` (P3 logreg / centroid): P3-parity features (D-30) on the persistence spectrum.
    fn model_evidence(
        &mut self,
        persistent: &[f32],
        active: bool,
    ) -> (ClassificationLabel, ClassificationFeatures) {
        let ff = extract_frame_features(persistent);
        self.persist_f0.push(ff.f0_hz);
        let features = ClassificationFeatures {
            f0_hz: ff.f0_hz,
            harmonic_count: ff.harmonic_count,
            harmonicity: ff.harmonicity,
            spectral_flatness: ff.spectral_flatness,
            f0_stability_hz: round_to(self.persist_f0.spread_hz(), 3),
            band_ratio: ff.band_ratio,
        };
        let raw = if !active {
            ClassificationLabel::Clear
        } else {
            match &self.model {
                Model::Centroid(m) => m.predict(&features).0,
                Model::LogReg(m) => m.predict(&features).0,
                Model::Baseline => ClassificationLabel::Clear,
            }
        };
        (raw, features)
    }

    /// EMA evidence share + entry confirmation + exit hysteresis + minimum dwell.
    ///
    /// `track_lock`: `Some(held)` for the baseline (D-40) — DRONE is then maintained only by the
    /// track lock and released [`hysteresis::DRONE_HOLD_S`] after it was last held; `None` for
    /// `--model` paths (share + hold hysteresis as in D-36).
    fn update_state(
        &mut self,
        raw: ClassificationLabel,
        track_lock: Option<bool>,
    ) -> ClassificationLabel {
        use hysteresis::*;
        use ClassificationLabel::{Clear, Drone, GroundTraffic};
        let i = label_index(raw);
        for (j, p) in self.share.iter_mut().enumerate() {
            let target = if j == i { 1.0 } else { 0.0 };
            *p += self.ema_alpha * (target - *p);
        }
        if self.streak.0 == raw {
            self.streak.1 += 1;
        } else {
            self.streak = (raw, 1);
        }
        self.frames_since_drone = if raw == Drone {
            0
        } else {
            self.frames_since_drone.saturating_add(1)
        };
        self.frames_since_traffic = if raw == GroundTraffic {
            0
        } else {
            self.frames_since_traffic.saturating_add(1)
        };
        if track_lock.unwrap_or(raw == Drone) {
            self.frames_since_lock = 0;
        } else {
            self.frames_since_lock = self.frames_since_lock.saturating_add(1);
        }
        let drone_held = match track_lock {
            Some(_) => self.frames_since_lock < self.drone_hold_frames,
            None => {
                self.share[2] >= DRONE_EXIT_P || self.frames_since_drone < self.drone_hold_frames
            }
        };
        let [_, p_traffic, p_drone] = self.share;
        let drone_enter =
            (raw == Drone && self.streak.1 >= DRONE_ENTER_FRAMES) || p_drone >= DRONE_ENTER_P;
        let traffic_enter = (raw == GroundTraffic && self.streak.1 >= TRAFFIC_ENTER_FRAMES)
            || p_traffic >= TRAFFIC_ENTER_P;
        self.state = match self.state {
            Drone if drone_held => Drone,
            Drone if traffic_enter => GroundTraffic,
            Drone => Clear,
            GroundTraffic if drone_enter => Drone,
            GroundTraffic
                if p_traffic >= TRAFFIC_EXIT_P
                    || self.frames_since_traffic < self.traffic_hold_frames =>
            {
                GroundTraffic
            }
            GroundTraffic => Clear,
            Clear if drone_enter => Drone,
            Clear if traffic_enter => GroundTraffic,
            Clear => Clear,
        };
        self.state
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

    // ── D-36 wideband / persistence / hysteresis tests ─────────────────────────────────────

    /// Coherent harmonic comb on a (possibly time-varying) f0: `(harmonic, amplitude)` pairs.
    fn comb(
        f0: impl Fn(f32) -> f32,
        harmonics: &[(usize, f32)],
        secs: f32,
        noise: f32,
        seed: u64,
    ) -> Vec<f32> {
        let two_pi = 2.0 * std::f32::consts::PI;
        let mut phase = 0.0f32;
        let mut seed = seed;
        (0..(secs * FS) as usize)
            .map(|i| {
                let t = i as f32 / FS;
                phase = (phase + two_pi * f0(t) / FS) % two_pi;
                let x: f32 = harmonics
                    .iter()
                    .map(|&(h, a)| a * (h as f32 * phase).sin())
                    .sum();
                seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
                x + ((seed >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * noise
            })
            .collect()
    }

    fn add(a: &mut [f32], b: &[f32]) {
        for (x, y) in a.iter_mut().zip(b) {
            *x += y;
        }
    }

    /// Calibrate the DSP on `calib`, then classify every frame of `sig` exactly like the live
    /// pipeline (calibrated floor + `k·MAD` activity gate).
    fn pipeline(calib: &[f32], sig: &[f32]) -> Vec<Classification> {
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        dsp.start_calibration(calib.len() as f32 / FS - 0.5);
        dsp.push_samples(calib);
        assert!(!dsp.is_calibrating());
        let mut c = LiveClassifier::new("N07", Model::Baseline);
        dsp.push_samples(sig)
            .iter()
            .map(|o| {
                c.observe(
                    &o.full_power,
                    Some(&o.noise_floor_db),
                    o.active_bins >= crate::dsp::ACTIVE_MIN_BINS,
                )
            })
            .collect()
    }

    fn labels(cs: &[Classification]) -> Vec<ClassificationLabel> {
        cs.iter().map(|c| c.label).collect()
    }

    fn transitions(ls: &[ClassificationLabel]) -> usize {
        ls.windows(2).filter(|w| w[0] != w[1]).count()
    }

    fn quiet(secs: f32, seed: u64) -> Vec<f32> {
        comb(|_| 0.0, &[], secs, 0.01, seed)
    }

    fn frames_for(secs: f32) -> usize {
        (secs * DspEngine::frames_per_second()).round() as usize
    }

    #[test]
    fn wideband_drone_combs_above_650_hz_are_drone() {
        // f0 400 Hz, harmonics to 2800 Hz; f0 750 Hz, harmonics to 3000 Hz (old code: GROUND_TRAFFIC
        // or CLEAR — peaks stopped at 1.2 kHz, HPS at 500 Hz, DRONE capped at f0 ≤ 300 Hz).
        for (f0, n_h) in [(400.0f32, 7usize), (750.0, 4)] {
            let h: Vec<(usize, f32)> = (1..=n_h).map(|h| (h, 0.12 / (h as f32).sqrt())).collect();
            let out = pipeline(&quiet(4.5, 3), &comb(|_| f0, &h, 5.0, 0.01, 11));
            let tail = &out[frames_for(1.5)..];
            assert!(
                tail.iter().all(|c| c.label == ClassificationLabel::Drone),
                "f0 {f0}: {:?}",
                labels(tail)
            );
            let last = out.last().unwrap();
            last.validate().unwrap();
            let est = last.features.f0_hz.unwrap();
            assert!(
                (est - f64::from(f0)).abs() < 0.01 * f64::from(f0),
                "f0 {f0} → {est}"
            );
            assert!(
                last.features.harmonic_count >= n_h as u32 - 1,
                "{:?}",
                last.features
            );
        }
    }

    #[test]
    fn speaker_replayed_drone_with_attenuated_fundamental_is_drone() {
        // Small speaker: 110 Hz fundamental −25 dB, harmonics 220–2420 Hz carry the energy.
        let mut h = vec![(1usize, 0.1 * 10f32.powf(-25.0 / 20.0))];
        h.extend((2..=22).map(|k| (k, 0.1 / (k as f32).sqrt())));
        let out = pipeline(&quiet(4.5, 5), &comb(|_| 110.0, &h, 5.0, 0.01, 13));
        let tail = &out[frames_for(1.5)..];
        assert!(
            tail.iter().all(|c| c.label == ClassificationLabel::Drone),
            "{:?}",
            labels(tail)
        );
        let est = out.last().unwrap().features.f0_hz.unwrap();
        assert!(
            (est - 110.0).abs() < 1.5,
            "comb must lock on 110 Hz, not an octave: {est}"
        );
    }

    /// Speech-like bursts: 120–350 ms syllables, gliding pitch 110–230 Hz, three formants.
    fn speech_bursts(secs: f32, gain: f32, seed: u64) -> Vec<f32> {
        let n = (secs * FS) as usize;
        let mut out = vec![0.0f32; n];
        let mut rng = seed;
        let mut next = |m: u64| {
            rng = rng
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            (rng >> 33) % m
        };
        let formant = |f: f32| -> f32 {
            [(500.0f32, 120.0f32), (1_500.0, 200.0), (2_500.0, 250.0)]
                .iter()
                .map(|&(c, bw)| (-((f - c) / bw).powi(2)).exp())
                .sum::<f32>()
                + 0.05
        };
        let mut start = 0usize;
        while start < n {
            let len = (0.12 + next(230) as f32 / 1_000.0) * FS;
            let v0 = 110.0 + next(120) as f32;
            let glide = 1.0 + (next(40) as f32 - 20.0) / 100.0;
            let mut phase = 0.0f32;
            for i in 0..len as usize {
                let idx = start + i;
                if idx >= n {
                    break;
                }
                let u = i as f32 / len;
                let f0 = v0 * (1.0 + (glide - 1.0) * u);
                phase =
                    (phase + 2.0 * std::f32::consts::PI * f0 / FS) % (2.0 * std::f32::consts::PI);
                let env = (std::f32::consts::PI * u).sin();
                let mut x = 0.0;
                let mut h = 1;
                while h as f32 * f0 < 3_000.0 {
                    x += formant(h as f32 * f0) * (h as f32 * phase).sin();
                    h += 1;
                }
                out[idx] += gain * env * x;
            }
            start += (len + (0.15 + next(250) as f32 / 1_000.0) * FS) as usize;
        }
        out
    }

    #[test]
    fn drone_with_overlaid_speech_never_flickers_and_speech_alone_is_not_drone() {
        let h: Vec<(usize, f32)> = (1..=8).map(|k| (k, 0.15 / k as f32)).collect();
        let mut sig = comb(|_| 110.0, &h, 10.0, 0.01, 17);
        let speech = speech_bursts(10.0, 0.08, 23);
        add(&mut sig, &speech);
        let out = pipeline(&quiet(4.5, 7), &sig);
        let ls = labels(&out);
        let first = ls
            .iter()
            .position(|&l| l == ClassificationLabel::Drone)
            .expect("drone under speech must be detected");
        assert!(first <= frames_for(1.5), "slow lock-on: frame {first}");
        assert!(
            ls[first..].iter().all(|&l| l == ClassificationLabel::Drone),
            "flicker under speech: {:?}",
            &ls[first..]
        );
        assert!(transitions(&ls) <= 1, "{ls:?}");

        // Talking over an empty room never latches DRONE.
        let mut talk = quiet(10.0, 29);
        add(&mut talk, &speech);
        let ls = labels(&pipeline(&quiet(4.5, 31), &talk));
        assert!(!ls.contains(&ClassificationLabel::Drone), "{ls:?}");
        let clear = ls
            .iter()
            .filter(|&&l| l == ClassificationLabel::Clear)
            .count();
        assert!(
            clear * 10 >= ls.len() * 9,
            "speech alone should stay CLEAR: {ls:?}"
        );
    }

    #[test]
    fn revving_vehicle_is_ground_traffic_and_noise_or_silence_is_clear() {
        let h: Vec<(usize, f32)> = (1..=6).map(|k| (k, 0.2 / k as f32)).collect();
        let car = pipeline(
            &quiet(4.5, 37),
            &comb(|t| 90.0 + 30.0 * t, &h, 4.0, 0.01, 41),
        );
        let ls = labels(&car);
        assert!(!ls.contains(&ClassificationLabel::Drone), "{ls:?}");
        assert_eq!(
            *ls.last().unwrap(),
            ClassificationLabel::GroundTraffic,
            "{ls:?}"
        );
        assert!(car.last().unwrap().features.harmonic_count >= 3);

        let noise = run(&harmonic(|_| 0.0, 0, 3.0, 0.5), Model::Baseline);
        assert!(noise.iter().all(|c| c.label == ClassificationLabel::Clear));
        let silence = run(&vec![0.0; (3.0 * FS) as usize], Model::Baseline);
        assert!(silence
            .iter()
            .all(|c| c.label == ClassificationLabel::Clear));
    }

    #[test]
    fn drone_latches_then_releases_to_clear_after_the_hold() {
        let h: Vec<(usize, f32)> = (1..=6).map(|k| (k, 0.2 / k as f32)).collect();
        let mut sig = comb(|_| 140.0, &h, 5.0, 0.01, 43);
        sig.extend(quiet(5.0, 47));
        let ls = labels(&pipeline(&quiet(4.5, 53), &sig));
        let on = frames_for(5.0);
        assert!(
            ls[frames_for(1.5)..on]
                .iter()
                .all(|&l| l == ClassificationLabel::Drone),
            "{:?}",
            &ls[..on]
        );
        let release = ls[on..]
            .iter()
            .position(|&l| l == ClassificationLabel::Clear)
            .expect("must release");
        // D-40: lock lost within ≈ 0.3 s of the stop (q10 persistence), then DRONE_HOLD_S = 2 s.
        assert!(
            (frames_for(2.0)..=frames_for(2.6)).contains(&release),
            "released after {release} frames"
        );
        assert!(ls[on + release..]
            .iter()
            .all(|&l| l == ClassificationLabel::Clear));
    }

    #[test]
    fn comb_refines_f0_below_one_fft_bin() {
        let h: Vec<(usize, f32)> = (1..=8).map(|k| (k, 0.2 / k as f32)).collect();
        let frames = engine_frames(&comb(|_| 113.3, &h, 1.0, 0.005, 59));
        let a = analyze_comb(&frames.last().unwrap().full_power, None);
        assert!(a.is_tonal(), "{a:?}");
        let f0 = a.f0_hz.unwrap();
        assert!((f0 - 113.3).abs() < 0.5, "{f0} (bin = {BIN_HZ} Hz)");
    }

    #[test]
    fn f0_tracker_tolerates_dropouts_and_octave_jumps() {
        let mut t = F0Tracker::default();
        for i in 0..8 {
            t.push(Some(110.0 + 0.3 * (i % 3) as f64));
        }
        for _ in 0..F0_GRACE_FRAMES {
            t.push(None);
        }
        assert_eq!(t.len(), 8, "short dropout must not reset the history");
        t.push(Some(220.4)); // octave error
        t.push(Some(55.1)); // sub-octave error
        t.push(Some(160.0)); // genuine outlier
        assert_eq!(t.len(), 11);
        assert!(t.spread_hz() < 1.0, "{}", t.spread_hz());
        for _ in 0..=F0_GRACE_FRAMES {
            t.push(None);
        }
        assert!(t.is_empty(), "a sustained loss resets the history");
    }

    // ── D-40 acquisition vs. track-lock tests ──────────────────────────────────────────────────

    fn rms(v: &[f32]) -> f32 {
        (v.iter().map(|x| x * x).sum::<f32>() / v.len().max(1) as f32).sqrt()
    }

    /// Speech bursts scaled so the *voiced* samples are `db_over` louder (RMS) than `reference`.
    fn loud_speech(secs: f32, reference_rms: f32, db_over: f32, seed: u64) -> Vec<f32> {
        let mut s = speech_bursts(secs, 1.0, seed);
        let voiced: Vec<f32> = s.iter().copied().filter(|x| x.abs() > 1e-4).collect();
        let g = reference_rms * 10f32.powf(db_over / 20.0) / rms(&voiced);
        s.iter_mut().for_each(|x| *x *= g);
        s
    }

    /// A real drone clip replayed through a speaker: 110 Hz comb with ± 4 % Doppler / rpm
    /// wobble (period 10 s) plus the clip's own broadband (propeller-wash / recording) noise,
    /// which puts extra peaks between the harmonics — the room condition that unlocked D-36.
    fn doppler_drone_clip(secs: f32, seed: u64) -> Vec<f32> {
        let h: Vec<(usize, f32)> = (1..=8).map(|k| (k, 0.004 / (k as f32).sqrt())).collect();
        let mut sig = comb(
            |t| 110.0 * (1.0 + 0.04 * (2.0 * std::f32::consts::PI * t / 10.0).sin()),
            &h,
            secs,
            0.01,
            seed,
        );
        let (mut rng, mut lp) = (seed ^ 0x5eed, 0.0f32);
        for x in sig.iter_mut() {
            rng = rng.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            let w = ((rng >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * 0.04;
            lp = 0.7 * lp + 0.3 * w; // gently low-passed broadband noise
            *x += lp;
        }
        sig
    }

    #[test]
    fn track_lock_holds_drone_under_loud_speech_and_releases_when_drone_stops() {
        let fps = DspEngine::frames_per_second();
        let drone_s = 15.0;
        let total_s = 20.0;
        let mut sig = doppler_drone_clip(drone_s, 61);
        sig.extend(quiet(total_s - drone_s, 67));
        let drone_rms = rms(&sig[..(drone_s * FS) as usize]);
        // Presenter talks +15 dB over the speaker: 8 s continuously over the clip (0–8 s), and
        // again from 13 s on — across the moment the clip stops, until the end.
        let speech = loud_speech(total_s, drone_rms, 15.0, 71);
        for (i, (x, v)) in sig.iter_mut().zip(&speech).enumerate() {
            let t = i as f32 / FS;
            if !(8.0..13.0).contains(&t) {
                *x += v;
            }
        }
        assert!(
            sig.iter().all(|x| x.abs() < 0.99),
            "test signal must not clip"
        );
        let out = pipeline(&quiet(4.5, 73), &sig);
        let ls = labels(&out);
        for c in &out {
            c.validate().unwrap();
            assert!(c.lab_only);
        }
        let first = ls
            .iter()
            .position(|&l| l == ClassificationLabel::Drone)
            .expect("drone under +15 dB speech must be acquired");
        assert!(
            (first as f32) < 2.0 * fps,
            "acquisition took {:.2} s",
            first as f32 / fps
        );
        let stop = frames_for(drone_s);
        assert!(
            ls[first..stop]
                .iter()
                .all(|&l| l == ClassificationLabel::Drone),
            "track lock dropped under speech: {:?}",
            &ls[first..stop]
        );
        let release = ls[stop..]
            .iter()
            .position(|&l| l == ClassificationLabel::Clear)
            .expect("must release to CLEAR while the presenter keeps talking");
        let release_s = release as f32 / fps;
        assert!(
            (1.5..=3.0).contains(&release_s),
            "released {release_s:.2} s after the drone stopped"
        );
        assert!(
            !ls[stop + release..].contains(&ClassificationLabel::Drone),
            "speech alone re-entered DRONE: {:?}",
            &ls[stop + release..]
        );
    }

    #[test]
    fn loud_speech_alone_never_enters_drone() {
        for seed in [79u64, 83, 89] {
            let reference = rms(&doppler_drone_clip(2.0, 1));
            let mut talk = quiet(10.0, seed + 1);
            add(&mut talk, &loud_speech(10.0, reference, 15.0, seed));
            let ls = labels(&pipeline(&quiet(4.5, seed + 2), &talk));
            assert!(
                !ls.contains(&ClassificationLabel::Drone),
                "seed {seed}: {ls:?}"
            );
        }
    }

    #[test]
    fn sixty_second_moderate_drone_is_never_absorbed_into_the_floor() {
        // A speaker-replayed clip at moderate volume (two strong lines, 260 / 390 Hz, ≈ 18 dB over
        // the room floor, ±1 % rpm wobble) for 60 s — once with the pot at k = 3 and once
        // desensitised to k = 6, where the drone sits *below* the detection threshold. D-36 let
        // the k = 6 case be learned as room noise within ~5 s.
        for k in [3.0f32, 6.0] {
            let mut dsp = DspEngine::new(ClipRule::Symmetric);
            dsp.set_k(k);
            dsp.start_calibration(4.0);
            dsp.push_samples(&quiet(4.5, 97));
            let floor0 = dsp.band_floor_mean_db().unwrap();
            let lines = [(2usize, 0.0015f32), (3, 0.0011)];
            let wobble =
                |t: f32| 130.0 * (1.0 + 0.01 * (2.0 * std::f32::consts::PI * t / 7.0).sin());
            let outs = dsp.push_samples(&comb(wobble, &lines, 60.0, 0.01, 101));
            let last = outs.last().unwrap();
            for f in [260.0f32, 390.0] {
                let b = crate::dsp::hz_to_bin(f);
                let line = last.magnitudes_db[b.saturating_sub(1)..=b + 1]
                    .iter()
                    .copied()
                    .fold(f32::MIN, f32::max);
                let floor = last.noise_floor_db[b];
                assert!(
                    floor < line - 12.0,
                    "k {k}: {f} Hz absorbed after 60 s: floor {floor} vs line {line}"
                );
                assert!(
                    (floor - floor0).abs() < 3.0,
                    "k {k}: floor moved to {floor}"
                );
            }
            assert!(
                (dsp.band_floor_mean_db().unwrap() - floor0).abs() < 0.5,
                "k {k}: band floor drifted"
            );
            // Turning the pot back to k = 3 immediately shows the drone as active.
            dsp.set_k(3.0);
            let more = dsp.push_samples(&comb(wobble, &lines, 1.0, 0.01, 103));
            assert!(
                more.last().unwrap().active_bins >= crate::dsp::ACTIVE_MIN_BINS,
                "k {k}: drone invisible after 60 s"
            );
        }
    }

    // ── D-44 noisy hackathon hall ─────────────────────────────────────────────────────────────

    /// Deterministic LCG in [0, 1).
    fn lcg(seed: &mut u64) -> f32 {
        *seed = seed
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (*seed >> 40) as f32 / (1u64 << 24) as f32
    }

    /// Hall babble: `talkers` overlapping voices (syllables 80–300 ms, gliding f0 90–260 Hz,
    /// moving formants) + speech-shaped noise, with a slow ±8 dB level swing like a crowd.
    fn hall_babble(secs: f32, talkers: usize, gain: f32, seed: u64) -> Vec<f32> {
        let n = (secs * FS) as usize;
        let mut out = vec![0.0f32; n];
        let mut rng = seed;
        let two_pi = 2.0 * std::f32::consts::PI;
        for _ in 0..talkers {
            let level = 0.4 + 0.6 * lcg(&mut rng);
            let mut start = (lcg(&mut rng) * 0.4 * FS) as usize;
            while start < n {
                let len = ((0.08 + 0.22 * lcg(&mut rng)) * FS) as usize;
                let f_start = 90.0 + 170.0 * lcg(&mut rng);
                let glide = 0.85 + 0.3 * lcg(&mut rng);
                let formants = [
                    (300.0 + 600.0 * lcg(&mut rng), 110.0f32),
                    (900.0 + 1600.0 * lcg(&mut rng), 180.0),
                    (2300.0 + 1000.0 * lcg(&mut rng), 260.0),
                ];
                let mut phase = 0.0f32;
                for i in 0..len.min(n - start) {
                    let u = i as f32 / len as f32;
                    let f0 = f_start * (1.0 + (glide - 1.0) * u);
                    phase = (phase + two_pi * f0 / FS) % two_pi;
                    let env = (std::f32::consts::PI * u).sin();
                    let mut x = 0.0;
                    let mut h = 1;
                    while (h as f32) * f0 < 3_800.0 {
                        let fh = h as f32 * f0;
                        let g: f32 = formants
                            .iter()
                            .map(|&(c, bw)| (-((fh - c) / bw).powi(2)).exp())
                            .sum::<f32>()
                            + 0.04;
                        x += g / (1.0 + fh / 800.0) * (h as f32 * phase).sin();
                        h += 1;
                    }
                    out[start + i] += level * env * x;
                }
                start += len + ((0.03 + 0.17 * lcg(&mut rng)) * FS) as usize;
            }
        }
        // Speech-shaped noise floor (one-pole low-passed white noise) + crowd level swing.
        let mut lp = 0.0f32;
        for (i, x) in out.iter_mut().enumerate() {
            lp += 0.25 * ((lcg(&mut rng) - 0.5) - lp);
            let t = i as f32 / FS;
            let swing_db =
                8.0 * (two_pi * 0.17 * t).sin() * (0.6 + 0.4 * (two_pi * 0.031 * t).sin());
            *x = (*x * 0.12 + lp * 0.9) * gain * 10f32.powf(swing_db / 20.0);
        }
        out
    }

    /// The speaker-played drone seen in the hall recording: f0 ≈ 199 Hz with its energy in
    /// harmonics 9–15 (1.8–3 kHz) and the low harmonics buried under the crowd.
    fn hall_drone(secs: f32, amp: f32, seed: u64) -> Vec<f32> {
        let h: Vec<(usize, f32)> = (1..=17)
            .map(|k| {
                let emph = (-((k as f32 - 12.0) / 3.0).powi(2)).exp();
                (k, amp * (0.08 + emph))
            })
            .collect();
        comb(
            |t| 199.0 * (1.0 + 0.004 * (0.7 * t).sin()),
            &h,
            secs,
            0.0,
            seed,
        )
    }

    /// Visible line excess (dB): how far the drone's harmonics 10–14 stand above the hall on the
    /// live (EMA) spectrum — median over frames of mag(babble + drone) − mag(babble) at the lines.
    fn hall_line_snr_db(babble: &[f32], drone: &[f32]) -> f32 {
        let n = babble.len().min(drone.len());
        let mut mixed = babble[..n].to_vec();
        add(&mut mixed, &drone[..n]);
        let a = DspEngine::new(ClipRule::Symmetric).push_samples(&babble[..n]);
        let b = DspEngine::new(ClipRule::Symmetric).push_samples(&mixed);
        let mut ex: Vec<f32> = Vec::new();
        for (x, y) in a.iter().zip(&b).skip(8) {
            for h in 10..=14 {
                let bin = crate::dsp::hz_to_bin(199.0 * h as f32);
                ex.push(y.magnitudes_db[bin] - x.magnitudes_db[bin]);
            }
        }
        ex.sort_by(f32::total_cmp);
        ex[ex.len() / 2]
    }

    /// D-44 hackathon-hall scenario (shape taken from the hall recording): strong babble with a
    /// ±8 dB crowd swing during calibration and 15 s of ambient → no DRONE; a speaker-played drone
    /// whose lines stand ≈ +8 dB above the hall → DRONE within 2 s and latched without a single
    /// drop; drone stops while the crowd keeps talking → CLEAR within ~3 s and stays CLEAR.
    #[test]
    fn noisy_hall_babble_never_alarms_drone_locks_fast_and_releases_cleanly() {
        let amp = 0.035;
        let excess = hall_line_snr_db(&hall_babble(12.0, 10, 1.0, 7), &hall_drone(12.0, amp, 1));
        assert!((7.0..=10.0).contains(&excess), "line excess {excess:.1} dB");

        let calib = hall_babble(6.0, 10, 1.0, 101);
        let mut sig = hall_babble(35.0, 10, 1.0, 202);
        let drone = hall_drone(12.0, amp, 303);
        let on = (15.0 * FS) as usize;
        add(&mut sig[on..on + drone.len()], &drone);
        let ls = labels(&pipeline(&calib, &sig));

        let (f_on, f_off) = (frames_for(15.0), frames_for(27.0));
        assert!(
            !ls[..f_on].contains(&ClassificationLabel::Drone),
            "false DRONE on hall ambient: {:?}",
            &ls[..f_on]
        );
        let first = ls[f_on..]
            .iter()
            .position(|&l| l == ClassificationLabel::Drone)
            .expect("drone in the hall must be detected");
        assert!(first <= frames_for(2.0), "slow lock-on: {first} frames");
        let held = &ls[f_on + first..f_off];
        assert!(
            held.iter().all(|&l| l == ClassificationLabel::Drone),
            "DRONE dropped in the hall: {held:?}"
        );
        let release = ls[f_off..]
            .iter()
            .position(|&l| l == ClassificationLabel::Clear)
            .expect("must release when the drone stops");
        assert!(
            release <= frames_for(3.0),
            "released after {release} frames"
        );
        assert!(
            ls[f_off + release..]
                .iter()
                .all(|&l| l == ClassificationLabel::Clear),
            "{:?}",
            &ls[f_off + release..]
        );
    }

    /// D-45 replica of the real hall recording, built in the spectral domain from numbers
    /// measured on the clip (no audio kept): a ≈ 97.5 Hz piston series h1–h36 whose median line
    /// prominence per harmonic is [`REAL_HALL_PROMINENCE_DB`] — even harmonics 12–20 dB, odd ones
    /// only 4–11 dB (around the 8 dB peak threshold) — on the hall's tilted floor, ±4 dB per line
    /// and frame, f0 drifting 94–101 Hz (±3.6 %). Before D-45 the weak odd lines sat on the 2×
    /// comb's "between" positions and diluted the 1× comb, so a 3-line comb at 10× f0 (h10, h20,
    /// h30 ≈ 0.98 / 1.95 / 2.93 kHz) won; f0 jumped 98 ↔ 196 ↔ 980 ↔ 1090 Hz, blocked acquisition
    /// and read as a revving engine (GROUND_TRAFFIC).
    const REAL_HALL_PROMINENCE_DB: [f64; 36] = [
        5.7, 15.0, 3.5, 11.9, 6.1, 14.6, 9.0, 16.6, 11.6, 18.9, 11.3, 12.3, 8.0, 11.0, 9.2, 13.9,
        9.6, 19.9, 9.9, 17.6, 9.8, 14.4, 8.4, 13.2, 8.6, 13.9, 9.4, 12.2, 10.0, 11.6, 9.3, 10.5,
        7.4, 10.5, 6.2, 7.9,
    ];

    struct SpectrumRng(u64);

    impl SpectrumRng {
        fn uniform(&mut self) -> f64 {
            self.0 = self
                .0
                .wrapping_mul(6_364_136_223_846_793_005)
                .wrapping_add(1_442_695_040_888_963_407);
            ((self.0 >> 11) as f64 + 0.5) / (1u64 << 53) as f64
        }

        fn gauss(&mut self) -> f64 {
            (0..4).map(|_| self.uniform() - 0.5).sum::<f64>() * 3.0f64.sqrt()
        }
    }

    /// One full-resolution power frame of the measured hall: tilted floor (≈ −10 dB at 100 Hz →
    /// −46 dB at 3.6 kHz, like the clip's ambient) with χ²(2) periodogram scatter, a few random
    /// babble peaks, and — when `f0` is given — the replica drone lines.
    fn real_hall_frame(rng: &mut SpectrumRng, f0: Option<f64>) -> Vec<f32> {
        let n = 1025;
        let floor_db =
            |f: f64| -10.0 - 25.0 * (f / 1000.0).min(1.0) - 12.0 * (f - 1000.0).max(0.0) / 2600.0;
        let mut p: Vec<f64> = (0..n)
            .map(|b| 10f64.powf(floor_db(b as f64 * BIN_HZ) / 10.0) * -rng.uniform().ln())
            .collect();
        let line = |p: &mut Vec<f64>, f: f64, prom_db: f64| {
            let c = f / BIN_HZ;
            let (i, frac) = (c.floor() as usize, c - c.floor());
            if i + 1 < n {
                let lp = 10f64.powf((floor_db(f) + prom_db) / 10.0);
                p[i] += lp * (1.0 - frac);
                p[i + 1] += lp * frac;
            }
        };
        for _ in 0..6 {
            let f = 150.0 + 3_300.0 * rng.uniform();
            let prom = 8.0 + 10.0 * rng.uniform();
            line(&mut p, f, prom);
        }
        if let Some(f0) = f0 {
            for (m, &prom) in REAL_HALL_PROMINENCE_DB.iter().enumerate() {
                let f = (m + 1) as f64 * f0;
                if f < 3_600.0 {
                    let jitter = 4.0 * rng.gauss();
                    line(&mut p, f, prom + jitter);
                }
            }
        }
        p.into_iter().map(|v| v as f32).collect()
    }

    #[test]
    fn real_hall_drone_with_even_harmonics_and_doppler_is_never_ground_traffic() {
        let fps = f64::from(DspEngine::frames_per_second());
        let (amb_s, drone_s, tail_s) = (5.0, 20.0, 5.0);
        let (n_on, n_off) = ((amb_s * fps) as usize, ((amb_s + drone_s) * fps) as usize);
        let n_all = ((amb_s + drone_s + tail_s) * fps) as usize;
        for seed in [606u64, 707, 808] {
            let mut rng = SpectrumRng(seed);
            let mut c = LiveClassifier::new("N07", Model::Baseline);
            let ls: Vec<ClassificationLabel> = (0..n_all)
                .map(|i| {
                    let t = (i as f64 - n_on as f64) / fps;
                    let f0 = (n_on..n_off).contains(&i).then(|| {
                        97.5 * (1.0 + 0.036 * (2.0 * std::f64::consts::PI * t / 14.0).sin())
                    });
                    c.observe(&real_hall_frame(&mut rng, f0), None, true).label
                })
                .collect();
            assert!(
                ls[..n_on].iter().all(|&l| l == ClassificationLabel::Clear),
                "seed {seed}: false alarm on hall ambient: {:?}",
                &ls[..n_on]
            );
            assert!(
                !ls.contains(&ClassificationLabel::GroundTraffic),
                "seed {seed}: drone stolen by GROUND_TRAFFIC: {ls:?}"
            );
            let first = ls[n_on..]
                .iter()
                .position(|&l| l == ClassificationLabel::Drone)
                .expect("real-hall drone must be detected");
            // Real clip: DRONE 1.3 s after the drone started. The replica is harsher (random babble
            // peaks, ±4 dB per line and frame): 2.2–2.4 s, bounded by the persistence fill (the
            // comb must be present in 75 % of the last ≈ 2 s — the D-40 speech guard).
            // Before D-45: ≈ 13 s.
            assert!(
                first as f64 <= 2.5 * fps,
                "seed {seed}: slow lock-on: {first} frames"
            );
            let held = &ls[n_on + first..n_off];
            assert!(
                held.iter().all(|&l| l == ClassificationLabel::Drone),
                "seed {seed}: DRONE dropped: {held:?}"
            );
            let release = ls[n_off..]
                .iter()
                .position(|&l| l == ClassificationLabel::Clear)
                .expect("must release when the drone stops");
            assert!(
                release as f64 <= 3.0 * fps,
                "seed {seed}: released after {release} frames"
            );
            assert!(ls[n_off + release..]
                .iter()
                .all(|&l| l == ClassificationLabel::Clear));
        }
    }

    #[test]
    fn harmonic_picks_of_one_series_fold_into_a_steady_f0() {
        // 2× / 3× / ⅓ picks of a 98 Hz series are the same source, not an rpm change (D-45).
        let mut t = F0Tracker::default();
        for f in [
            98.0, 98.4, 196.2, 97.8, 294.6, 98.1, 32.7, 98.3, 196.9, 98.0,
        ] {
            t.push(Some(f));
        }
        assert!(t.spread_hz() < 1.0, "spread {}", t.spread_hz());
        assert!(t.excursion_hz() < 2.0, "excursion {}", t.excursion_hz());
    }

    #[test]
    fn hall_babble_alone_never_enters_drone() {
        for seed in [11u64, 23, 37] {
            let calib = hall_babble(6.0, 10, 1.0, seed);
            let sig = hall_babble(20.0, 12, 1.4, seed + 1);
            let ls = labels(&pipeline(&calib, &sig));
            assert!(
                !ls.contains(&ClassificationLabel::Drone),
                "seed {seed}: {ls:?}"
            );
        }
    }

    #[test]
    #[ignore = "diagnostic printout for tuning (cargo test -- --ignored --nocapture)"]
    fn diag_noisy_hall() {
        let calib = hall_babble(6.0, 10, 1.0, 101);
        let mut sig = hall_babble(35.0, 10, 1.0, 202);
        let drone = hall_drone(12.0, 0.035, 303);
        let on = (15.0 * FS) as usize;
        add(&mut sig[on..on + drone.len()], &drone);
        let mut dsp = DspEngine::new(ClipRule::Symmetric);
        dsp.start_calibration(5.5);
        dsp.push_samples(&calib);
        let mut c = LiveClassifier::new("N07", Model::Baseline);
        for (i, o) in dsp.push_samples(&sig).iter().enumerate() {
            let active = o.active_bins >= crate::dsp::ACTIVE_MIN_BINS;
            let cl = c.observe(&o.full_power, Some(&o.noise_floor_db), active);
            let a = analyze_comb(&o.full_power, Some(&o.noise_floor_db));
            let (lo, hi) = (crate::dsp::hz_to_bin(1800.0), crate::dsp::hz_to_bin(3000.0));
            let mad: Vec<f32> = (lo..=hi)
                .map(|b| (o.threshold_db[b] - o.noise_floor_db[b]) / o.k)
                .collect();
            let mut m = mad.clone();
            m.sort_by(f32::total_cmp);
            if i % 4 == 0 {
                println!(
                    "t={:5.1}s act={:3} madHi={:4.1} | inst f0={:?} sc={:.2} h={} hy={:.2} fl={:.2} | out {:?} f0={:?} h={} st={:.1}",
                    i as f32 / DspEngine::frames_per_second(),
                    o.active_bins,
                    m[m.len() / 2],
                    a.f0_hz.map(|f| f.round()),
                    a.comb_score,
                    a.harmonic_count,
                    a.harmonicity,
                    a.spectral_flatness,
                    cl.label,
                    cl.features.f0_hz.map(|f| f.round()),
                    cl.features.harmonic_count,
                    cl.features.f0_stability_hz
                );
            }
        }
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
