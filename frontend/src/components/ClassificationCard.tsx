import type { Classification, ClassificationLabel } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

interface ClassificationCardProps {
  classification: Classification;
  isMockMode: boolean;
  lastEventTs?: string;
  /** Recent published labels, oldest first (persistence strip). */
  labelHistory?: ClassificationLabel[];
}

/** Published classification cadence on live sources (every 2nd 128 ms spectrum). */
const LIVE_CLASSIFICATION_PERIOD_S = 0.256;

const LABEL_RO: Record<ClassificationLabel, string> = {
  CLEAR: "fundal / liniște",
  GROUND_TRAFFIC: "trafic terestru (f0 în derivă)",
  DRONE: "pieptene armonic stabil (tip dronă, lab)",
};

/** Mirrors the backend baseline prior (D-36): robust spread ≤ max(4 Hz, 2.5 % · f0). */
export function stabilityLimitHz(f0: number): number {
  return Math.max(4, 0.025 * f0);
}

function streakOf(history: ClassificationLabel[]): number {
  if (history.length === 0) return 0;
  const last = history[history.length - 1];
  let n = 0;
  for (let i = history.length - 1; i >= 0 && history[i] === last; i -= 1) n += 1;
  return n;
}

export function ClassificationCard({
  classification,
  isMockMode,
  lastEventTs,
  labelHistory = [],
}: ClassificationCardProps) {
  const { features } = classification;
  const labelClass =
    classification.label === "DRONE"
      ? "class-pill-drone"
      : classification.label === "GROUND_TRAFFIC"
        ? "class-pill-traffic"
        : "class-pill-clear";

  const streak = streakOf(labelHistory);
  const transitions = labelHistory.reduce(
    (acc, l, i) => acc + (i > 0 && labelHistory[i - 1] !== l ? 1 : 0),
    0,
  );
  const f0 = features.f0_hz;
  const limit = typeof f0 === "number" ? stabilityLimitHz(f0) : null;
  const stabilityRatio = limit ? Math.min(1, features.f0_stability_hz / limit) : 0;
  const isStable = limit !== null && features.f0_stability_hz <= limit;

  return (
    <section className="card" aria-label="Clasificare acustică de laborator">
      <div className="card-header">
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Clasificator:</h3>
          <span className={`class-pill ${labelClass}`}>{classification.label}</span>
          <span className="class-desc">{LABEL_RO[classification.label]}</span>
        </div>
        <HonestyBadge provenance={classification.provenance} label={HONESTY_LABELS.classifier} />
      </div>

      <div className="persistence-panel">
        <div className="persistence-strip" data-testid="label-persistence" aria-label="Istoric etichete">
          {labelHistory.map((l, i) => (
            <i key={i} className={`persist-tick persist-${l}`} title={l} />
          ))}
        </div>
        <div className="persistence-meta">
          <span>
            Etichetă menținută: <strong>{streak}</strong> clasificări
            {!isMockMode && streak > 0 ? ` (~${(streak * LIVE_CLASSIFICATION_PERIOD_S).toFixed(1)} s)` : ""}
          </span>
          <span>
            Tranziții în ultimele {labelHistory.length}: <strong>{transitions}</strong>
          </span>
          <span>Histerezis + menținere 1,5 s (fără pâlpâire la voce de fundal)</span>
        </div>
      </div>

      <div className="stability-gauge" data-testid="f0-stability-gauge">
        <span className="metric-label">Stabilitate f0 (1,4826·MAD, ~2 s)</span>
        <div className="gauge-track" aria-hidden="true">
          <div
            className={`gauge-fill ${isStable ? "gauge-ok" : "gauge-drift"}`}
            style={{ width: `${Math.max(4, stabilityRatio * 100)}%` }}
          />
        </div>
        <span className={isStable ? "gauge-text-ok" : "gauge-text-drift"}>
          {limit === null
            ? "fără f0"
            : isStable
              ? `stabil: ±${features.f0_stability_hz.toFixed(1)} Hz ≤ prag ${limit.toFixed(1)} Hz`
              : `în derivă: ±${features.f0_stability_hz.toFixed(1)} Hz > prag ${limit.toFixed(1)} Hz`}
        </span>
      </div>

      <div className="metrics-grid" role="list" aria-label="Trăsături fizice independente">
        <div className="metric-box" role="listitem">
          <span className="metric-label">Frecvență f0</span>
          <strong className="metric-value">
            {f0 !== null && f0 !== undefined ? `${f0.toFixed(1)} Hz` : "—"}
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
        Nod: <strong>{classification.node_id}</strong> · Pondere netezită a dovezilor pentru eticheta
        afișată ({classification.model_version}, lab_only):{" "}
        <strong>{(classification.score * 100).toFixed(0)}%</strong> — nu este un scor de risc
        fuzionat · Timestamp: {lastEventTs ?? "—"}
      </p>
      {classification.label === "DRONE" && isMockMode ? (
        <p className="honesty-note" style={{ color: "#fbbf24" }}>
          {HONESTY_LABELS.shahed_audio}
        </p>
      ) : null}
    </section>
  );
}
