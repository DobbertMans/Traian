import type { SecurityEvent } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import type { DemoInjectKind } from "../data/replayPlayer";

interface SecurityFeedProps {
  events: SecurityEvent[];
  onInject?: (kind: DemoInjectKind, nodeId: string) => void;
  /** `quick` = four compact demo buttons + the latest event; `log` = full audit log. */
  variant?: "quick" | "log";
  /** @deprecated older callers: compact log. */
  compact?: boolean;
}

const ACTIONS: Array<{ kind: DemoInjectKind; node: string; label: string; hint: string }> = [
  { kind: "TAMPER", node: "N07", label: "Sabotaj", hint: "Simulează tamper pe N07 (accelerometru / carcasă)" },
  { kind: "ZONE_MUTE", node: "N07", label: "Zonă mută", hint: "Simulează «zonă mută» pe N07 (fără cadre ≥ 2 s)" },
  { kind: "FORGED_MESSAGE", node: "N03", label: "Mesaj fals", hint: "Trimite un mesaj cu HMAC invalid — trebuie respins" },
  { kind: "REPLAY", node: "N03", label: "Replay", hint: "Retrimite un pachet vechi — contorul îl respinge" },
];

export function SecurityFeed({ events, onInject, variant, compact = false }: SecurityFeedProps) {
  const mode = variant ?? (onInject ? "quick" : "log");
  const latest = events[0];

  if (mode === "quick") {
    return (
      <section className="panel security-quick" aria-label="Demo securitate">
        <header className="panel-head">
          <div>
            <span className="kicker">Integritate rețea</span>
            <h3 className="panel-title">Test de securitate</h3>
          </div>
          <span className="tag">{events.length} evenimente</span>
        </header>
        {onInject ? (
          <div className="quick-actions" role="group" aria-label="Injecții evenimente securitate demo">
            {ACTIONS.map((a) => (
              <button key={a.kind} type="button" className="btn btn-ghost" title={a.hint} onClick={() => onInject(a.kind, a.node)}>
                {a.label}
              </button>
            ))}
          </div>
        ) : null}
        {latest ? (
          <p className="latest-event" aria-live="polite">
            <strong>{latest.kind}</strong> · {latest.node_id ?? "rețea"} — {latest.detail}
          </p>
        ) : (
          <p className="empty">Niciun eveniment de securitate înregistrat încă.</p>
        )}
        <p className="fine">{HONESTY_LABELS.transport}</p>
      </section>
    );
  }

  const visible = compact ? events.slice(0, 4) : events;
  return (
    <section className="audit-block" aria-label="Evenimente de securitate și integritate">
      <h4>Jurnal securitate ({events.length})</h4>
      {visible.length === 0 ? (
        <p className="empty">Niciun eveniment de securitate înregistrat încă.</p>
      ) : (
        <ul className="security-log">
          {visible.map((ev) => (
            <li key={ev.event_id}>
              <span className="mono">{ev.kind}</span> · {ev.node_id ?? "rețea"} · <span className="fine">{ev.ts}</span>
              <span className={`prov prov-${ev.provenance}`}>{ev.provenance}</span>
              <p className="fine">{ev.detail}</p>
            </li>
          ))}
        </ul>
      )}
      <p className="fine">{HONESTY_LABELS.transport}</p>
    </section>
  );
}
