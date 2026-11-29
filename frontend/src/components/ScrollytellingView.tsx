import { Fragment, useEffect, useRef, type ReactNode } from "react";
import scrollama from "scrollama";
import type { NarrativeStep, NodeStatus, Provenance, Track } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import type { OfflineGeoBundle } from "../data/geoLoader";
import { isJsdom } from "../hooks";
import { TulceaMap } from "./TulceaMap";

interface ScrollytellingViewProps {
  sectionId: string;
  kicker: string;
  heading: string;
  subtitle: string;
  provenance: Provenance;
  badgeLabel: string;
  steps: NarrativeStep[];
  activeStepId: string;
  onSelectStep: (stepId: string) => void;
  nodes: NodeStatus[];
  track: Track | null;
  geoBundle: OfflineGeoBundle;
  /** Editorial "big-number" blocks rendered after the step with that index (0-based). */
  interludes?: Record<number, ReactNode>;
  theme?: string;
}

const ANIMATION_LABELS: Record<string, string> = {
  pan_corridor: "Coridorul Dunării",
  fade_dem_los: "Relief Măcin–Babadag · 30 m",
  fade_landcover_masks: "Măști CORINE 2018",
  pulse_tdoa_geometry: "Geometrie TDoA",
  focus_live_kit_node: "Nodul live N07",
  highlight_anchor_gateways: "Gateway-uri ancoră OSNMA",
  replay_drone_pass: "Trecere simulată ~50 m/s",
  show_tulcea_objectives: "Obiective civile Tulcea",
};

export function ScrollytellingView({
  sectionId,
  kicker,
  heading,
  subtitle,
  provenance,
  badgeLabel,
  steps,
  activeStepId,
  onSelectStep,
  nodes,
  track,
  geoBundle,
  interludes = {},
  theme = "light",
}: ScrollytellingViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSelectStepRef = useRef(onSelectStep);
  onSelectStepRef.current = onSelectStep;

  const activeIndex = Math.max(0, steps.findIndex((s) => s.id === activeStepId));
  const activeStep = steps[activeIndex] ?? steps[0];

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || isJsdom()) return;
    const root = containerRef.current;
    if (!root) return;
    const selector = `[data-scrolly-group="${sectionId}"]`;
    if (root.querySelectorAll(selector).length === 0) return;
    const scroller = scrollama();
    try {
      scroller.setup({ step: selector, offset: 0.5 }).onStepEnter(({ element }) => {
        const id = element.getAttribute("data-step-id");
        if (id) onSelectStepRef.current(id);
      });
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
  }, [sectionId, steps.length]);

  const go = (idx: number) => {
    const target = steps[Math.max(0, Math.min(steps.length - 1, idx))];
    if (!target) return;
    onSelectStep(target.id);
    containerRef.current
      ?.querySelector(`[data-scrolly-group="${sectionId}"][data-step-id="${target.id}"]`)
      ?.scrollIntoView?.({ behavior: "smooth", block: "center" });
  };

  return (
    <div ref={containerRef} className="scrolly" aria-label={heading}>
      <header className="section-intro">
        <span className="kicker">{kicker}</span>
        <h2 className="section-title">{heading}</h2>
        <p className="section-lead">{subtitle}</p>
        <p className="fine">
          <span className={`prov prov-${provenance}`}>{provenance}</span> {badgeLabel}
        </p>
      </header>

      <div className="scrolly-grid">
        <div className="scrolly-narrative">
          {steps.map((step, idx) => (
            <Fragment key={step.id}>
              <article
                data-scrolly-group={sectionId}
                data-step-id={step.id}
                className={`chapter ${activeStep?.id === step.id ? "is-active" : ""}`}
                onClick={() => onSelectStep(step.id)}
              >
                <span className="chapter-index">
                  {String(idx + 1).padStart(2, "0")}
                  {step.animation ? ` — ${ANIMATION_LABELS[step.animation] ?? step.animation}` : ""}
                </span>
                <h3 className="chapter-title">{step.title}</h3>
                <p className="chapter-body">{step.body}</p>
              </article>
              {interludes[idx] ?? null}
            </Fragment>
          ))}
        </div>

        <div className="scrolly-stage">
          <div className="stage-hud">
            <span className="mono" data-testid={`scrolly-counter-${sectionId}`}>
              Capitol {activeIndex + 1} / {steps.length}
            </span>
            <div
              className="progress"
              role="progressbar"
              aria-label="Progres capitole"
              aria-valuemin={1}
              aria-valuemax={steps.length}
              aria-valuenow={activeIndex + 1}
            >
              <span style={{ width: `${((activeIndex + 1) / Math.max(1, steps.length)) * 100}%` }} />
            </div>
            <nav className="stage-nav" aria-label="Navigare capitole">
              <button type="button" className="tool" disabled={activeIndex <= 0} onClick={() => go(activeIndex - 1)}>
                ← Înapoi
              </button>
              {steps.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  className={`dot ${i === activeIndex ? "is-on" : ""}`}
                  aria-label={`Capitol ${i + 1}: ${s.title}`}
                  title={s.title}
                  onClick={() => go(i)}
                />
              ))}
              <button
                type="button"
                className="tool"
                disabled={activeIndex >= steps.length - 1}
                onClick={() => go(activeIndex + 1)}
              >
                Următorul →
              </button>
            </nav>
          </div>
          <TulceaMap
            nodes={nodes}
            track={track}
            highlightedIds={activeStep?.map_state.highlight ?? []}
            camera={activeStep?.map_state.camera ?? null}
            activeLayers={activeStep?.map_state.layers}
            animation={activeStep?.animation ?? null}
            variant="story"
            geoBundle={geoBundle}
            theme={theme}
          />
          <p className="fine stage-caption">
            {HONESTY_LABELS.node_positions} · Copernicus DEM GLO-30 (30 m nativ) · CORINE Land Cover
            2018 (100 m, MMU 25 ha) · proxy de linie de vedere
          </p>
        </div>
      </div>
    </div>
  );
}
