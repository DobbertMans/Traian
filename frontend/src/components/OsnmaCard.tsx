import type { OsnmaDemoResult } from "../../../contracts/ts";
import { EN_LABELS } from "../labels";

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
    <section className="card osnma-card" aria-label="Galileo OSNMA verification">
      <div className="card-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>Galileo OSNMA — anchor gateways</h3>
            <span className={`osnma-status-pill ${statusClass}`} data-testid="osnma-status">
              {result.status}
            </span>
          </div>
          <p className="honesty-note" style={{ margin: "0.25rem 0 0" }}>
            Vector source: <strong>{result.vector_source}</strong>
          </p>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          disabled={verifying}
          onClick={onVerify}
        >
          {verifying
            ? "Verifying…"
            : isLiveBackend
              ? "Verify OSNMA (backend)"
              : "Verify OSNMA (offline vector)"}
        </button>
      </div>

      <p className="fine">
        {EN_LABELS.osnma} · <span className="mono">[{result.provenance}]</span>
      </p>

      <div className="metrics-grid" style={{ marginTop: "0.65rem" }}>
        <div className="metric-box">
          <span className="metric-label">Galileo satellite (SVID)</span>
          <strong className="metric-value">E{String(result.svid).padStart(2, "0")}</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Galileo time (GST WN / TOW)</span>
          <strong className="metric-value">
            {result.gst_wn} / {result.gst_tow} s
          </strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Verified public key</span>
          <strong className="metric-value" style={{ fontSize: "0.82rem" }}>
            {result.verified_key_id}
          </strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Anchor gateways ({result.anchor_gateway_ids.length})</span>
          <strong className="metric-value">{result.anchor_gateway_ids.join(" · ")}</strong>
        </div>
      </div>

      <div className="osnma-boundary-grid" aria-label="Honest Galileo OSNMA limits">
        <div className="osnma-check osnma-check-yes">
          <span>Navigation data authenticated</span>
          <strong>{result.nav_data_authenticated ? "YES" : "NO"}</strong>
        </div>
        <div className="osnma-check osnma-check-yes">
          <span>Timestamps authenticated</span>
          <strong>{result.timestamps_authenticated ? "YES" : "NO"}</strong>
        </div>
        <div className="osnma-check osnma-check-no" data-testid="osnma-no-jamming">
          <span>Stops RF jamming</span>
          <strong>{result.protects_against_jamming ? "YES" : "NO"}</strong>
        </div>
        <div className="osnma-check osnma-check-no" data-testid="osnma-no-meaconing">
          <span>Stops meaconing / replay</span>
          <strong>{result.protects_against_meaconing ? "YES" : "NO"}</strong>
        </div>
      </div>

      <p className="honesty-note" style={{ marginTop: "0.55rem" }}>
        {result.detail}
      </p>
    </section>
  );
}
