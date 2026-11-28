import { useEffect, useRef, type ReactNode } from "react";
import scrollama from "scrollama";
import type { NarrativeStep, NodeStatus, Provenance, Track } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import type { OfflineGeoBundle } from "../data/geoLoader";
import { HonestyBadge } from "./HonestyBadge";
import { TulceaMap } from "./TulceaMap";

interface ScrollytellingViewProps {
  sectionId: string;
  heading: string;
  subtitle: string;
  provenance: Provenance;
  badgeLabel: string;
  extraBadges?: Array<{ provenance: Provenance; label: string }>;
  steps: NarrativeStep[];
  activeStepId: string;
  onSelectStep: (stepId: string) => void;
  nodes: NodeStatus[];
  track: Track | null;
  lastEventTs?: string;
  geoBundle: OfflineGeoBundle;
  belowSteps?: ReactNode;
  belowMap?: ReactNode;
  onJumpToConsole?: () => void;
  mapTitle?: string;
}

const LAYER_LABELS: Record<string, string> = {
  hillshade: "DEM 30 m",
  landcover: "CLC 2018",
  los_screen: "Proxy LOS",
  corridor: "Coridor",
  objectives: "Obiective OSM",
  nodes: "Noduri",
  track: "Traiectorie 50 m/s",
  security_events: "Evenimente securitate",
};

const ANIMATION_LABELS: Record<string, string> = {
  pan_corridor: "Panoramare coridor Dunăre",
  fade_dem_los: "Relief Măcin–Babadag (30 m)",
  fade_landcover_masks: "Măști CORINE apă / stuf / drumuri",
  pulse_tdoa_geometry: "Geometrie TDoA (~2 km)",
  focus_live_kit_node: "Focus nod live N07",
  highlight_anchor_gateways: "Gateway-uri ancoră OSNMA",
  replay_drone_pass: "Simulare trecere dronă ~50 m/s",
  show_tulcea_objectives: "Obiective civile Tulcea (OSM)",
  pulse_tamper: "Puls alarmă sabotaj / zonă mută",
  highlight_gateways: "Gateway-uri ancoră OSNMA (rețea extinsă)",
};

export function ScrollytellingView({
  sectionId,
  heading,
  subtitle,
  provenance,
  badgeLabel,
  extraBadges = [],
  steps,
  activeStepId,
  onSelectStep,
  nodes,
  track,
  lastEventTs,
  geoBundle,
  belowSteps,
  belowMap,
  onJumpToConsole,
  mapTitle,
}: ScrollytellingViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSelectStepRef = useRef(onSelectStep);
  onSelectStepRef.current = onSelectStep;

  const activeIndex = Math.max(
    0,
    steps.findIndex((s) => s.id === activeStepId),
  );
  const activeStep = steps[activeIndex] ?? steps[0];

  // Attach Scrollama observer in real browsers (safely bypassed in jsdom)
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined" ||
      (typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom"))
    ) {
      return;
    }
    const root = containerRef.current;
    if (!root) return;

    const stepSelector = `[data-scrolly-group="${sectionId}"]`;
    const stepNodes = root.querySelectorAll(stepSelector);
    if (stepNodes.length === 0) return;

    const scroller = scrollama();
    try {
      scroller
        .setup({
          step: stepSelector,
          offset: 0.5,
          debug: false,
        })
        .onStepEnter(({ element }) => {
          const stepId = element.getAttribute("data-step-id");
          if (stepId) {
            onSelectStepRef.current(stepId);
          }
        });
    } catch {
      return;
    }

    const handleResize = () => {
      try {
        scroller.resize();
      } catch {
        // Ignore resize race during unmount
      }
    };
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      try {
        scroller.destroy();
      } catch {
        // Ignore Scrollama cleanup race
      }
    };
  }, [sectionId, steps.length]);

  const goRelative = (delta: number) => {
    const nextIdx = Math.max(0, Math.min(steps.length - 1, activeIndex + delta));
    const target = steps[nextIdx];
    if (!target) return;
    onSelectStep(target.id);
    const el = containerRef.current?.querySelector(
      `[data-scrolly-group="${sectionId}"][data-step-id="${target.id}"]`,
    );
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  return (
    <main ref={containerRef} className="scrolly-root" aria-label={heading}>
      <div className="scrolly-hero card">
        <div className="card-header">
          <div>
            <h2 style={{ margin: 0, fontSize: "1.2rem" }}>{heading}</h2>
            <p className="honesty-note" style={{ margin: "0.25rem 0 0", fontSize: "0.84rem" }}>
              {subtitle}
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}>
            <HonestyBadge provenance={provenance} label={badgeLabel} />
            {extraBadges.map((b) => (
              <HonestyBadge key={b.label} provenance={b.provenance} label={b.label} />
            ))}
          </div>
        </div>

        <div
          className="scrolly-progress-track"
          role="progressbar"
          aria-label="Progres capitole"
          aria-valuemin={1}
          aria-valuemax={steps.length}
          aria-valuenow={activeIndex + 1}
        >
          <div
            className="scrolly-progress-fill"
            style={{ width: `${((activeIndex + 1) / Math.max(1, steps.length)) * 100}%` }}
          />
        </div>
        <div className="scrolly-progress-bar" role="navigation" aria-label="Navigare capitole">
          <span className="meta-pill" data-testid={`scrolly-counter-${sectionId}`}>
            Capitol {activeIndex + 1} / {steps.length}
          </span>
          <div className="scrolly-dots">
            {steps.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                className={`scrolly-dot ${idx === activeIndex ? "scrolly-dot-active" : ""}`}
                title={`${idx + 1}. ${s.title}`}
                aria-label={`Capitol ${idx + 1}: ${s.title}`}
                onClick={() => onSelectStep(s.id)}
              >
                {idx + 1}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: "0.35rem", marginLeft: "auto" }}>
            <button
              type="button"
              className="btn btn-sm"
              disabled={activeIndex <= 0}
              onClick={() => goRelative(-1)}
            >
              ← Înapoi
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={activeIndex >= steps.length - 1}
              onClick={() => goRelative(1)}
            >
              Următorul →
            </button>
            {onJumpToConsole ? (
              <button type="button" className="btn btn-sm btn-confirm" onClick={onJumpToConsole}>
                Sari la Consola Live →
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="scrolly-grid">
        <div className="scrolly-narrative">
          {steps.map((step, idx) => {
            const isActive = activeStep?.id === step.id;
            return (
              <article
                key={step.id}
                data-scrolly-group={sectionId}
                data-step-id={step.id}
                className={`card scrolly-step-card ${isActive ? "scrolly-step-card-active" : ""}`}
                onClick={() => onSelectStep(step.id)}
              >
                <div className="scrolly-step-kicker">
                  <span className="step-index-badge">
                    {String(idx + 1).padStart(2, "0")} / {String(steps.length).padStart(2, "0")}
                  </span>
                  {step.animation ? (
                    <span className="step-anim-tag">
                      {ANIMATION_LABELS[step.animation] ?? step.animation}
                    </span>
                  ) : null}
                </div>

                <h3 className="scrolly-step-title">{step.title}</h3>
                <p className="scrolly-step-body">{step.body}</p>

                <div className="scrolly-step-meta">
                  {step.map_state.layers.map((layer) => (
                    <span key={layer} className="layer-tag-pill">
                      {LAYER_LABELS[layer] ?? layer}
                    </span>
                  ))}
                  {step.map_state.highlight.length > 0 ? (
                    <span className="layer-tag-pill layer-tag-highlight">
                      Focus: {step.map_state.highlight.join(", ")}
                    </span>
                  ) : null}
                </div>
              </article>
            );
          })}

          {belowSteps}
        </div>

        <div className="scrolly-stage">
          <div className="scrolly-stage-hud">
            <span className="hud-step-label">
              Pas activ ({activeIndex + 1}/{steps.length}):{" "}
              <strong>{activeStep?.title ?? "—"}</strong>
            </span>
            <span className="honesty-note" style={{ margin: 0 }}>
              {HONESTY_LABELS.node_positions}
            </span>
          </div>

          <TulceaMap
            nodes={nodes}
            track={track}
            highlightedIds={activeStep?.map_state.highlight ?? []}
            camera={activeStep?.map_state.camera ?? null}
            activeLayers={activeStep?.map_state.layers}
            animation={activeStep?.animation ?? null}
            tall
            lastEventTs={lastEventTs}
            geoBundle={geoBundle}
            title={mapTitle}
          />

          {belowMap}
        </div>
      </div>
    </main>
  );
}
