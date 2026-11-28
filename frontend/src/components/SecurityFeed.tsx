import type { SecurityEvent } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import type { DemoInjectKind } from "../data/replayPlayer";
import { HonestyBadge } from "./HonestyBadge";

interface SecurityFeedProps {
  events: SecurityEvent[];
  onInject?: (kind: DemoInjectKind, nodeId: string) => void;
  compact?: boolean;
}

export function SecurityFeed({ events, onInject, compact = false }: SecurityFeedProps) {
  const visibleEvents = compact ? events.slice(0, 4) : events;

  return (
    <section className="card" aria-label="Evenimente de securitate și integritate">
      <div className="card-header">
        <div>
          <h3 style={{ margin: 0 }}>
            Securitate, tamper & anti-reluare ({events.length})
          </h3>
          <p className="honesty-note" style={{ margin: "0.2rem 0 0" }}>
            {HONESTY_LABELS.transport}
          </p>
        </div>
        <HonestyBadge provenance="HYPOTHETICAL" label="Injecții demo verificabile" />
      </div>

      {onInject ? (
        <div className="inject-row" role="group" aria-label="Injecții evenimente securitate demo">
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => onInject("TAMPER", "N07")}
          >
            Simulează Tamper (N07)
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => onInject("ZONE_MUTE", "N07")}
          >
            Simulează Zonă Mută (N07)
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onInject("FORGED_MESSAGE", "N03")}
          >
            Respinge Mesaj Falsificat
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onInject("REPLAY", "N03")}
          >
            Respinge Reluare (Replay)
          </button>
        </div>
      ) : null}

      {visibleEvents.length === 0 ? (
        <p className="honesty-note">Niciun eveniment de securitate înregistrat încă.</p>
      ) : (
        <ul className="security-list">
          {visibleEvents.map((ev) => (
            <li key={ev.event_id} className="security-item">
              <div style={{ display: "flex", justifyContent: "space-between", gap: "0.4rem", flexWrap: "wrap" }}>
                <span>
                  <strong className="sec-kind">{ev.kind}</strong> ({ev.node_id ?? "rețea"}) ·{" "}
                  <span className="honesty-note">{ev.ts}</span>
                </span>
                <HonestyBadge provenance={ev.provenance} label={ev.ui_label} />
              </div>
              <p className="honesty-note" style={{ margin: "0.2rem 0 0" }}>
                {ev.detail}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
