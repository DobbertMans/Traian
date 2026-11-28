import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  NodeStatus,
  OsnmaDemoResult,
  SecurityContent,
  SecurityEvent,
  SpectrumFrame,
  StoryContent,
  Track,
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
import { loadOfflineGeoBundle, type OfflineGeoBundle } from "./data/geoLoader";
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
  postSensitivity,
  resolveApiBase,
  resolveInitialMockMode,
  subscribeLiveWebSocket,
  type ConnectionState,
} from "./data/liveClient";

const storyContent = storyContentJson as StoryContent;
const securityContent = securityContentJson as SecurityContent;
const initialOsnmaResult = osnmaDemoFixture as OsnmaDemoResult;

export type SectionId = "poveste" | "securitate" | "consola";
const SECTIONS: Array<{ id: SectionId; label: string; key: string }> = [
  { id: "poveste", label: "Poveste & EO", key: "p" },
  { id: "securitate", label: "Securitate & OSNMA", key: "s" },
  { id: "consola", label: "Consolă Live", key: "c" },
];

const isJsdom = () => typeof navigator !== "undefined" && navigator.userAgent.includes("jsdom");

/** Offline preview of a sensitivity change: threshold = floor + k·MAD with MAD = (thr − floor)/k. */
export function rescaleThreshold(frame: SpectrumFrame, k: number): SpectrumFrame {
  if (!(frame.k > 0) || Math.abs(frame.k - k) < 1e-6) return frame;
  return {
    ...frame,
    k: Math.round(k * 100) / 100,
    threshold_db: frame.threshold_db.map(
      (thr, i) => frame.noise_floor_db[i] + ((thr - frame.noise_floor_db[i]) * k) / frame.k,
    ),
  };
}

function jumpTo(id: SectionId, instant: boolean) {
  const el = typeof document !== "undefined" ? document.getElementById(id) : null;
  if (el && typeof el.scrollIntoView === "function") {
    el.scrollIntoView({ behavior: instant ? "auto" : "smooth", block: "start" });
  }
}

interface StorySectionProps {
  nodes: NodeStatus[];
  track: Track | null;
  geoBundle: OfflineGeoBundle;
  activeStepId: string;
  onSelectStep: (id: string) => void;
  onJumpToConsole: () => void;
}

const StorySection = memo(function StorySection({
  nodes,
  track,
  geoBundle,
  activeStepId,
  onSelectStep,
  onJumpToConsole,
}: StorySectionProps) {
  return (
    <ScrollytellingView
      sectionId="story"
      heading="Povestea OrbWeaver — Coridorul Isaccea → Tulcea"
      subtitle="Derulați capitolele (Scrollama) sau folosiți Înapoi / Următorul: harta offline animează camera, straturile Copernicus DEM 30 m / CORINE 2018 și trecerea simulată a dronei (~50 m/s)."
      provenance={storyContent.provenance}
      badgeLabel={storyContent.ui_label ?? HONESTY_LABELS.node_positions}
      extraBadges={[
        {
          provenance: "OBSERVED",
          label: `DEM GLO-30 30 m · ${geoBundle.objectives.features.length} obiective OSM`,
        },
      ]}
      steps={storyContent.steps}
      activeStepId={activeStepId}
      onSelectStep={onSelectStep}
      nodes={nodes}
      track={track}
      geoBundle={geoBundle}
      onJumpToConsole={onJumpToConsole}
      mapTitle="Poveste & EO — hartă offline Delta Dunării"
    />
  );
});

interface SecuritySectionProps {
  nodes: NodeStatus[];
  track: Track | null;
  geoBundle: OfflineGeoBundle;
  activeStepId: string;
  onSelectStep: (id: string) => void;
  onJumpToConsole: () => void;
  osnmaResult: OsnmaDemoResult;
  osnmaVerifying: boolean;
  isLiveBackend: boolean;
  onVerifyOsnma: () => void;
  securityEvents: SecurityEvent[];
}

const SecuritySection = memo(function SecuritySection({
  nodes,
  track,
  geoBundle,
  activeStepId,
  onSelectStep,
  onJumpToConsole,
  osnmaResult,
  osnmaVerifying,
  isLiveBackend,
  onVerifyOsnma,
  securityEvents,
}: SecuritySectionProps) {
  return (
    <ScrollytellingView
      sectionId="security"
      heading="Securitate, Reziliență & Conformitate GDPR"
      subtitle="Protecție fizică, detecție «zonă mută», autentificare HMAC-SHA256 anti-reluare și rolul onest al Galileo OSNMA pe gateway-urile ancoră."
      provenance={securityContent.provenance}
      badgeLabel={HONESTY_LABELS.osnma}
      extraBadges={[{ provenance: "HYPOTHETICAL", label: HONESTY_LABELS.transport }]}
      steps={securityContent.steps}
      activeStepId={activeStepId}
      onSelectStep={onSelectStep}
      nodes={nodes}
      track={track}
      geoBundle={geoBundle}
      onJumpToConsole={onJumpToConsole}
      mapTitle="Securitate — gateway-uri ancoră & integritate rețea"
      belowSteps={
        <>
          <OsnmaCard
            result={osnmaResult}
            verifying={osnmaVerifying}
            isLiveBackend={isLiveBackend}
            onVerify={onVerifyOsnma}
          />
          {securityContent.diagrams?.map((diag) => (
            <section key={diag.id} className="card diagram-card">
              <h3 style={{ marginTop: 0 }}>{diag.title}</h3>
              <p className="honesty-note diagram-summary">{diag.summary}</p>
              {diag.mitigations && diag.mitigations.length > 0 ? (
                <ul className="diagram-list">
                  {diag.mitigations.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </>
      }
      belowMap={<SecurityFeed events={securityEvents} compact />}
    />
  );
});

export function App() {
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
  const [activeSection, setActiveSection] = useState<SectionId>("poveste");
  const [offlineK, setOfflineK] = useState<number | null>(null);
  const localSeqRef = useRef<number>(9500);
  const calibrateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sensitivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const apiBase = useMemo(() => resolveApiBase(), []);
  const geoBundle = useMemo(() => loadOfflineGeoBundle(), []);
  const isLiveBackend = !isMockMode && connectionState === "CONNECTED";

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
            "Backend local indisponibil — comutați oricând pe Offline (VITE_MOCK=1) din antet.",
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
      if (calibrateTimerRef.current) clearTimeout(calibrateTimerRef.current);
      if (sensitivityTimerRef.current) clearTimeout(sensitivityTimerRef.current);
    };
  }, []);

  // Header highlights the section in view (skipped in jsdom)
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || isJsdom()) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveSection(entry.target.id as SectionId);
        }
      },
      { rootMargin: "-40% 0px -55% 0px" },
    );
    for (const s of SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);

  const goToSection = useCallback((id: SectionId) => {
    setActiveSection(id);
    // The 60-s live demo needs the console instantly; the narrative sections glide.
    jumpTo(id, id === "consola");
  }, []);

  const jumpToConsole = useCallback(() => goToSection("consola"), [goToSection]);

  // Keyboard shortcuts for the pitch: P / S / C (ignored while typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const hit = SECTIONS.find((s) => s.key === e.key.toLowerCase());
      if (hit) goToSection(hit.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goToSection]);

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
      if (isLiveBackend) {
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
    [isLiveBackend, apiBase],
  );

  const handleCalibrate = useCallback(async () => {
    setConsoleState((prev) => ({ ...prev, calibrating: true }));
    if (isLiveBackend) {
      try {
        await postCalibrate(apiBase, 6);
        setStatusNotice("Calibrare podea de zgomot pornită pe backend (6 s) — păstrați liniște.");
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
  }, [isLiveBackend, apiBase]);

  const handleChangeK = useCallback(
    (k: number) => {
      if (!isLiveBackend) {
        setOfflineK(k);
        return;
      }
      if (sensitivityTimerRef.current) clearTimeout(sensitivityTimerRef.current);
      sensitivityTimerRef.current = setTimeout(() => {
        postSensitivity(apiBase, k).catch(() =>
          setStatusNotice("Backend-ul nu a acceptat sensibilitatea k (POST /api/sensitivity)."),
        );
      }, 120);
    },
    [isLiveBackend, apiBase],
  );

  const handleInjectSecurity = useCallback(
    async (kind: DemoInjectKind, nodeId: string) => {
      if (isLiveBackend) {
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
    [isLiveBackend, apiBase],
  );

  const handleVerifyOsnma = useCallback(async () => {
    setOsnmaVerifying(true);
    try {
      if (isLiveBackend) {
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
        "Vector de test OSNMA verificat din pachetul offline (sintetic, structurat după ICD).",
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
  }, [isLiveBackend, apiBase]);

  const setMode = (mock: boolean) => {
    if (mock === isMockMode) return;
    setIsPlaying(false);
    setStatusNotice(null);
    setOfflineK(null);
    setIsMockMode(mock);
  };

  const spectrum = useMemo(
    () =>
      !isLiveBackend && offlineK !== null
        ? rescaleThreshold(consoleState.spectrum, offlineK)
        : consoleState.spectrum,
    [consoleState.spectrum, offlineK, isLiveBackend],
  );

  const connLabel = isMockMode ? "OFFLINE" : connectionState;

  return (
    <div className="page">
      <header className="site-header">
        <div className="site-header-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              ◎
            </span>
            <div>
              <h1 className="brand-title">
                OrbWeaver — Consolă Internă Suport Decizional ISU / CJSU
              </h1>
              <p className="brand-sub">
                Flux semnat intern (ISU_DISPATCH · CJSU · MAPN_LIAISON) · nu declanșează alerte
                publice automate
              </p>
            </div>
          </div>

          <nav className="section-nav" aria-label="Secțiuni pagină">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`nav-link ${activeSection === s.id ? "nav-link-active" : ""} ${
                  s.id === "consola" ? "nav-link-live" : ""
                }`}
                aria-current={activeSection === s.id ? "true" : undefined}
                title={`Tasta ${s.key.toUpperCase()}`}
                onClick={() => goToSection(s.id)}
              >
                {s.label}
              </button>
            ))}
          </nav>

          <div className="header-actions">
            <div className="mode-switch" role="group" aria-label="Sursă date consolă">
              <button
                type="button"
                className={`mode-btn ${!isMockMode ? "mode-btn-active" : ""}`}
                aria-pressed={!isMockMode}
                onClick={() => setMode(false)}
              >
                Live
              </button>
              <button
                type="button"
                className={`mode-btn ${isMockMode ? "mode-btn-active" : ""}`}
                aria-pressed={isMockMode}
                onClick={() => setMode(true)}
              >
                Offline (VITE_MOCK)
              </button>
            </div>
            {isMockMode ? (
              <HonestyBadge provenance="HYPOTHETICAL" label={HONESTY_LABELS.mock_mode} />
            ) : (
              <span
                className={`conn-pill conn-${connectionState.toLowerCase()}`}
                data-testid="ws-indicator"
              >
                <i className="conn-dot" /> WS: {connLabel} · {consoleState.source}
              </span>
            )}
          </div>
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

      <main className="app-shell">
        <section id="poveste" className="page-section" aria-label="Poveste și date EO">
          <div className="hero">
            <div className="hero-copy">
              <span className="hero-kicker">
                CASSINI · Challenge #2 · Tulcea – Delta Dunării – Galați
              </span>
              <h2 className="hero-title">
                Ascultăm cerul de joasă altitudine al Dunării, nod cu nod.
              </h2>
              <p className="hero-lead">
                Rețea acustică solară, sincronizată prin Galileo, care semnalează intern ISU / CJSU
                trecerea dronelor cu motor cu piston, cu dovezi fizice transparente: f0, armonice,
                stabilitate, noduri, marcaje de timp. Clasificarea este o separare de laborator pe
                clipuri proprii, nevalidată pe teren.
              </p>
              <div className="hero-actions">
                <button
                  type="button"
                  className="btn btn-hero"
                  onClick={() => {
                    const el = document.querySelector('[data-scrolly-group="story"]');
                    el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
                  }}
                >
                  Începe povestea ↓
                </button>
                <button type="button" className="btn btn-hero btn-hero-live" onClick={jumpToConsole}>
                  Sari la demo-ul live →
                </button>
              </div>
            </div>
            <ul className="hero-facts" aria-label="Fapte cheie">
              <li>
                <strong>{consoleState.nodes.length}</strong> noduri ilustrative
                <small>poziții HYPOTHETICAL (OPSEC)</small>
              </li>
              <li>
                <strong>30 m</strong> Copernicus DEM GLO-30
                <small>CORINE 2018: 100 m, MMU 25 ha</small>
              </li>
              <li>
                <strong>{geoBundle.objectives.features.length}</strong> obiective civile OSM
                <small>școli, spitale, primării, porturi</small>
              </li>
              <li>
                <strong>T3</strong> doar cu decizie umană
                <small>ISU_DISPATCH · CJSU · MAPN_LIAISON</small>
              </li>
            </ul>
          </div>

          <StorySection
            nodes={consoleState.nodes}
            track={consoleState.track}
            geoBundle={geoBundle}
            activeStepId={activeStoryStepId}
            onSelectStep={setActiveStoryStepId}
            onJumpToConsole={jumpToConsole}
          />
        </section>

        <section id="securitate" className="page-section" aria-label="Securitate și OSNMA">
          <SecuritySection
            nodes={consoleState.nodes}
            track={consoleState.track}
            geoBundle={geoBundle}
            activeStepId={activeSecStepId}
            onSelectStep={setActiveSecStepId}
            onJumpToConsole={jumpToConsole}
            osnmaResult={osnmaResult}
            osnmaVerifying={osnmaVerifying}
            isLiveBackend={isLiveBackend}
            onVerifyOsnma={handleVerifyOsnma}
            securityEvents={consoleState.securityEvents}
          />
        </section>

        <section id="consola" className="page-section console-section" aria-label="Consolă live">
          <div className="section-heading">
            <div>
              <span className="hero-kicker">Punct culminant · demo live 60 s</span>
              <h2 style={{ margin: "0.15rem 0 0" }}>Consola Live ISU / CJSU</h2>
              <p className="honesty-note" style={{ margin: "0.25rem 0 0" }}>
                Microfon → FFT Rust → /ws/live → clasificare de laborator → noduri pe hartă → T0 / T1 /
                T2; T3 numai prin confirmarea operatorului uman.
              </p>
            </div>
            <div className="section-heading-badges">
              <HonestyBadge
                provenance={isMockMode || consoleState.source === "MOCK" ? "HYPOTHETICAL" : "OBSERVED"}
                label={
                  isMockMode || consoleState.source === "MOCK"
                    ? HONESTY_LABELS.mock_mode
                    : consoleState.source === "GROVE"
                      ? HONESTY_LABELS.grove_mic
                      : HONESTY_LABELS.laptop_mic
                }
              />
            </div>
          </div>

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

          <div className="grid-2 console-grid">
            <div>
              <LiveSpectrum
                frame={spectrum}
                classification={consoleState.classification}
                calibrating={consoleState.calibrating}
                lastEventTs={consoleState.lastEventTs}
                onCalibrate={handleCalibrate}
                onChangeK={handleChangeK}
                sensitivityNote={
                  isLiveBackend
                    ? "Trimis la backend (POST /api/sensitivity); potențiometrul A0 preia controlul când este rotit."
                    : "Mod offline: pragul afișat este recalculat local (fără backend)."
                }
              />
              <TulceaMap
                nodes={consoleState.nodes}
                track={consoleState.track}
                highlightedIds={consoleState.highlightedNodeIds}
                lastEventTs={consoleState.lastEventTs}
                geoBundle={geoBundle}
                title="Consolă — rețea ilustrativă & obiective expuse"
              />
              <EnvCard reading={consoleState.envReading} />
            </div>

            <div>
              <ClassificationCard
                classification={consoleState.classification}
                isMockMode={isMockMode}
                lastEventTs={consoleState.lastEventTs}
                labelHistory={consoleState.labelHistory}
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
        </section>

        <footer className="site-footer">
          <span>
            OrbWeaver · consolă internă de suport decizional (nu tracker public) · toate pozițiile
            nodurilor sunt ilustrative
          </span>
          <span>
            Date: Copernicus DEM GLO-30 © ESA/UE · CORINE Land Cover 2018 © EEA · OSM ©
            contributors (ODbL) · Natural Earth (domeniu public) · 100% offline
          </span>
        </footer>
      </main>
    </div>
  );
}
