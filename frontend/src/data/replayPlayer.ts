import type {
  Alert,
  AudioSource,
  Classification,
  ClassificationLabel,
  DetectionEvent,
  EnvReading,
  NodeStatus,
  SecurityEvent,
  SpectrumFrame,
  SystemPayload,
  Track,
  WsEnvelope,
} from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import nodesFixture from "../../../contracts/fixtures/nodes.json";
import spectrumClearFixture from "../../../contracts/fixtures/spectrum_clear.json";
import spectrumDroneFixture from "../../../contracts/fixtures/spectrum_drone.json";
import classificationClearFixture from "../../../contracts/fixtures/classification_clear.json";
import classificationDroneFixture from "../../../contracts/fixtures/classification_drone.json";
import alertsFixture from "../../../contracts/fixtures/alerts.json";
import trackFixture from "../../../contracts/fixtures/track.json";
import envReadingFixture from "../../../contracts/fixtures/env_reading.json";
import securityEventsFixture from "../../../contracts/fixtures/security_events.json";
import wsReplayRaw from "../../../contracts/fixtures/ws_replay_drone_pass.jsonl?raw";

export interface ConsoleState {
  source: AudioSource;
  calibrating: boolean;
  uptimeSeconds: number;
  lastEventTs: string;
  lastSeq: number;
  nodes: NodeStatus[];
  spectrum: SpectrumFrame;
  classification: Classification;
  envReading: EnvReading;
  detections: DetectionEvent[];
  alerts: Alert[];
  track: Track | null;
  securityEvents: SecurityEvent[];
  highlightedNodeIds: string[];
  /** Most recent published labels (oldest first) — drives the persistence strip (D-36). */
  labelHistory: ClassificationLabel[];
}

/** Published classifications kept for the persistence strip (~8 s at 3.9 Hz live). */
export const LABEL_HISTORY_LEN = 32;

export const REPLAY_ENVELOPES: WsEnvelope[] = wsReplayRaw
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line.length > 0)
  .map((line) => JSON.parse(line) as WsEnvelope);

export function createSnapshotState(): ConsoleState {
  const nodes = (nodesFixture as NodeStatus[]).map((n) => ({ ...n }));
  const alerts = (alertsFixture as Alert[]).map((a) => ({
    ...a,
    node_ids: [...a.node_ids],
    recipients: [...a.recipients],
    exposed_objectives: a.exposed_objectives.map((o) => ({ ...o })),
  }));
  const securityEvents = (securityEventsFixture as SecurityEvent[]).map((ev) => ({ ...ev }));
  return {
    source: "MOCK",
    calibrating: false,
    uptimeSeconds: 90,
    lastEventTs: "2026-11-28T21:16:22Z",
    lastSeq: REPLAY_ENVELOPES.length,
    nodes,
    spectrum: spectrumDroneFixture as SpectrumFrame,
    classification: classificationDroneFixture as Classification,
    envReading: envReadingFixture as EnvReading,
    detections: [],
    alerts,
    track: trackFixture as Track,
    securityEvents,
    highlightedNodeIds: ["N02", "N03", "N04", "N07"],
    labelHistory: [(classificationDroneFixture as Classification).label],
  };
}

export function createEmptyReplayState(): ConsoleState {
  return {
    source: "MOCK",
    calibrating: false,
    uptimeSeconds: 0,
    lastEventTs: REPLAY_ENVELOPES[0]?.ts ?? "2026-11-28T21:15:00Z",
    lastSeq: 0,
    nodes: (nodesFixture as NodeStatus[]).map((n) => ({ ...n, tamper: false, link: "OK" })),
    spectrum: spectrumClearFixture as SpectrumFrame,
    classification: classificationClearFixture as Classification,
    envReading: envReadingFixture as EnvReading,
    detections: [],
    alerts: [],
    track: null,
    securityEvents: [],
    highlightedNodeIds: [],
    labelHistory: [],
  };
}

export function applyWsEnvelope(state: ConsoleState, env: WsEnvelope): ConsoleState {
  const base: ConsoleState = {
    ...state,
    lastEventTs: env.ts || state.lastEventTs,
    lastSeq: env.seq ?? state.lastSeq,
  };

  switch (env.type) {
    case "system": {
      const payload = env.payload as unknown as SystemPayload;
      return {
        ...base,
        source: payload.source ?? base.source,
        calibrating: Boolean(payload.calibrating),
        uptimeSeconds:
          typeof payload.uptime_s === "number" ? payload.uptime_s : base.uptimeSeconds,
      };
    }

    case "node_status": {
      const payload = env.payload as unknown as NodeStatus;
      const exists = base.nodes.some((n) => n.node_id === payload.node_id);
      const nodes = exists
        ? base.nodes.map((n) => (n.node_id === payload.node_id ? payload : n))
        : [...base.nodes, payload];
      return { ...base, nodes };
    }

    case "spectrum_frame": {
      const payload = env.payload as unknown as SpectrumFrame;
      return { ...base, spectrum: payload, source: payload.source };
    }

    case "classification": {
      const payload = env.payload as unknown as Classification;
      const labelHistory = [...base.labelHistory, payload.label].slice(-LABEL_HISTORY_LEN);
      return { ...base, classification: payload, labelHistory };
    }

    case "env_reading": {
      const payload = env.payload as unknown as EnvReading;
      return { ...base, envReading: payload };
    }

    case "detection_event": {
      const payload = env.payload as unknown as DetectionEvent;
      const detections = [
        payload,
        ...base.detections.filter((d) => d.event_id !== payload.event_id),
      ].slice(0, 30);
      const highlightedNodeIds = Array.from(
        new Set([...base.highlightedNodeIds, payload.node_id]),
      );
      return { ...base, detections, highlightedNodeIds };
    }

    case "alert": {
      const payload = env.payload as unknown as Alert;
      const exists = base.alerts.some((a) => a.alert_id === payload.alert_id);
      const alerts = exists
        ? base.alerts.map((a) => (a.alert_id === payload.alert_id ? payload : a))
        : [...base.alerts, payload];
      const highlightedNodeIds = Array.from(
        new Set([...base.highlightedNodeIds, ...payload.node_ids]),
      );
      return { ...base, alerts, highlightedNodeIds };
    }

    case "track": {
      const payload = env.payload as unknown as Track;
      return { ...base, track: payload };
    }

    case "security_event": {
      const payload = env.payload as unknown as SecurityEvent;
      const securityEvents = [
        payload,
        ...base.securityEvents.filter((ev) => ev.event_id !== payload.event_id),
      ].slice(0, 50);

      let nodes = base.nodes;
      if (payload.node_id && (payload.kind === "TAMPER" || payload.kind === "ZONE_MUTE")) {
        nodes = base.nodes.map((n) => {
          if (n.node_id !== payload.node_id) return n;
          if (payload.kind === "TAMPER") {
            return { ...n, tamper: true };
          }
          return { ...n, link: "MUTE" as const };
        });
      }
      return { ...base, securityEvents, nodes };
    }

    default:
      return base;
  }
}

export function computeReplayStateAtIndex(stepIndex: number): ConsoleState {
  const clamped = Math.max(0, Math.min(REPLAY_ENVELOPES.length - 1, stepIndex));
  let state = createEmptyReplayState();
  for (let i = 0; i <= clamped; i += 1) {
    state = applyWsEnvelope(state, REPLAY_ENVELOPES[i]);
  }
  return state;
}

export type DemoInjectKind = "TAMPER" | "ZONE_MUTE" | "FORGED_MESSAGE" | "REPLAY";

export function buildMockSecurityEnvelope(
  kind: DemoInjectKind,
  nodeId: string,
  seq: number,
): WsEnvelope<SecurityEvent> {
  const ts = new Date().toISOString();
  const mapping: Record<
    DemoInjectKind,
    { eventKind: SecurityEvent["kind"]; detail: string; uiLabel: string }
  > = {
    TAMPER: {
      eventKind: "TAMPER",
      detail:
        "Demo injection: LIS3DHTR accelerometer jolt (|Δa| > 350 mg from baseline) or firmware enclosure flag.",
      uiLabel: HONESTY_LABELS.mock_mode,
    },
    ZONE_MUTE: {
      eventKind: "ZONE_MUTE",
      detail:
        "Demo injection: no valid frame for ≥ 2 s — mute zone (USB unplugged / RF jamming).",
      uiLabel: HONESTY_LABELS.transport,
    },
    FORGED_MESSAGE: {
      eventKind: "SIGNATURE_INVALID",
      detail:
        "Demo injection: forged message rejected — invalid HMAC-SHA256 (8-byte tag).",
      uiLabel: HONESTY_LABELS.transport,
    },
    REPLAY: {
      eventKind: "REPLAY_REJECTED",
      detail:
        "Demo injection: replayed packet rejected — frame_counter not above the last accepted value.",
      uiLabel: HONESTY_LABELS.transport,
    },
  };

  const chosen = mapping[kind];
  const event: SecurityEvent = {
    event_id: `SEC-LOCAL-${seq}-${kind}`,
    kind: chosen.eventKind,
    node_id: nodeId,
    ts,
    detail: chosen.detail,
    provenance: "HYPOTHETICAL",
    ui_label: chosen.uiLabel,
  };

  return {
    v: 1,
    type: "security_event",
    seq,
    ts,
    provenance: "HYPOTHETICAL",
    payload: event,
    ui_label: chosen.uiLabel,
  };
}
