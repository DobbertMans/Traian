//! OrbWeaver Rust Backend (owned by `P2`).
//!
//! Serves REST endpoints defined in `contracts/api.yaml` and `/ws/live`:
//! - `--source mock`: deterministic replay of `contracts/fixtures/ws_replay_drone_pass.jsonl`;
//! - `--source grove|mic`: live 2,048-pt FFT spectra (`dsp`), kit environment readings (`env`),
//!   and `system` heartbeats from the Grove serial link (`serial`) or the laptop mic (`mic`).
//!
//! Gate 2 adds the lab classifier, T0–T3 correlation, HMAC/anti-replay and OSNMA verification.

pub mod classifier;
pub mod dsp;
pub mod engine;
pub mod env;
pub mod integrity;
pub mod live;
pub mod mic;
pub mod osnma;
pub mod security;
pub mod serial;
pub mod tiers;
pub mod time;

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path as AxumPath, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use orbweaver_contracts::{
    honesty_labels, AcceptedResponse, Alert, AlertStatus, AlertTier, AudioSource, CalibrateRequest,
    ConfigResponse, DemoInjectKind, DemoInjectRequest, HealthResponse, LinkStatus, NodeStatus,
    OperatorDecision, OperatorDecisionChoice, OperatorDecisionRequest, ProblemDetails, Provenance,
    SecurityEvent, SecurityEventKind, SensitivityRequest, WsEnvelope, WsMessageType, FFT_SIZE,
    SAMPLE_RATE_HZ, SERIAL_BAUD,
};
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};

use crate::live::{LiveShared, LIVE_NODE_ID};
use crate::security::{Keyring, UplinkGateway};
use crate::time::now_rfc3339;

#[derive(Clone)]
pub struct AppState {
    pub source: AudioSource,
    pub fixtures_dir: PathBuf,
    pub nodes: Arc<RwLock<Vec<NodeStatus>>>,
    pub alerts: Arc<RwLock<Vec<Alert>>>,
    pub tx: broadcast::Sender<String>,
    pub live: Arc<LiveShared>,
    /// Simulated LoRa uplink gateway with real HMAC-SHA256 + anti-replay verification.
    pub uplink: Arc<Mutex<UplinkGateway>>,
}

impl AppState {
    pub fn from_fixtures(source: AudioSource, fixtures_dir: PathBuf) -> Result<Self, String> {
        let nodes_raw = std::fs::read_to_string(fixtures_dir.join("nodes.json"))
            .map_err(|e| format!("failed reading nodes.json: {e}"))?;
        let nodes: Vec<NodeStatus> =
            serde_json::from_str(&nodes_raw).map_err(|e| format!("invalid nodes.json: {e}"))?;

        let alerts_raw = std::fs::read_to_string(fixtures_dir.join("alerts.json"))
            .map_err(|e| format!("failed reading alerts.json: {e}"))?;
        let alerts: Vec<Alert> =
            serde_json::from_str(&alerts_raw).map_err(|e| format!("invalid alerts.json: {e}"))?;

        let (tx, _rx) = broadcast::channel(256);
        let nodes = Arc::new(RwLock::new(nodes));
        Ok(Self {
            source,
            fixtures_dir,
            live: Arc::new(LiveShared::with_nodes(source, nodes.clone())),
            nodes,
            alerts: Arc::new(RwLock::new(alerts)),
            tx,
            uplink: Arc::new(Mutex::new(
                UplinkGateway::new(Keyring::from_env_or_random()),
            )),
        })
    }
}

pub fn default_fixtures_dir() -> PathBuf {
    let local = Path::new("contracts/fixtures");
    if local.exists() {
        return local.to_path_buf();
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("contracts")
        .join("fixtures")
}

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/health", get(get_health))
        .route("/api/config", get(get_config))
        .route("/api/nodes", get(list_nodes))
        .route("/api/alerts", get(list_alerts))
        .route("/api/alerts/{alert_id}/decision", post(decide_alert))
        .route("/api/calibrate", post(start_calibration))
        .route("/api/sensitivity", post(set_sensitivity))
        .route("/api/osnma/demo", get(get_osnma_demo))
        .route("/api/demo/inject", post(inject_demo_event))
        .route("/ws/live", get(ws_live_handler))
        .layer(cors)
        .with_state(state)
}

fn problem_response(status: StatusCode, title: &str, detail: impl Into<String>) -> Response {
    let body = ProblemDetails {
        problem_type: format!("https://orbweaver.local/problems/{}", status.as_u16()),
        title: title.to_string(),
        status: status.as_u16(),
        detail: detail.into(),
        instance: None,
    };
    let json = serde_json::to_string(&body).unwrap_or_else(|_| "{}".to_string());
    (
        status,
        [(header::CONTENT_TYPE, "application/problem+json")],
        json,
    )
        .into_response()
}

async fn get_health(State(state): State<AppState>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        source: state.source,
    })
}

async fn get_config(State(state): State<AppState>) -> Json<ConfigResponse> {
    let mode = if state.source == AudioSource::Mock {
        "MOCK"
    } else {
        "LIVE"
    };
    Json(ConfigResponse {
        mode: mode.to_string(),
        source: state.source,
        sample_rate_hz: SAMPLE_RATE_HZ,
        fft_size: FFT_SIZE,
        baud: SERIAL_BAUD,
        honesty_labels: honesty_labels(),
    })
}

async fn list_nodes(State(state): State<AppState>) -> Json<Vec<NodeStatus>> {
    let nodes = state.nodes.read().expect("nodes lock poisoned").clone();
    Json(nodes)
}

async fn list_alerts(State(state): State<AppState>) -> Json<Vec<Alert>> {
    let alerts = state.alerts.read().expect("alerts lock poisoned").clone();
    Json(alerts)
}

async fn decide_alert(
    State(state): State<AppState>,
    AxumPath(alert_id): AxumPath<String>,
    Json(req): Json<OperatorDecisionRequest>,
) -> Response {
    if req.operator_id.trim().len() < 2 {
        return problem_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Invalid operator_id",
            "operator_id must be a pseudonymous identifier of at least 2 characters",
        );
    }

    let mut alerts = state.alerts.write().expect("alerts lock poisoned");
    let Some(alert) = alerts.iter_mut().find(|a| a.alert_id == alert_id) else {
        return problem_response(
            StatusCode::NOT_FOUND,
            "Alert not found",
            format!("Alert '{alert_id}' does not exist"),
        );
    };

    let ts = now_rfc3339();
    alert.operator_decision = Some(OperatorDecision {
        decision: req.decision,
        operator_id: req.operator_id,
        ts: ts.clone(),
        note: req.note,
    });
    alert.updated_ts = ts.clone();

    match req.decision {
        OperatorDecisionChoice::Confirm => {
            alert.tier = AlertTier::T3;
            alert.status = AlertStatus::Confirmed;
        }
        OperatorDecisionChoice::Reject => {
            alert.status = AlertStatus::Rejected;
        }
    }

    if let Err(err) = alert.validate() {
        return problem_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Guardrail validation failed",
            err.to_string(),
        );
    }

    let updated = alert.clone();
    drop(alerts);
    if let Some(engine) = state.live.engine_tx.get() {
        let _ = engine.send(engine::EngineMsg::Operator(Box::new(updated.clone())));
    }
    if let Ok(payload) = serde_json::to_value(&updated) {
        let env = WsEnvelope {
            v: 1,
            msg_type: WsMessageType::Alert,
            seq: state.live.next_seq(),
            ts,
            provenance: updated.provenance,
            payload,
            ui_label: updated.ui_label.clone(),
        };
        if let Ok(line) = serde_json::to_string(&env) {
            let _ = state.tx.send(line);
        }
    }

    (StatusCode::OK, Json(updated)).into_response()
}

async fn get_osnma_demo(State(state): State<AppState>) -> Response {
    let vector = match osnma::OsnmaVector::committed() {
        Ok(v) => v,
        Err(err) => {
            return problem_response(
                StatusCode::SERVICE_UNAVAILABLE,
                "OSNMA vector unavailable",
                format!("{err:?}"),
            )
        }
    };
    let nodes = state.nodes.read().expect("nodes lock poisoned").clone();
    let result = osnma::demo_result(&vector, &nodes, &now_rfc3339());
    if let Err(err) = result.validate() {
        return problem_response(
            StatusCode::SERVICE_UNAVAILABLE,
            "OSNMA guardrail validation failed",
            err.to_string(),
        );
    }
    (StatusCode::OK, Json(result)).into_response()
}

async fn start_calibration(
    State(state): State<AppState>,
    Json(req): Json<CalibrateRequest>,
) -> Response {
    if !(5..=10).contains(&req.seconds) {
        return problem_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Invalid calibration window",
            "seconds must be between 5 and 10 inclusive",
        );
    }
    // Picked up by the acquisition thread on its next audio chunk (no-op in mock replay).
    state.live.request_calibration(req.seconds);
    (
        StatusCode::ACCEPTED,
        Json(AcceptedResponse {
            accepted: true,
            detail: format!("Noise-floor calibration scheduled for {} s", req.seconds),
            provenance: Provenance::Modeled,
        }),
    )
        .into_response()
}

/// `POST /api/sensitivity` (D-37): console slider stand-in for the Grove A0 pot.
async fn set_sensitivity(
    State(state): State<AppState>,
    Json(req): Json<SensitivityRequest>,
) -> Response {
    if let Err(err) = req.validate() {
        return problem_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Invalid sensitivity",
            err.to_string(),
        );
    }
    let k = (req.k * 100.0).round() / 100.0;
    // Picked up by the acquisition thread on its next audio chunk (no-op in mock replay).
    state.live.set_k(k);
    let detail = if state.live.source == AudioSource::Mock {
        format!("Sensitivity k = {k} stored; mock replay spectra are fixed fixtures")
    } else {
        format!("Detection sensitivity set to k = {k} (threshold = median + k·MAD)")
    };
    (
        StatusCode::ACCEPTED,
        Json(AcceptedResponse {
            accepted: true,
            detail,
            provenance: Provenance::Modeled,
        }),
    )
        .into_response()
}

async fn inject_demo_event(
    State(state): State<AppState>,
    Json(req): Json<DemoInjectRequest>,
) -> Response {
    let ts = now_rfc3339();
    let mock_label = || Some("MOD SIMULARE – fără hardware".to_string());
    let event = match req.kind {
        // Forged / replayed uplinks run through the real HMAC-SHA256 + frame-counter verifier.
        DemoInjectKind::ForgedMessage => {
            let node_id = req.node_id.unwrap_or_else(|| "N03".to_string());
            state
                .uplink
                .lock()
                .expect("uplink lock poisoned")
                .inject_forged(&node_id, &ts)
        }
        DemoInjectKind::Replay => {
            let node_id = req.node_id.unwrap_or_else(|| "N03".to_string());
            state
                .uplink
                .lock()
                .expect("uplink lock poisoned")
                .inject_replay(&node_id, &ts)
        }
        // Physical events are simulated here; on the live kit they are detected for real
        // (board tap → TAMPER, USB unplug → ZONE_MUTE).
        DemoInjectKind::Tamper => SecurityEvent {
            event_id: format!("SEC-DEMO-{}", state.live.next_seq()),
            kind: SecurityEventKind::Tamper,
            node_id: Some(req.node_id.unwrap_or_else(|| LIVE_NODE_ID.to_string())),
            ts: ts.clone(),
            detail: "Demo injection: board shock / enclosure tamper event.".to_string(),
            provenance: Provenance::Hypothetical,
            ui_label: mock_label(),
        },
        DemoInjectKind::ZoneMute => SecurityEvent {
            event_id: format!("SEC-DEMO-{}", state.live.next_seq()),
            kind: SecurityEventKind::ZoneMute,
            node_id: Some(req.node_id.unwrap_or_else(|| LIVE_NODE_ID.to_string())),
            ts: ts.clone(),
            detail: "Demo injection: node heartbeat timeout (zonă mută).".to_string(),
            provenance: Provenance::Hypothetical,
            ui_label: mock_label(),
        },
    };

    if let Some(line) = live::envelope_line(
        &state.live,
        WsMessageType::SecurityEvent,
        event.provenance,
        &event,
        event.ui_label.clone(),
    ) {
        let _ = state.tx.send(line);
    }
    // Reflect simulated physical events on the node card.
    if let Some(node_id) = event.node_id.as_deref() {
        let update = match event.kind {
            SecurityEventKind::Tamper => state.live.update_node(node_id, |n| n.tamper = true),
            SecurityEventKind::ZoneMute => state
                .live
                .update_node(node_id, |n| n.link = LinkStatus::Mute),
            _ => None,
        };
        if let Some(line) = update.and_then(|n| state.live.node_status_line(&n)) {
            let _ = state.tx.send(line);
        }
    }

    (
        StatusCode::ACCEPTED,
        Json(AcceptedResponse {
            accepted: true,
            detail: format!("{:?}: {}", event.kind, event.detail),
            provenance: Provenance::Hypothetical,
        }),
    )
        .into_response()
}

async fn ws_live_handler(ws: WebSocketUpgrade, State(state): State<AppState>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws_socket(socket, state))
}

async fn handle_ws_socket(socket: WebSocket, state: AppState) {
    if state.source == AudioSource::Mock {
        handle_ws_mock(socket, state).await;
    } else {
        handle_ws_live(socket, state).await;
    }
}

/// Live mode: snapshot (`system` + illustrative `node_status`) then the broadcast stream.
async fn handle_ws_live(mut socket: WebSocket, state: AppState) {
    let mut rx = state.tx.subscribe();
    let mut snapshot: Vec<String> = live::system_line(&state.live).into_iter().collect();
    let nodes = state.nodes.read().expect("nodes lock poisoned").clone();
    for node in &nodes {
        snapshot.extend(live::envelope_line(
            &state.live,
            WsMessageType::NodeStatus,
            node.provenance,
            node,
            node.ui_label.clone(),
        ));
    }
    for line in snapshot {
        if socket.send(Message::Text(line.into())).await.is_err() {
            return;
        }
    }
    loop {
        tokio::select! {
            msg = rx.recv() => match msg {
                Ok(line) => {
                    if socket.send(Message::Text(line.into())).await.is_err() {
                        break;
                    }
                }
                Err(broadcast::error::RecvError::Lagged(n)) => {
                    tracing::debug!(skipped = n, "ws client lagging; dropped frames");
                }
                Err(broadcast::error::RecvError::Closed) => break,
            },
            incoming = socket.recv() => {
                if !matches!(incoming, Some(Ok(_))) {
                    break;
                }
            }
        }
    }
}

/// Mock mode: deterministic fixture replay interleaved with injected demo events.
async fn handle_ws_mock(mut socket: WebSocket, state: AppState) {
    let replay_path = state.fixtures_dir.join("ws_replay_drone_pass.jsonl");
    let replay_lines: Vec<String> = std::fs::read_to_string(&replay_path)
        .unwrap_or_default()
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(ToOwned::to_owned)
        .collect();

    let mut rx = state.tx.subscribe();
    let mut idx = 0usize;
    let mut interval = tokio::time::interval(Duration::from_millis(750));

    loop {
        tokio::select! {
            _ = interval.tick() => {
                if !replay_lines.is_empty() {
                    let frame = &replay_lines[idx % replay_lines.len()];
                    idx += 1;
                    if socket.send(Message::Text(frame.clone().into())).await.is_err() {
                        break;
                    }
                }
            }
            Ok(broadcast_msg) = rx.recv() => {
                if socket.send(Message::Text(broadcast_msg.into())).await.is_err() {
                    break;
                }
            }
            incoming = socket.recv() => {
                if incoming.is_none() {
                    break;
                }
            }
        }
    }
}
