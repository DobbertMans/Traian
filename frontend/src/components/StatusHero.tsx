import type { Classification, ClassificationLabel } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import { useThrottledValue } from "../hooks";

/** Physical readouts refresh at most once per this interval (label changes show immediately). */
export const STATUS_REFRESH_MS = 900;

const STATUS: Record<ClassificationLabel, { title: string; sub: string; tone: string }> = {
  DRONE: {
    title: "Dronă detectată",
    sub: "Pieptene armonic stabil, persistent — semnătură tip motor cu piston",
    tone: "drone",
  },
  GROUND_TRAFFIC: {
    title: "Trafic sol",
    sub: "Armonice prezente, dar f0 în derivă — turație de vehicul terestru",
    tone: "traffic",
  },
  CLEAR: {
    title: "Cer liniștit",
    sub: "Nicio semnătură armonică persistentă peste podeaua de zgomot",
    tone: "clear",
  },
};

interface StatusHeroProps {
  classification: Classification;
  isMockMode: boolean;
}

/**
 * Large, calm status for the jury (readable from 5 m). The three physical features stay
 * separate (Guardrail 3 — no fused score) and are throttled to ~1 Hz so nothing flickers.
 */
export function StatusHero({ classification, isMockMode }: StatusHeroProps) {
  const label = classification.label;
  const f = classification.features;
  const readout = useThrottledValue(
    {
      f0: f.f0_hz,
      harmonics: f.harmonic_count,
      stability: f.f0_stability_hz,
    },
    STATUS_REFRESH_MS,
    label,
  );
  const s = STATUS[label];

  return (
    <section
      className={`status-hero status-${s.tone}`}
      aria-label="Stare clasificare"
      aria-live="polite"
      data-testid="status-hero"
    >
      <div className="status-signal" aria-hidden="true">
        <span className="status-dot" />
        <span className="status-ring" />
      </div>
      <div className="status-main">
        <span className="kicker">
          Clasificare acustică de laborator · <span className="status-enum">{label}</span>
        </span>
        <h3 className="status-title">{s.title}</h3>
        <p className="status-sub">{s.sub}</p>
      </div>
      <dl className="status-readout" data-testid="status-readout">
        <div>
          <dt>Frecvență f0</dt>
          <dd>{typeof readout.f0 === "number" ? `${Math.round(readout.f0)} Hz` : "—"}</dd>
        </div>
        <div>
          <dt>Armonice</dt>
          <dd>{readout.harmonics}</dd>
        </div>
        <div>
          <dt>Stabilitate f0</dt>
          <dd>±{readout.stability.toFixed(1)} Hz</dd>
        </div>
      </dl>
      <p className="status-honesty">
        <span className={`prov prov-${classification.provenance}`}>{classification.provenance}</span>{" "}
        {HONESTY_LABELS.classifier}
        {label === "DRONE" && isMockMode ? ` · ${HONESTY_LABELS.shahed_audio}` : ""}
      </p>
    </section>
  );
}
