import type { Alert, Track } from "../../../contracts/ts";
import { T3Escalation, type EvidenceLine } from "./T3Escalation";

interface AlertFeedProps {
  alerts: Alert[];
  track: Track | null;
  onDecision: (alertId: string, decision: "CONFIRM" | "REJECT", operatorId: string, note: string) => void;
  /** Alert ids whose decision was applied in the browser only (offline replay / backend unreachable). */
  localDecisionIds?: ReadonlySet<string>;
  /** When set, decisions are disabled and this explains why (e.g. stale data). */
  decisionsBlockedReason?: string | null;
  /** Physical readout at decision time (shown beside the trajectory, never fused). */
  acoustic?: { f0Hz: number | null; harmonics: number; stabilityHz: number } | null;
}

const TIER_TEXT: Record<string, string> = {
  T0: "Acoustic signature on one pole",
  T1: "Multi-node TDoA correlation",
  T2: "Trajectory locked",
  T3: "Escalated by a human operator",
};
const RANK: Record<string, number> = { T0: 0, T1: 1, T2: 2, T3: 3 };

/** "335 s" → "5:35" (estimates stay labelled as estimates by the caller). */
export function formatEta(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** ISO UTC → local Romanian time (EET/EEST), e.g. "23:15:40". Works offline via Intl. */
export function formatLocalTime(iso: string | undefined | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Bucharest",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return d.toISOString().slice(11, 19);
  }
}

/** Internal decision-support alerts, most severe first. T3 only through an explicit human decision. */
export function AlertFeed({
  alerts,
  track,
  onDecision,
  localDecisionIds,
  decisionsBlockedReason = null,
  acoustic = null,
}: AlertFeedProps) {
  const ordered = [...alerts].sort(
    (a, b) => RANK[b.tier] - RANK[a.tier] || b.created_ts.localeCompare(a.created_ts),
  );
  const supersededBy = (a: Alert): Alert | undefined =>
    a.status === "OPEN" && RANK[a.tier] < 2
      ? ordered.find((o) => RANK[o.tier] > RANK[a.tier]) // most severe first → the highest escalation
      : undefined;

  return (
    <section className="panel alerts" aria-label="T0–T3 alert feed">
      <header className="panel-head">
        <h3 className="panel-title">Internal alerts</h3>
        <span className="tag">T3 needs a human</span>
      </header>
      <p className="fine">Recipients: ISU/CJSU dispatch · MApN liaison. No public alerts or sirens.</p>

      {ordered.length === 0 ? (
        <p className="empty">No alerts. The web is listening.</p>
      ) : (
        <ol className="alert-list" aria-live="polite">
          {ordered.map((alert) => {
            const linkedTrack = track && alert.track_id === track.track_id ? track : null;
            const open = alert.tier === "T2" && alert.status === "OPEN";
            const over = supersededBy(alert);
            const decision = alert.operator_decision;
            const local = localDecisionIds?.has(alert.alert_id);
            const nearest = alert.exposed_objectives[0];

            if (over) {
              return (
                <li key={alert.alert_id} className="alert-row is-superseded" data-tier={alert.tier}>
                  <span className={`tier tier-${alert.tier}`}>{alert.tier}</span>
                  <span className="alert-compact">
                    {TIER_TEXT[alert.tier]} · superseded by {over.tier} · {formatLocalTime(alert.created_ts)}
                  </span>
                </li>
              );
            }

            const evidence: EvidenceLine[] = [
              ...(acoustic
                ? [
                    { label: "f0", value: acoustic.f0Hz !== null ? `${Math.round(acoustic.f0Hz)} Hz` : "—" },
                    { label: "Harmonics", value: String(acoustic.harmonics) },
                    { label: "f0 stability", value: `±${acoustic.stabilityHz.toFixed(1)} Hz` },
                  ]
                : []),
              { label: "Poles", value: `${alert.node_ids.length} (${alert.node_ids.join(", ")})` },
              ...(linkedTrack
                ? [{ label: "Track (model)", value: `${Math.round(linkedTrack.speed_mps * 3.6)} km/h · hdg ${linkedTrack.heading_deg.toFixed(0)}°` }]
                : []),
              ...(nearest ? [{ label: "Nearest objective", value: `${nearest.name} · ETA ~${formatEta(nearest.eta_s)} (est.)` }] : []),
            ];

            return (
              <li
                key={alert.alert_id}
                className={`alert-row ${open ? "is-open" : ""} ${alert.status === "CONFIRMED" ? "is-escalated" : ""}`}
                data-tier={alert.tier}
              >
                <div className="alert-line">
                  <span className={`tier tier-${alert.tier}`}>{alert.tier}</span>
                  <div>
                    <strong className="alert-what">{TIER_TEXT[alert.tier]}</strong>
                    <span className="fine">
                      {alert.alert_id} · {alert.status.toLowerCase()} · {formatLocalTime(alert.created_ts)} local ·{" "}
                      {alert.node_ids.length} poles
                    </span>
                  </div>
                </div>
                {linkedTrack ? (
                  <p className="alert-track">
                    Track (model): {Math.round(linkedTrack.speed_mps * 3.6)} km/h · heading{" "}
                    {linkedTrack.heading_deg.toFixed(0)}° · ±{linkedTrack.uncertainty_m.toFixed(0)} m
                  </p>
                ) : null}
                {alert.exposed_objectives.length > 0 ? (
                  <ul className="objective-list">
                    {alert.exposed_objectives.slice(0, 3).map((obj) => (
                      <li key={obj.osm_id}>
                        <span>{obj.name}</span>
                        <span className="eta">ETA ~{formatEta(obj.eta_s)}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {decision ? (
                  <p className={`decision-done ${decision.decision === "CONFIRM" ? "is-confirm" : "is-reject"}`}>
                    <strong>{decision.decision === "CONFIRM" ? "Escalated to T3" : "Rejected"}</strong> by{" "}
                    {decision.operator_id}
                    {decision.note ? ` · “${decision.note}”` : ""}
                    {local ? <span className="decision-local"> · simulated locally, not sent to a backend</span> : null}
                  </p>
                ) : null}
                {open ? (
                  <T3Escalation
                    evidence={evidence}
                    operatorField
                    defaultOperatorId="ISU-TL-OP-07"
                    disabledReason={decisionsBlockedReason}
                    onConfirm={(op, reason) => onDecision(alert.alert_id, "CONFIRM", op, reason)}
                    onReject={(op, reason) => onDecision(alert.alert_id, "REJECT", op, reason)}
                  />
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
