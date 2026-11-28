import type {
  Alert,
  ConfigResponse,
  NodeStatus,
  OsnmaDemoResult,
  SensitivityRequest,
  WsEnvelope,
} from "../../../contracts/ts";
import type { DemoInjectKind } from "./replayPlayer";

export type ConnectionState = "MOCK" | "CONNECTING" | "CONNECTED" | "DISCONNECTED";

export function resolveApiBase(): string {
  const configured = import.meta.env.VITE_API_BASE as string | undefined;
  return (configured && configured.trim()) || "http://127.0.0.1:8787";
}

export function resolveInitialMockMode(): boolean {
  const mockFlag = import.meta.env.VITE_MOCK as string | undefined;
  const apiBase = import.meta.env.VITE_API_BASE as string | undefined;
  if (mockFlag === "1") return true;
  if (mockFlag === "0") return false;
  if (apiBase && apiBase.trim().length > 0) return false;
  return true;
}

export function toWebSocketUrl(apiBase: string): string {
  const trimmed = apiBase.replace(/\/+$/, "");
  if (trimmed.startsWith("https://")) {
    return `${trimmed.replace(/^https:\/\//, "wss://")}/ws/live`;
  }
  return `${trimmed.replace(/^http:\/\//, "ws://")}/ws/live`;
}

export async function fetchInitialBackendState(apiBase: string): Promise<{
  config: ConfigResponse;
  nodes: NodeStatus[];
  alerts: Alert[];
}> {
  const base = apiBase.replace(/\/+$/, "");
  const [configRes, nodesRes, alertsRes] = await Promise.all([
    fetch(`${base}/api/config`),
    fetch(`${base}/api/nodes`),
    fetch(`${base}/api/alerts`),
  ]);

  if (!configRes.ok || !nodesRes.ok || !alertsRes.ok) {
    throw new Error("Backend API unavailable");
  }

  const [config, nodes, alerts] = await Promise.all([
    configRes.json() as Promise<ConfigResponse>,
    nodesRes.json() as Promise<NodeStatus[]>,
    alertsRes.json() as Promise<Alert[]>,
  ]);

  return { config, nodes, alerts };
}

export async function postOperatorDecision(
  apiBase: string,
  alertId: string,
  payload: { decision: "CONFIRM" | "REJECT"; operator_id: string; note?: string },
): Promise<Alert> {
  const base = apiBase.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/alerts/${encodeURIComponent(alertId)}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(`Decision failed (${res.status})`);
  }
  return (await res.json()) as Alert;
}

export async function postCalibrate(apiBase: string, seconds = 6): Promise<void> {
  const base = apiBase.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/calibrate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ seconds }),
  });
  if (!res.ok) {
    throw new Error(`Calibration failed (${res.status})`);
  }
}

/** `POST /api/sensitivity` (D-37): console slider stand-in for the Grove A0 pot. */
export async function postSensitivity(apiBase: string, k: number): Promise<void> {
  const base = apiBase.replace(/\/+$/, "");
  const body: SensitivityRequest = { k: Math.round(k * 100) / 100 };
  const res = await fetch(`${base}/api/sensitivity`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`Sensitivity update failed (${res.status})`);
  }
}

export async function postDemoInject(
  apiBase: string,
  kind: DemoInjectKind,
  nodeId: string,
): Promise<void> {
  const base = apiBase.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/demo/inject`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind, node_id: nodeId }),
  });
  if (!res.ok) {
    throw new Error(`Demo inject failed (${res.status})`);
  }
}

export async function fetchOsnmaDemo(apiBase: string): Promise<OsnmaDemoResult> {
  const base = apiBase.replace(/\/+$/, "");
  const res = await fetch(`${base}/api/osnma/demo`);
  if (!res.ok) {
    throw new Error(`OSNMA demo failed (${res.status})`);
  }
  return (await res.json()) as OsnmaDemoResult;
}

export function subscribeLiveWebSocket(
  apiBase: string,
  onEnvelope: (env: WsEnvelope) => void,
  onStatus: (status: ConnectionState) => void,
): () => void {
  let closed = false;
  let socket: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;

  const connect = () => {
    if (closed) return;
    onStatus("CONNECTING");
    try {
      socket = new WebSocket(toWebSocketUrl(apiBase));
    } catch {
      onStatus("DISCONNECTED");
      scheduleRetry();
      return;
    }

    socket.onopen = () => {
      attempt = 0;
      onStatus("CONNECTED");
    };

    socket.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as WsEnvelope;
        if (parsed && parsed.v === 1 && typeof parsed.type === "string") {
          onEnvelope(parsed);
        }
      } catch {
        // Ignore malformed non-envelope frames
      }
    };

    socket.onerror = () => {
      onStatus("DISCONNECTED");
    };

    socket.onclose = () => {
      if (closed) return;
      onStatus("DISCONNECTED");
      scheduleRetry();
    };
  };

  const scheduleRetry = () => {
    if (closed) return;
    attempt += 1;
    const delayMs = Math.min(5000, 600 * attempt);
    retryTimer = setTimeout(connect, delayMs);
  };

  connect();

  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (socket) {
      socket.onclose = null;
      socket.close();
    }
  };
}
