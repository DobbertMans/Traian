import type { SecurityEvent } from "../../../contracts/ts";
import type { DemoInjectKind } from "../data/replayPlayer";
import { EN_LABELS } from "../labels";

interface SecurityFeedProps {
  events: SecurityEvent[];
  onInject?: (kind: DemoInjectKind, nodeId: string) => void;
  /** `quick` = four compact demo buttons + the latest event; `log` = full audit log. */
  variant?: "quick" | "log";
}

const ACTIONS: Array<{ kind: DemoInjectKind; node: string; label: string; hint: string }> = [
  { kind: "TAMPER", node: "N07", label: "Tamper", hint: "Simulate a tamper on N07 (accelerometer / enclosure)" },
  { kind: "ZONE_MUTE", node: "N07", label: "Mute Zone", hint: "Simulate a mute zone on N07 (no frames for ≥ 2 s)" },
  { kind: "FORGED_MESSAGE", node: "N03", label: "Forged Msg", hint: "Send a message with an invalid HMAC — it must be rejected" },
  { kind: "REPLAY", node: "N03", label: "Replay", hint: "Resend an old packet — the frame counter rejects it" },
];

export function SecurityFeed({ events, onInject, variant }: SecurityFeedProps) {
  const mode = variant ?? (onInject ? "quick" : "log");
  const latest = events[0];

  if (mode === "quick") {
    return (
      <section className="security-dock" aria-label="Security demo">
        <h4>Attack the web <span className="fine">· simulated injections</span></h4>
        {onInject ? (
          <div className="quick-actions" role="group" aria-label="Security demo injections">
            {ACTIONS.map((a) => (
              <button key={a.kind} type="button" className="btn btn-ghost" title={a.hint} onClick={() => onInject(a.kind, a.node)}>
                {a.label}
              </button>
            ))}
          </div>
        ) : null}
        {latest ? (
          <p className="latest-event" aria-live="polite">
            <strong>{latest.kind}</strong> · {latest.node_id ?? "network"} — {latest.detail}
          </p>
        ) : (
          <p className="empty">No security events yet.</p>
        )}
        <p className="fine">{EN_LABELS.transport}</p>
      </section>
    );
  }

  return (
    <section className="audit-block" aria-label="Security and integrity events">
      <h4>Security log ({events.length})</h4>
      {events.length === 0 ? (
        <p className="empty">No security events yet.</p>
      ) : (
        <ul className="security-log">
          {events.map((ev) => (
            <li key={ev.event_id}>
              <span className="mono">{ev.kind}</span> · {ev.node_id ?? "network"} · <span className="fine">{ev.ts}</span>{" "}
              <span className="mono fine">[{ev.provenance}]</span>
              <p className="fine">{ev.detail}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
