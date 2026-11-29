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
  { label: "Tamper", targetSeq: 17 },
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
    <section className="card replay-bar" aria-label="Deterministic offline replay player">
      <div className="card-header" style={{ marginBottom: "0.55rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <strong>Offline replay (Isaccea → Tulcea · 90 s)</strong>
          <span className="tag">{EN_LABELS.mock_mode}</span>
        </div>
        <span className="honesty-note" style={{ margin: 0 }}>
          Frame {currentIndex + 1}/{total} · <code>{current?.type ?? "—"}</code> (seq{" "}
          {current?.seq ?? "—"}) · {current?.ts ?? "—"}
        </span>
      </div>

      <div className="replay-controls-row">
        <div className="replay-buttons">
          <button type="button" className="btn btn-sm" onClick={onTogglePlay}>
            {isPlaying ? "Pause" : "Play"}
          </button>
          <button type="button" className="btn btn-sm" onClick={onRestart}>
            Restart
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onStepBack}
            disabled={currentIndex <= 0}
            aria-label="Step back"
          >
            ◀ Step
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onStepForward}
            disabled={currentIndex >= total - 1}
            aria-label="Step forward"
          >
            Step ▶
          </button>
          <div className="speed-group" role="group" aria-label="Replay speed">
            {([1, 2, 4] as const).map((s) => (
              <button
                key={s}
                type="button"
                className={`layer-chip ${speed === s ? "layer-chip-active" : ""}`}
                onClick={() => onChangeSpeed(s)}
              >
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
        {BOOKMARKS.map((bm) => (
          <button
            key={bm.targetSeq}
            type="button"
            className={`layer-chip ${current?.seq === bm.targetSeq ? "layer-chip-active" : ""}`}
            onClick={() => jumpToSeq(bm.targetSeq)}
          >
            {bm.label}
          </button>
        ))}
      </div>
    </section>
  );
}
