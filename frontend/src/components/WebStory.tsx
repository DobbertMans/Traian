import { useEffect, useMemo, useRef, useState } from "react";
import scrollama from "scrollama";
import type { MapCamera, NodeStatus, Track } from "../../../contracts/ts";
import type { OfflineGeoBundle } from "../data/geoLoader";
import { isJsdom, prefersReducedMotion, scrollBehavior } from "../hooks";
import { TulceaMap } from "./TulceaMap";

interface Beat {
  id: string;
  title: string;
  body: string;
  camera: MapCamera;
  layers: string[];
  reveal: "none" | "animate" | "full";
  dispatch?: boolean;
}

export const WEB_BEATS: Beat[] = [
  {
    id: "blind-corridor",
    title: "A river border that radar barely hears.",
    body: "From Galați to the Black Sea the Danube is Romania's eastern edge. Low-flying piston drones hug the water and the Măcin hills, under the radar horizon.",
    camera: { center: [28.9, 45.12], zoom: 7.3 },
    layers: ["corridor"],
    reveal: "none",
  },
  {
    id: "spinning-the-web",
    title: "217 illustrative poles. Zero border gaps.",
    body: "A continuous frontline barrier follows the Danube banks, Delta levees and Black Sea coast, backed by inland road corridors. Neighbours link into one web with overlapping 2.5 km acoustic coverage.",
    camera: { center: [28.85, 45.15], zoom: 8.1 },
    layers: ["nodes", "corridor"],
    reveal: "animate",
  },
  {
    id: "terrain-and-cover",
    title: "Planned around the land, not on top of it.",
    body: "Copernicus DEM 30 m shows where hills hide the sky; CORINE 2018 marks water, reeds and roads. Upland poles avoid open water and reed beds automatically.",
    camera: { center: [28.6, 45.2], zoom: 9.7 },
    layers: ["hillshade", "landcover", "nodes", "corridor"],
    reveal: "full",
  },
  {
    id: "internal-command",
    title: "Evidence goes to dispatch. Never to the public.",
    body: "Anchor gateways keep Galileo time and forward signed evidence to ISU/CJSU dispatch and the MApN liaison. A human confirms every escalation; OrbWeaver sends no public alert.",
    camera: { center: [28.85, 45.17], zoom: 8.4 },
    layers: ["nodes"],
    reveal: "full",
    dispatch: true,
  },
];

const REVEAL_MS = 2600;

interface WebStoryProps {
  nodes: NodeStatus[];
  track: Track | null;
  geoBundle: OfflineGeoBundle;
  theme: string;
}

/** Scroll-driven reveal of the OrbWeaver web: dark border → poles + mesh → terrain → dispatch. */
export function WebStory({ nodes, track, geoBundle, theme }: WebStoryProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState<number>(0);
  const [revealed, setRevealed] = useState<number>(0);
  const revealedRef = useRef<number>(0);
  revealedRef.current = revealed;
  const beat = WEB_BEATS[active];
  const anchors = useMemo(() => nodes.filter((n) => n.osnma !== "NOT_AVAILABLE").map((n) => n.node_id), [nodes]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || isJsdom()) return;
    const root = rootRef.current;
    if (!root) return;
    const scroller = scrollama();
    try {
      scroller.setup({ step: "[data-beat]", offset: 0.6 }).onStepEnter(({ index }) => setActive(index));
    } catch {
      return;
    }
    const onResize = () => {
      try {
        scroller.resize();
      } catch {
        // resize race during unmount
      }
    };
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      try {
        scroller.destroy();
      } catch {
        // cleanup race
      }
    };
  }, []);

  // Progressive pole reveal: 0 → all over ~2.6 s when the web beat is reached.
  useEffect(() => {
    const target = beat.reveal === "none" ? 0 : nodes.length;
    if (beat.reveal !== "animate" || isJsdom() || prefersReducedMotion() || typeof requestAnimationFrame === "undefined") {
      setRevealed(target);
      return;
    }
    const from = revealedRef.current;
    if (from >= target) return;
    let raf = 0;
    let lastSet = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / REVEAL_MS);
      const eased = 1 - Math.pow(1 - t, 2);
      if (now - lastSet > 50 || t >= 1) {
        lastSet = now;
        setRevealed(Math.round(from + (target - from) * eased));
      }
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [beat.reveal, nodes.length]);

  return (
    <div ref={rootRef} className="webstory">
      <div className="webstory-beats">
        {WEB_BEATS.map((b, i) => (
          <article
            key={b.id}
            data-beat={b.id}
            className={`beat ${i === active ? "is-active" : ""}`}
            aria-current={i === active ? "step" : undefined}
          >
            <h3 className="beat-title">
              <span className="beat-num" aria-hidden="true">
                {String(i + 1).padStart(2, "0")}
              </span>
              {b.id === "spinning-the-web" ? `${nodes.length} illustrative poles. Zero border gaps.` : b.title}
            </h3>
            <p className="beat-body">{b.body}</p>
          </article>
        ))}
      </div>
      <div className="webstory-stage">
        <div className="stage-hud">
          <span className="mono" data-testid="web-beat-counter">
            {active + 1} / {WEB_BEATS.length}
          </span>
          <div className="progress" role="progressbar" aria-label="Story progress" aria-valuemin={1} aria-valuemax={WEB_BEATS.length} aria-valuenow={active + 1}>
            <span style={{ width: `${((active + 1) / WEB_BEATS.length) * 100}%` }} />
          </div>
          <span className="mono stage-count" data-testid="revealed-count">
            {revealed} poles lit
          </span>
          <nav className="stage-nav" aria-label="Story beats">
            {WEB_BEATS.map((b, i) => (
              <button
                key={b.id}
                type="button"
                className={`dot ${i === active ? "is-on" : ""}`}
                aria-label={`Beat ${i + 1}: ${b.title}`}
                onClick={() => {
                  setActive(i);
                  rootRef.current?.querySelector(`[data-beat="${b.id}"]`)?.scrollIntoView?.({ behavior: scrollBehavior(), block: "center" });
                }}
              />
            ))}
          </nav>
        </div>
        <TulceaMap
          nodes={nodes}
          track={track}
          camera={beat.camera}
          activeLayers={beat.layers}
          highlightedIds={beat.dispatch ? anchors : []}
          variant="story"
          geoBundle={geoBundle}
          theme={theme}
          revealCount={revealed}
          showWeb={beat.reveal !== "none"}
          showDispatch={Boolean(beat.dispatch)}
        />
      </div>
    </div>
  );
}
