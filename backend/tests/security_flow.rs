//! Visible-security demo flow end to end (AGENTS §1 step 4): board tap → TAMPER,
//! USB unplug → ZONE_MUTE (+ restore), forged / replayed uplinks rejected via REST.

use std::time::{Duration, Instant};

use axum::body::Body;
use axum::http::{Request, StatusCode};
use orbweaver_backend::dsp::ClipRule;
use orbweaver_backend::live::LivePipeline;
use orbweaver_backend::serial::{BoardFrame, StatusFrame};
use orbweaver_backend::{build_router, default_fixtures_dir, AppState};
use orbweaver_contracts::{
    AudioSource, LinkStatus, NodeStatus, Provenance, SecurityEvent, SecurityEventKind, WsEnvelope,
    WsMessageType,
};
use tokio::sync::broadcast::Receiver;
use tower::ServiceExt;

fn status(ax: i16, az: i16) -> BoardFrame {
    BoardFrame::Status(StatusFrame {
        button: false,
        pot: 300,
        light: 80,
        accel_x_mg: ax,
        accel_y_mg: 0,
        accel_z_mg: az,
        temp_c_x10: 70,
        rh_x10: 800,
        pressure_pa: 101_500,
        flags: 0,
    })
}

fn drain(rx: &mut Receiver<String>) -> Vec<WsEnvelope> {
    let mut out = Vec::new();
    while let Ok(line) = rx.try_recv() {
        let env: WsEnvelope = serde_json::from_str(&line).unwrap();
        env.validate().unwrap();
        out.push(env);
    }
    out
}

fn security_events(envs: &[WsEnvelope]) -> Vec<SecurityEvent> {
    envs.iter()
        .filter(|e| e.msg_type == WsMessageType::SecurityEvent)
        .map(|e| serde_json::from_value(e.payload.clone()).unwrap())
        .collect()
}

fn n07(envs: &[WsEnvelope]) -> Vec<NodeStatus> {
    envs.iter()
        .filter(|e| e.msg_type == WsMessageType::NodeStatus)
        .map(|e| serde_json::from_value::<NodeStatus>(e.payload.clone()).unwrap())
        .filter(|n| n.node_id == "N07")
        .inspect(|n| n.validate().unwrap())
        .collect()
}

#[test]
fn board_tap_raises_observed_tamper_and_unplug_raises_zone_mute() {
    let state = AppState::from_fixtures(AudioSource::Grove, default_fixtures_dir()).unwrap();
    let mut rx = state.tx.subscribe();
    let mut p = LivePipeline::new(
        AudioSource::Grove,
        ClipRule::GroveUpperRail,
        state.live.clone(),
        state.tx.clone(),
    );

    for _ in 0..20 {
        p.on_board_frame(status(0, 1000));
    }
    assert!(security_events(&drain(&mut rx)).is_empty());

    p.on_board_frame(status(700, 1500)); // tap
    let envs = drain(&mut rx);
    let ev = security_events(&envs);
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0].kind, SecurityEventKind::Tamper);
    assert_eq!(ev[0].provenance, Provenance::Observed);
    assert_eq!(ev[0].node_id.as_deref(), Some("N07"));
    assert!(n07(&envs).last().unwrap().tamper);

    // Silence (USB unplugged): watchdog fires once.
    let later = Instant::now() + Duration::from_secs(3);
    for line in state.live.check_link(later) {
        state.tx.send(line).unwrap();
    }
    assert!(state
        .live
        .check_link(later + Duration::from_secs(1))
        .is_empty());
    let envs = drain(&mut rx);
    let ev = security_events(&envs);
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0].kind, SecurityEventKind::ZoneMute);
    assert_eq!(ev[0].provenance, Provenance::Observed);
    assert_eq!(n07(&envs).last().unwrap().link, LinkStatus::Mute);
    let api_nodes = state.nodes.read().unwrap();
    assert_eq!(
        api_nodes.iter().find(|n| n.node_id == "N07").unwrap().link,
        LinkStatus::Mute,
        "REST /api/nodes shares the registry"
    );
    drop(api_nodes);

    // Board back: link restored.
    p.on_board_frame(status(0, 1000));
    let envs = drain(&mut rx);
    assert_eq!(n07(&envs).first().unwrap().link, LinkStatus::Ok);
}

#[tokio::test]
async fn rest_inject_forged_and_replay_go_through_real_verifier() {
    let state = AppState::from_fixtures(AudioSource::Mock, default_fixtures_dir()).unwrap();
    let mut rx = state.tx.subscribe();
    let app = build_router(state);

    for (kind, expected) in [
        ("FORGED_MESSAGE", SecurityEventKind::SignatureInvalid),
        ("REPLAY", SecurityEventKind::ReplayRejected),
        ("REPLAY", SecurityEventKind::ReplayRejected),
        ("FORGED_MESSAGE", SecurityEventKind::SignatureInvalid),
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/demo/inject")
                    .header("content-type", "application/json")
                    .body(Body::from(format!(
                        r#"{{"kind":"{kind}","node_id":"N03"}}"#
                    )))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::ACCEPTED);
        let ev = security_events(&drain(&mut rx));
        assert_eq!(ev.len(), 1);
        assert_eq!(ev[0].kind, expected);
        assert_eq!(ev[0].provenance, Provenance::Hypothetical);
        assert_eq!(ev[0].node_id.as_deref(), Some("N03"));
    }

    // Unknown field still rejected (Guardrail 5 deny_unknown_fields).
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/demo/inject")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"kind":"REPLAY","raw_audio":"AAAA"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(resp.status().is_client_error());
}
