//! `/ws/live` in live (non-mock) mode: snapshot on connect, then broadcast fan-out of
//! pipeline-produced envelopes — all frozen-contract valid, no raw audio.

use futures_util::{Stream, StreamExt};
use orbweaver_backend::dsp::{ClipRule, HOP};
use orbweaver_backend::live::LivePipeline;
use orbweaver_backend::{build_router, default_fixtures_dir, AppState};
use orbweaver_contracts::{AudioSource, Provenance, SpectrumFrame, WsEnvelope, WsMessageType};
use tokio_tungstenite::tungstenite::Message;

async fn next<S, E>(ws: &mut S) -> WsEnvelope
where
    S: Stream<Item = Result<Message, E>> + Unpin,
    E: std::fmt::Debug,
{
    loop {
        if let Message::Text(t) = ws.next().await.unwrap().unwrap() {
            let env: WsEnvelope = serde_json::from_str(t.as_str()).unwrap();
            env.validate().unwrap();
            assert!(!t.as_str().contains("raw_audio"));
            return env;
        }
    }
}

#[tokio::test]
async fn live_ws_sends_snapshot_then_live_spectrum() {
    let state = AppState::from_fixtures(AudioSource::Grove, default_fixtures_dir()).unwrap();
    let live = state.live.clone();
    let tx = state.tx.clone();
    let app = build_router(state);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });

    let (mut ws, _) = tokio_tungstenite::connect_async(format!("ws://{addr}/ws/live"))
        .await
        .unwrap();

    let first = next(&mut ws).await;
    assert_eq!(first.msg_type, WsMessageType::System);
    assert_eq!(first.payload["source"], "GROVE");
    for _ in 0..12 {
        let env = next(&mut ws).await;
        assert_eq!(env.msg_type, WsMessageType::NodeStatus);
    }

    // Drive the real pipeline from a background thread, as the serial reader does.
    std::thread::spawn(move || {
        let mut p = LivePipeline::new(AudioSource::Grove, ClipRule::GroveUpperRail, live, tx);
        let tone: Vec<f32> = (0..HOP * 3)
            .map(|i| 0.4 * (2.0 * std::f32::consts::PI * 200.0 * i as f32 / 8000.0).sin())
            .collect();
        p.on_samples(&tone);
    });

    let mut spectra = 0;
    while spectra < 2 {
        let env = next(&mut ws).await;
        if env.msg_type == WsMessageType::SpectrumFrame {
            assert_eq!(env.provenance, Provenance::Observed);
            let frame: SpectrumFrame = serde_json::from_value(env.payload).unwrap();
            frame.validate().unwrap();
            assert_eq!(frame.source, AudioSource::Grove);
            assert_eq!(frame.node_id, "N07");
            spectra += 1;
        }
    }
}
