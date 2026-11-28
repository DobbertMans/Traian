import type { OsnmaDemoResult } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

interface OsnmaCardProps {
  result: OsnmaDemoResult;
  verifying: boolean;
  isLiveBackend: boolean;
  onVerify: () => void;
}

export function OsnmaCard({ result, verifying, isLiveBackend, onVerify }: OsnmaCardProps) {
  const statusClass =
    result.status === "VERIFIED"
      ? "osnma-status-ok"
      : result.status === "FAILED"
        ? "osnma-status-fail"
        : "osnma-status-sim";

  return (
    <section className="card osnma-card" aria-label="Verificare Galileo OSNMA">
      <div className="card-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>Galileo OSNMA — Gateway-uri Ancoră</h3>
            <span className={`osnma-status-pill ${statusClass}`} data-testid="osnma-status">
              {result.status}
            </span>
          </div>
          <p className="honesty-note" style={{ margin: "0.25rem 0 0" }}>
            Sursă vector: <strong>{result.vector_source}</strong>
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={verifying}
          onClick={onVerify}
        >
          {verifying
            ? "Verificare..."
            : isLiveBackend
              ? "Reverifică OSNMA (Backend)"
              : "Verifică Vector Offline"}
        </button>
      </div>

      <div style={{ marginTop: "0.55rem" }}>
        <HonestyBadge
          provenance={result.provenance}
          label={result.ui_label ?? HONESTY_LABELS.osnma}
        />
      </div>

      <div className="metrics-grid" style={{ marginTop: "0.65rem" }}>
        <div className="metric-box">
          <span className="metric-label">Satelit Galileo (SVID)</span>
          <strong className="metric-value">E{String(result.svid).padStart(2, "0")}</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Timp Galileo (GST WN / TOW)</span>
          <strong className="metric-value">
            {result.gst_wn} / {result.gst_tow} s
          </strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Cheie publică verificată</span>
          <strong className="metric-value" style={{ fontSize: "0.82rem" }}>
            {result.verified_key_id}
          </strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Gateway-uri ancoră ({result.anchor_gateway_ids.length})</span>
          <strong className="metric-value">{result.anchor_gateway_ids.join(" · ")}</strong>
        </div>
      </div>

      <div className="osnma-boundary-grid" aria-label="Limitele oneste Galileo OSNMA">
        <div className="osnma-check osnma-check-yes">
          <span>Date navigație autentificate</span>
          <strong>{result.nav_data_authenticated ? "DA" : "NU"}</strong>
        </div>
        <div className="osnma-check osnma-check-yes">
          <span>Marcaje de timp autentificate</span>
          <strong>{result.timestamps_authenticated ? "DA" : "NU"}</strong>
        </div>
        <div className="osnma-check osnma-check-no" data-testid="osnma-no-jamming">
          <span>Oprește bruiajul RF (jamming)</span>
          <strong>{result.protects_against_jamming ? "DA" : "NU"}</strong>
        </div>
        <div className="osnma-check osnma-check-no" data-testid="osnma-no-meaconing">
          <span>Oprește reluarea (meaconing)</span>
          <strong>{result.protects_against_meaconing ? "DA" : "NU"}</strong>
        </div>
      </div>

      <p className="honesty-note" style={{ marginTop: "0.55rem", color: "#cbd5e1" }}>
        {result.detail}
      </p>
    </section>
  );
}
