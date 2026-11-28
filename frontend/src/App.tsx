import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  SecurityContent,
  StoryContent,
  WsEnvelope,
} from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import storyContentJson from "../../content/story/story.json";
import securityContentJson from "../../content/security/security.json";
import { HonestyBadge } from "./components/HonestyBadge";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { TulceaMap } from "./components/TulceaMap";
import { ReplayControls } from "./components/ReplayControls";
import { ClassificationCard } from "./components/ClassificationCard";
import { EnvCard } from "./components/EnvCard";
import { AlertFeed } from "./components/AlertFeed";
import { SecurityFeed } from "./components/SecurityFeed";
import { loadOfflineGeoBundle } from "./data/geoLoader";
import {
  applyWsEnvelope,
  buildMockSecurityEnvelope,
  computeReplayStateAtIndex,
  createSnapshotState,
  REPLAY_ENVELOPES,
  type ConsoleState,
  type DemoInjectKind,
} from "./data/replayPlayer";
import {
  fetchInitialBackendState,
  postCalibrate,
  postDemoInject,
  postOperatorDecision,
  resolveApiBase,
  resolveInitialMockMode,
  subscribeLiveWebSocket,
  type ConnectionState,
} from "./data/liveClient";

const storyContent = storyContentJson as StoryContent;
const securityContent = securityContentJson as SecurityContent;

export function App() {
  const [tab, setTab] = useState<"console" | "story" | "security">("console");
  const [isMockMode, setIsMockMode] = useState<boolean>(() => resolveInitialMockMode());
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    resolveInitialMockMode() ? "MOCK" : "CONNECTING",
  );
  const [consoleState, setConsoleState] = useState<ConsoleState>(() => createSnapshotState());
  const [replayIndex, setReplayIndex] = useState<number>(REPLAY_ENVELOPES.length - 1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);
  const [activeStoryStepId, setActiveStoryStepId] = useState<string>(
    storyContent.steps[0]?.id ?? "",
  );
  const [activeSecStepId, setActiveSecStepId] = useState<string>(
    securityContent.steps[0]?.id ?? "",
  );
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const localSeqRef = useRef<number>(9500);
  const calibrateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const apiBase = useMemo(() => resolveApiBase(), []);
  const geoBundle = useMemo(() => loadOfflineGeoBundle(), []);

  // Live backend REST bootstrap + /ws/live subscription when not in pure mock mode
  useEffect(() => {
    if (isMockMode) {
      setConnectionState("MOCK");
      return;
    }

    let cancelled = false;
    setConnectionState("CONNECTING");

    fetchInitialBackendState(apiBase)
      .then(({ config, nodes, alerts }) => {
        if (cancelled) return;
        setConsoleState((prev) => ({
          ...prev,
          source: config.source,
          nodes,
          alerts,
        }));
      })
      .catch(() => {
        if (!cancelled) {
          setStatusNotice(
            "Backend local indisponibil — puteți comuta oricând pe Reluare Offline (VITE_MOCK=1).",
          );
        }
      });

    const unsubscribe = subscribeLiveWebSocket(
      apiBase,
      (env: WsEnvelope) => {
        if (cancelled) return;
        setConsoleState((prev) => applyWsEnvelope(prev, env));
      },
      (status) => {
        if (!cancelled) setConnectionState(status);
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [isMockMode, apiBase]);

  // Deterministic VITE_MOCK=1 replay player interval
  useEffect(() => {
    if (!isMockMode || !isPlaying) return;
    const intervalMs = Math.round(900 / replaySpeed);
    const timer = setInterval(() => {
      setReplayIndex((prev) => {
        const next = prev + 1;
        if (next >= REPLAY_ENVELOPES.length) {
          setIsPlaying(false);
          return prev;
        }
        setConsoleState(computeReplayStateAtIndex(next));
        return next;
      });
    }, intervalMs);

    return () => clearInterval(timer);
  }, [isMockMode, isPlaying, replaySpeed]);

  useEffect(() => {
    return () => {
      if (calibrateTimerRef.current) {
        clearTimeout(calibrateTimerRef.current);
      }
    };
  }, []);

  const handleSeekReplay = useCallback((index: number) => {
    const clamped = Math.max(0, Math.min(REPLAY_ENVELOPES.length - 1, index));
    setReplayIndex(clamped);
    setConsoleState(computeReplayStateAtIndex(clamped));
  }, []);

  const handleRestartReplay = useCallback(() => {
    setReplayIndex(0);
    setConsoleState(computeReplayStateAtIndex(0));
    setIsPlaying(true);
  }, []);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && replayIndex >= REPLAY_ENVELOPES.length - 1) {
        setReplayIndex(0);
        setConsoleState(computeReplayStateAtIndex(0));
      }
      return !prev;
    });
  }, [replayIndex]);

  const handleOperatorDecision = useCallback(
    async (
      alertId: string,
      decision: "CONFIRM" | "REJECT",
      operatorId: string,
      note: string,
    ) => {
      if (!isMockMode && connectionState === "CONNECTED") {
        try {
          const updated = await postOperatorDecision(apiBase, alertId, {
            decision,
            operator_id: operatorId,
            note: note || undefined,
          });
          setConsoleState((prev) => ({
            ...prev,
            alerts: prev.alerts.map((a) => (a.alert_id === alertId ? updated : a)),
          }));
          return;
        } catch {
          setStatusNotice("Eroare la trimiterea deciziei către backend; aplicat local.");
        }
      }

      const ts = new Date().toISOString();
      setConsoleState((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) => {
          if (a.alert_id !== alertId) return a;
          return {
            ...a,
            tier: decision === "CONFIRM" ? "T3" : a.tier,
            status: decision === "CONFIRM" ? "CONFIRMED" : "REJECTED",
            updated_ts: ts,
            operator_decision: {
              decision,
              operator_id: operatorId,
              ts,
              note: note || "Decizie operator uman în consola internă ISU/CJSU.",
            },
          };
        }),
      }));
    },
    [isMockMode, connectionState, apiBase],
  );

  const handleCalibrate = useCallback(async () => {
    setConsoleState((prev) => ({ ...prev, calibrating: true }));
    if (!isMockMode && connectionState === "CONNECTED") {
      try {
        await postCalibrate(apiBase, 6);
        setStatusNotice("Calibrare podea de zgomot pornită pe backend (6 s).");
      } catch {
        setStatusNotice("Nu s-a putut porni calibrarea pe backend.");
      }
    } else {
      setStatusNotice("Calibrare podea de zgomot simulată (6 s · mod offline).");
    }

    if (calibrateTimerRef.current) clearTimeout(calibrateTimerRef.current);
    calibrateTimerRef.current = setTimeout(() => {
      setConsoleState((prev) => ({ ...prev, calibrating: false }));
    }, 1500);
  }, [isMockMode, connectionState, apiBase]);

  const handleInjectSecurity = useCallback(
    async (kind: DemoInjectKind, nodeId: string) => {
      if (!isMockMode && connectionState === "CONNECTED") {
        try {
          await postDemoInject(apiBase, kind, nodeId);
          return;
        } catch {
          setStatusNotice("Injecție backend eșuată; simulat local.");
        }
      }
      localSeqRef.current += 1;
      const env = buildMockSecurityEnvelope(kind, nodeId, localSeqRef.current);
      setConsoleState((prev) => applyWsEnvelope(prev, env as unknown as WsEnvelope));
    },
    [isMockMode, connectionState, apiBase],
  );

  const activeStoryStep =
    storyContent.steps.find((s) => s.id === activeStoryStepId) ?? storyContent.steps[0];
  const activeSecStep =
    securityContent.steps.find((s) => s.id === activeSecStepId) ?? securityContent.steps[0];

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.35rem" }}>
            OrbWeaver — Consolă Internă Suport Decizional ISU / CJSU
          </h1>
          <p className="honesty-note" style={{ margin: "0.2rem 0 0" }}>
            Flux semnat intern (ISU_DISPATCH · CJSU · MAPN_LIAISON). Nu declanșează alerte publice
            automate.
          </p>
        </div>

        <div className="header-actions">
          {isMockMode ? (
            <HonestyBadge provenance="HYPOTHETICAL" label={HONESTY_LABELS.mock_mode} />
          ) : (
            <span className={`conn-pill conn-${connectionState.toLowerCase()}`}>
              WS: {connectionState} · Sursă: {consoleState.source}
            </span>
          )}

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setIsPlaying(false);
              setStatusNotice(null);
              setIsMockMode((prev) => !prev);
            }}
          >
            {isMockMode ? "Conectează Backend Live" : "Mod Reluare Offline"}
          </button>

          <nav className="tabs" aria-label="Secțiuni aplicație">
            <button
              type="button"
              className={`btn ${tab === "console" ? "btn-active" : ""}`}
              onClick={() => setTab("console")}
            >
              Consolă Live
            </button>
            <button
              type="button"
              className={`btn ${tab === "story" ? "btn-active" : ""}`}
              onClick={() => setTab("story")}
            >
              Poveste & EO
            </button>
            <button
              type="button"
              className={`btn ${tab === "security" ? "btn-active" : ""}`}
              onClick={() => setTab("security")}
            >
              Securitate & OSNMA
            </button>
          </nav>
        </div>
      </header>

      {statusNotice ? (
        <div className="notice-banner" role="status">
          <span>{statusNotice}</span>
          <button type="button" className="btn btn-sm" onClick={() => setStatusNotice(null)}>
            Închide
          </button>
        </div>
      ) : null}

      {tab === "console" ? (
        <main>
          {isMockMode ? (
            <ReplayControls
              envelopes={REPLAY_ENVELOPES}
              currentIndex={replayIndex}
              isPlaying={isPlaying}
              speed={replaySpeed}
              onTogglePlay={handleTogglePlay}
              onRestart={handleRestartReplay}
              onStepBack={() => handleSeekReplay(replayIndex - 1)}
              onStepForward={() => handleSeekReplay(replayIndex + 1)}
              onSeek={handleSeekReplay}
              onChangeSpeed={setReplaySpeed}
            />
          ) : null}

          <div className="grid-2">
            <div>
              <TulceaMap
                nodes={consoleState.nodes}
                track={consoleState.track}
                highlightedIds={consoleState.highlightedNodeIds}
                lastEventTs={consoleState.lastEventTs}
                geoBundle={geoBundle}
              />
              <LiveSpectrum
                frame={consoleState.spectrum}
                classification={consoleState.classification}
                calibrating={consoleState.calibrating}
                lastEventTs={consoleState.lastEventTs}
                onCalibrate={handleCalibrate}
              />
              <EnvCard reading={consoleState.envReading} />
            </div>

            <div>
              <ClassificationCard
                classification={consoleState.classification}
                isMockMode={isMockMode}
                lastEventTs={consoleState.lastEventTs}
              />
              <AlertFeed
                alerts={consoleState.alerts}
                track={consoleState.track}
                onDecision={handleOperatorDecision}
              />
              <SecurityFeed
                events={consoleState.securityEvents}
                onInject={handleInjectSecurity}
                compact
              />
            </div>
          </div>
        </main>
      ) : null}

      {tab === "story" ? (
        <main className="grid-2">
          <div>
            <div style={{ marginBottom: "0.75rem" }}>
              <HonestyBadge
                provenance={storyContent.provenance}
                label={storyContent.ui_label ?? HONESTY_LABELS.node_positions}
              />
            </div>
            {storyContent.steps.map((step, idx) => (
              <article
                key={step.id}
                className={`card story-step ${
                  activeStoryStep?.id === step.id ? "story-step-active" : ""
                }`}
                onClick={() => setActiveStoryStepId(step.id)}
              >
                <div className="card-header" style={{ marginBottom: "0.35rem" }}>
                  <h2 style={{ margin: 0, fontSize: "1.08rem" }}>
                    {idx + 1}. {step.title}
                  </h2>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setActiveStoryStepId(step.id)}
                  >
                    Focalizează hartă
                  </button>
                </div>
                <p style={{ margin: "0.35rem 0 0", lineHeight: 1.5 }}>{step.body}</p>
              </article>
            ))}
          </div>

          <div className="sticky-map-col">
            <TulceaMap
              nodes={consoleState.nodes}
              track={consoleState.track}
              highlightedIds={activeStoryStep?.map_state.highlight ?? []}
              camera={activeStoryStep?.map_state.camera ?? null}
              activeLayers={activeStoryStep?.map_state.layers}
              lastEventTs={consoleState.lastEventTs}
              geoBundle={geoBundle}
            />
          </div>
        </main>
      ) : null}

      {tab === "security" ? (
        <main className="grid-2">
          <div>
            <div style={{ marginBottom: "0.75rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <HonestyBadge provenance={securityContent.provenance} label={HONESTY_LABELS.osnma} />
              <HonestyBadge provenance="HYPOTHETICAL" label={HONESTY_LABELS.transport} />
            </div>

            {securityContent.steps.map((step) => (
              <article
                key={step.id}
                className={`card story-step ${
                  activeSecStep?.id === step.id ? "story-step-active" : ""
                }`}
                onClick={() => setActiveSecStepId(step.id)}
              >
                <h2 style={{ marginTop: 0, fontSize: "1.08rem" }}>{step.title}</h2>
                <p style={{ margin: 0, lineHeight: 1.5 }}>{step.body}</p>
              </article>
            ))}

            {securityContent.diagrams?.map((diag) => (
              <section key={diag.id} className="card">
                <h3 style={{ marginTop: 0 }}>{diag.title}</h3>
                <p className="honesty-note" style={{ fontSize: "0.86rem", color: "#cbd5e1" }}>
                  {diag.summary}
                </p>
                {diag.mitigations && diag.mitigations.length > 0 ? (
                  <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.1rem", fontSize: "0.85rem" }}>
                    {diag.mitigations.map((m) => (
                      <li key={m}>{m}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>

          <div>
            <TulceaMap
              nodes={consoleState.nodes}
              track={consoleState.track}
              highlightedIds={activeSecStep?.map_state.highlight ?? ["N07"]}
              camera={activeSecStep?.map_state.camera ?? null}
              activeLayers={activeSecStep?.map_state.layers}
              lastEventTs={consoleState.lastEventTs}
              geoBundle={geoBundle}
            />
            <SecurityFeed
              events={consoleState.securityEvents}
              onInject={handleInjectSecurity}
            />
          </div>
        </main>
      ) : null}
    </div>
  );
}
