import type { Classification, ClassificationLabel } from "../../../contracts/ts";
import { useThrottledValue } from "../hooks";
import { EN_LABELS } from "../labels";
import { formatLocalTime } from "./AlertFeed";

/** Physical readouts refresh at most once per this interval (label changes show immediately). */
export const STATUS_REFRESH_MS = 900;

const STATUS: Record<ClassificationLabel, { title: string; sub: string; tone: string }> = {
  DRONE: {
    title: "Drone detected",
    sub: "Stable, persistent harmonic comb — piston-engine signature",
    tone: "drone",
  },
  GROUND_TRAFFIC: {
    title: "Ground traffic",
    sub: "Harmonics present but f0 drifting — a road vehicle changing rpm",
    tone: "traffic",
  },
  CLEAR: {
    title: "Clear sky",
    sub: "No persistent harmonic signature above the room noise floor",
    tone: "clear",
  },
};

interface StatusHeroProps {
  classification: Classification;
  isMockMode: boolean;
  /** Timestamp of the last frame when the live connection is down (shows a stale state). */
  staleSince?: string | null;
}

/**
 * Large, calm status for the jury (readable from 5 m). The three physical features stay
 * separate (Guardrail 3 — no fused score) and are throttled to ~1 Hz so nothing flickers.
 */
export function StatusHero({ classification, isMockMode, staleSince = null }: StatusHeroProps) {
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
  const stale = staleSince !== null;
  const s = stale
    ? {
        title: "No live data",
        sub: `Backend not connected · last frame ${formatLocalTime(staleSince)} local — nothing on this console is current`,
        tone: "stale",
      }
    : STATUS[label];

  return (
    <section
      className={`status-hero status-${s.tone}`}
      aria-label="Classification status"
      aria-live="polite"
      data-testid="status-hero"
    >
      <div className="status-signal" aria-hidden="true">
        <span className="status-dot" />
        <span className="status-ring" />
      </div>
      <div className="status-main">
        <span className="kicker">
          Lab acoustic classification · <span className="status-enum">{stale ? "STALE" : label}</span>
        </span>
        <h3 className="status-title">{s.title}</h3>
        <p className="status-sub">{s.sub}</p>
      </div>
      <dl className="status-readout" data-testid="status-readout">
        <div>
          <dt>f0 Frequency</dt>
          <dd>{!stale && typeof readout.f0 === "number" ? `${Math.round(readout.f0)} Hz` : "—"}</dd>
        </div>
        <div>
          <dt>Harmonics</dt>
          <dd>{stale ? "—" : readout.harmonics}</dd>
        </div>
        <div>
          <dt>f0 Stability</dt>
          <dd>{stale ? "—" : `±${readout.stability.toFixed(1)} Hz`}</dd>
        </div>
      </dl>
      <p className="status-honesty">
        {EN_LABELS.classifier} · three independent physical features, no fused score
        {label === "DRONE" && isMockMode ? ` · ${EN_LABELS.shahed_audio}` : ""}
      </p>
    </section>
  );
}
