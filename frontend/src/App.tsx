import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { OsnmaDemoResult, SpectrumFrame, Track, WsEnvelope } from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import osnmaDemoFixture from "../../contracts/fixtures/osnma_demo.json";
import trackFixture from "../../contracts/fixtures/track.json";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { TulceaMap } from "./components/TulceaMap";
import { ReplayControls } from "./components/ReplayControls";
import { ClassificationCard } from "./components/ClassificationCard";
import { StatusHero } from "./components/StatusHero";
import { EnvCard } from "./components/EnvCard";
import { AlertFeed } from "./components/AlertFeed";
import { SecurityFeed } from "./components/SecurityFeed";
import { OsnmaCard } from "./components/OsnmaCard";
import { HeroCanvas } from "./components/HeroCanvas";
import { WebStory } from "./components/WebStory";
import { HardwareStrip } from "./components/HardwareStrip";
import { ThreatSimulation } from "./components/ThreatSimulation";
import { loadOfflineGeoBundle } from "./data/geoLoader";
import { isJsdom, scrollBehavior, useTheme } from "./hooks";
import { EN_LABELS, FOOTER_CAPTION } from "./labels";
import {
  applyWsEnvelope,
  buildMockSecurityEnvelope,
  computeReplayStateAtIndex,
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

const initialOsnmaResult = osnmaDemoFixture as OsnmaDemoResult;
const simTrack = trackFixture as Track;

export type SectionId = "web" | "hardware" | "flight" | "live";
const SECTIONS: Array<{ id: SectionId; label: string; key: string }> = [
  { id: "web", label: "The Web", key: "w" },
  { id: "hardware", label: "Hardware", key: "h" },
  { id: "flight", label: "Flight Demo", key: "f" },
  { id: "live", label: "Live Detection", key: "l" },
];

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

function jumpTo(id: string, instant: boolean) {
  const el = typeof document !== "undefined" ? document.getElementById(id) : null;
  el?.scrollIntoView?.({ behavior: instant ? "auto" : scrollBehavior(), block: "start" });
}

export function App() {
  const [theme, toggleTheme] = useTheme();
  const [isMockMode, setIsMockMode] = useState<boolean>(() => resolveInitialMockMode());
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    resolveInitialMockMode() ? "MOCK" : "CONNECTING",
  );
  // The console starts calm (frame 0, CLEAR, no alerts): the presenter performs the escalation live.
  const [consoleState, setConsoleState] = useState<ConsoleState>(() => computeReplayStateAtIndex(0));
  const [replayIndex, setReplayIndex] = useState<number>(0);
  const [localDecisionIds, setLocalDecisionIds] = useState<ReadonlySet<string>>(() => new Set());
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);
  const [osnmaResult, setOsnmaResult] = useState<OsnmaDemoResult>(initialOsnmaResult);
  const [osnmaVerifying, setOsnmaVerifying] = useState<boolean>(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<SectionId | null>(null);
  const [offlineK, setOfflineK] = useState<number | null>(null);
  const localSeqRef = useRef<number>(9500);
  const calibrateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sensitivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const apiBase = useMemo(() => resolveApiBase(), []);
  const geoBundle = useMemo(() => loadOfflineGeoBundle(), []);
  const isLiveBackend = !isMockMode && connectionState === "CONNECTED";

  useEffect(() => {
    if (isMockMode) {
      setConnectionState("MOCK");
      return;
    }
    let cancelled = false;
    setConnectionState("CONNECTING");
    fetchInitialBackendState(apiBase)
      .then(({ config, nodes, alerts }) => {
        if (!cancelled) setConsoleState((prev) => ({ ...prev, source: config.source, nodes, alerts }));
      })
      .catch(() => {
        if (!cancelled) setStatusNotice("Local backend unavailable — switch to OFFLINE in the header.");
      });
    const unsubscribe = subscribeLiveWebSocket(
      apiBase,
      (env: WsEnvelope) => {
        if (!cancelled) setConsoleState((prev) => applyWsEnvelope(prev, env));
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

  useEffect(() => {
    if (!isMockMode || !isPlaying) return;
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
    }, Math.round(900 / replaySpeed));
    return () => clearInterval(timer);
  }, [isMockMode, isPlaying, replaySpeed]);

  useEffect(
    () => () => {
      if (calibrateTimerRef.current) clearTimeout(calibrateTimerRef.current);
      if (sensitivityTimerRef.current) clearTimeout(sensitivityTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || isJsdom()) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActiveSection(e.target.id as SectionId);
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    for (const s of SECTIONS) {
      const el = document.getElementById(s.id);
      if (el) io.observe(el);
    }
    return () => io.disconnect();
  }, []);

  const goToSection = useCallback((id: SectionId) => {
    setActiveSection(id);
    jumpTo(id, id === "live");
  }, []);
  const openLive = useCallback(() => goToSection("live"), [goToSection]);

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
    async (alertId: string, decision: "CONFIRM" | "REJECT", operatorId: string, note: string) => {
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
          setStatusNotice("Backend unreachable: the decision was recorded in this browser only and NOT sent.");
        }
      }
      setLocalDecisionIds((prev) => new Set(prev).add(alertId));
      const ts = new Date().toISOString();
      setConsoleState((prev) => ({
        ...prev,
        alerts: prev.alerts.map((a) =>
          a.alert_id !== alertId
            ? a
            : {
                ...a,
                tier: decision === "CONFIRM" ? "T3" : a.tier,
                status: decision === "CONFIRM" ? "CONFIRMED" : "REJECTED",
                updated_ts: ts,
                operator_decision: {
                  decision,
                  operator_id: operatorId,
                  ts,
                  note: note || null,
                },
              },
        ),
      }));
    },
    [isLiveBackend, apiBase],
  );

  const handleCalibrate = useCallback(async () => {
    setConsoleState((prev) => ({ ...prev, calibrating: true }));
    if (isLiveBackend) {
      try {
        await postCalibrate(apiBase, 6);
        setStatusNotice("Noise-floor calibration started (6 s) — please keep quiet.");
      } catch {
        setStatusNotice("Could not start calibration on the backend.");
      }
    } else {
      setStatusNotice("Noise-floor calibration simulated (offline mode).");
    }
    if (calibrateTimerRef.current) clearTimeout(calibrateTimerRef.current);
    calibrateTimerRef.current = setTimeout(
      () => setConsoleState((prev) => ({ ...prev, calibrating: false })),
      1500,
    );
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
          setStatusNotice("The backend did not accept sensitivity k (POST /api/sensitivity)."),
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
          setStatusNotice("Backend injection failed; simulated locally.");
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
        setOsnmaResult(await fetchOsnmaDemo(apiBase));
        setStatusNotice("OSNMA vector verified on the local backend (anchor gateways).");
        return;
      }
      setOsnmaResult({ ...initialOsnmaResult, verified_ts: new Date().toISOString() });
      setStatusNotice("OSNMA test vector verified from the offline bundle (synthetic, ICD-structured).");
    } catch {
      setOsnmaResult({ ...initialOsnmaResult, verified_ts: new Date().toISOString() });
      setStatusNotice("OSNMA endpoint unavailable — showing the verified offline vector.");
    } finally {
      setOsnmaVerifying(false);
    }
  }, [isLiveBackend, apiBase]);

  const toggleMode = () => {
    setIsPlaying(false);
    setStatusNotice(null);
    setOfflineK(null);
    setReplayIndex(0);
    setConsoleState(computeReplayStateAtIndex(0));
    setLocalDecisionIds(new Set());
    setIsMockMode((m) => !m);
  };

  const spectrum = useMemo(
    () =>
      !isLiveBackend && offlineK !== null
        ? rescaleThreshold(consoleState.spectrum, offlineK)
        : consoleState.spectrum,
    [consoleState.spectrum, offlineK, isLiveBackend],
  );

  const sourceIsMock = isMockMode || consoleState.source === "MOCK";
  const live = !isMockMode && connectionState === "CONNECTED";
  /** Live mode without a connection: whatever is on screen is old — say so and block decisions. */
  const stale = !isMockMode && connectionState !== "CONNECTED";
  const liveTitle = sourceIsMock ? "Simulated replay." : stale ? "Waiting for the microphone." : "Live from the microphone.";

  return (
    <div className="page">
      <header className="nav">
        <div className="nav-inner">
          <a
            className="logo"
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              jumpTo("top", false);
            }}
          >
            <span className="logo-mark" aria-hidden="true" />
            OrbWeaver
          </a>
          <nav className="nav-links" aria-label="Page sections">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`nav-link ${activeSection === s.id ? "is-on" : ""}`}
                aria-current={activeSection === s.id ? "true" : undefined}
                title={`Key ${s.key.toUpperCase()}`}
                onClick={() => goToSection(s.id)}
              >
                {s.label}
              </button>
            ))}
          </nav>
          <div className="nav-actions">
            <button
              type="button"
              className={`mode-pill ${live ? "is-live" : isMockMode ? "is-offline" : "is-connecting"}`}
              onClick={toggleMode}
              aria-label={`Data source: ${isMockMode ? "OFFLINE replay" : `LIVE backend (${connectionState})`} — toggle`}
              data-testid="mode-indicator"
            >
              <i />
              {isMockMode ? "OFFLINE" : live ? "LIVE" : connectionState === "CONNECTING" ? "CONNECTING" : "DISCONNECTED"}
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
              title="Light / Dark"
            >
              <svg className="ico" viewBox="0 0 16 16" aria-hidden="true">
                {theme === "dark" ? (
                  <path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z" />
                ) : (
                  <>
                    <circle cx="8" cy="8" r="3" />
                    <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
                  </>
                )}
              </svg>
            </button>
            <button type="button" className="btn btn-primary btn-pill nav-cta" onClick={openLive}>
              Live Demo →
            </button>
          </div>
        </div>
      </header>

      {statusNotice ? (
        <div className="toast" role="status">
          <span>{statusNotice}</span>
          <button type="button" className="tool" onClick={() => setStatusNotice(null)}>
            Close
          </button>
        </div>
      ) : null}

      <main>
        <section id="top" className="hero" aria-labelledby="hero-title">
          <HeroCanvas theme={theme} />
          <div className="hero-copy">
            <h1 id="hero-title" className="hero-title">
              <span>OrbWeaver.</span>
              <span className="hero-title-soft">Hear what radar</span>
              <span className="hero-title-accent">misses.</span>
            </h1>
            <p className="hero-lead">
              Solar-powered acoustic poles woven into a passive listening web — detecting low-flying
              piston drones and streaming signed evidence to internal command.
            </p>
            <div className="hero-actions">
              <button type="button" className="btn btn-primary btn-pill btn-lg" onClick={openLive}>
                Launch Live Demo →
              </button>
              <button type="button" className="link-btn" onClick={() => goToSection("web")}>
                See how the web listens
              </button>
            </div>
          </div>
          <p className="hero-meta">
            <span className="hero-meta-brand">Acoustic border resilience · Passive sensor web</span>
            <span>No raw audio leaves the pole · Internal command only · Pilot sector: Danube Delta</span>
          </p>
        </section>

        <section id="web" className="section section-web" aria-labelledby="web-title">
          <h2 id="web-title" className="sr-only">
            The OrbWeaver web
          </h2>
          <WebStory nodes={consoleState.nodes} track={consoleState.track} geoBundle={geoBundle} theme={theme} />
        </section>

        <section id="hardware" className="section" aria-label="Hardware">
          <header className="section-intro section-intro-split">
            <h2 className="section-title">Three parts. Every pole.</h2>
            <p className="section-lead">
              The production pole, part by part — and what stands in for each part in the demo kit on
              stage.
            </p>
          </header>
          <HardwareStrip />
        </section>

        <section id="flight" className="section" aria-label="Flight demo">
          <header className="section-intro section-intro-split">
            <h2 className="section-title">Watch the web track a drone.</h2>
            <p className="section-lead">
              Press play: poles hear the pass one by one, the web triangulates, and internal command
              is alerted — a human confirms the last step.
            </p>
          </header>
          <ThreatSimulation nodes={consoleState.nodes} track={simTrack} geoBundle={geoBundle} theme={theme} />
        </section>

        <section id="live" className="section live" aria-label="Live detection">
          <header className="live-head">
            <h2 className="section-title section-title-console">{liveTitle}</h2>
            <p className="fine">
              {sourceIsMock
                ? EN_LABELS.mock_mode
                : consoleState.source === "GROVE"
                  ? EN_LABELS.grove_mic
                  : EN_LABELS.laptop_mic}{" "}
              · internal decision-support console · T3 only by a human operator
            </p>
          </header>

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

          <StatusHero
            classification={consoleState.classification}
            isMockMode={isMockMode}
            staleSince={stale ? consoleState.lastEventTs : null}
          />

          <div className="console-grid">
            <LiveSpectrum
              frame={spectrum}
              classification={consoleState.classification}
              calibrating={consoleState.calibrating}
              lastEventTs={consoleState.lastEventTs}
              onCalibrate={handleCalibrate}
              onChangeK={handleChangeK}
              theme={theme}
              sensitivityNote={
                isLiveBackend
                  ? "Sent to the backend; the Grove A0 pot takes over when turned."
                  : "Offline: the threshold is re-computed locally."
              }
            />
            <div className="console-map">
              <TulceaMap
                nodes={consoleState.nodes}
                track={consoleState.track}
                highlightedIds={consoleState.highlightedNodeIds}
                lastEventTs={consoleState.lastEventTs}
                geoBundle={geoBundle}
                variant="console"
                title="Where it is heard"
                theme={theme}
              />
              <SecurityFeed events={consoleState.securityEvents} onInject={handleInjectSecurity} variant="quick" />
            </div>
            <AlertFeed
              alerts={consoleState.alerts}
              track={consoleState.track}
              onDecision={handleOperatorDecision}
              localDecisionIds={localDecisionIds}
              decisionsBlockedReason={stale ? "No live data: decisions are disabled until the backend reconnects." : null}
              acoustic={{
                f0Hz: consoleState.classification.features.f0_hz ?? null,
                harmonics: consoleState.classification.features.harmonic_count,
                stabilityHz: consoleState.classification.features.f0_stability_hz,
              }}
            />
          </div>

          <details className="audit">
            <summary>Technical Audit, Security &amp; OSNMA</summary>
            <div className="audit-body">
              <OsnmaCard
                result={osnmaResult}
                verifying={osnmaVerifying}
                isLiveBackend={isLiveBackend}
                onVerify={handleVerifyOsnma}
              />
              <ClassificationCard
                classification={consoleState.classification}
                lastEventTs={consoleState.lastEventTs}
                labelHistory={consoleState.labelHistory}
              />
              <EnvCard reading={consoleState.envReading} />
              <SecurityFeed events={consoleState.securityEvents} variant="log" />
              <section className="audit-block" aria-label="Provenance and honesty labels">
                <h4>Provenance &amp; honesty labels (Annex B7, Romanian originals)</h4>
                <dl className="audit-grid">
                  <div>
                    <dt>Spectrum</dt>
                    <dd>{consoleState.spectrum.provenance}</dd>
                  </div>
                  <div>
                    <dt>Classification</dt>
                    <dd>
                      {consoleState.classification.provenance} · lab_only {String(consoleState.classification.lab_only)}
                    </dd>
                  </div>
                  <div>
                    <dt>Pole positions</dt>
                    <dd>{consoleState.nodes[0]?.position_provenance ?? "—"}</dd>
                  </div>
                  <div>
                    <dt>Flight demo</dt>
                    <dd>HYPOTHETICAL (simulation)</dd>
                  </div>
                </dl>
                <ul className="honesty-list">
                  {Object.entries(HONESTY_LABELS).map(([k, v]) => (
                    <li key={k}>
                      <span className="mono">{k}</span> — {v}
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </details>
        </section>

      </main>
      <footer className="footer">
          <span className="logo">
            <span className="logo-mark" aria-hidden="true" />
            OrbWeaver
          </span>
          <p className="fine" data-testid="footer-caption">
            {FOOTER_CAPTION}
          </p>
      </footer>
    </div>
  );
}
