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
 * Technical audit view of the classification (inside "Detalii tehnice & Audit"): all six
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
    ["Frecvență f0", f.f0_hz !== null && f.f0_hz !== undefined ? `${f.f0_hz.toFixed(1)} Hz` : "—"],
    ["Armonice detectate", String(f.harmonic_count)],
    [
      "Stabilitate f0 (1,4826·MAD, ~2 s)",
      `±${f.f0_stability_hz.toFixed(1)} Hz${limit ? ` · prag fizic ${limit.toFixed(1)} Hz` : ""}`,
    ],
    ["Armonicitate", f.harmonicity.toFixed(2)],
    ["Planeitate spectrală", f.spectral_flatness.toFixed(2)],
    ["Raport bandă (80–1000 / 1000–4000 Hz)", f.band_ratio.toFixed(2)],
  ];

  return (
    <section className="audit-block" aria-label="Clasificare acustică — audit">
      <h4>Trăsături fizice independente</h4>
      <dl className="audit-grid" role="list" aria-label="Trăsături fizice independente">
        {rows.map(([k, v]) => (
          <div key={k} role="listitem">
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="fine">
        Nod <strong>{classification.node_id}</strong> · etichetă <code>{classification.label}</code>{" "}
        · model <code>{classification.model_version}</code> (lab_only) · pondere netezită a
        dovezilor pentru eticheta afișată: <strong>{(classification.score * 100).toFixed(0)}%</strong>{" "}
        — nu este un scor de risc fuzionat · tranziții în ultimele {labelHistory.length}{" "}
        clasificări: <strong>{transitions}</strong> · {lastEventTs ?? "—"}
      </p>
    </section>
  );
}
