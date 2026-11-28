//! T0–T3 tier & multi-node correlation engine (decision support for ISU/CJSU — never RO-ALERT).
//!
//! Input: per-node DRONE [`Report`]s (live kit N07 from the lab classifier; companion nodes from the
//! HYPOTHETICAL replay). Time is injected (`ts_us`) so the engine is deterministic and testable.
//!
//! - **T0** — one node, persistent: ≥ `T0_MIN_REPORTS` DRONE reports within `T0_WINDOW_US`.
//! - **T1** — ≥ 2 nodes hearing *the same emission*: latest reports satisfy
//!   `|Δt| ≤ baseline / c + T1_MARGIN_S` (acoustic propagation consistency).
//! - **T2** — ≥ 3 nodes have passed their closest point of approach (CPA = time of peak level).
//!   A least-squares fit `p(t) = p̄ + v·(t − t̄)` over (node position, CPA time) gives the track.
//!   **Stationary sources are rejected**: CPAs within the acoustic window of each other (one fixed
//!   emitter heard everywhere at once) or speed < 30 m/s; speed > 70 m/s is rejected too.
//!   Exposed OSM objectives ahead of the track (≤ 2 km cross-track) get a MODELED ETA.
//! - **T3** — never produced here: strictly `POST /api/alerts/{id}/decision` with `CONFIRM`.
//!
//! No fused risk score: alerts carry node ids, track speed/heading/uncertainty and per-objective
//! ETAs; classification features travel separately.

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::path::Path;

use orbweaver_contracts::{
    Alert, AlertStatus, AlertTier, DetectionEvent, ExposedObjective, NodeStatus, ObjectiveKind,
    Provenance, Recipient, TimeSource, Track, TrackPoint,
};
use serde::Deserialize;

use crate::time::format_unix_millis;

pub const SPEED_OF_SOUND_MPS: f64 = 343.0;
pub const T0_MIN_REPORTS: usize = 3;
pub const T0_WINDOW_US: i64 = 2_000_000;
pub const T1_MARGIN_S: f64 = 1.0;
/// No report for this long ⇒ the node stopped hearing the source.
pub const REPORT_GAP_US: i64 = 2_500_000;
/// Level this far below the running peak ⇒ CPA passed.
pub const CPA_DROP_DB: f64 = 6.0;
pub const TRACK_SPEED_MIN_MPS: f64 = 30.0;
pub const TRACK_SPEED_MAX_MPS: f64 = 70.0;
pub const OUTLIER_RESIDUAL_M: f64 = 1_500.0;
pub const CORRIDOR_HALF_WIDTH_M: f64 = 2_000.0;
pub const MAX_EXPOSED: usize = 5;
pub const INCIDENT_IDLE_US: i64 = 60_000_000;
pub const SIMULATED_LABEL: &str = "Audio nod 2 simulat (redare)";
pub const CLASSIFIER_LABEL: &str = crate::classifier::CLASSIFIER_LABEL;

const EARTH_R: f64 = 6_371_000.0;

#[derive(Debug, Clone)]
pub struct Report {
    pub node_id: String,
    pub ts_us: i64,
    pub level_db: f64,
    pub f0_hz: f64,
    pub score: f64,
    pub simulated: bool,
}

#[derive(Debug, Clone)]
pub struct Objective {
    pub osm_id: String,
    pub name: String,
    pub kind: ObjectiveKind,
    pub lat: f64,
    pub lon: f64,
}

#[derive(Deserialize)]
struct GeoJson {
    features: Vec<GeoFeature>,
}
#[derive(Deserialize)]
struct GeoFeature {
    properties: GeoProps,
    geometry: GeoPoint,
}
#[derive(Deserialize)]
struct GeoProps {
    osm_id: String,
    name: Option<String>,
    kind: ObjectiveKind,
}
#[derive(Deserialize)]
struct GeoPoint {
    coordinates: [f64; 2],
}

/// Load P4's `objectives.geojson` (OSM ODbL; points). Missing file ⇒ no exposed objectives.
pub fn load_objectives(path: &Path) -> Vec<Objective> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        tracing::warn!(path = %path.display(), "objectives.geojson not found; ETAs disabled");
        return Vec::new();
    };
    match serde_json::from_str::<GeoJson>(&raw) {
        Ok(g) => g
            .features
            .into_iter()
            .filter_map(|f| {
                Some(Objective {
                    name: f.properties.name.filter(|n| !n.is_empty())?,
                    osm_id: f.properties.osm_id,
                    kind: f.properties.kind,
                    lon: f.geometry.coordinates[0],
                    lat: f.geometry.coordinates[1],
                })
            })
            .collect(),
        Err(err) => {
            tracing::warn!(%err, "objectives.geojson unreadable; ETAs disabled");
            Vec::new()
        }
    }
}

pub fn default_objectives_path() -> std::path::PathBuf {
    let local = Path::new("data/processed/geo/objectives.geojson");
    if local.exists() {
        return local.to_path_buf();
    }
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../data/processed/geo/objectives.geojson")
}

#[derive(Debug, Clone, Copy)]
struct Enu {
    origin: (f64, f64),
}

impl Enu {
    fn to_xy(self, lat: f64, lon: f64) -> (f64, f64) {
        let (lat0, lon0) = self.origin;
        (
            (lon - lon0).to_radians() * EARTH_R * lat0.to_radians().cos(),
            (lat - lat0).to_radians() * EARTH_R,
        )
    }

    fn to_latlon(self, x: f64, y: f64) -> (f64, f64) {
        let (lat0, lon0) = self.origin;
        (
            lat0 + (y / EARTH_R).to_degrees(),
            lon0 + (x / (EARTH_R * lat0.to_radians().cos())).to_degrees(),
        )
    }
}

#[derive(Debug)]
struct NodeTrack {
    recent: VecDeque<i64>,
    last_us: i64,
    peak_db: f64,
    peak_us: i64,
    cpa_us: Option<i64>,
    persistent: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct TrackFit {
    pub speed_mps: f64,
    pub heading_deg: f64,
    /// Fitted position at the latest CPA, ENU metres.
    pub pos: (f64, f64),
    pub vel: (f64, f64),
    pub t_ref_us: i64,
    pub rms_m: f64,
    pub used: Vec<(String, i64)>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum FitResult {
    Accepted(TrackFit),
    Rejected(String),
}

/// Least-squares constant-velocity fit over (position, CPA time) with one outlier pass.
pub fn fit_track(points: &[(String, (f64, f64), i64)]) -> FitResult {
    if points.len() < 3 {
        return FitResult::Rejected("fewer than 3 CPAs".into());
    }
    let solve = |pts: &[&(String, (f64, f64), i64)]| {
        let n = pts.len() as f64;
        let tm = pts.iter().map(|p| p.2 as f64 / 1e6).sum::<f64>() / n;
        let xm = pts.iter().map(|p| p.1 .0).sum::<f64>() / n;
        let ym = pts.iter().map(|p| p.1 .1).sum::<f64>() / n;
        let stt: f64 = pts.iter().map(|p| (p.2 as f64 / 1e6 - tm).powi(2)).sum();
        let vx = pts
            .iter()
            .map(|p| (p.2 as f64 / 1e6 - tm) * (p.1 .0 - xm))
            .sum::<f64>()
            / stt.max(1e-9);
        let vy = pts
            .iter()
            .map(|p| (p.2 as f64 / 1e6 - tm) * (p.1 .1 - ym))
            .sum::<f64>()
            / stt.max(1e-9);
        let resid: Vec<f64> = pts
            .iter()
            .map(|p| {
                let dt = p.2 as f64 / 1e6 - tm;
                ((xm + vx * dt - p.1 .0).powi(2) + (ym + vy * dt - p.1 .1).powi(2)).sqrt()
            })
            .collect();
        (tm, xm, ym, vx, vy, stt, resid)
    };

    let mut used: Vec<&(String, (f64, f64), i64)> = points.iter().collect();
    let (mut tm, mut xm, mut ym, mut vx, mut vy, mut stt, mut resid) = solve(&used);
    if used.len() > 3 {
        let (worst, &r) = resid
            .iter()
            .enumerate()
            .max_by(|a, b| a.1.total_cmp(b.1))
            .expect("non-empty");
        if r > OUTLIER_RESIDUAL_M {
            used.remove(worst);
            (tm, xm, ym, vx, vy, stt, resid) = solve(&used);
        }
    }

    // Stationary emitter: all nodes peak at (almost) the same moment.
    let t_span = (used.iter().map(|p| p.2).max().unwrap() - used.iter().map(|p| p.2).min().unwrap())
        as f64
        / 1e6;
    let max_baseline = used
        .iter()
        .flat_map(|a| {
            used.iter()
                .map(move |b| ((a.1 .0 - b.1 .0).powi(2) + (a.1 .1 - b.1 .1).powi(2)).sqrt())
        })
        .fold(0.0, f64::max);
    let acoustic_window = max_baseline / SPEED_OF_SOUND_MPS + T1_MARGIN_S;
    if t_span <= acoustic_window || stt <= 1e-9 {
        return FitResult::Rejected(format!(
            "stationary source: CPAs span {t_span:.1} s ≤ acoustic window {acoustic_window:.1} s"
        ));
    }
    let speed = (vx * vx + vy * vy).sqrt();
    if speed < TRACK_SPEED_MIN_MPS {
        return FitResult::Rejected(format!("stationary/slow source: {speed:.1} m/s < 30 m/s"));
    }
    if speed > TRACK_SPEED_MAX_MPS {
        return FitResult::Rejected(format!("implausible speed {speed:.1} m/s > 70 m/s"));
    }
    let t_last = used.iter().map(|p| p.2).max().unwrap();
    let dt = t_last as f64 / 1e6 - tm;
    let rms = (resid.iter().map(|r| r * r).sum::<f64>() / resid.len() as f64).sqrt();
    let heading = vx.atan2(vy).to_degrees().rem_euclid(360.0);
    FitResult::Accepted(TrackFit {
        speed_mps: speed,
        heading_deg: heading,
        pos: (xm + vx * dt, ym + vy * dt),
        vel: (vx, vy),
        t_ref_us: t_last,
        rms_m: rms,
        used: used.iter().map(|p| (p.0.clone(), p.2)).collect(),
    })
}

pub enum TierOutput {
    Detection(DetectionEvent),
    Alert(Alert),
    Track(Track),
}

#[derive(Debug)]
struct Incident {
    alert: Alert,
    nodes: BTreeSet<String>,
    simulated: bool,
    last_activity_us: i64,
    track: Option<Track>,
    /// CPA set of the last fit attempt: re-fit only on new evidence.
    last_cpas: Vec<(String, i64)>,
    emitted: bool,
}

pub struct TierEngine {
    enu: Enu,
    nodes: HashMap<String, (f64, f64)>,
    objectives: Vec<(Objective, (f64, f64))>,
    tracks: HashMap<String, NodeTrack>,
    incident: Option<Incident>,
    alert_seq: u32,
    track_seq: u32,
    pub rejections: Vec<String>,
}

fn recipients(tier: AlertTier) -> Vec<Recipient> {
    match tier {
        AlertTier::T0 => vec![Recipient::IsuDispatch],
        AlertTier::T1 => vec![Recipient::IsuDispatch, Recipient::Cjsu],
        _ => vec![
            Recipient::IsuDispatch,
            Recipient::Cjsu,
            Recipient::MapnLiaison,
        ],
    }
}

/// Contract DTOs do not derive `PartialEq`; compare their wire form.
fn same_json<T: serde::Serialize>(a: &T, b: &T) -> bool {
    serde_json::to_value(a).ok() == serde_json::to_value(b).ok()
}

fn ts(us: i64) -> String {
    format_unix_millis(us / 1000)
}

fn uuid_v4() -> String {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).expect("OS RNG");
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let h: String = b.iter().map(|x| format!("{x:02x}")).collect();
    format!(
        "{}-{}-{}-{}-{}",
        &h[..8],
        &h[8..12],
        &h[12..16],
        &h[16..20],
        &h[20..]
    )
}

impl TierEngine {
    pub fn new(nodes: &[NodeStatus], objectives: Vec<Objective>) -> Self {
        let n = nodes.len().max(1) as f64;
        let origin = (
            nodes.iter().map(|x| x.lat).sum::<f64>() / n,
            nodes.iter().map(|x| x.lon).sum::<f64>() / n,
        );
        let enu = Enu { origin };
        Self {
            enu,
            nodes: nodes
                .iter()
                .map(|x| (x.node_id.clone(), enu.to_xy(x.lat, x.lon)))
                .collect(),
            objectives: objectives
                .into_iter()
                .map(|o| {
                    let xy = enu.to_xy(o.lat, o.lon);
                    (o, xy)
                })
                .collect(),
            tracks: HashMap::new(),
            incident: None,
            alert_seq: 0,
            track_seq: 0,
            rejections: Vec::new(),
        }
    }

    /// Board `0x10 ALERT` level: 0 CLEAR, 1 T0, 2 T1, 3 T2 (and T3).
    pub fn board_level(&self) -> u8 {
        match self.incident.as_ref().map(|i| i.alert.tier) {
            None => 0,
            Some(AlertTier::T0) => 1,
            Some(AlertTier::T1) => 2,
            Some(_) => 3,
        }
    }

    pub fn current_alert(&self) -> Option<&Alert> {
        self.incident.as_ref().map(|i| &i.alert)
    }

    /// Keep the engine's copy in sync after an operator decision (T3 stays operator-owned).
    pub fn apply_operator_update(&mut self, updated: &Alert) {
        if let Some(inc) = self.incident.as_mut() {
            if inc.alert.alert_id == updated.alert_id {
                inc.alert = updated.clone();
            }
        }
    }

    pub fn on_report(&mut self, r: Report) -> Vec<TierOutput> {
        let mut out = Vec::new();
        if !self.nodes.contains_key(&r.node_id) {
            tracing::warn!(node = %r.node_id, "report from unknown node ignored");
            return out;
        }
        let tr = self.tracks.entry(r.node_id.clone()).or_insert(NodeTrack {
            recent: VecDeque::new(),
            last_us: r.ts_us,
            peak_db: f64::NEG_INFINITY,
            peak_us: r.ts_us,
            cpa_us: None,
            persistent: false,
        });
        // A long gap starts a new detection interval for this node.
        if r.ts_us - tr.last_us > REPORT_GAP_US {
            *tr = NodeTrack {
                recent: VecDeque::new(),
                last_us: r.ts_us,
                peak_db: f64::NEG_INFINITY,
                peak_us: r.ts_us,
                cpa_us: None,
                persistent: false,
            };
        }
        tr.last_us = r.ts_us;
        tr.recent.push_back(r.ts_us);
        while tr
            .recent
            .front()
            .is_some_and(|&t| r.ts_us - t > T0_WINDOW_US)
        {
            tr.recent.pop_front();
        }
        if r.level_db > tr.peak_db {
            tr.peak_db = r.level_db;
            tr.peak_us = r.ts_us;
        } else if tr.cpa_us.is_none() && r.level_db < tr.peak_db - CPA_DROP_DB {
            tr.cpa_us = Some(tr.peak_us);
        }

        let newly_persistent = !tr.persistent && tr.recent.len() >= T0_MIN_REPORTS;
        if newly_persistent {
            tr.persistent = true;
            let onset = *tr.recent.front().expect("non-empty");
            out.push(TierOutput::Detection(DetectionEvent {
                event_id: uuid_v4(),
                node_id: r.node_id.clone(),
                onset_ts_us: onset,
                f0_hz: r.f0_hz.clamp(20.0, 4000.0),
                score: r.score.clamp(0.0, 1.0),
                level_db: r.level_db.clamp(-140.0, 140.0),
                time_source: if r.simulated {
                    TimeSource::Simulated
                } else {
                    TimeSource::LaptopClock
                },
                provenance: if r.simulated {
                    Provenance::Hypothetical
                } else {
                    Provenance::Modeled
                },
                ui_label: Some(
                    if r.simulated {
                        SIMULATED_LABEL
                    } else {
                        CLASSIFIER_LABEL
                    }
                    .to_string(),
                ),
            }));
            self.join_incident(&r.node_id, r.simulated, r.ts_us);
        }
        if let Some(inc) = self.incident.as_mut() {
            if inc.nodes.contains(&r.node_id) {
                inc.last_activity_us = r.ts_us;
            }
        }
        out.extend(self.evaluate(r.ts_us));
        out
    }

    /// Periodic housekeeping: finalise CPAs of silent nodes, expire idle incidents.
    pub fn tick(&mut self, now_us: i64) -> Vec<TierOutput> {
        for tr in self.tracks.values_mut() {
            if tr.cpa_us.is_none() && tr.persistent && now_us - tr.last_us > REPORT_GAP_US {
                tr.cpa_us = Some(tr.peak_us);
            }
        }
        let mut out = self.evaluate(now_us);
        let expired = self
            .incident
            .as_ref()
            .is_some_and(|i| now_us - i.last_activity_us > INCIDENT_IDLE_US);
        if expired {
            let mut inc = self.incident.take().expect("checked");
            if inc.alert.operator_decision.is_none() {
                inc.alert.status = AlertStatus::Expired;
                inc.alert.updated_ts = ts(now_us);
                out.push(TierOutput::Alert(inc.alert));
            }
            self.tracks.clear();
        }
        out
    }

    fn join_incident(&mut self, node_id: &str, simulated: bool, now_us: i64) {
        match self.incident.as_mut() {
            Some(inc) => {
                inc.nodes.insert(node_id.to_string());
                inc.simulated |= simulated;
            }
            None => {
                self.alert_seq += 1;
                let alert = Alert {
                    alert_id: format!("ALT-LIVE-{:04}", self.alert_seq),
                    tier: AlertTier::T0,
                    status: AlertStatus::Open,
                    node_ids: vec![node_id.to_string()],
                    track_id: None,
                    exposed_objectives: Vec::new(),
                    recipients: recipients(AlertTier::T0),
                    created_ts: ts(now_us),
                    updated_ts: ts(now_us),
                    operator_decision: None,
                    provenance: Provenance::Modeled,
                    ui_label: None,
                };
                self.incident = Some(Incident {
                    alert,
                    nodes: BTreeSet::from([node_id.to_string()]),
                    simulated,
                    last_activity_us: now_us,
                    track: None,
                    last_cpas: Vec::new(),
                    emitted: false,
                });
            }
        }
    }

    fn t1_pair(&self, inc: &Incident, now_us: i64) -> bool {
        let active: Vec<(&String, i64)> = inc
            .nodes
            .iter()
            .filter_map(|n| {
                let tr = self.tracks.get(n)?;
                (now_us - tr.last_us <= REPORT_GAP_US).then_some((n, tr.last_us))
            })
            .collect();
        active.iter().enumerate().any(|(i, (a, ta))| {
            active[i + 1..].iter().any(|(b, tb)| {
                let (pa, pb) = (self.nodes[*a], self.nodes[*b]);
                let baseline = ((pa.0 - pb.0).powi(2) + (pa.1 - pb.1).powi(2)).sqrt();
                ((ta - tb).abs() as f64 / 1e6) <= baseline / SPEED_OF_SOUND_MPS + T1_MARGIN_S
            })
        })
    }

    fn exposed(&self, fit: &TrackFit, now_us: i64) -> Vec<ExposedObjective> {
        let dt = (now_us - fit.t_ref_us).max(0) as f64 / 1e6;
        let p = (fit.pos.0 + fit.vel.0 * dt, fit.pos.1 + fit.vel.1 * dt);
        let u = (fit.vel.0 / fit.speed_mps, fit.vel.1 / fit.speed_mps);
        let mut hits: Vec<ExposedObjective> = self
            .objectives
            .iter()
            .filter_map(|(o, (x, y))| {
                let (dx, dy) = (x - p.0, y - p.1);
                let along = dx * u.0 + dy * u.1;
                let cross = (dx * u.1 - dy * u.0).abs();
                (along > 0.0 && cross <= CORRIDOR_HALF_WIDTH_M).then(|| ExposedObjective {
                    osm_id: o.osm_id.clone(),
                    name: o.name.clone(),
                    kind: o.kind,
                    eta_s: (along / fit.speed_mps).round(),
                })
            })
            .collect();
        hits.sort_by(|a, b| a.eta_s.total_cmp(&b.eta_s));
        hits.truncate(MAX_EXPOSED);
        hits
    }

    fn evaluate(&mut self, now_us: i64) -> Vec<TierOutput> {
        let Some(inc) = self.incident.as_ref() else {
            return Vec::new();
        };
        let mut out = Vec::new();
        let mut tier = AlertTier::T0;
        if inc.nodes.len() >= 2 && (inc.alert.tier != AlertTier::T0 || self.t1_pair(inc, now_us)) {
            tier = AlertTier::T1;
        }

        let cpas: Vec<(String, (f64, f64), i64)> = inc
            .nodes
            .iter()
            .filter_map(|n| Some((n.clone(), self.nodes[n], self.tracks.get(n)?.cpa_us?)))
            .collect();
        let mut new_track = None;
        let mut exposed = inc.alert.exposed_objectives.clone();
        let cpa_key: Vec<(String, i64)> = cpas.iter().map(|c| (c.0.clone(), c.2)).collect();
        let new_evidence = cpa_key != inc.last_cpas;
        if new_evidence {
            self.incident.as_mut().expect("checked").last_cpas = cpa_key;
        }
        let inc = self.incident.as_ref().expect("checked");
        if new_evidence && cpas.len() >= 3 && tier == AlertTier::T1 {
            match fit_track(&cpas) {
                FitResult::Accepted(fit) => {
                    tier = AlertTier::T2;
                    exposed = self.exposed(&fit, now_us);
                    new_track = Some(fit);
                }
                FitResult::Rejected(reason) => {
                    if self.rejections.last() != Some(&reason) {
                        tracing::info!(%reason, "T2 track rejected");
                        self.rejections.push(reason);
                    }
                }
            }
        }
        if inc.alert.tier == AlertTier::T2 {
            tier = AlertTier::T2; // never downgrade an established track
        }

        let inc = self.incident.as_mut().expect("checked");
        let mut changed = false;
        if let Some(fit) = new_track {
            let track_id = inc
                .track
                .as_ref()
                .map(|t| t.track_id.clone())
                .unwrap_or_else(|| {
                    self.track_seq += 1;
                    format!("TRK-LIVE-{:04}", self.track_seq)
                });
            let mut pts: Vec<(i64, (f64, f64))> = fit
                .used
                .iter()
                .map(|(_, t)| {
                    let dt = (*t - fit.t_ref_us) as f64 / 1e6;
                    (*t, (fit.pos.0 + fit.vel.0 * dt, fit.pos.1 + fit.vel.1 * dt))
                })
                .collect();
            pts.sort_by_key(|p| p.0);
            let track = Track {
                track_id: track_id.clone(),
                points: pts
                    .iter()
                    .map(|(t, (x, y))| {
                        let (lat, lon) = self.enu.to_latlon(*x, *y);
                        TrackPoint {
                            lat: (lat * 1e5).round() / 1e5,
                            lon: (lon * 1e5).round() / 1e5,
                            ts: ts(*t),
                        }
                    })
                    .collect(),
                speed_mps: (fit.speed_mps * 10.0).round() / 10.0,
                heading_deg: (fit.heading_deg * 10.0).round() / 10.0,
                // Node-position track proxy: residual + half the typical CPA offset.
                uncertainty_m: (fit.rms_m + 250.0).round(),
                provenance: if inc.simulated {
                    Provenance::Hypothetical
                } else {
                    Provenance::Modeled
                },
                ui_label: Some(
                    if inc.simulated {
                        SIMULATED_LABEL
                    } else {
                        CLASSIFIER_LABEL
                    }
                    .to_string(),
                ),
            };
            if !same_json(&inc.track, &Some(track.clone())) {
                inc.alert.track_id = Some(track_id);
                inc.track = Some(track.clone());
                out.push(TierOutput::Track(track));
                changed = true;
            }
        }

        let node_ids: Vec<String> = inc.nodes.iter().cloned().collect();
        let decided = inc.alert.operator_decision.is_some();
        let new_tier = if decided { inc.alert.tier } else { tier };
        if !inc.emitted
            || new_tier != inc.alert.tier
            || node_ids != inc.alert.node_ids
            || !same_json(&exposed, &inc.alert.exposed_objectives)
            || changed
        {
            inc.alert.tier = new_tier;
            if !decided {
                inc.alert.recipients = recipients(new_tier);
            }
            inc.alert.node_ids = node_ids;
            inc.alert.exposed_objectives = exposed;
            inc.alert.provenance = if inc.simulated {
                Provenance::Hypothetical
            } else {
                Provenance::Modeled
            };
            inc.alert.ui_label = Some(
                if inc.simulated {
                    SIMULATED_LABEL
                } else {
                    CLASSIFIER_LABEL
                }
                .to_string(),
            );
            inc.alert.updated_ts = ts(now_us);
            debug_assert!(inc.alert.tier != AlertTier::T3 || decided);
            inc.emitted = true;
            out.push(TierOutput::Alert(inc.alert.clone()));
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use orbweaver_contracts::{GnssStatus, LinkStatus, OsnmaStatus};

    fn node(id: &str, lat: f64, lon: f64) -> NodeStatus {
        NodeStatus {
            node_id: id.into(),
            label: id.into(),
            lat,
            lon,
            position_provenance: Provenance::Hypothetical,
            is_live_kit: id == "N07",
            link: LinkStatus::Ok,
            last_heartbeat: "2026-11-28T21:00:00Z".into(),
            battery_v: None,
            noise_floor_db: -70.0,
            gnss: GnssStatus::Simulated,
            osnma: OsnmaStatus::Simulated,
            tamper: false,
            provenance: Provenance::Hypothetical,
            ui_label: None,
        }
    }

    /// Five nodes 2 km apart on an east–west line (lat 45.25).
    fn line_nodes() -> Vec<NodeStatus> {
        (0..5)
            .map(|i| {
                node(
                    &format!("N0{}", i + 1),
                    45.25,
                    28.40 + i as f64 * 2000.0 / 78_400.0,
                )
            })
            .collect()
    }

    fn objectives() -> Vec<Objective> {
        vec![
            Objective {
                osm_id: "way/1".into(),
                name: "Școala ahead".into(),
                kind: ObjectiveKind::School,
                lat: 45.252,
                lon: 28.60,
            },
            Objective {
                osm_id: "way/2".into(),
                name: "Spital behind".into(),
                kind: ObjectiveKind::Hospital,
                lat: 45.25,
                lon: 28.30,
            },
            Objective {
                osm_id: "way/3".into(),
                name: "Port far off-track".into(),
                kind: ObjectiveKind::Port,
                lat: 45.40,
                lon: 28.60,
            },
        ]
    }

    /// Simulated source moving east at `speed` (or fixed at `fixed_x`), heard within 2.5 km.
    fn run(
        engine: &mut TierEngine,
        nodes: &[NodeStatus],
        speed: f64,
        fixed_x: Option<f64>,
        secs: i64,
        radius_m: f64,
    ) -> Vec<TierOutput> {
        let enu = engine.enu;
        let mut out = Vec::new();
        let x0 = enu.to_xy(45.25, 28.40).0 - 1500.0;
        for step in 0..secs * 4 {
            let t_us = 1_000_000_000 + step * 250_000;
            let x = fixed_x.unwrap_or(x0 + speed * step as f64 * 0.25);
            for n in nodes {
                let (nx, ny) = enu.to_xy(n.lat, n.lon);
                let r =
                    ((nx - x).powi(2) + (ny - enu.to_xy(45.25, 28.40).1 - 300.0).powi(2)).sqrt();
                if r < radius_m {
                    out.extend(engine.on_report(Report {
                        node_id: n.node_id.clone(),
                        ts_us: t_us,
                        level_db: 110.0 - 20.0 * r.max(1.0).log10(),
                        f0_hz: 110.0,
                        score: 0.9,
                        simulated: true,
                    }));
                }
            }
            out.extend(engine.tick(t_us));
        }
        out
    }

    fn alerts(out: &[TierOutput]) -> Vec<&Alert> {
        out.iter()
            .filter_map(|o| match o {
                TierOutput::Alert(a) => Some(a),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn moving_source_escalates_t0_t1_t2_with_track_and_eta() {
        let nodes = line_nodes();
        let mut e = TierEngine::new(&nodes, objectives());
        let out = run(&mut e, &nodes, 50.0, None, 200, 1800.0);
        let a = alerts(&out);
        let tiers: Vec<AlertTier> = a.iter().map(|x| x.tier).collect();
        assert_eq!(tiers.first(), Some(&AlertTier::T0));
        assert!(tiers.contains(&AlertTier::T1));
        assert!(
            tiers.contains(&AlertTier::T2),
            "{:?} {:?}",
            tiers,
            e.rejections
        );
        assert!(!tiers.contains(&AlertTier::T3), "engine must never emit T3");
        for al in &a {
            al.validate().unwrap();
            assert!(!al.recipients.is_empty());
        }

        let track = out
            .iter()
            .find_map(|o| match o {
                TierOutput::Track(t) => Some(t),
                _ => None,
            })
            .unwrap();
        assert!((track.speed_mps - 50.0).abs() < 8.0, "{}", track.speed_mps);
        assert!(
            (track.heading_deg - 90.0).abs() < 10.0,
            "{}",
            track.heading_deg
        );
        assert_eq!(track.provenance, Provenance::Hypothetical);

        let t2 = a.iter().find(|x| x.tier == AlertTier::T2).unwrap();
        assert_eq!(t2.recipients.len(), 3);
        let names: Vec<&str> = t2
            .exposed_objectives
            .iter()
            .map(|o| o.name.as_str())
            .collect();
        assert_eq!(
            names,
            ["Școala ahead"],
            "behind and off-track objectives excluded"
        );
        assert!(t2.exposed_objectives[0].eta_s > 0.0);
        let dets = out
            .iter()
            .filter(|o| matches!(o, TierOutput::Detection(_)))
            .count();
        assert_eq!(dets, 5);
    }

    #[test]
    fn stationary_source_never_reaches_t2() {
        let nodes = line_nodes();
        let mut e = TierEngine::new(&nodes, objectives());
        // Generator in the middle of the line, heard by 3 nodes, then switched off.
        let mid = e.enu.to_xy(45.25, 28.40 + 4000.0 / 78_400.0).0;
        let out = run(&mut e, &nodes, 0.0, Some(mid), 30, 2500.0);
        let out2 = e.tick(1_000_000_000 + 40 * 1_000_000);
        let tiers: Vec<AlertTier> = alerts(&out)
            .iter()
            .chain(alerts(&out2).iter())
            .map(|a| a.tier)
            .collect();
        assert!(tiers.contains(&AlertTier::T1), "3 nodes hear it together");
        assert!(!tiers.contains(&AlertTier::T2), "{:?}", tiers);
        assert!(
            e.rejections.iter().any(|r| r.contains("stationary")),
            "{:?}",
            e.rejections
        );
    }

    #[test]
    fn speed_gate_rejects_slow_and_fast() {
        let pts = |v: f64| -> Vec<(String, (f64, f64), i64)> {
            (0..4)
                .map(|i| {
                    (
                        format!("N{i}"),
                        (i as f64 * 2000.0, 0.0),
                        (i as f64 * 2000.0 / v * 1e6) as i64,
                    )
                })
                .collect()
        };
        assert!(
            matches!(fit_track(&pts(50.0)), FitResult::Accepted(f) if (f.speed_mps - 50.0).abs() < 0.1)
        );
        assert!(matches!(fit_track(&pts(10.0)), FitResult::Rejected(r) if r.contains("slow")));
        assert!(
            matches!(fit_track(&pts(120.0)), FitResult::Rejected(r) if r.contains("implausible"))
        );
        // One wild CPA (e.g. live node clip played out of sync) is dropped as an outlier.
        let mut p = pts(50.0);
        p.push(("N9".into(), (8000.0, 0.0), 0));
        assert!(matches!(fit_track(&p), FitResult::Accepted(f) if f.used.len() == 4));
    }

    #[test]
    fn t1_requires_acoustically_consistent_timing() {
        let nodes = line_nodes();
        let mut e = TierEngine::new(&nodes, vec![]);
        let rep = |id: &str, t: i64| Report {
            node_id: id.into(),
            ts_us: t,
            level_db: 60.0,
            f0_hz: 110.0,
            score: 0.9,
            simulated: false,
        };
        let mut out = Vec::new();
        for i in 0..3 {
            out.extend(e.on_report(rep("N01", i * 250_000)));
        }
        // N03 is 4 km away: 2.2 s ≤ 4000/343 + 1 ≈ 12.7 s ⇒ consistent with one emission ⇒ T1.
        for i in 0..3 {
            out.extend(e.on_report(rep("N03", 2_200_000 + i * 250_000)));
        }
        let a = alerts(&out);
        assert_eq!(a.last().unwrap().tier, AlertTier::T1);
        assert_eq!(a.last().unwrap().provenance, Provenance::Modeled);
        assert_eq!(e.board_level(), 2);

        // Two adjacent nodes (2 km) whose reports are 30 s apart are NOT one emission.
        let mut e = TierEngine::new(&nodes, vec![]);
        let mut out = Vec::new();
        for i in 0..3 {
            out.extend(e.on_report(rep("N01", i * 250_000)));
        }
        for i in 0..3 {
            out.extend(e.on_report(rep("N02", 30_000_000 + i * 250_000)));
        }
        assert!(alerts(&out).iter().all(|a| a.tier == AlertTier::T0));
    }

    #[test]
    fn operator_decision_is_preserved_and_incident_expires_only_if_undecided() {
        let nodes = line_nodes();
        let mut e = TierEngine::new(&nodes, objectives());
        run(&mut e, &nodes, 50.0, None, 200, 1800.0);
        e.tick(1_000_000_000 + 210 * 1_000_000); // finalise last CPA (new evidence)
        let mut a = e.current_alert().unwrap().clone();
        a.tier = AlertTier::T3;
        a.status = AlertStatus::Confirmed;
        a.operator_decision = Some(orbweaver_contracts::OperatorDecision {
            decision: orbweaver_contracts::OperatorDecisionChoice::Confirm,
            operator_id: "ISU-TL-OP-01".into(),
            ts: "2026-11-28T21:20:00Z".into(),
            note: None,
        });
        e.apply_operator_update(&a);
        let out = e.tick(1_000_000_000 + 400 * 1_000_000);
        assert!(
            alerts(&out).is_empty(),
            "confirmed alert is not expired by the engine"
        );
        assert_eq!(e.board_level(), 0);
    }

    #[test]
    fn loads_p4_objectives_geojson() {
        let objs = load_objectives(&default_objectives_path());
        assert!(objs.len() > 10, "{}", objs.len());
        assert!(objs.iter().any(|o| o.kind == ObjectiveKind::Hospital));
        assert!(load_objectives(Path::new("/nonexistent.geojson")).is_empty());
    }

    #[test]
    fn uuid_is_v4_shaped() {
        let u = uuid_v4();
        assert_eq!(u.len(), 36);
        assert_eq!(&u[14..15], "4");
    }
}
