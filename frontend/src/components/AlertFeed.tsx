import { useState } from "react";
import type { Alert, Track } from "../../../contracts/ts";

interface AlertFeedProps {
  alerts: Alert[];
  track: Track | null;
  onDecision: (
    alertId: string,
    decision: "CONFIRM" | "REJECT",
    operatorId: string,
    note: string,
  ) => void;
}

const TIER_TEXT: Record<string, string> = {
  T0: "Detecție pe un nod",
  T1: "Confirmare pe mai multe noduri",
  T2: "Traiectorie estimată",
  T3: "Confirmat de operator uman",
};

/** Internal decision-support alerts (T0 → T3). T3 only through an explicit human decision. */
export function AlertFeed({ alerts, track, onDecision }: AlertFeedProps) {
  const [operatorId, setOperatorId] = useState("ISU-TL-OP-DEMO");
  const [note, setNote] = useState("Corelat vizual/acustic în dispeceratul intern ISU/CJSU.");
  const validOperator = operatorId.trim().length >= 2;
  const ordered = [...alerts].reverse();

  return (
    <section className="panel alerts" aria-label="Flux alerte T0–T3">
      <header className="panel-head">
        <div>
          <span className="kicker">Suport decizional intern</span>
          <h3 className="panel-title">Alerte T0 → T3</h3>
        </div>
        <span className="tag">T3 = decizie umană</span>
      </header>
      <p className="fine">
        Destinatari exclusiv interni: <code>ISU_DISPATCH</code> · <code>CJSU</code> ·{" "}
        <code>MAPN_LIAISON</code>. Nu declanșează alerte publice sau sirene.
      </p>

      {ordered.length === 0 ? (
        <p className="empty">Nicio alertă activă în acest moment al scenariului.</p>
      ) : (
        <ol className="alert-list">
          {ordered.map((alert) => {
            const linkedTrack = track && alert.track_id === track.track_id ? track : null;
            const open = alert.tier === "T2" && alert.status === "OPEN";
            return (
              <li key={alert.alert_id} className={`alert-row ${open ? "is-open" : ""}`} data-tier={alert.tier}>
                <div className="alert-line">
                  <span className={`tier tier-${alert.tier}`}>{alert.tier}</span>
                  <div>
                    <strong>
                      {alert.tier} · {alert.alert_id} ({alert.status})
                    </strong>
                    <span className="fine">
                      {TIER_TEXT[alert.tier]} · noduri {alert.node_ids.join(", ")} ·{" "}
                      {alert.recipients.join(", ")} ·{" "}
                      <span className={`prov prov-${alert.provenance}`}>{alert.provenance}</span>
                    </span>
                  </div>
                </div>
                {linkedTrack ? (
                  <p className="fine">
                    Traiectorie {linkedTrack.track_id}: {linkedTrack.speed_mps.toFixed(0)} m/s · cap{" "}
                    {linkedTrack.heading_deg.toFixed(0)}° · ±{linkedTrack.uncertainty_m.toFixed(0)} m
                  </p>
                ) : null}
                {alert.exposed_objectives.length > 0 ? (
                  <ul className="objective-list">
                    {alert.exposed_objectives.slice(0, 3).map((obj) => (
                      <li key={obj.osm_id}>
                        {obj.name} <span className="fine">({obj.kind}) — ETA estimat {Math.round(obj.eta_s)} s</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {alert.operator_decision ? (
                  <p className="decision-done">
                    Decizie operator {alert.operator_decision.operator_id}:{" "}
                    <strong>{alert.operator_decision.decision}</strong>
                  </p>
                ) : null}
                {open ? (
                  <div className="decision-box">
                    <label className="field">
                      <span>ID operator pseudonim (GDPR)</span>
                      <input
                        type="text"
                        value={operatorId}
                        onChange={(e) => setOperatorId(e.target.value)}
                        className="text-input"
                        minLength={2}
                        maxLength={64}
                      />
                    </label>
                    <label className="field">
                      <span>Notă</span>
                      <input
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className="text-input"
                        aria-label="Notă decizie operator"
                      />
                    </label>
                    <div className="decision-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={!validOperator}
                        onClick={() => onDecision(alert.alert_id, "CONFIRM", operatorId.trim(), note.trim())}
                      >
                        Confirmă T3 (Operator)
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        disabled={!validOperator}
                        onClick={() => onDecision(alert.alert_id, "REJECT", operatorId.trim(), note.trim())}
                      >
                        Respinge
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
