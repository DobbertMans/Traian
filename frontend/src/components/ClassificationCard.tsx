import type { Classification, ClassificationLabel } from "../../../contracts/ts";

interface ClassificationAuditProps {
  classification: Classification;
  lastEventTs?: string;
  /** Recent published labels, oldest first (for the transition count). */
  labelHistory?: ClassificationLabel[];
}

/** Mirrors the backend baseline prior (D-40): robust spread ≤ max(6 Hz, 5 % · f0); hold 2.0 s. */
export function stabilityLimitHz(f0: number): number {
  return Math.max(6, 0.05 * f0);
}

/**
 * Technical audit view of the classification (inside the Technical Audit drawer): all six
 * independent physical features at full precision, the model version and the meaning of score.
 */
export function ClassificationCard({
  classification,
  lastEventTs,
  labelHistory = [],
}: ClassificationAuditProps) {
  const f = classification.features;
  const transitions = labelHistory.reduce(
    (acc, l, i) => acc + (i > 0 && labelHistory[i - 1] !== l ? 1 : 0),
    0,
  );
  const limit = typeof f.f0_hz === "number" ? stabilityLimitHz(f.f0_hz) : null;
  const rows: Array<[string, string]> = [
    ["f0 frequency", f.f0_hz !== null && f.f0_hz !== undefined ? `${f.f0_hz.toFixed(1)} Hz` : "—"],
    ["Harmonics detected", String(f.harmonic_count)],
    [
      "f0 stability (1.4826·MAD, ~2 s)",
      `±${f.f0_stability_hz.toFixed(1)} Hz${limit ? ` · physical limit ${limit.toFixed(1)} Hz` : ""}`,
    ],
    ["Harmonicity", f.harmonicity.toFixed(2)],
    ["Spectral flatness", f.spectral_flatness.toFixed(2)],
    ["Band ratio (80–1000 / 1000–4000 Hz)", f.band_ratio.toFixed(2)],
  ];

  return (
    <section className="audit-block" aria-label="Acoustic classification audit">
      <h4>Six independent physical features</h4>
      <dl className="audit-grid" role="list" aria-label="Independent physical features">
        {rows.map(([k, v]) => (
          <div key={k} role="listitem">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="fine">
        Pole <strong>{classification.node_id}</strong> · label <code>{classification.label}</code> ·
        model <code>{classification.model_version}</code> (lab_only: {String(classification.lab_only)}) ·
        provenance <code>{classification.provenance}</code> · smoothed evidence share for the shown
        label: <strong>{(classification.score * 100).toFixed(0)}%</strong> — not a fused risk score ·
        label changes in the last {labelHistory.length} classifications: <strong>{transitions}</strong> ·{" "}
        {lastEventTs ?? "—"}
      </p>
    </section>
  );
}
