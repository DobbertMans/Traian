import { useState } from "react";
import type { Alert, Track } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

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

export function AlertFeed({ alerts, track, onDecision }: AlertFeedProps) {
  const [operatorId, setOperatorId] = useState("ISU-TL-OP-DEMO");
  const [note, setNote] = useState("Corelat vizual/acustic în dispeceratul intern ISU/CJSU.");

  const validOperator = operatorId.trim().length >= 2;

  return (
    <section className="card" aria-label="Flux alerte T0–T3">
      <div className="card-header">
        <h3 style={{ margin: 0 }}>Alerte suport decizional (T0 → T3)</h3>
        <span className="meta-pill">Confirmare umană obligatorie pentru T3</span>
      </div>

      <p className="honesty-note" style={{ marginTop: "0.25rem" }}>
        Destinatari exclusiv interni: <code>ISU_DISPATCH</code> · <code>CJSU</code> ·{" "}
        <code>MAPN_LIAISON</code>. Nu declanșează alerte publice sau sirene.
      </p>

      <div className="operator-id-bar">
        <label htmlFor="operator-id-input" className="honesty-note" style={{ margin: 0 }}>
          ID operator pseudonim (GDPR):
        </label>
        <input
          id="operator-id-input"
          type="text"
          value={operatorId}
          onChange={(e) => setOperatorId(e.target.value)}
          className="text-input"
          placeholder="ex. ISU-TL-OP-04"
          minLength={2}
          maxLength={64}
        />
      </div>

      {alerts.length === 0 ? (
        <p className="honesty-note">Nicio alertă activă în acest moment al scenariului.</p>
      ) : (
        alerts.map((alert) => {
          const linkedTrack =
            track && alert.track_id === track.track_id ? track : null;
          return (
            <div key={alert.alert_id} className="alert-item">
              <div className="card-header" style={{ marginBottom: "0.3rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                  <span className={`tier-pill tier-${alert.tier}`}>{alert.tier}</span>
                  <strong>
                    {alert.tier} · {alert.alert_id} ({alert.status})
                  </strong>
                </div>
                <HonestyBadge provenance={alert.provenance} />
              </div>

              <p className="honesty-note" style={{ margin: "0.2rem 0" }}>
                Noduri ({alert.node_ids.length}): <strong>{alert.node_ids.join(", ")}</strong> ·
                Destinatari: <strong>{alert.recipients.join(", ")}</strong> · Actualizat:{" "}
                {alert.updated_ts}
              </p>

              {linkedTrack ? (
                <p className="honesty-note" style={{ margin: "0.2rem 0" }}>
                  Traiectorie <code>{linkedTrack.track_id}</code>: viteză{" "}
                  <strong>{linkedTrack.speed_mps.toFixed(1)} m/s</strong> · cap{" "}
                  <strong>{linkedTrack.heading_deg.toFixed(0)}°</strong> · incertitudine ±
                  {linkedTrack.uncertainty_m.toFixed(0)} m
                </p>
              ) : null}

              {alert.exposed_objectives.length > 0 ? (
                <ul className="objective-list">
                  {alert.exposed_objectives.map((obj) => (
                    <li key={obj.osm_id}>
                      <strong>{obj.name}</strong> ({obj.kind}) — ETA estimat:{" "}
                      <strong>{Math.round(obj.eta_s)} s</strong>
                    </li>
                  ))}
                </ul>
              ) : null}

              {alert.operator_decision ? (
                <p className="honesty-note" style={{ color: "#4ade80", margin: "0.3rem 0 0" }}>
                  Decizie operator ({alert.operator_decision.operator_id} @{" "}
                  {alert.operator_decision.ts}): <strong>{alert.operator_decision.decision}</strong>
                  {alert.operator_decision.note ? ` — ${alert.operator_decision.note}` : ""}
                </p>
              ) : null}

              {alert.tier === "T2" && alert.status === "OPEN" ? (
                <div className="decision-box">
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className="text-input"
                    placeholder="Notă operator (opțional)"
                    aria-label="Notă decizie operator"
                  />
                  <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.45rem" }}>
                    <button
                      type="button"
                      className="btn btn-confirm"
                      disabled={!validOperator}
                      onClick={() =>
                        onDecision(alert.alert_id, "CONFIRM", operatorId.trim(), note.trim())
                      }
                    >
                      Confirmă T3 (Operator)
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={!validOperator}
                      onClick={() =>
                        onDecision(alert.alert_id, "REJECT", operatorId.trim(), note.trim())
                      }
                    >
                      Respinge
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          );
        })
      )}
    </section>
  );
}
