//! OrbWeaver Rust Backend (Day-0 runnable skeleton; owned by `P2` after Day 0).
//!
//! Serves REST endpoints defined in `contracts/api.yaml` and `/ws/live` deterministic replay
//! in `--source mock` mode. `P2` will add Grove serial reader, laptop mic (`cpal`),
//! live 2,048-pt FFT (`rustfft`), lab classifier, T0–T3 correlation, and OSNMA verification.

use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path as AxumPath, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use orbweaver_contracts::{
    honesty_labels, AcceptedResponse, Alert, AlertStatus, AlertTier, AudioSource, CalibrateRequest,
    ConfigResponse, DemoInjectKind, DemoInjectRequest, HealthResponse, NodeStatus,
    OperatorDecision, OperatorDecisionChoice, OperatorDecisionRequest, ProblemDetails, Provenance,
    SecurityEvent, SecurityEventKind, WsEnvelope, WsMessageType, FFT_SIZE, SAMPLE_RATE_HZ,
    SERIAL_BAUD,
};
use tokio::sync::broadcast;
use tower_http::cors::{Any, CorsLayer};

#[derive(Clone)]
pub struct AppState {
    pub source: AudioSource,
    pub fixtures_dir: PathBuf,
    pub nodes: Arc<RwLock<Vec<NodeStatus>>>,
    pub alerts: Arc<RwLock<Vec<Alert>>>,
    pub tx: broadcast::Sender<String>,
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

        let (tx, _rx) = broadcast::channel(128);
        Ok(Self {
            source,
            fixtures_dir,
            nodes: Arc::new(RwLock::new(nodes)),
            alerts: Arc::new(RwLock::new(alerts)),
            tx,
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

fn now_rfc3339_stub() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format!("2026-11-28T21:{:02}:{:02}Z", (secs / 60) % 60, secs % 60)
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

    let ts = now_rfc3339_stub();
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
    if let Ok(payload) = serde_json::to_value(&updated) {
        let env = WsEnvelope {
            v: 1,
            msg_type: WsMessageType::Alert,
            seq: 9001,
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

async fn start_calibration(Json(req): Json<CalibrateRequest>) -> Response {
    if !(5..=10).contains(&req.seconds) {
        return problem_response(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Invalid calibration window",
            "seconds must be between 5 and 10 inclusive",
        );
    }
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

async fn inject_demo_event(
    State(state): State<AppState>,
    Json(req): Json<DemoInjectRequest>,
) -> Response {
    let (kind, detail) = match req.kind {
        DemoInjectKind::ForgedMessage => (
            SecurityEventKind::SignatureInvalid,
            "Demo injection: forged LoRa uplink rejected (invalid 8-byte HMAC-SHA256).",
        ),
        DemoInjectKind::Replay => (
            SecurityEventKind::ReplayRejected,
            "Demo injection: replayed LoRa uplink rejected (stale frame_counter).",
        ),
        DemoInjectKind::Tamper => (
            SecurityEventKind::Tamper,
            "Demo injection: board shock / enclosure tamper event.",
        ),
        DemoInjectKind::ZoneMute => (
            SecurityEventKind::ZoneMute,
            "Demo injection: node heartbeat timeout (zonă mută).",
        ),
    };
    let ts = now_rfc3339_stub();
    let event = SecurityEvent {
        event_id: format!("SEC-DEMO-{}", ts.replace(':', "")),
        kind,
        node_id: Some(req.node_id.unwrap_or_else(|| "N07".to_string())),
        ts: ts.clone(),
        detail: detail.to_string(),
        provenance: Provenance::Hypothetical,
        ui_label: Some("MOD SIMULARE – fără hardware".to_string()),
    };

    if let Ok(payload) = serde_json::to_value(&event) {
        let env = WsEnvelope {
            v: 1,
            msg_type: WsMessageType::SecurityEvent,
            seq: 9500,
            ts,
            provenance: Provenance::Hypothetical,
            payload,
            ui_label: event.ui_label.clone(),
        };
        if let Ok(line) = serde_json::to_string(&env) {
            let _ = state.tx.send(line);
        }
    }

    (
        StatusCode::ACCEPTED,
        Json(AcceptedResponse {
            accepted: true,
            detail: format!("Injected HYPOTHETICAL security event: {:?}", event.kind),
            provenance: Provenance::Hypothetical,
        }),
    )
        .into_response()
}

async fn ws_live_handler(ws: WebSocketUpgrade, State(state): State<AppState>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_ws_socket(socket, state))
}

async fn handle_ws_socket(mut socket: WebSocket, state: AppState) {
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
