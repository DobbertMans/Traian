import { useState } from "react";
import type {
  Alert,
  Classification,
  NodeStatus,
  SecurityContent,
  SecurityEvent,
  SpectrumFrame,
  StoryContent,
  Track,
} from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import nodesFixture from "../../contracts/fixtures/nodes.json";
import spectrumDroneFixture from "../../contracts/fixtures/spectrum_drone.json";
import classificationDroneFixture from "../../contracts/fixtures/classification_drone.json";
import alertsFixture from "../../contracts/fixtures/alerts.json";
import trackFixture from "../../contracts/fixtures/track.json";
import securityEventsFixture from "../../contracts/fixtures/security_events.json";
import storyContentJson from "../../content/story/story.json";
import securityContentJson from "../../content/security/security.json";
import { HonestyBadge } from "./components/HonestyBadge";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { TulceaMap } from "./components/TulceaMap";

const initialNodes = nodesFixture as NodeStatus[];
const initialSpectrum = spectrumDroneFixture as SpectrumFrame;
const initialClassification = classificationDroneFixture as Classification;
const initialAlerts = alertsFixture as Alert[];
const initialTrack = trackFixture as Track;
const initialSecurityEvents = securityEventsFixture as SecurityEvent[];
const storyContent = storyContentJson as StoryContent;
const securityContent = securityContentJson as SecurityContent;

export function App() {
  const [tab, setTab] = useState<"console" | "story" | "security">("console");
  const [alerts, setAlerts] = useState<Alert[]>(initialAlerts);
  const [securityEvents] = useState<SecurityEvent[]>(initialSecurityEvents);
  const isMockMode = import.meta.env.VITE_MOCK !== "0";

  const handleOperatorDecision = (alertId: string, decision: "CONFIRM" | "REJECT") => {
    setAlerts((prev) =>
      prev.map((a) => {
        if (a.alert_id !== alertId) return a;
        return {
          ...a,
          tier: decision === "CONFIRM" ? "T3" : a.tier,
          status: decision === "CONFIRM" ? "CONFIRMED" : "REJECTED",
          updated_ts: new Date().toISOString(),
          operator_decision: {
            decision,
            operator_id: "ISU-TL-OP-DEMO",
            ts: new Date().toISOString(),
            note: "Decizie operator uman în consola internă ISU/CJSU.",
          },
        };
      }),
    );
  };

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div>
          <h1 style={{ margin: 0, fontSize: "1.35rem" }}>
            OrbWeaver — Consolă Internă Suport Decizional ISU / CJSU
          </h1>
          <p className="honesty-note" style={{ margin: "0.2rem 0 0" }}>
            Flux semnat intern (ISU_DISPATCH · CJSU · MAPN_LIAISON). Nu declanșează alerte publice automate.
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
          {isMockMode ? (
            <HonestyBadge provenance="HYPOTHETICAL" label={HONESTY_LABELS.mock_mode} />
          ) : null}
          <nav className="tabs" aria-label="Secțiuni aplicație">
            <button type="button" className="btn" onClick={() => setTab("console")}>
              Consolă Live
            </button>
            <button type="button" className="btn" onClick={() => setTab("story")}>
              Poveste & EO
            </button>
            <button type="button" className="btn" onClick={() => setTab("security")}>
              Securitate & OSNMA
            </button>
          </nav>
        </div>
      </header>

      {tab === "console" ? (
        <main className="grid-2">
          <div>
            <TulceaMap nodes={initialNodes} track={initialTrack} highlightedIds={["N02", "N03", "N04", "N07"]} />
            <LiveSpectrum frame={initialSpectrum} />
          </div>

          <div>
            <section className="card" aria-label="Clasificare acustică de laborator">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 style={{ margin: 0 }}>Clasificator: {initialClassification.label}</h3>
                <HonestyBadge
                  provenance={initialClassification.provenance}
                  label={HONESTY_LABELS.classifier}
                />
              </div>
              <ul style={{ margin: "0.6rem 0 0", paddingLeft: "1.1rem", fontSize: "0.9rem" }}>
                <li>f0: {initialClassification.features.f0_hz ?? "—"} Hz</li>
                <li>Armonice detectate: {initialClassification.features.harmonic_count}</li>
                <li>Stabilitate f0: ±{initialClassification.features.f0_stability_hz} Hz</li>
                <li>Armonicitate: {initialClassification.features.harmonicity.toFixed(2)}</li>
                <li>Scor clasă (model {initialClassification.model_version}): {(initialClassification.score * 100).toFixed(0)}%</li>
              </ul>
            </section>

            <section className="card" aria-label="Flux alerte T0–T3">
              <h3 style={{ marginTop: 0 }}>Alerte suport decizional (T0 → T3)</h3>
              {alerts.map((alert) => (
                <div
                  key={alert.alert_id}
                  style={{
                    borderTop: "1px solid #1f2a3d",
                    paddingTop: "0.6rem",
                    marginTop: "0.6rem",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <strong>
                      {alert.tier} · {alert.alert_id} ({alert.status})
                    </strong>
                    <HonestyBadge provenance={alert.provenance} />
                  </div>
                  <p className="honesty-note">
                    Noduri ({alert.node_ids.length}): {alert.node_ids.join(", ")} · Destinatari:{" "}
                    {alert.recipients.join(", ")}
                  </p>
                  {alert.tier === "T2" && alert.status === "OPEN" ? (
                    <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.4rem" }}>
                      <button
                        type="button"
                        className="btn btn-confirm"
                        onClick={() => handleOperatorDecision(alert.alert_id, "CONFIRM")}
                      >
                        Confirmă T3 (Operator)
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={() => handleOperatorDecision(alert.alert_id, "REJECT")}
                      >
                        Respinge
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </section>
          </div>
        </main>
      ) : null}

      {tab === "story" ? (
        <main>
          <div style={{ marginBottom: "0.75rem" }}>
            <HonestyBadge provenance={storyContent.provenance} label={storyContent.ui_label} />
          </div>
          {storyContent.steps.map((step) => (
            <article key={step.id} className="card">
              <h2 style={{ marginTop: 0 }}>{step.title}</h2>
              <p>{step.body}</p>
            </article>
          ))}
        </main>
      ) : null}

      {tab === "security" ? (
        <main>
          <div style={{ marginBottom: "0.75rem" }}>
            <HonestyBadge provenance={securityContent.provenance} label={HONESTY_LABELS.osnma} />
          </div>
          {securityContent.steps.map((step) => (
            <article key={step.id} className="card">
              <h2 style={{ marginTop: 0 }}>{step.title}</h2>
              <p>{step.body}</p>
            </article>
          ))}
          <section className="card">
            <h3 style={{ marginTop: 0 }}>Evenimente recente de securitate ({securityEvents.length})</h3>
            <ul style={{ paddingLeft: "1.1rem" }}>
              {securityEvents.map((ev) => (
                <li key={ev.event_id} style={{ marginBottom: "0.35rem" }}>
                  <strong>{ev.kind}</strong> ({ev.node_id ?? "rețea"}) — {ev.detail}{" "}
                  <HonestyBadge provenance={ev.provenance} />
                </li>
              ))}
            </ul>
          </section>
        </main>
      ) : null}
    </div>
  );
}
