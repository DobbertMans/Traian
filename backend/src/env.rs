//! Environment → `EnvReading` (MODELED): speed of sound + estimated detection range.
//!
//! Temperature / RH / pressure are OBSERVED by the kit (DHT20/DHT11, SPA06-003/BMP280); the
//! derived speed of sound and range are MODELED and carry the mandated honesty label
//! ("Rază estimată; nivel sursă presupus 110 dB @ 1 m").
//!
//! Range model (`docs/research/notes/demo_kit_fezabilitate.md`, "Range estimate shown live"):
//! `Lp(r) = L1m − 20·log10(r) − α(f, T, RH, p)·r`, solved for the `r` where `Lp` equals the
//! detection level. The source level and ambient are **assumptions [estimate]**; the live,
//! data-driven parts are the measured noise-floor change since calibration and the weather term.

use orbweaver_contracts::{EnvReading, PropagationCondition, Provenance};

/// Assumed source level at 1 m (not sourced for Shahed; research "Gaps").
pub const ASSUMED_SOURCE_LEVEL_DB: f64 = 110.0;
/// Assumed quiet rural night ambient in the analysis band, dB SPL **[estimate]**.
pub const ASSUMED_AMBIENT_DB: f64 = 35.0;
/// Required SNR above ambient to call a detection, dB **[estimate]**.
pub const DETECTION_MARGIN_DB: f64 = 6.0;
/// Representative analysis frequency for the absorption term (piston-engine harmonics band).
pub const ABSORPTION_REF_HZ: f64 = 250.0;
pub const STANDARD_PRESSURE_HPA: f64 = 1013.25;
/// Schema cap (`env_reading.schema.json`).
pub const MAX_RANGE_KM: f64 = 15.0;

/// c ≈ 331.3 + 0.606·T (°C) m/s — research textbook approximation [estimate].
pub fn speed_of_sound_mps(temp_c: f64) -> f64 {
    331.3 + 0.606 * temp_c
}

/// ISO 9613-1:1993 pure-tone atmospheric absorption coefficient in dB/m.
pub fn iso9613_alpha_db_per_m(freq_hz: f64, temp_c: f64, rh_pct: f64, pressure_hpa: f64) -> f64 {
    let t = temp_c + 273.15;
    let t0 = 293.15;
    let t01 = 273.16;
    let pa_pr = pressure_hpa / STANDARD_PRESSURE_HPA;
    let c = -6.8346 * (t01 / t).powf(1.261) + 4.6151;
    let psat_pr = 10f64.powf(c);
    let h = rh_pct * psat_pr / pa_pr;
    let fr_o = pa_pr * (24.0 + 4.04e4 * h * (0.02 + h) / (0.391 + h));
    let fr_n = pa_pr
        * (t / t0).powf(-0.5)
        * (9.0 + 280.0 * h * (-4.170 * ((t / t0).powf(-1.0 / 3.0) - 1.0)).exp());
    let f2 = freq_hz * freq_hz;
    8.686
        * f2
        * (1.84e-11 / pa_pr * (t / t0).sqrt()
            + (t / t0).powf(-2.5)
                * (0.01275 * (-2239.1 / t).exp() / (fr_o + f2 / fr_o)
                    + 0.1068 * (-3352.0 / t).exp() / (fr_n + f2 / fr_n)))
}

/// Solve `L1m − 20·log10(r) − α·r = detect_db` for `r` (metres) by bisection.
pub fn solve_range_m(source_db: f64, detect_db: f64, alpha_db_per_m: f64) -> f64 {
    let loss = |r: f64| 20.0 * r.log10() + alpha_db_per_m * r;
    let budget = source_db - detect_db;
    if budget <= 0.0 {
        return 0.0;
    }
    let (mut lo, mut hi) = (1.0f64, MAX_RANGE_KM * 1000.0);
    if loss(hi) <= budget {
        return hi;
    }
    for _ in 0..60 {
        let mid = 0.5 * (lo + hi);
        if loss(mid) > budget {
            hi = mid;
        } else {
            lo = mid;
        }
    }
    lo
}

/// Build a schema-valid `EnvReading` from kit sensors.
///
/// `floor_delta_db`: change of the measured in-band noise floor since the last calibration
/// (louder room → shorter estimated range). `None` before calibration.
pub fn env_reading(
    temp_c: f64,
    rh_pct: f64,
    pressure_hpa: Option<f64>,
    floor_delta_db: Option<f64>,
) -> EnvReading {
    let temp_c = temp_c.clamp(-50.0, 70.0);
    let rh_pct = rh_pct.clamp(0.0, 100.0);
    let pressure_hpa = pressure_hpa.filter(|p| (800.0..=1100.0).contains(p));
    let alpha = iso9613_alpha_db_per_m(
        ABSORPTION_REF_HZ,
        temp_c,
        rh_pct,
        pressure_hpa.unwrap_or(STANDARD_PRESSURE_HPA),
    );
    let detect_db = ASSUMED_AMBIENT_DB + DETECTION_MARGIN_DB + floor_delta_db.unwrap_or(0.0);
    let range_km = solve_range_m(ASSUMED_SOURCE_LEVEL_DB, detect_db, alpha) / 1000.0;
    EnvReading {
        temp_c: round2(temp_c),
        rh_pct: round2(rh_pct),
        pressure_hpa: pressure_hpa.map(round2),
        speed_of_sound_mps: round2(speed_of_sound_mps(temp_c).clamp(290.0, 380.0)),
        est_range_km: round2(range_km.clamp(0.0, MAX_RANGE_KM)),
        assumed_source_level_db: ASSUMED_SOURCE_LEVEL_DB,
        // No wind / rain sensor in the kit: condition is an explicit modelling assumption.
        condition: PropagationCondition::Calm,
        provenance: Provenance::Modeled,
        ui_label: Some("Rază estimată; nivel sursă presupus 110 dB @ 1 m".to_string()),
    }
}

fn round2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speed_of_sound_textbook_values() {
        assert!((speed_of_sound_mps(0.0) - 331.3).abs() < 1e-9);
        assert!((speed_of_sound_mps(20.0) - 343.42).abs() < 0.01);
    }

    #[test]
    fn iso9613_matches_published_table_order_of_magnitude() {
        // ISO 9613-1 Table: 20 °C, 70 % RH, 1 atm → ~1.1 dB/km @ 250 Hz, ~4.9 dB/km @ 1 kHz.
        let a250 = iso9613_alpha_db_per_m(250.0, 20.0, 70.0, 1013.25) * 1000.0;
        let a1k = iso9613_alpha_db_per_m(1000.0, 20.0, 70.0, 1013.25) * 1000.0;
        assert!((a250 - 1.1).abs() < 0.3, "{a250}");
        assert!((a1k - 4.9).abs() < 0.6, "{a1k}");
    }

    #[test]
    fn range_is_km_scale_and_drops_when_floor_rises() {
        let base = env_reading(6.4, 81.0, Some(1016.2), Some(0.0));
        assert!(
            base.est_range_km > 1.5 && base.est_range_km < 4.0,
            "{}",
            base.est_range_km
        );
        let noisy = env_reading(6.4, 81.0, Some(1016.2), Some(10.0));
        assert!(noisy.est_range_km < base.est_range_km);
        assert_eq!(base.provenance, Provenance::Modeled);
        assert_eq!(base.assumed_source_level_db, 110.0);
    }

    #[test]
    fn clamps_out_of_range_sensor_values_to_schema() {
        let r = env_reading(150.0, 120.0, Some(0.0), Some(-200.0));
        assert_eq!(r.temp_c, 70.0);
        assert_eq!(r.rh_pct, 100.0);
        assert_eq!(r.pressure_hpa, None);
        assert!(r.est_range_km <= MAX_RANGE_KM);
        assert!((290.0..=380.0).contains(&r.speed_of_sound_mps));
    }
}
