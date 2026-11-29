use std::fs;
use std::path::PathBuf;

use orbweaver_contracts::{
    Alert, Classification, DetectionEvent, EnvReading, NodeStatus, OsnmaDemoResult, Provenance,
    SecurityContent, SecurityEvent, SensitivityRequest, SignedNodeMessage, SpectrumFrame,
    StoryContent, Track, WsEnvelope,
};

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("fixtures")
}

#[test]
fn valid_fixtures_deserialize_and_validate() {
    let dir = fixtures_dir();

    let nodes: Vec<NodeStatus> =
        serde_json::from_str(&fs::read_to_string(dir.join("nodes.json")).unwrap()).unwrap();
    assert_eq!(nodes.len(), 217);
    assert!(nodes
        .iter()
        .all(|n| n.position_provenance == Provenance::Hypothetical));
    assert_eq!(
        nodes
            .iter()
            .filter(|n| n.is_live_kit)
            .map(|n| n.node_id.as_str())
            .collect::<Vec<_>>(),
        ["N07"]
    );
    assert!(nodes.iter().any(|n| n.node_id == "N07" && n.is_live_kit));
    for n in &nodes {
        n.validate().unwrap();
    }

    for name in [
        "spectrum_clear.json",
        "spectrum_ground_traffic.json",
        "spectrum_drone.json",
    ] {
        let frame: SpectrumFrame =
            serde_json::from_str(&fs::read_to_string(dir.join(name)).unwrap()).unwrap();
        frame.validate().unwrap();
    }

    for name in [
        "classification_clear.json",
        "classification_ground_traffic.json",
        "classification_drone.json",
    ] {
        let cls: Classification =
            serde_json::from_str(&fs::read_to_string(dir.join(name)).unwrap()).unwrap();
        cls.validate().unwrap();
    }

    let _env: EnvReading =
        serde_json::from_str(&fs::read_to_string(dir.join("env_reading.json")).unwrap()).unwrap();
    let _det: DetectionEvent =
        serde_json::from_str(&fs::read_to_string(dir.join("detection_event.json")).unwrap())
            .unwrap();

    let alerts: Vec<Alert> =
        serde_json::from_str(&fs::read_to_string(dir.join("alerts.json")).unwrap()).unwrap();
    assert_eq!(alerts.len(), 4);
    for a in &alerts {
        a.validate().unwrap();
    }

    let _track: Track =
        serde_json::from_str(&fs::read_to_string(dir.join("track.json")).unwrap()).unwrap();

    let sec: Vec<SecurityEvent> =
        serde_json::from_str(&fs::read_to_string(dir.join("security_events.json")).unwrap())
            .unwrap();
    assert_eq!(sec.len(), 7);

    let signed: SignedNodeMessage =
        serde_json::from_str(&fs::read_to_string(dir.join("signed_node_message.json")).unwrap())
            .unwrap();
    signed.validate().unwrap();

    let osnma: OsnmaDemoResult =
        serde_json::from_str(&fs::read_to_string(dir.join("osnma_demo.json")).unwrap()).unwrap();
    osnma.validate().unwrap();

    let _story: StoryContent =
        serde_json::from_str(&fs::read_to_string(dir.join("story.json")).unwrap()).unwrap();
    let _sec_content: SecurityContent =
        serde_json::from_str(&fs::read_to_string(dir.join("security.json")).unwrap()).unwrap();

    // Every line of ws_replay_drone_pass.jsonl must parse cleanly
    let jsonl = fs::read_to_string(dir.join("ws_replay_drone_pass.jsonl")).unwrap();
    let mut count = 0;
    for line in jsonl.lines().filter(|l| !l.trim().is_empty()) {
        let env: WsEnvelope = serde_json::from_str(line).unwrap();
        env.validate().unwrap();
        count += 1;
    }
    assert!(count >= 15, "expected rich deterministic replay stream");
}

#[test]
fn invalid_fixtures_are_strictly_rejected() {
    let invalid = fixtures_dir().join("invalid");

    // 1. RO_ALERT recipient MUST fail deserialization (Guardrail 3)
    let raw = fs::read_to_string(invalid.join("alert_ro_alert_recipient.json")).unwrap();
    assert!(
        serde_json::from_str::<Alert>(&raw).is_err(),
        "RO_ALERT recipient must be rejected"
    );

    // 2. Unknown field MUST fail deserialization (deny_unknown_fields)
    let raw = fs::read_to_string(invalid.join("node_unknown_field.json")).unwrap();
    assert!(
        serde_json::from_str::<NodeStatus>(&raw).is_err(),
        "unknown extra field must be rejected"
    );

    // 3. Missing provenance MUST fail deserialization (Guardrail 2)
    let raw = fs::read_to_string(invalid.join("spectrum_missing_provenance.json")).unwrap();
    assert!(
        serde_json::from_str::<SpectrumFrame>(&raw).is_err(),
        "missing provenance must be rejected"
    );

    // 4. raw_audio field MUST fail deserialization (Guardrail 5 GDPR)
    let raw = fs::read_to_string(invalid.join("spectrum_raw_audio_field.json")).unwrap();
    assert!(
        serde_json::from_str::<SpectrumFrame>(&raw).is_err(),
        "raw_audio field must be rejected"
    );

    // 5. lab_only: false MUST fail validation (Guardrail 2 honesty)
    let raw = fs::read_to_string(invalid.join("classification_not_lab_only.json")).unwrap();
    let cls: Classification = serde_json::from_str(&raw).unwrap();
    assert!(
        cls.validate().is_err(),
        "lab_only=false must be rejected by validator"
    );

    // 6. T3 without operator CONFIRM MUST fail validation (Guardrail 3)
    let raw = fs::read_to_string(invalid.join("alert_t3_without_decision.json")).unwrap();
    let alert: Alert = serde_json::from_str(&raw).unwrap();
    assert!(
        alert.validate().is_err(),
        "T3 without operator CONFIRM must be rejected"
    );

    // 7. OSNMA claiming jamming protection MUST fail validation (Guardrail §4.8)
    let raw = fs::read_to_string(invalid.join("osnma_claims_anti_jamming.json")).unwrap();
    let osnma: OsnmaDemoResult = serde_json::from_str(&raw).unwrap();
    assert!(
        osnma.validate().is_err(),
        "OSNMA anti-jamming claim must be rejected"
    );
}

#[test]
fn openapi_yaml_is_valid_3_1_with_required_endpoints() {
    let api_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("api.yaml");
    let raw = fs::read_to_string(&api_path).unwrap();
    let doc: serde_yaml_ng::Value = serde_yaml_ng::from_str(&raw).unwrap();
    assert_eq!(doc["openapi"].as_str(), Some("3.1.0"));
    let paths = doc["paths"].as_mapping().unwrap();
    for expected in [
        "/health",
        "/api/config",
        "/api/nodes",
        "/api/alerts",
        "/api/alerts/{alert_id}/decision",
        "/api/calibrate",
        "/api/sensitivity",
        "/api/demo/inject",
        "/api/osnma/demo",
        "/ws/live",
    ] {
        assert!(
            paths.contains_key(serde_yaml_ng::Value::String(expected.to_string())),
            "missing OpenAPI path: {expected}"
        );
    }
}

#[test]
fn sensitivity_request_is_bounded_and_strict() {
    let ok: SensitivityRequest = serde_json::from_str(r#"{"k": 4.5}"#).unwrap();
    assert!(ok.validate().is_ok());
    for bad in [1.0f32, 8.5, f32::NAN] {
        assert!(SensitivityRequest { k: bad }.validate().is_err(), "{bad}");
    }
    assert!(
        serde_json::from_str::<SensitivityRequest>(r#"{"k": 3.0, "raw_audio": [1]}"#).is_err(),
        "unknown fields must be rejected"
    );
}
