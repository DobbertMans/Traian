//! Node physical-integrity checks on the live kit (OBSERVED):
//! - **Tamper** — firmware `STATUS.flags` (bit 0 accel jolt, bit 1 enclosure light) **or** a
//!   backend-side jolt check on the LIS3DHTR vector against a slow baseline (board tap).
//! - **Zonă mută** — the node stops talking: no serial frame for `MUTE_AFTER` (USB unplug, crash).

use std::time::{Duration, Instant};

use crate::serial::StatusFrame;

/// Deviation from the resting acceleration vector that counts as a jolt (mg).
pub const JOLT_THRESHOLD_MG: f32 = 350.0;
/// Baseline EMA weight per 10 Hz STATUS frame (~5 s time constant).
const BASELINE_ALPHA: f32 = 0.02;
/// Minimum spacing between two tamper events (one tap = one event).
pub const TAMPER_HOLDOFF: Duration = Duration::from_secs(3);
/// No board frame for this long → `ZONE_MUTE`.
pub const MUTE_AFTER: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TamperCause {
    FirmwareAccel,
    FirmwareLight,
    Jolt,
}

impl TamperCause {
    pub fn detail(self, deviation_mg: f32) -> String {
        match self {
            TamperCause::FirmwareAccel => {
                "Live kit: board shock flagged by firmware (LIS3DHTR).".to_string()
            }
            TamperCause::FirmwareLight => {
                "Live kit: enclosure opened (light sensor A6 flag).".to_string()
            }
            TamperCause::Jolt => format!(
                "Live kit: board shock detected, |Δa| = {deviation_mg:.0} mg > {JOLT_THRESHOLD_MG:.0} mg (LIS3DHTR)."
            ),
        }
    }
}

#[derive(Debug, Default)]
pub struct TamperDetector {
    baseline: Option<[f32; 3]>,
    last_event: Option<Instant>,
    active: bool,
    pub last_deviation_mg: f32,
}

impl TamperDetector {
    /// Whether the node currently shows tamper (for `node_status.tamper`).
    pub fn is_active(&self) -> bool {
        self.active
    }

    pub fn on_status(&mut self, s: &StatusFrame, now: Instant) -> Option<TamperCause> {
        let a = [
            f32::from(s.accel_x_mg),
            f32::from(s.accel_y_mg),
            f32::from(s.accel_z_mg),
        ];
        let base = *self.baseline.get_or_insert(a);
        let dev =
            ((a[0] - base[0]).powi(2) + (a[1] - base[1]).powi(2) + (a[2] - base[2]).powi(2)).sqrt();
        self.last_deviation_mg = dev;

        let cause = if s.tamper_accel() {
            Some(TamperCause::FirmwareAccel)
        } else if s.tamper_light() {
            Some(TamperCause::FirmwareLight)
        } else if dev > JOLT_THRESHOLD_MG {
            Some(TamperCause::Jolt)
        } else {
            None
        };
        // Do not let the jolt itself drag the baseline.
        if cause.is_none() {
            let b = self.baseline.as_mut().expect("set above");
            for (bi, ai) in b.iter_mut().zip(a) {
                *bi += BASELINE_ALPHA * (ai - *bi);
            }
        }

        let in_holdoff = self
            .last_event
            .is_some_and(|t| now.duration_since(t) < TAMPER_HOLDOFF);
        match cause {
            Some(c) => {
                self.active = true;
                if in_holdoff {
                    None
                } else {
                    self.last_event = Some(now);
                    Some(c)
                }
            }
            None => {
                if !in_holdoff {
                    self.active = false;
                }
                None
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkTransition {
    Muted,
    Restored,
}

/// Heartbeat watchdog for one node.
#[derive(Debug, Default)]
pub struct LinkWatchdog {
    last_frame: Option<Instant>,
    muted: bool,
}

impl LinkWatchdog {
    pub fn is_muted(&self) -> bool {
        self.muted
    }

    /// Any valid frame from the node. Returns `Restored` if it was muted.
    pub fn on_frame(&mut self, now: Instant) -> Option<LinkTransition> {
        self.last_frame = Some(now);
        if self.muted {
            self.muted = false;
            Some(LinkTransition::Restored)
        } else {
            None
        }
    }

    /// Periodic check. Only a node that has talked at least once can go mute.
    pub fn check(&mut self, now: Instant) -> Option<LinkTransition> {
        let last = self.last_frame?;
        if !self.muted && now.duration_since(last) >= MUTE_AFTER {
            self.muted = true;
            Some(LinkTransition::Muted)
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn st(ax: i16, ay: i16, az: i16, flags: u8) -> StatusFrame {
        StatusFrame {
            button: false,
            pot: 0,
            light: 100,
            accel_x_mg: ax,
            accel_y_mg: ay,
            accel_z_mg: az,
            temp_c_x10: 200,
            rh_x10: 500,
            pressure_pa: 0,
            flags,
        }
    }

    #[test]
    fn resting_board_is_quiet_and_tap_raises_one_event() {
        let t0 = Instant::now();
        let mut d = TamperDetector::default();
        for i in 0..50 {
            let t = t0 + Duration::from_millis(100 * i);
            assert_eq!(
                d.on_status(&st(10, -5, 1000 + (i % 3) as i16 * 20, 0), t),
                None
            );
        }
        assert!(!d.is_active());
        let tap = t0 + Duration::from_secs(5);
        assert_eq!(
            d.on_status(&st(600, -5, 1400, 0), tap),
            Some(TamperCause::Jolt)
        );
        // Ringing within the hold-off: no duplicate event.
        assert_eq!(
            d.on_status(&st(-500, 0, 700, 0), tap + Duration::from_millis(100)),
            None
        );
        assert!(d.is_active());
        // Settles after the hold-off.
        let later = tap + TAMPER_HOLDOFF + Duration::from_millis(100);
        assert_eq!(d.on_status(&st(10, -5, 1000, 0), later), None);
        assert!(!d.is_active());
        // A second tap later is a second event.
        assert_eq!(
            d.on_status(&st(10, 600, 1000, 0), later + Duration::from_secs(1)),
            Some(TamperCause::Jolt)
        );
    }

    #[test]
    fn firmware_flags_raise_tamper() {
        let t0 = Instant::now();
        let mut d = TamperDetector::default();
        assert_eq!(
            d.on_status(&st(0, 0, 1000, 0b10), t0),
            Some(TamperCause::FirmwareLight)
        );
        let mut d = TamperDetector::default();
        assert_eq!(
            d.on_status(&st(0, 0, 1000, 0b01), t0),
            Some(TamperCause::FirmwareAccel)
        );
        assert!(TamperCause::Jolt.detail(512.0).contains("512 mg"));
    }

    #[test]
    fn slow_tilt_follows_baseline_without_alarm() {
        let t0 = Instant::now();
        let mut d = TamperDetector::default();
        // Rotate 1000 mg from Z to X over 60 s at 10 Hz (wind sway / thermal drift).
        for i in 0..600 {
            let f = i as f32 / 600.0;
            let s = st((1000.0 * f) as i16, 0, (1000.0 * (1.0 - f)) as i16, 0);
            assert_eq!(
                d.on_status(&s, t0 + Duration::from_millis(100 * i)),
                None,
                "i={i}"
            );
        }
    }

    #[test]
    fn watchdog_mutes_after_silence_and_restores() {
        let t0 = Instant::now();
        let mut w = LinkWatchdog::default();
        assert_eq!(w.check(t0 + Duration::from_secs(10)), None, "never talked");
        assert_eq!(w.on_frame(t0), None);
        assert_eq!(w.check(t0 + Duration::from_millis(1500)), None);
        assert_eq!(w.check(t0 + MUTE_AFTER), Some(LinkTransition::Muted));
        assert_eq!(w.check(t0 + Duration::from_secs(5)), None, "one event only");
        assert!(w.is_muted());
        assert_eq!(
            w.on_frame(t0 + Duration::from_secs(6)),
            Some(LinkTransition::Restored)
        );
        assert!(!w.is_muted());
    }
}
