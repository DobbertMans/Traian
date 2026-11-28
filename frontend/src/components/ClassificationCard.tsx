import type { Classification } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

interface ClassificationCardProps {
  classification: Classification;
  isMockMode: boolean;
  lastEventTs?: string;
}

export function ClassificationCard({
  classification,
  isMockMode,
  lastEventTs,
}: ClassificationCardProps) {
  const { features } = classification;
  const labelClass =
    classification.label === "DRONE"
      ? "class-pill-drone"
      : classification.label === "GROUND_TRAFFIC"
        ? "class-pill-traffic"
        : "class-pill-clear";

  return (
    <section className="card" aria-label="Clasificare acustică de laborator">
      <div className="card-header">
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Clasificator:</h3>
          <span className={`class-pill ${labelClass}`}>{classification.label}</span>
        </div>
        <HonestyBadge
          provenance={classification.provenance}
          label={HONESTY_LABELS.classifier}
        />
      </div>

      <div className="metrics-grid" role="list" aria-label="Trăsături fizice independente">
        <div className="metric-box" role="listitem">
          <span className="metric-label">Frecvență f0</span>
          <strong className="metric-value">
            {features.f0_hz !== null && features.f0_hz !== undefined
              ? `${features.f0_hz.toFixed(1)} Hz`
              : "—"}
          </strong>
        </div>
        <div className="metric-box" role="listitem">
          <span className="metric-label">Armonice detectate</span>
          <strong className="metric-value">{features.harmonic_count}</strong>
        </div>
        <div className="metric-box" role="listitem">
          <span className="metric-label">Stabilitate f0</span>
          <strong className="metric-value">±{features.f0_stability_hz.toFixed(1)} Hz</strong>
        </div>
        <div className="metric-box" role="listitem">
          <span className="metric-label">Armonicitate</span>
          <strong className="metric-value">{features.harmonicity.toFixed(2)}</strong>
        </div>
        <div className="metric-box" role="listitem">
          <span className="metric-label">Planeitate spectrală</span>
          <strong className="metric-value">{features.spectral_flatness.toFixed(2)}</strong>
        </div>
        <div className="metric-box" role="listitem">
          <span className="metric-label">Raport bandă</span>
          <strong className="metric-value">{features.band_ratio.toFixed(2)}</strong>
        </div>
      </div>

      <p className="honesty-note">
        Nod: <strong>{classification.node_id}</strong> · Scor clasă ({classification.model_version},
        lab_only): <strong>{(classification.score * 100).toFixed(0)}%</strong> · Timestamp:{" "}
        {lastEventTs ?? "—"}
      </p>
      {classification.label === "DRONE" && isMockMode ? (
        <p className="honesty-note" style={{ color: "#fbbf24" }}>
          {HONESTY_LABELS.shahed_audio}
        </p>
      ) : null}
    </section>
  );
}
