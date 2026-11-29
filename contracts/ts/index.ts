/**
 * OrbWeaver Frozen TypeScript Contracts
 * Synchronized 1:1 with `contracts/schemas/*.schema.json` and `contracts/rust/`.
 * Owned by P1. Never edit without updating JSON Schemas, Rust crate, fixtures, and tests.
 */

export type Provenance = "OBSERVED" | "MODELED" | "HYPOTHETICAL";
export type AudioSource = "GROVE" | "MIC" | "MOCK";
export type Recipient = "ISU_DISPATCH" | "CJSU" | "MAPN_LIAISON";
export type ObjectiveKind =
  | "SCHOOL"
  | "HOSPITAL"
  | "TOWN_HALL"
  | "PORT"
  | "SIREN_MAST"
  | "OTHER";
export type LinkStatus = "OK" | "MUTE" | "DEGRADED";
export type GnssStatus = "LOCKED" | "HOLDOVER" | "JAMMED" | "SIMULATED";
export type OsnmaStatus = "VERIFIED" | "FAILED" | "NOT_AVAILABLE" | "SIMULATED";
export type WsMessageType =
  | "system"
  | "node_status"
  | "spectrum_frame"
  | "classification"
  | "env_reading"
  | "detection_event"
  | "alert"
  | "track"
  | "security_event";

export interface NodeStatus {
  node_id: string;
  label: string;
  lat: number;
  lon: number;
  position_provenance: "HYPOTHETICAL";
  is_live_kit: boolean;
  link: LinkStatus;
  last_heartbeat: string;
  battery_v?: number | null;
  noise_floor_db: number;
  gnss: GnssStatus;
  osnma: OsnmaStatus;
  tamper: boolean;
  provenance: Provenance;
  ui_label?: string | null;
}

export interface SpectrumFrame {
  node_id: string;
  source: AudioSource;
  sample_rate_hz: 8000;
  fft_size: 2048;
  f_max_hz: 4000;
  magnitudes_db: number[]; // length 512
  noise_floor_db: number[]; // length 512
  threshold_db: number[]; // length 512
  k: number;
  clipped: boolean;
  provenance: Provenance;
  ui_label?: string | null;
}

export type ClassificationLabel = "CLEAR" | "GROUND_TRAFFIC" | "DRONE";

export interface ClassificationFeatures {
  f0_hz?: number | null;
  harmonic_count: number;
  harmonicity: number;
  spectral_flatness: number;
  f0_stability_hz: number;
  band_ratio: number;
}

export interface Classification {
  node_id: string;
  label: ClassificationLabel;
  score: number;
  features: ClassificationFeatures;
  model_version: string;
  lab_only: true;
  provenance: "MODELED";
  ui_label?: string | null;
}

export type PropagationCondition = "CALM" | "RAIN" | "UPWIND";

export interface EnvReading {
  temp_c: number;
  rh_pct: number;
  pressure_hpa?: number | null;
  speed_of_sound_mps: number;
  est_range_km: number;
  assumed_source_level_db: number;
  condition: PropagationCondition;
  provenance: Provenance;
  ui_label?: string | null;
}

export type TimeSource =
  | "GNSS_PPS"
  | "HOLDOVER"
  | "LAPTOP_CLOCK"
  | "SIMULATED";

export interface DetectionEvent {
  event_id: string;
  node_id: string;
  onset_ts_us: number;
  f0_hz: number;
  score: number;
  level_db: number;
  time_source: TimeSource;
  provenance: Provenance;
  ui_label?: string | null;
}

export type AlertTier = "T0" | "T1" | "T2" | "T3";
export type AlertStatus = "OPEN" | "CONFIRMED" | "REJECTED" | "EXPIRED";

export interface ExposedObjective {
  osm_id: string;
  name: string;
  kind: ObjectiveKind;
  eta_s: number;
}

export interface OperatorDecision {
  decision: "CONFIRM" | "REJECT";
  operator_id: string;
  ts: string;
  note?: string | null;
}

export interface Alert {
  alert_id: string;
  tier: AlertTier;
  status: AlertStatus;
  node_ids: string[];
  track_id?: string | null;
  exposed_objectives: ExposedObjective[];
  recipients: Recipient[];
  created_ts: string;
  updated_ts: string;
  operator_decision?: OperatorDecision | null;
  provenance: Provenance;
  ui_label?: string | null;
}

export interface TrackPoint {
  lat: number;
  lon: number;
  ts: string;
}

export interface Track {
  track_id: string;
  points: TrackPoint[];
  speed_mps: number;
  heading_deg: number;
  uncertainty_m: number;
  provenance: "MODELED" | "HYPOTHETICAL";
  ui_label?: string | null;
}

export type SecurityEventKind =
  | "TAMPER"
  | "ZONE_MUTE"
  | "RF_JAMMING"
  | "GNSS_ANOMALY"
  | "SIGNATURE_INVALID"
  | "REPLAY_REJECTED"
  | "NODE_EXCLUDED";

export interface SecurityEvent {
  event_id: string;
  kind: SecurityEventKind;
  node_id?: string | null;
  ts: string;
  detail: string;
  provenance: Provenance;
  ui_label?: string | null;
}

export interface SignedNodeMessage {
  node_id: string;
  frame_counter: number;
  payload_b64: string;
  mac_b64: string;
  provenance: Provenance;
  ui_label?: string | null;
}

export interface SystemPayload {
  source: AudioSource;
  calibrating: boolean;
  uptime_s?: number;
}

export interface WsEnvelope<T = Record<string, unknown>> {
  v: 1;
  type: WsMessageType;
  seq: number;
  ts: string;
  provenance: Provenance;
  payload: T;
  ui_label?: string | null;
}

export interface MapCamera {
  center: [number, number];
  zoom: number;
}

export interface MapState {
  camera: MapCamera;
  layers: string[];
  highlight: string[];
}

export interface NarrativeStep {
  id: string;
  title: string;
  body: string;
  map_state: MapState;
  animation?: string | null;
}

export interface StoryContent {
  version: string;
  locale: "ro";
  provenance: Provenance;
  ui_label?: string | null;
  steps: NarrativeStep[];
}

export interface SecurityDiagram {
  id: string;
  title: string;
  summary: string;
  mitigations?: string[];
}

export interface SecurityContent {
  version: string;
  locale: "ro";
  provenance: Provenance;
  ui_label?: string | null;
  steps: NarrativeStep[];
  diagrams?: SecurityDiagram[];
}

export interface HealthResponse {
  status: "ok" | "degraded";
  version: string;
  source: AudioSource;
}

export interface ConfigResponse {
  mode: "LIVE" | "MOCK";
  source: AudioSource;
  sample_rate_hz: 8000;
  fft_size: 2048;
  baud: 500000;
  honesty_labels: Record<string, string>;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: 400 | 404 | 409 | 422 | 503;
  detail: string;
  instance?: string | null;
}

export interface OsnmaDemoResult {
  status: OsnmaStatus;
  vector_source: string;
  svid: number;
  gst_wn: number;
  gst_tow: number;
  verified_key_id: string;
  nav_data_authenticated: boolean;
  timestamps_authenticated: boolean;
  protects_against_jamming: false;
  protects_against_meaconing: false;
  anchor_gateway_ids: string[];
  verified_ts: string;
  detail: string;
  provenance: Provenance;
  ui_label?: string | null;
}

/**
 * `POST /api/sensitivity` request (additive, D-37): software stand-in for the Grove A0 pot.
 * threshold = noise-floor median + k·MAD, k ∈ [1.5, 8.0].
 */
export const SENSITIVITY_K_MIN = 1.5;
export const SENSITIVITY_K_MAX = 8.0;

export interface SensitivityRequest {
  k: number;
}

/**
 * Mandated Romanian honesty labels (Annex B7).
 */
export const HONESTY_LABELS = {
  grove_mic: "Microfon analogic ieftin (LM358); în producție: MEMS I2S",
  laptop_mic: "Analiza audio: microfonul laptopului (prototip)",
  classifier:
    "Test de laborator pe clipuri proprii, separare pe sesiuni; nevalidat pe teren",
  shahed_audio: "Semnal tip Shahed, redat prin difuzor (sursă: clip propriu de laborator)",
  range: "Rază estimată; nivel sursă presupus 110 dB @ 1 m",
  second_node: "Audio nod 2 simulat (redare)",
  osnma:
    "OSNMA verificat offline pe vector sintetic structurat ICD; receptorul nodului nu e în kit",
  node_positions: "Poziții ilustrative",
  transport: "Transport simulat prin USB; în producție: LoRa / IoT satelitar",
  map: "OSM © contributors; Copernicus DEM GLO-30 © ESA/UE; viewshed = proxy de linie de vedere",
  mock_mode: "MOD SIMULARE – fără hardware",
} as const;
