//! Gate 2 end to end: live audio → lab classification → T0 → board ALERT frame; companion replay
//! → T1; operator CONFIRM → T3 kept by the engine; OSNMA demo endpoint.

use std::io::Write;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::http::{Request, StatusCode};
use orbweaver_backend::dsp::ClipRule;
use orbweaver_backend::live::LivePipeline;
use orbweaver_backend::serial::{FrameParser, TYPE_ALERT};
use orbweaver_backend::{build_router, default_fixtures_dir, engine, AppState};
use orbweaver_contracts::{
    Alert, AlertStatus, AlertTier, AudioSource, Classification, ClassificationLabel,
    OsnmaDemoResult, OsnmaStatus, Provenance, WsEnvelope, WsMessageType,
};
use tower::ServiceExt;

#[derive(Clone, Default)]
struct Sink(Arc<Mutex<Vec<u8>>>);
impl Write for Sink {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(buf);
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

/// Stable 110 Hz harmonic series ("Shahed-like" lab proxy) over light noise.
fn engine_tone(secs: f32, offset: usize) -> Vec<f32> {
    let mut seed = 5u64;
    (offset..offset + (secs * 8000.0) as usize)
        .map(|i| {
            let t = i as f32 / 8000.0;
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            let n = ((seed >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * 0.02;
            n + (1..=6)
                .map(|h| 0.2 / h as f32 * (2.0 * std::f32::consts::PI * 110.0 * h as f32 * t).sin())
                .sum::<f32>()
        })
        .collect()
}

fn quiet(secs: f32) -> Vec<f32> {
    let mut seed = 9u64;
    (0..(secs * 8000.0) as usize)
        .map(|_| {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
            ((seed >> 40) as f32 / (1u64 << 24) as f32 - 0.5) * 0.02
        })
        .collect()
}

async fn post_json(app: &axum::Router, uri: &str, body: &str) -> (StatusCode, Vec<u8>) {
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(uri)
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    (
        status,
        axum::body::to_bytes(resp.into_body(), usize::MAX)
            .await
            .unwrap()
            .to_vec(),
    )
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn live_drone_proxy_reaches_t0_t1_and_t3_only_via_operator() {
    let state = AppState::from_fixtures(AudioSource::Grove, default_fixtures_dir()).unwrap();
    let mut rx = state.tx.subscribe();
    engine::spawn_tier_engine(state.clone(), true);
    let app = build_router(state.clone());

    let sink = Sink::default();
    let live = state.live.clone();
    let tx = state.tx.clone();
    let board = sink.clone();
    let pipeline = std::thread::spawn(move || {
        let mut p = LivePipeline::new(AudioSource::Grove, ClipRule::GroveUpperRail, live, tx);
        p.set_board(Some(Box::new(board)));
        p.on_samples(&quiet(6.0)); // start-up calibration on room noise
                                   // Real time matters for the engine (T0 window, companion replay): feed ~4 s live.
        for k in 0..32 {
            p.on_samples(&engine_tone(0.128, k * 1024));
            std::thread::sleep(Duration::from_millis(120));
        }
        p
    });

    let mut classes = Vec::new();
    let mut alerts: Vec<Alert> = Vec::new();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(15);
    while tokio::time::Instant::now() < deadline {
        let Ok(Ok(line)) = tokio::time::timeout(Duration::from_millis(500), rx.recv()).await else {
            if alerts.iter().any(|a| a.tier == AlertTier::T1) {
                break;
            }
            continue;
        };
        let env: WsEnvelope = serde_json::from_str(&line).unwrap();
        env.validate().unwrap();
        assert!(!line.contains("raw_audio"));
        match env.msg_type {
            WsMessageType::Classification => {
                let c: Classification = serde_json::from_value(env.payload).unwrap();
                c.validate().unwrap();
                classes.push(c.label);
            }
            WsMessageType::Alert => {
                let a: Alert = serde_json::from_value(env.payload).unwrap();
                a.validate().unwrap();
                assert_ne!(a.tier, AlertTier::T3, "engine must never emit T3");
                alerts.push(a);
            }
            _ => {}
        }
        if alerts.iter().any(|a| a.tier == AlertTier::T1) {
            break;
        }
    }
    let mut p = pipeline.join().unwrap();

    assert!(classes.contains(&ClassificationLabel::Drone), "{classes:?}");
    let t0 = alerts
        .iter()
        .find(|a| a.tier == AlertTier::T0)
        .expect("T0 from live N07");
    assert_eq!(t0.node_ids, ["N07"]);
    assert_eq!(t0.provenance, Provenance::Modeled);
    let t1 = alerts
        .iter()
        .find(|a| a.tier == AlertTier::T1)
        .expect("T1 with companions");
    assert_eq!(
        t1.provenance,
        Provenance::Hypothetical,
        "companions are simulated"
    );

    // Board got a 0x10 ALERT with level >= 1 (LED on).
    p.on_samples(&engine_tone(0.128, 0));
    let bytes = sink.0.lock().unwrap().clone();
    let levels: Vec<u8> = FrameParser::new()
        .push_slice(&bytes)
        .into_iter()
        .filter(|f| f.frame_type == TYPE_ALERT)
        .map(|f| f.payload[0])
        .collect();
    assert!(levels.iter().any(|&l| l >= 1), "{levels:?}");

    // T3 only through the operator; afterwards the engine keeps it.
    let id = &t1.alert_id;
    let (status, body) = post_json(
        &app,
        &format!("/api/alerts/{id}/decision"),
        r#"{"decision":"CONFIRM","operator_id":"ISU-TL-OP-07"}"#,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let confirmed: Alert = serde_json::from_slice(&body).unwrap();
    assert_eq!(confirmed.tier, AlertTier::T3);
    assert_eq!(confirmed.status, AlertStatus::Confirmed);
    tokio::time::sleep(Duration::from_millis(1500)).await; // companions keep reporting
    let stored = state
        .alerts
        .read()
        .unwrap()
        .iter()
        .find(|a| &a.alert_id == id)
        .cloned()
        .unwrap();
    assert_eq!(stored.tier, AlertTier::T3);
    assert!(stored.operator_decision.is_some());
}

#[tokio::test]
async fn osnma_demo_endpoint_is_offline_verified_and_honest() {
    let state = AppState::from_fixtures(AudioSource::Mock, default_fixtures_dir()).unwrap();
    let resp = build_router(state)
        .oneshot(
            Request::builder()
                .uri("/api/osnma/demo")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let r: OsnmaDemoResult = serde_json::from_slice(&body).unwrap();
    r.validate().unwrap();
    assert_eq!(r.status, OsnmaStatus::Verified);
    assert!(!r.protects_against_jamming);
    assert!(!r.protects_against_meaconing);
    assert_eq!(
        r.anchor_gateway_ids,
        ["N01", "N04", "N07", "N10", "N13", "N15", "N22", "N26", "N29", "N30"],
        "nodes with OSNMA in fixtures"
    );
    assert!(r.ui_label.unwrap().contains("OSNMA"));
}

/// D-26 hybrid: laptop-mic pipeline does the DSP; the Grove link (control-only) supplies pot k,
/// button calibration and receives the ALERT level — and its AUDIO frames are ignored.
#[test]
fn hybrid_mic_audio_with_grove_control_link() {
    use orbweaver_backend::serial::{AudioFrame, BoardFrame, StatusFrame};
    let state = AppState::from_fixtures(AudioSource::Mic, default_fixtures_dir()).unwrap();
    let mut rx = state.tx.subscribe();
    let mut mic = LivePipeline::new(
        AudioSource::Mic,
        ClipRule::Symmetric,
        state.live.clone(),
        state.tx.clone(),
    );
    let mut grove = LivePipeline::new(
        AudioSource::Grove,
        ClipRule::GroveUpperRail,
        state.live.clone(),
        state.tx.clone(),
    )
    .control_only();
    let sink = Sink::default();
    grove.set_board(Some(Box::new(sink.clone())));

    mic.on_samples(&quiet(6.0)); // start-up calibration finishes
    let status = |button: bool| {
        BoardFrame::Status(StatusFrame {
            button,
            pot: 1023,
            light: 100,
            accel_x_mg: 0,
            accel_y_mg: 0,
            accel_z_mg: 1000,
            temp_c_x10: 80,
            rh_x10: 700,
            pressure_pa: 101_300,
            flags: 0,
        })
    };
    grove.on_board_frame(status(false));
    grove.on_board_frame(status(true)); // D6 press → recalibrate the *mic* DSP
    for seq in 0..40u16 {
        grove.on_board_frame(BoardFrame::Audio(AudioFrame {
            seq,
            samples: vec![200; 256],
        }));
    }
    mic.on_samples(&quiet(0.3));
    assert!(
        state.live.is_calibrating(),
        "button on Grove restarted mic calibration"
    );

    let mut spectra = Vec::new();
    while let Ok(line) = rx.try_recv() {
        let env: WsEnvelope = serde_json::from_str(&line).unwrap();
        if env.msg_type == WsMessageType::SpectrumFrame {
            spectra.push(
                serde_json::from_value::<orbweaver_contracts::SpectrumFrame>(env.payload).unwrap(),
            );
        }
    }
    assert!(!spectra.is_empty());
    assert!(
        spectra.iter().all(|f| f.source == AudioSource::Mic),
        "Grove AUDIO ignored in hybrid"
    );
    assert_eq!(
        spectra.last().unwrap().k,
        8.0,
        "pot on Grove steers mic threshold"
    );
    let frames = FrameParser::new().push_slice(&sink.0.lock().unwrap());
    assert!(
        frames.iter().any(|f| f.frame_type == TYPE_ALERT),
        "OLED/LED driven over Grove link"
    );
}
