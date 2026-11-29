import type { WsEnvelope } from "../../../contracts/ts";
import { EN_LABELS } from "../labels";

interface ReplayControlsProps {
  envelopes: WsEnvelope[];
  currentIndex: number;
  isPlaying: boolean;
  speed: 1 | 2 | 4;
  onTogglePlay: () => void;
  onRestart: () => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onSeek: (index: number) => void;
  onChangeSpeed: (speed: 1 | 2 | 4) => void;
}

const BOOKMARKS: { label: string; targetSeq: number }[] = [
  { label: "Clear (t=2s)", targetSeq: 8 },
  { label: "Ground traffic", targetSeq: 10 },
  { label: "Drone + T1", targetSeq: 16 },
  { label: "Tamper event", targetSeq: 17 },
  { label: "T2 alert", targetSeq: 19 },
  { label: "Replay rejected", targetSeq: 20 },
];

export function ReplayControls({
  envelopes,
  currentIndex,
  isPlaying,
  speed,
  onTogglePlay,
  onRestart,
  onStepBack,
  onStepForward,
  onSeek,
  onChangeSpeed,
}: ReplayControlsProps) {
  const total = envelopes.length;
  const current = envelopes[Math.max(0, Math.min(total - 1, currentIndex))];

  const jumpToSeq = (seq: number) => {
    const idx = envelopes.findIndex((env) => env.seq === seq);
    if (idx >= 0) {
      onSeek(idx);
    }
  };

  return (
    <section className="presenter" aria-label="Deterministic offline replay player">
      <div className="presenter-row">
        <span className="presenter-label">
          Offline replay · Isaccea → Tulcea · 90 s <span className="presenter-sep">·</span>{" "}
          <span className="mono">
            frame {currentIndex + 1}/{total}
          </span>
        </span>
        <div className="replay-buttons">
          <button type="button" className="btn btn-sm btn-primary" onClick={onTogglePlay}>
            {isPlaying ? "Pause" : "Play"}
          </button>
          <button type="button" className="btn btn-sm" onClick={onRestart}>
            Restart
          </button>
          <button type="button" className="btn btn-sm btn-icon" onClick={onStepBack} disabled={currentIndex <= 0} aria-label="Step back">
            <svg className="ico" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M10 3.5L5.5 8l4.5 4.5" />
            </svg>
          </button>
          <button type="button" className="btn btn-sm btn-icon" onClick={onStepForward} disabled={currentIndex >= total - 1} aria-label="Step forward">
            <svg className="ico" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6 3.5L10.5 8 6 12.5" />
            </svg>
          </button>
          <div className="seg" role="group" aria-label="Replay speed">
            {([1, 2, 4] as const).map((s) => (
              <button key={s} type="button" className={`seg-btn ${speed === s ? "is-on" : ""}`} aria-pressed={speed === s} onClick={() => onChangeSpeed(s)}>
                {s}×
              </button>
            ))}
          </div>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, total - 1)}
          value={currentIndex}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Replay position"
          className="replay-slider"
        />
      </div>
      <div className="bookmark-row" role="group" aria-label="Scenario bookmarks">
        <span className="presenter-label">Jump to</span>
        {BOOKMARKS.map((bm) => (
          <button
            key={bm.targetSeq}
            type="button"
            className={`chip ${current?.seq === bm.targetSeq ? "is-on" : ""}`}
            aria-pressed={current?.seq === bm.targetSeq}
            onClick={() => jumpToSeq(bm.targetSeq)}
          >
            {bm.label}
          </button>
        ))}
        <span className="presenter-note">{EN_LABELS.mock_mode}</span>
      </div>
    </section>
  );
}
