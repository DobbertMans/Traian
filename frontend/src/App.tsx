import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  OsnmaDemoResult,
  SecurityContent,
  StoryContent,
  WsEnvelope,
} from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import storyContentJson from "../../content/story/story.json";
import securityContentJson from "../../content/security/security.json";
import osnmaDemoFixture from "../../contracts/fixtures/osnma_demo.json";
import { HonestyBadge } from "./components/HonestyBadge";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { TulceaMap } from "./components/TulceaMap";
import { ReplayControls } from "./components/ReplayControls";
import { ClassificationCard } from "./components/ClassificationCard";
import { EnvCard } from "./components/EnvCard";
import { AlertFeed } from "./components/AlertFeed";
import { SecurityFeed } from "./components/SecurityFeed";
import { OsnmaCard } from "./components/OsnmaCard";
import { ScrollytellingView } from "./components/ScrollytellingView";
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
  fetchOsnmaDemo,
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
const initialOsnmaResult = osnmaDemoFixture as OsnmaDemoResult;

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
  const [osnmaResult, setOsnmaResult] = useState<OsnmaDemoResult>(initialOsnmaResult);
  const [osnmaVerifying, setOsnmaVerifying] = useState<boolean>(false);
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

  const handleVerifyOsnma = useCallback(async () => {
    setOsnmaVerifying(true);
    try {
      if (!isMockMode && connectionState === "CONNECTED") {
        const res = await fetchOsnmaDemo(apiBase);
        setOsnmaResult(res);
        setStatusNotice("Vector Galileo OSNMA verificat pe backend-ul local (gateway-uri ancoră).");
        return;
      }
      setOsnmaResult({
        ...initialOsnmaResult,
        verified_ts: new Date().toISOString(),
      });
      setStatusNotice(
        "Vector Galileo OSNMA verificat din pachetul offline (date publice Galmon / ICD).",
      );
    } catch {
      setOsnmaResult({
        ...initialOsnmaResult,
        verified_ts: new Date().toISOString(),
      });
      setStatusNotice("Endpoint OSNMA indisponibil pe backend — afișat vectorul offline verificat.");
    } finally {
      setOsnmaVerifying(false);
    }
  }, [isMockMode, connectionState, apiBase]);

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
        <ScrollytellingView
          sectionId="story"
          heading="Povestea OrbWeaver — Coridorul Isaccea → Tulcea"
          subtitle="Derulați capitolele (Scrollama) sau folosiți butoanele de navigare pentru a anima harta offline Copernicus DEM 30 m & obiectivele OSM."
          provenance={storyContent.provenance}
          badgeLabel={storyContent.ui_label ?? HONESTY_LABELS.node_positions}
          extraBadges={[
            {
              provenance: "OBSERVED",
              label: `DEM GLO-30 30 m · ${geoBundle.objectives.features.length} obiective OSM`,
            },
          ]}
          steps={storyContent.steps}
          activeStepId={activeStoryStepId}
          onSelectStep={setActiveStoryStepId}
          nodes={consoleState.nodes}
          track={consoleState.track}
          lastEventTs={consoleState.lastEventTs}
          geoBundle={geoBundle}
          onJumpToConsole={() => setTab("console")}
        />
      ) : null}

      {tab === "security" ? (
        <ScrollytellingView
          sectionId="security"
          heading="Securitate, Reziliență & Conformitate GDPR"
          subtitle="Protecție fizică, detecție «zonă mută», autentificare HMAC-SHA256 anti-reluare și rolul onest al Galileo OSNMA pe gateway-urile ancoră."
          provenance={securityContent.provenance}
          badgeLabel={HONESTY_LABELS.osnma}
          extraBadges={[{ provenance: "HYPOTHETICAL", label: HONESTY_LABELS.transport }]}
          steps={securityContent.steps}
          activeStepId={activeSecStepId}
          onSelectStep={setActiveSecStepId}
          nodes={consoleState.nodes}
          track={consoleState.track}
          lastEventTs={consoleState.lastEventTs}
          geoBundle={geoBundle}
          onJumpToConsole={() => setTab("console")}
          belowSteps={
            <>
              <OsnmaCard
                result={osnmaResult}
                verifying={osnmaVerifying}
                isLiveBackend={!isMockMode && connectionState === "CONNECTED"}
                onVerify={handleVerifyOsnma}
              />
              {securityContent.diagrams?.map((diag) => (
                <section key={diag.id} className="card diagram-card">
                  <h3 style={{ marginTop: 0 }}>{diag.title}</h3>
                  <p className="honesty-note" style={{ fontSize: "0.86rem", color: "#cbd5e1" }}>
                    {diag.summary}
                  </p>
                  {diag.mitigations && diag.mitigations.length > 0 ? (
                    <ul style={{ margin: "0.45rem 0 0", paddingLeft: "1.15rem", fontSize: "0.84rem" }}>
                      {diag.mitigations.map((m) => (
                        <li key={m} style={{ marginBottom: "0.2rem" }}>
                          {m}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              ))}
            </>
          }
          belowMap={
            <SecurityFeed
              events={consoleState.securityEvents}
              onInject={handleInjectSecurity}
            />
          }
        />
      ) : null}
    </div>
  );
}
