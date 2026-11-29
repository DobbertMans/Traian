//! Frozen OrbWeaver Rust Contracts (`orbweaver-contracts`).
//!
//! Synchronized 1:1 with `contracts/schemas/*.schema.json` and `contracts/ts/index.ts`.
//! Every struct enforces `#[serde(deny_unknown_fields)]` (strict unknown-field rejection).

use std::collections::BTreeMap;

use base64::Engine;
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const SAMPLE_RATE_HZ: u32 = 8_000;
pub const FFT_SIZE: u32 = 2_048;
pub const F_MAX_HZ: u32 = 4_000;
pub const SPECTRUM_BINS: usize = 512;
pub const SERIAL_BAUD: u32 = 500_000;
pub const MAX_LORA_PAYLOAD_BYTES: usize = 16;
pub const TRUNCATED_MAC_BYTES: usize = 8;
/// Detection sensitivity range `threshold = median + k·MAD` (pot A0 / `POST /api/sensitivity`).
pub const SENSITIVITY_K_MIN: f32 = 1.5;
pub const SENSITIVITY_K_MAX: f32 = 8.0;

#[derive(Debug, Error)]
pub enum ContractError {
    #[error("invalid spectrum_frame: {0}")]
    InvalidSpectrum(String),
    #[error("invalid classification guardrail: {0}")]
    InvalidClassification(String),
    #[error("invalid alert guardrail: {0}")]
    InvalidAlert(String),
    #[error("invalid node_status guardrail: {0}")]
    InvalidNode(String),
    #[error("invalid signed_node_message: {0}")]
    InvalidSignedMessage(String),
    #[error("invalid ws_envelope: {0}")]
    InvalidEnvelope(String),
    #[error("invalid osnma_demo guardrail: {0}")]
    InvalidOsnmaDemo(String),
    #[error("invalid sensitivity request: {0}")]
    InvalidSensitivity(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Provenance {
    Observed,
    Modeled,
    Hypothetical,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AudioSource {
    Grove,
    Mic,
    Mock,
}

/// Allowed decision-support recipients. `RO_ALERT` is strictly forbidden (Guardrail 3).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Recipient {
    IsuDispatch,
    Cjsu,
    MapnLiaison,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ObjectiveKind {
    School,
    Hospital,
    TownHall,
    Port,
    SirenMast,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LinkStatus {
    Ok,
    Mute,
    Degraded,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum GnssStatus {
    Locked,
    Holdover,
    Jammed,
    Simulated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OsnmaStatus {
    Verified,
    Failed,
    NotAvailable,
    Simulated,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WsMessageType {
    System,
    NodeStatus,
    SpectrumFrame,
    Classification,
    EnvReading,
    DetectionEvent,
    Alert,
    Track,
    SecurityEvent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NodeStatus {
    pub node_id: String,
    pub label: String,
    pub lat: f64,
    pub lon: f64,
    pub position_provenance: Provenance,
    pub is_live_kit: bool,
    pub link: LinkStatus,
    pub last_heartbeat: String,
    #[serde(default)]
    pub battery_v: Option<f64>,
    pub noise_floor_db: f64,
    pub gnss: GnssStatus,
    pub osnma: OsnmaStatus,
    pub tamper: bool,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

impl NodeStatus {
    pub fn validate(&self) -> Result<(), ContractError> {
        if self.position_provenance != Provenance::Hypothetical {
            return Err(ContractError::InvalidNode(
                "OPSEC guardrail: position_provenance must be HYPOTHETICAL".to_string(),
            ));
        }
        if !(-90.0..=90.0).contains(&self.lat) || !(-180.0..=180.0).contains(&self.lon) {
            return Err(ContractError::InvalidNode(
                "coordinates out of WGS84 bounds".to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SpectrumFrame {
    pub node_id: String,
    pub source: AudioSource,
    pub sample_rate_hz: u32,
    pub fft_size: u32,
    pub f_max_hz: u32,
    pub magnitudes_db: Vec<f32>,
    pub noise_floor_db: Vec<f32>,
    pub threshold_db: Vec<f32>,
    pub k: f32,
    pub clipped: bool,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

impl SpectrumFrame {
    pub fn validate(&self) -> Result<(), ContractError> {
        if self.sample_rate_hz != SAMPLE_RATE_HZ
            || self.fft_size != FFT_SIZE
            || self.f_max_hz != F_MAX_HZ
        {
            return Err(ContractError::InvalidSpectrum(
                "must use 8000 Hz / 2048 FFT / 4000 Hz f_max".to_string(),
            ));
        }
        if self.magnitudes_db.len() != SPECTRUM_BINS
            || self.noise_floor_db.len() != SPECTRUM_BINS
            || self.threshold_db.len() != SPECTRUM_BINS
        {
            return Err(ContractError::InvalidSpectrum(format!(
                "all spectral arrays must have exactly {SPECTRUM_BINS} bins"
            )));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ClassificationLabel {
    Clear,
    GroundTraffic,
    Drone,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ClassificationFeatures {
    #[serde(default)]
    pub f0_hz: Option<f64>,
    pub harmonic_count: u32,
    pub harmonicity: f64,
    pub spectral_flatness: f64,
    pub f0_stability_hz: f64,
    pub band_ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Classification {
    pub node_id: String,
    pub label: ClassificationLabel,
    pub score: f64,
    pub features: ClassificationFeatures,
    pub model_version: String,
    pub lab_only: bool,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

impl Classification {
    pub fn validate(&self) -> Result<(), ContractError> {
        if !self.lab_only {
            return Err(ContractError::InvalidClassification(
                "honesty guardrail: lab_only must be true".to_string(),
            ));
        }
        if self.provenance != Provenance::Modeled {
            return Err(ContractError::InvalidClassification(
                "provenance must be MODELED".to_string(),
            ));
        }
        if !(0.0..=1.0).contains(&self.score) {
            return Err(ContractError::InvalidClassification(
                "score must be in [0.0, 1.0]".to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PropagationCondition {
    Calm,
    Rain,
    Upwind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EnvReading {
    pub temp_c: f64,
    pub rh_pct: f64,
    #[serde(default)]
    pub pressure_hpa: Option<f64>,
    pub speed_of_sound_mps: f64,
    pub est_range_km: f64,
    pub assumed_source_level_db: f64,
    pub condition: PropagationCondition,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TimeSource {
    GnssPps,
    Holdover,
    LaptopClock,
    Simulated,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DetectionEvent {
    pub event_id: String,
    pub node_id: String,
    pub onset_ts_us: i64,
    pub f0_hz: f64,
    pub score: f64,
    pub level_db: f64,
    pub time_source: TimeSource,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AlertTier {
    T0,
    T1,
    T2,
    T3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AlertStatus {
    Open,
    Confirmed,
    Rejected,
    Expired,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExposedObjective {
    pub osm_id: String,
    pub name: String,
    pub kind: ObjectiveKind,
    pub eta_s: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum OperatorDecisionChoice {
    Confirm,
    Reject,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OperatorDecision {
    pub decision: OperatorDecisionChoice,
    pub operator_id: String,
    pub ts: String,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Alert {
    pub alert_id: String,
    pub tier: AlertTier,
    pub status: AlertStatus,
    pub node_ids: Vec<String>,
    #[serde(default)]
    pub track_id: Option<String>,
    pub exposed_objectives: Vec<ExposedObjective>,
    pub recipients: Vec<Recipient>,
    pub created_ts: String,
    pub updated_ts: String,
    #[serde(default)]
    pub operator_decision: Option<OperatorDecision>,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

impl Alert {
    pub fn validate(&self) -> Result<(), ContractError> {
        if self.node_ids.is_empty() {
            return Err(ContractError::InvalidAlert(
                "node_ids cannot be empty".to_string(),
            ));
        }
        if self.recipients.is_empty() {
            return Err(ContractError::InvalidAlert(
                "recipients cannot be empty".to_string(),
            ));
        }
        if self.tier == AlertTier::T3 {
            match &self.operator_decision {
                Some(dec) if dec.decision == OperatorDecisionChoice::Confirm => {}
                _ => {
                    return Err(ContractError::InvalidAlert(
                        "Guardrail 3: T3 strictly requires human operator CONFIRM decision"
                            .to_string(),
                    ));
                }
            }
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TrackPoint {
    pub lat: f64,
    pub lon: f64,
    pub ts: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Track {
    pub track_id: String,
    pub points: Vec<TrackPoint>,
    pub speed_mps: f64,
    pub heading_deg: f64,
    pub uncertainty_m: f64,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SecurityEventKind {
    Tamper,
    ZoneMute,
    RfJamming,
    GnssAnomaly,
    SignatureInvalid,
    ReplayRejected,
    NodeExcluded,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SecurityEvent {
    pub event_id: String,
    pub kind: SecurityEventKind,
    #[serde(default)]
    pub node_id: Option<String>,
    pub ts: String,
    pub detail: String,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SignedNodeMessage {
    pub node_id: String,
    pub frame_counter: u32,
    pub payload_b64: String,
    pub mac_b64: String,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

impl SignedNodeMessage {
    pub fn validate(&self) -> Result<(), ContractError> {
        let payload = base64::engine::general_purpose::STANDARD
            .decode(&self.payload_b64)
            .map_err(|e| {
                ContractError::InvalidSignedMessage(format!("invalid payload_b64: {e}"))
            })?;
        if payload.len() > MAX_LORA_PAYLOAD_BYTES {
            return Err(ContractError::InvalidSignedMessage(format!(
                "payload length {} exceeds {} bytes",
                payload.len(),
                MAX_LORA_PAYLOAD_BYTES
            )));
        }
        let mac = base64::engine::general_purpose::STANDARD
            .decode(&self.mac_b64)
            .map_err(|e| ContractError::InvalidSignedMessage(format!("invalid mac_b64: {e}")))?;
        if mac.len() != TRUNCATED_MAC_BYTES {
            return Err(ContractError::InvalidSignedMessage(format!(
                "MAC length {} must be exactly {} bytes",
                mac.len(),
                TRUNCATED_MAC_BYTES
            )));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WsEnvelope {
    pub v: u8,
    #[serde(rename = "type")]
    pub msg_type: WsMessageType,
    pub seq: u64,
    pub ts: String,
    pub provenance: Provenance,
    pub payload: serde_json::Value,
    #[serde(default)]
    pub ui_label: Option<String>,
}

impl WsEnvelope {
    pub fn validate(&self) -> Result<(), ContractError> {
        if self.v != 1 {
            return Err(ContractError::InvalidEnvelope("v must be 1".to_string()));
        }
        if !self.payload.is_object() {
            return Err(ContractError::InvalidEnvelope(
                "payload must be a JSON object".to_string(),
            ));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MapCamera {
    pub center: [f64; 2],
    pub zoom: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MapState {
    pub camera: MapCamera,
    pub layers: Vec<String>,
    pub highlight: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NarrativeStep {
    pub id: String,
    pub title: String,
    pub body: String,
    pub map_state: MapState,
    #[serde(default)]
    pub animation: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StoryContent {
    pub version: String,
    pub locale: String,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
    pub steps: Vec<NarrativeStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SecurityDiagram {
    pub id: String,
    pub title: String,
    pub summary: String,
    #[serde(default)]
    pub mitigations: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SecurityContent {
    pub version: String,
    pub locale: String,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
    pub steps: Vec<NarrativeStep>,
    #[serde(default)]
    pub diagrams: Vec<SecurityDiagram>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HealthResponse {
    pub status: String,
    pub version: String,
    pub source: AudioSource,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ConfigResponse {
    pub mode: String,
    pub source: AudioSource,
    pub sample_rate_hz: u32,
    pub fft_size: u32,
    pub baud: u32,
    pub honesty_labels: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OperatorDecisionRequest {
    pub decision: OperatorDecisionChoice,
    pub operator_id: String,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CalibrateRequest {
    pub seconds: u8,
}

/// `POST /api/sensitivity` (additive, D-37): software stand-in for the Grove A0 pot.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SensitivityRequest {
    pub k: f32,
}

impl SensitivityRequest {
    pub fn validate(&self) -> Result<(), ContractError> {
        if !self.k.is_finite() || !(SENSITIVITY_K_MIN..=SENSITIVITY_K_MAX).contains(&self.k) {
            return Err(ContractError::InvalidSensitivity(format!(
                "k must be within [{SENSITIVITY_K_MIN}, {SENSITIVITY_K_MAX}], got {}",
                self.k
            )));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DemoInjectKind {
    ForgedMessage,
    Replay,
    Tamper,
    ZoneMute,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DemoInjectRequest {
    pub kind: DemoInjectKind,
    #[serde(default)]
    pub node_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AcceptedResponse {
    pub accepted: bool,
    pub detail: String,
    pub provenance: Provenance,
}

/// RFC 7807 Problem Details (`application/problem+json`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ProblemDetails {
    #[serde(rename = "type")]
    pub problem_type: String,
    pub title: String,
    pub status: u16,
    pub detail: String,
    #[serde(default)]
    pub instance: Option<String>,
}

/// Galileo OSNMA verification demo response (`GET /api/osnma/demo`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct OsnmaDemoResult {
    pub status: OsnmaStatus,
    pub vector_source: String,
    pub svid: u8,
    pub gst_wn: u32,
    pub gst_tow: u32,
    pub verified_key_id: String,
    pub nav_data_authenticated: bool,
    pub timestamps_authenticated: bool,
    pub protects_against_jamming: bool,
    pub protects_against_meaconing: bool,
    pub anchor_gateway_ids: Vec<String>,
    pub verified_ts: String,
    pub detail: String,
    pub provenance: Provenance,
    #[serde(default)]
    pub ui_label: Option<String>,
}

impl OsnmaDemoResult {
    pub fn validate(&self) -> Result<(), ContractError> {
        if self.protects_against_jamming || self.protects_against_meaconing {
            return Err(ContractError::InvalidOsnmaDemo(
                "Guardrail §4.8: OSNMA does not protect against RF jamming or meaconing/replay"
                    .to_string(),
            ));
        }
        if self.anchor_gateway_ids.is_empty() {
            return Err(ContractError::InvalidOsnmaDemo(
                "anchor_gateway_ids cannot be empty".to_string(),
            ));
        }
        Ok(())
    }
}

/// Mandated Romanian honesty labels (Annex B7).
pub fn honesty_labels() -> BTreeMap<String, String> {
    BTreeMap::from([
        (
            "grove_mic".to_string(),
            "Microfon analogic ieftin (LM358); în producție: MEMS I2S".to_string(),
        ),
        (
            "laptop_mic".to_string(),
            "Analiza audio: microfonul laptopului (prototip)".to_string(),
        ),
        (
            "classifier".to_string(),
            "Test de laborator pe clipuri proprii, separare pe sesiuni; nevalidat pe teren"
                .to_string(),
        ),
        (
            "shahed_audio".to_string(),
            "Semnal tip Shahed, redat prin difuzor (sursă: clip propriu de laborator)".to_string(),
        ),
        (
            "range".to_string(),
            "Rază estimată; nivel sursă presupus 110 dB @ 1 m".to_string(),
        ),
        (
            "second_node".to_string(),
            "Audio nod 2 simulat (redare)".to_string(),
        ),
        (
            "osnma".to_string(),
            "OSNMA verificat offline pe vector sintetic structurat ICD; receptorul nodului nu e în kit"
                .to_string(),
        ),
        (
            "node_positions".to_string(),
            "Poziții ilustrative".to_string(),
        ),
        (
            "transport".to_string(),
            "Transport simulat prin USB; în producție: LoRa / IoT satelitar".to_string(),
        ),
        (
            "map".to_string(),
            "OSM © contributors; Copernicus DEM GLO-30 © ESA/UE; viewshed = proxy de linie de vedere"
                .to_string(),
        ),
        (
            "mock_mode".to_string(),
            "MOD SIMULARE – fără hardware".to_string(),
        ),
    ])
}
