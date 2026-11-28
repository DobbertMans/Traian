//! Runtime glue for the tier engine: one tokio task owns [`TierEngine`], fed by live-node reports,
//! the HYPOTHETICAL companion replay and operator decisions; outputs go to `/ws/live`,
//! `GET /api/alerts` and the board's `0x10 ALERT` level.
//!
//! **Companion replay (HYPOTHETICAL).** The kit is one physical node (N07). To show T1/T2 on stage,
//! the first live T0 starts a replayed drone pass along `contracts/fixtures/track.json` at the
//! fixture speed; illustrative nodes within the estimated detection range report with spherical
//! spreading from the assumed 110 dB @ 1 m source. Every output that includes a replayed node is
//! `HYPOTHETICAL` with the "Audio nod 2 simulat (redare)" label. Disable with `--no-companions`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use orbweaver_contracts::{Alert, NodeStatus, Track, WsMessageType};
use tokio::sync::mpsc;

use crate::live::{self, LIVE_NODE_ID};
use crate::tiers::{self, Report, TierEngine, TierOutput};
use crate::time::now_unix_micros;
use crate::AppState;

pub enum EngineMsg {
    Report(Report),
    /// Operator decision applied via `POST /api/alerts/{id}/decision`.
    Operator(Box<Alert>),
}

/// Companion detection range: matches the modeled range estimate (D-14) order of magnitude.
pub const COMPANION_RANGE_M: f64 = 3_100.0;
const COMPANION_PERIOD: Duration = Duration::from_millis(250);
const LEAD_IN_M: f64 = 1_500.0;
const EXTEND_M: f64 = 15_000.0;

/// Insert or merge an engine alert into the REST store without overriding an operator decision.
pub fn upsert_alert(state: &AppState, incoming: &Alert) -> Alert {
    let mut alerts = state.alerts.write().expect("alerts lock poisoned");
    match alerts.iter_mut().find(|a| a.alert_id == incoming.alert_id) {
        Some(existing) if existing.operator_decision.is_some() => {
            existing.node_ids = incoming.node_ids.clone();
            existing.track_id = incoming.track_id.clone();
            existing.exposed_objectives = incoming.exposed_objectives.clone();
            existing.updated_ts = incoming.updated_ts.clone();
            existing.clone()
        }
        Some(existing) => {
            *existing = incoming.clone();
            existing.clone()
        }
        None => {
            alerts.push(incoming.clone());
            incoming.clone()
        }
    }
}

fn publish(state: &AppState, out: TierOutput) -> Option<Alert> {
    let shared = &state.live;
    let (line, alert) = match out {
        TierOutput::Detection(d) => (
            live::envelope_line(
                shared,
                WsMessageType::DetectionEvent,
                d.provenance,
                &d,
                d.ui_label.clone(),
            ),
            None,
        ),
        TierOutput::Track(t) => (
            live::envelope_line(
                shared,
                WsMessageType::Track,
                t.provenance,
                &t,
                t.ui_label.clone(),
            ),
            None,
        ),
        TierOutput::Alert(a) => {
            if let Err(err) = a.validate() {
                tracing::error!(%err, "engine produced an invalid alert; dropped");
                return None;
            }
            let stored = upsert_alert(state, &a);
            (
                live::envelope_line(
                    shared,
                    WsMessageType::Alert,
                    stored.provenance,
                    &stored,
                    stored.ui_label.clone(),
                ),
                Some(stored),
            )
        }
    };
    if let Some(line) = line {
        let _ = state.tx.send(line);
    }
    alert
}

/// Spawn the tier engine task and register its inbox on `state.live`.
pub fn spawn_tier_engine(state: AppState, companions: bool) {
    let (tx, mut rx) = mpsc::unbounded_channel::<EngineMsg>();
    if state.live.engine_tx.set(tx.clone()).is_err() {
        tracing::warn!("tier engine already running");
        return;
    }
    let nodes = state.nodes.read().expect("nodes lock poisoned").clone();
    let objectives = tiers::load_objectives(&tiers::default_objectives_path());
    tracing::info!(
        objectives = objectives.len(),
        companions,
        "tier engine started"
    );
    let track = load_track(&state);
    let sim_running = Arc::new(AtomicBool::new(false));

    tokio::spawn(async move {
        let mut engine = TierEngine::new(&nodes, objectives);
        let mut tick = tokio::time::interval(Duration::from_millis(250));
        loop {
            let outputs = tokio::select! {
                msg = rx.recv() => match msg {
                    Some(EngineMsg::Report(r)) => engine.on_report(r),
                    Some(EngineMsg::Operator(a)) => { engine.apply_operator_update(&a); Vec::new() }
                    None => break,
                },
                _ = tick.tick() => engine.tick(now_unix_micros()),
            };
            for out in outputs {
                if let Some(alert) = publish(&state, out) {
                    let live_started = alert.node_ids.iter().any(|n| n == LIVE_NODE_ID);
                    if companions && live_started && !sim_running.swap(true, Ordering::SeqCst) {
                        if let Some(track) = track.clone() {
                            spawn_companion_replay(
                                track,
                                nodes.clone(),
                                tx.clone(),
                                sim_running.clone(),
                            );
                        }
                    }
                }
            }
            state
                .live
                .board_level
                .store(engine.board_level(), Ordering::Relaxed);
        }
    });
}

fn load_track(state: &AppState) -> Option<Track> {
    let raw = std::fs::read_to_string(state.fixtures_dir.join("track.json")).ok()?;
    serde_json::from_str(&raw).ok()
}

/// Local flat-earth helpers (corridor scale, < 0.1 % error).
fn xy(lat0: f64, lat: f64, lon: f64) -> (f64, f64) {
    const R: f64 = 6_371_000.0;
    (
        lon.to_radians() * R * lat0.to_radians().cos(),
        lat.to_radians() * R,
    )
}

/// Polyline (metres) of the replayed pass: lead-in + fixture track + extension along final heading.
pub fn replay_path(track: &Track) -> Vec<(f64, f64)> {
    let lat0 = track.points[0].lat;
    let mut p: Vec<(f64, f64)> = track
        .points
        .iter()
        .map(|q| xy(lat0, q.lat, q.lon))
        .collect();
    let unit = |a: (f64, f64), b: (f64, f64)| {
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let n = (dx * dx + dy * dy).sqrt().max(1e-9);
        (dx / n, dy / n)
    };
    let u0 = unit(p[0], p[1]);
    let n = p.len();
    let u1 = unit(p[n - 2], p[n - 1]);
    p.insert(0, (p[0].0 - u0.0 * LEAD_IN_M, p[0].1 - u0.1 * LEAD_IN_M));
    let last = *p.last().expect("non-empty");
    p.push((last.0 + u1.0 * EXTEND_M, last.1 + u1.1 * EXTEND_M));
    p
}

pub fn position_at(path: &[(f64, f64)], s: f64) -> Option<(f64, f64)> {
    let mut left = s;
    for w in path.windows(2) {
        let seg = ((w[1].0 - w[0].0).powi(2) + (w[1].1 - w[0].1).powi(2)).sqrt();
        if left <= seg {
            let f = left / seg.max(1e-9);
            return Some((
                w[0].0 + f * (w[1].0 - w[0].0),
                w[0].1 + f * (w[1].1 - w[0].1),
            ));
        }
        left -= seg;
    }
    None
}

/// Companion reports for one instant of the replayed pass.
pub fn companion_reports(
    path: &[(f64, f64)],
    lat0: f64,
    nodes: &[NodeStatus],
    s: f64,
    ts_us: i64,
) -> Option<Vec<Report>> {
    let drone = position_at(path, s)?;
    Some(
        nodes
            .iter()
            .filter(|n| n.node_id != LIVE_NODE_ID)
            .filter_map(|n| {
                let p = xy(lat0, n.lat, n.lon);
                let r = ((p.0 - drone.0).powi(2) + (p.1 - drone.1).powi(2)).sqrt();
                (r < COMPANION_RANGE_M).then(|| Report {
                    node_id: n.node_id.clone(),
                    ts_us,
                    level_db: crate::env::ASSUMED_SOURCE_LEVEL_DB - 20.0 * r.max(1.0).log10(),
                    f0_hz: 96.0,
                    score: 0.9,
                    simulated: true,
                })
            })
            .collect(),
    )
}

fn spawn_companion_replay(
    track: Track,
    nodes: Vec<NodeStatus>,
    tx: mpsc::UnboundedSender<EngineMsg>,
    running: Arc<AtomicBool>,
) {
    tokio::spawn(async move {
        tracing::info!(
            speed = track.speed_mps,
            "companion replay started (HYPOTHETICAL)"
        );
        let path = replay_path(&track);
        let lat0 = track.points[0].lat;
        let start = Instant::now();
        let mut interval = tokio::time::interval(COMPANION_PERIOD);
        loop {
            interval.tick().await;
            let s = start.elapsed().as_secs_f64() * track.speed_mps;
            let Some(reports) = companion_reports(&path, lat0, &nodes, s, now_unix_micros()) else {
                break;
            };
            for r in reports {
                if tx.send(EngineMsg::Report(r)).is_err() {
                    break;
                }
            }
        }
        tracing::info!("companion replay finished");
        running.store(false, Ordering::SeqCst);
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::default_fixtures_dir;
    use orbweaver_contracts::AlertTier;

    #[test]
    fn replayed_pass_through_tier_engine_reaches_t2_at_fixture_speed() {
        let dir = default_fixtures_dir();
        let track: Track =
            serde_json::from_str(&std::fs::read_to_string(dir.join("track.json")).unwrap())
                .unwrap();
        let nodes: Vec<NodeStatus> =
            serde_json::from_str(&std::fs::read_to_string(dir.join("nodes.json")).unwrap())
                .unwrap();
        let mut engine = TierEngine::new(
            &nodes,
            tiers::load_objectives(&tiers::default_objectives_path()),
        );
        let path = replay_path(&track);
        let lat0 = track.points[0].lat;
        let mut alerts = Vec::new();
        let mut tracks = Vec::new();
        let t0 = 1_800_000_000_000_000i64;
        for step in 0.. {
            let t = t0 + step * 250_000;
            let s = step as f64 * 0.25 * track.speed_mps;
            let Some(reports) = companion_reports(&path, lat0, &nodes, s, t) else {
                break;
            };
            assert!(reports
                .iter()
                .all(|r| r.node_id != LIVE_NODE_ID && r.simulated));
            for r in reports {
                for o in engine.on_report(r) {
                    match o {
                        TierOutput::Alert(a) => alerts.push(a),
                        TierOutput::Track(tr) => tracks.push(tr),
                        TierOutput::Detection(_) => {}
                    }
                }
            }
            for o in engine.tick(t) {
                if let TierOutput::Alert(a) = o {
                    alerts.push(a);
                }
            }
        }
        let tiers_seen: Vec<AlertTier> = alerts.iter().map(|a| a.tier).collect();
        assert!(
            tiers_seen.contains(&AlertTier::T2),
            "{tiers_seen:?} {:?}",
            engine.rejections
        );
        assert!(!tiers_seen.contains(&AlertTier::T3));
        let tr = tracks.last().unwrap();
        assert!((30.0..=70.0).contains(&tr.speed_mps), "{}", tr.speed_mps);
        assert!(
            (80.0..=150.0).contains(&tr.heading_deg),
            "{}",
            tr.heading_deg
        );
        let t2 = alerts.iter().find(|a| a.tier == AlertTier::T2).unwrap();
        assert_eq!(t2.provenance, orbweaver_contracts::Provenance::Hypothetical);
        assert!(
            !t2.exposed_objectives.is_empty(),
            "objectives ahead toward Tulcea"
        );
    }
}
