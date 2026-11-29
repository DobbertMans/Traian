import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  NodeStatus,
  OsnmaDemoResult,
  SecurityContent,
  SpectrumFrame,
  StoryContent,
  Track,
  WsEnvelope,
} from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import storyContentJson from "../../content/story/story.json";
import securityContentJson from "../../content/security/security.json";
import osnmaDemoFixture from "../../contracts/fixtures/osnma_demo.json";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { TulceaMap } from "./components/TulceaMap";
import { ReplayControls } from "./components/ReplayControls";
import { ClassificationCard } from "./components/ClassificationCard";
import { StatusHero } from "./components/StatusHero";
import { EnvCard } from "./components/EnvCard";
import { AlertFeed } from "./components/AlertFeed";
import { SecurityFeed } from "./components/SecurityFeed";
import { OsnmaCard } from "./components/OsnmaCard";
import { ScrollytellingView } from "./components/ScrollytellingView";
import { HeroCanvas } from "./components/HeroCanvas";
import { BigNumber, type BigNumberBar } from "./components/BigNumber";
import { loadOfflineGeoBundle, type OfflineGeoBundle } from "./data/geoLoader";
import { isJsdom, useInView, useTheme, type Theme } from "./hooks";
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

export type SectionId = "poveste" | "harta" | "securitate" | "demo";
const SECTIONS: Array<{ id: SectionId; label: string; key: string }> = [
  { id: "poveste", label: "Poveste", key: "p" },
  { id: "harta", label: "Hartă", key: "h" },
  { id: "securitate", label: "Securitate", key: "s" },
  { id: "demo", label: "Demo Live", key: "d" },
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

/** Pole counts per corridor zone (for the "200" big-number bars). */
export function nodesByZone(nodes: NodeStatus[]): BigNumberBar[] {
  const zones: Array<[string, (n: NodeStatus) => boolean]> = [
    ["Galați – Brăila – Măcin", (n) => n.lon < 28.3],
    ["Isaccea – Tulcea – podiș", (n) => n.lon < 28.86 && n.lat >= 44.98],
    ["Babadag – Jurilovca", (n) => n.lat < 44.98 && n.lon < 29.0],
    ["Delta: Chilia · Sulina · Sf. Gheorghe", () => true],
  ];
  const counts = zones.map(() => 0);
  for (const n of nodes) counts[zones.findIndex(([, test]) => test(n))] += 1;
  return zones.map(([label], i) => ({ label, value: counts[i], display: String(counts[i]) }));
}

function jumpTo(id: string, instant: boolean) {
  const el = typeof document !== "undefined" ? document.getElementById(id) : null;
  el?.scrollIntoView?.({ behavior: instant ? "auto" : "smooth", block: "start" });
}

function Reveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [ref, inView] = useInView<HTMLDivElement>(0.15);
  return (
    <div ref={ref} className={`reveal ${inView ? "is-in" : ""} ${className}`}>
      {children}
    </div>
  );
}

const StorySection = memo(function StorySection({
  nodes,
  track,
  geoBundle,
  activeStepId,
  onSelectStep,
  theme,
}: {
  nodes: NodeStatus[];
  track: Track | null;
  geoBundle: OfflineGeoBundle;
  activeStepId: string;
  onSelectStep: (id: string) => void;
  theme: Theme;
}) {
  const interludes = useMemo(
    () => ({
      3: (
        <BigNumber
          kicker="Rețeaua"
          value={nodes.length}
          headline="stâlpi acustici ilustrativi, de la Galați la Sulina"
          body="Fiecare stâlp ascultă local și trimite doar un mesaj semnat de câțiva octeți. Pozițiile sunt ilustrative — nu publicăm amplasamente reale."
          bars={nodesByZone(nodes)}
          note={`${HONESTY_LABELS.node_positions} · HYPOTHETICAL`}
        />
      ),
      7: (
        <BigNumber
          kicker="Costul unui nod"
          value={215}
          prefix="~€"
          headline="estimat per nod solar instalat"
          body="Electronica singură costă puțin la volum; instalarea, panoul, bateria LiFePO4 și mentenanța fac diferența. Pe 3 ani, costul total ajunge la ~€493 per nod."
          bars={[
            { label: "Electronică nod (la volum)", value: 30, display: "~$27–30" },
            { label: "Nod solar instalat", value: 215, display: "~€215" },
            { label: "Cost total 3 ani (TCO)", value: 493, display: "~€493", tone: "alert" },
          ]}
          note="Estimări din cercetarea proiectului (docs/research), nu ofertă comercială."
        />
      ),
    }),
    [nodes],
  );
  return (
    <ScrollytellingView
      sectionId="story"
      kicker="01 · Povestea"
      heading="Un coridor pe care radarele nu îl aud."
      subtitle="Opt capitole despre Dunărea de jos: relief, apă, stuf, sate — și cum o rețea de urechi ieftine, sincronizate prin Galileo, completează supravegherea de joasă altitudine."
      provenance={storyContent.provenance}
      badgeLabel={storyContent.ui_label ?? HONESTY_LABELS.node_positions}
      steps={storyContent.steps}
      activeStepId={activeStepId}
      onSelectStep={onSelectStep}
      nodes={nodes}
      track={track}
      geoBundle={geoBundle}
      interludes={interludes}
      theme={theme}
    />
  );
});

const SecuritySection = memo(function SecuritySection({
  osnmaResult,
  osnmaVerifying,
  isLiveBackend,
  onVerifyOsnma,
  securityEvents,
}: {
  osnmaResult: OsnmaDemoResult;
  osnmaVerifying: boolean;
  isLiveBackend: boolean;
  onVerifyOsnma: () => void;
  securityEvents: ConsoleState["securityEvents"];
}) {
  const gnssIdx = securityContent.steps.findIndex((s) => s.id.includes("gnss"));
  return (
    <div className="security">
      <header className="section-intro">
        <span className="kicker">03 · Securitate & GDPR</span>
        <h2 className="section-title">Nimic nu pleacă din nod decât semnat.</h2>
        <p className="section-lead">
          Protecție fizică, «zonă mută», mesaje HMAC-SHA256 cu contor anti-reluare și un rol onest
          pentru Galileo OSNMA — doar pe gateway-urile ancoră.
        </p>
        <p className="fine">
          <span className={`prov prov-${securityContent.provenance}`}>{securityContent.provenance}</span>{" "}
          {HONESTY_LABELS.osnma} · {HONESTY_LABELS.transport}
        </p>
      </header>
      <ol className="security-steps">
        {securityContent.steps.map((step, i) => (
          <li key={step.id}>
            <Reveal className="security-step">
              <span className="chapter-index">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="chapter-title">{step.title}</h3>
              <p className="chapter-body">{step.body}</p>
            </Reveal>
            {i === gnssIdx ? (
              <BigNumber
                kicker="Sincronizare"
                value={1}
                prefix="≤ "
                suffix=" ms"
                headline="ajunge pentru localizare acustică — nu nanosecunde"
                body="Sunetul parcurge ~34 cm într-o milisecundă. Ținta este 100 µs; erorile dominante vin din viteza sunetului și din vânt, nu din ceas."
                bars={[
                  { label: "Eroare de sincron 1 ms", value: 34, display: "≈ 34 cm" },
                  { label: "Țintă 100 µs", value: 3.4, display: "≈ 3,4 cm" },
                  { label: "Nanosecunde (inutil aici)", value: 0.03, display: "≈ 0,3 mm", tone: "muted" },
                ]}
                note="c ≈ 343 m/s la 20 °C · TDoA acustic"
              />
            ) : null}
          </li>
        ))}
      </ol>
      <div className="security-cards">
        <OsnmaCard
          result={osnmaResult}
          verifying={osnmaVerifying}
          isLiveBackend={isLiveBackend}
          onVerify={onVerifyOsnma}
        />
        {securityContent.diagrams?.map((diag) => (
          <Reveal key={diag.id} className="panel diagram">
            <h3 className="panel-title">{diag.title}</h3>
            <p className="fine">{diag.summary}</p>
            {diag.mitigations?.length ? (
              <ul className="diagram-list">
                {diag.mitigations.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            ) : null}
          </Reveal>
        ))}
      </div>
      <SecurityFeed events={securityEvents} variant="log" compact />
    </div>
  );
});

export function App() {
  const [theme, toggleTheme] = useTheme();
  const [isMockMode, setIsMockMode] = useState<boolean>(() => resolveInitialMockMode());
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    resolveInitialMockMode() ? "MOCK" : "CONNECTING",
  );
  const [consoleState, setConsoleState] = useState<ConsoleState>(() => createSnapshotState());
  const [replayIndex, setReplayIndex] = useState<number>(REPLAY_ENVELOPES.length - 1);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [replaySpeed, setReplaySpeed] = useState<1 | 2 | 4>(1);
  const [activeStoryStepId, setActiveStoryStepId] = useState<string>(storyContent.steps[0]?.id ?? "");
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
        if (!cancelled) setStatusNotice("Backend local indisponibil — comutați pe OFFLINE din bara de sus.");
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

  // Nav highlight follows the section in view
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
    jumpTo(id, id === "demo");
  }, []);
  const openDemo = useCallback(() => goToSection("demo"), [goToSection]);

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
          setStatusNotice("Eroare la trimiterea deciziei către backend; aplicat local.");
        }
      }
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
                  note: note || "Decizie operator uman în consola internă ISU/CJSU.",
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
        setStatusNotice("Calibrare podea de zgomot pornită (6 s) — păstrați liniște.");
      } catch {
        setStatusNotice("Nu s-a putut porni calibrarea pe backend.");
      }
    } else {
      setStatusNotice("Calibrare podea de zgomot simulată (mod offline).");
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
        setOsnmaResult(await fetchOsnmaDemo(apiBase));
        setStatusNotice("Vector OSNMA verificat pe backend-ul local (gateway-uri ancoră).");
        return;
      }
      setOsnmaResult({ ...initialOsnmaResult, verified_ts: new Date().toISOString() });
      setStatusNotice("Vector de test OSNMA verificat din pachetul offline (sintetic, structurat după ICD).");
    } catch {
      setOsnmaResult({ ...initialOsnmaResult, verified_ts: new Date().toISOString() });
      setStatusNotice("Endpoint OSNMA indisponibil pe backend — afișat vectorul offline verificat.");
    } finally {
      setOsnmaVerifying(false);
    }
  }, [isLiveBackend, apiBase]);

  const toggleMode = () => {
    setIsPlaying(false);
    setStatusNotice(null);
    setOfflineK(null);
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
  const sourceLabel = sourceIsMock
    ? HONESTY_LABELS.mock_mode
    : consoleState.source === "GROVE"
      ? HONESTY_LABELS.grove_mic
      : HONESTY_LABELS.laptop_mic;
  const live = !isMockMode && connectionState === "CONNECTED";

  return (
    <div className="page">
      <header className="nav">
        <div className="nav-inner">
          <a className="logo" href="#top" onClick={(e) => { e.preventDefault(); jumpTo("top", false); }}>
            <span className="logo-mark" aria-hidden="true" />
            OrbWeaver
          </a>
          <nav className="nav-links" aria-label="Secțiuni pagină">
            {SECTIONS.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`nav-link ${activeSection === s.id ? "is-on" : ""}`}
                aria-current={activeSection === s.id ? "true" : undefined}
                title={`Tasta ${s.key.toUpperCase()}`}
                onClick={() => goToSection(s.id)}
              >
                {s.label}
              </button>
            ))}
          </nav>
          <div className="nav-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              aria-label={theme === "light" ? "Temă întunecată" : "Temă luminoasă"}
              title="Light / Dark"
            >
              {theme === "light" ? "◐" : "◑"}
            </button>
            <button
              type="button"
              className={`mode-pill ${live ? "is-live" : isMockMode ? "is-offline" : "is-connecting"}`}
              onClick={toggleMode}
              aria-label={`Sursă date: ${isMockMode ? "OFFLINE (VITE_MOCK)" : `LIVE (${connectionState})`} — comută`}
              data-testid="mode-indicator"
            >
              <i />
              {isMockMode ? "OFFLINE" : live ? "LIVE" : connectionState === "CONNECTING" ? "CONECTARE" : "DECONECTAT"}
            </button>
            <button type="button" className="btn btn-primary btn-pill" onClick={openDemo}>
              Deschide Demo Live →
            </button>
          </div>
        </div>
      </header>

      {statusNotice ? (
        <div className="toast" role="status">
          <span>{statusNotice}</span>
          <button type="button" className="tool" onClick={() => setStatusNotice(null)}>
            Închide
          </button>
        </div>
      ) : null}

      <main>
        <section id="top" className="hero" aria-label="OrbWeaver">
          <HeroCanvas theme={theme} />
          <div className="hero-copy">
            <span className="kicker">Detecție acustică · Coridorul Dunării</span>
            <h1 className="hero-title">
              <span>Cerul Tulcei.</span>
              <span className="hero-title-soft">Ascultat în</span>
              <span className="hero-title-accent">timp real.</span>
            </h1>
            <p className="hero-lead">
              Stâlpi solari care ascultă dronele cu motor cu piston, sincronizați prin Galileo, care
              trimit doar dovezi fizice semnate către dispeceratul intern ISU / CJSU.
            </p>
            <div className="hero-actions">
              <button type="button" className="btn btn-primary btn-pill btn-lg" onClick={openDemo}>
                Deschide Consola Live →
              </button>
              <button type="button" className="link-btn" onClick={() => goToSection("poveste")}>
                Vezi cum funcționează
              </button>
            </div>
          </div>
          <p className="hero-meta mono">
            Fără audio brut · Copernicus DEM 30 m · Doar suport ISU/CJSU · 0 alerte publice
          </p>
        </section>

        <section id="poveste" className="section" aria-label="Poveste și date EO">
          <StorySection
            nodes={consoleState.nodes}
            track={consoleState.track}
            geoBundle={geoBundle}
            activeStepId={activeStoryStepId}
            onSelectStep={setActiveStoryStepId}
            theme={theme}
          />
        </section>

        <section id="harta" className="section section-map" aria-label="Harta rețelei">
          <header className="section-intro">
            <span className="kicker">02 · Harta</span>
            <h2 className="section-title">{consoleState.nodes.length} de stâlpi, de la Galați la Sulina.</h2>
            <p className="section-lead">
              Faceți zoom out până la Marea Neagră sau intrați pe un dig din Deltă. Treceți cu mouse-ul
              peste un stâlp sau un obiectiv civil; porniți razele acustice estimate din „Straturi”.
            </p>
          </header>
          <TulceaMap
            nodes={consoleState.nodes}
            track={consoleState.track}
            highlightedIds={consoleState.highlightedNodeIds}
            geoBundle={geoBundle}
            variant="full"
            title="Rețeaua ilustrativă · Delta Dunării"
            theme={theme}
          />
        </section>

        <section id="securitate" className="section" aria-label="Securitate și OSNMA">
          <SecuritySection
            osnmaResult={osnmaResult}
            osnmaVerifying={osnmaVerifying}
            isLiveBackend={isLiveBackend}
            onVerifyOsnma={handleVerifyOsnma}
            securityEvents={consoleState.securityEvents}
          />
        </section>

        <BigNumber
          variant="band"
          kicker="Alerte publice"
          value={0}
          headline="declanșări automate RO-ALERT sau sirene"
          body="OrbWeaver informează doar dispeceratul intern. Alerta publică rămâne decizia DSU/IGSU, pe baza informării MApN — iar nivelul T3 cere întotdeauna un operator uman."
          bars={[
            { label: "ISU_DISPATCH (intern)", value: 1, display: "da" },
            { label: "CJSU (intern)", value: 1, display: "da" },
            { label: "MAPN_LIAISON (intern)", value: 1, display: "da" },
            { label: "Alertă publică automată", value: 0, display: "0", tone: "alert" },
          ]}
        />

        <section id="demo" className="section demo" aria-label="Consolă live">
          <header className="section-intro demo-intro">
            <span className="kicker">04 · Consolă internă suport decizional ISU / CJSU</span>
            <h2 className="section-title">Demo live.</h2>
            <p className="fine">
              <span className={`prov prov-${sourceIsMock ? "HYPOTHETICAL" : "OBSERVED"}`}>
                {sourceIsMock ? "HYPOTHETICAL" : "OBSERVED"}
              </span>{" "}
              {sourceLabel} · microfon → FFT Rust → /ws/live → clasificare de laborator → hartă → T0 / T1 /
              T2; T3 numai prin confirmarea operatorului uman.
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

          <StatusHero classification={consoleState.classification} isMockMode={isMockMode} />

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
                ? "Trimis la backend; potențiometrul A0 preia controlul când este rotit."
                : "Mod offline: pragul afișat este recalculat local."
            }
          />

          <div className="demo-grid">
            <TulceaMap
              nodes={consoleState.nodes}
              track={consoleState.track}
              highlightedIds={consoleState.highlightedNodeIds}
              lastEventTs={consoleState.lastEventTs}
              geoBundle={geoBundle}
              variant="console"
              title="Unde se aude"
              theme={theme}
            />
            <div className="demo-side">
              <AlertFeed
                alerts={consoleState.alerts}
                track={consoleState.track}
                onDecision={handleOperatorDecision}
              />
              <SecurityFeed
                events={consoleState.securityEvents}
                onInject={handleInjectSecurity}
                variant="quick"
              />
            </div>
          </div>

          <details className="audit">
            <summary>Detalii tehnice & Audit</summary>
            <div className="audit-body">
              <ClassificationCard
                classification={consoleState.classification}
                lastEventTs={consoleState.lastEventTs}
                labelHistory={consoleState.labelHistory}
              />
              <EnvCard reading={consoleState.envReading} />
              <SecurityFeed events={consoleState.securityEvents} variant="log" />
            </div>
          </details>
        </section>

        <footer className="footer">
          <span className="logo">
            <span className="logo-mark" aria-hidden="true" />
            OrbWeaver
          </span>
          <p className="fine">
            Consolă internă de suport decizional — nu tracker public. Toate pozițiile nodurilor sunt
            ilustrative. Copernicus DEM GLO-30 © ESA/UE · CORINE Land Cover 2018 © EEA · OSM ©
            contributors (ODbL) · Natural Earth (domeniu public) · 100% offline.
          </p>
        </footer>
      </main>
    </div>
  );
}
