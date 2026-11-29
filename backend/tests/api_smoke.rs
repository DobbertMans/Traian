use axum::body::Body;
use axum::http::{Request, StatusCode};
use orbweaver_backend::{build_router, default_fixtures_dir, AppState};
use orbweaver_contracts::{
    Alert, AlertStatus, AlertTier, AudioSource, ConfigResponse, HealthResponse, NodeStatus,
};
use tower::ServiceExt;

fn test_app() -> axum::Router {
    let state = AppState::from_fixtures(AudioSource::Mock, default_fixtures_dir()).unwrap();
    build_router(state)
}

#[tokio::test]
async fn health_config_nodes_and_alerts_work() {
    let app = test_app();

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let health: HealthResponse = serde_json::from_slice(&body).unwrap();
    assert_eq!(health.status, "ok");
    assert_eq!(health.source, AudioSource::Mock);

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/config")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let cfg: ConfigResponse = serde_json::from_slice(&body).unwrap();
    assert_eq!(cfg.sample_rate_hz, 8000);
    assert_eq!(cfg.baud, 500000);
    assert!(cfg.honesty_labels.contains_key("mock_mode"));

    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/nodes")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let nodes: Vec<NodeStatus> = serde_json::from_slice(&body).unwrap();
    assert_eq!(nodes.len(), 217);
}

#[tokio::test]
async fn operator_decision_promotes_t2_to_t3_and_calibrate_validates_bounds() {
    let app = test_app();

    // Confirm T2 -> T3
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/alerts/ALT-20261128-0003/decision")
                .header("content-type", "application/json")
                .body(Body::from(
                    r#"{"decision":"CONFIRM","operator_id":"ISU-TL-OP-09","note":"Verified"}"#,
                ))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = axum::body::to_bytes(resp.into_body(), usize::MAX)
        .await
        .unwrap();
    let updated: Alert = serde_json::from_slice(&body).unwrap();
    assert_eq!(updated.tier, AlertTier::T3);
    assert_eq!(updated.status, AlertStatus::Confirmed);

    // Calibrate rejects out-of-range seconds with RFC 7807 422
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/calibrate")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"seconds":2}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        resp.headers().get("content-type").unwrap(),
        "application/problem+json"
    );

    // Sensitivity slider (D-37): bounded k, 202 when valid, 422 outside [1.5, 8.0]
    for (body, expected) in [
        (r#"{"k":4.5}"#, StatusCode::ACCEPTED),
        (r#"{"k":9.0}"#, StatusCode::UNPROCESSABLE_ENTITY),
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/sensitivity")
                    .header("content-type", "application/json")
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), expected, "{body}");
    }

    // Demo inject returns 202
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/demo/inject")
                .header("content-type", "application/json")
                .body(Body::from(r#"{"kind":"FORGED_MESSAGE","node_id":"N03"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::ACCEPTED);
}
