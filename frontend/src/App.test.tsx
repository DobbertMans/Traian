import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Classification, NodeStatus, SpectrumFrame, Track } from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import spectrumDroneFixture from "../../contracts/fixtures/spectrum_drone.json";
import classificationDroneFixture from "../../contracts/fixtures/classification_drone.json";
import nodesFixture from "../../contracts/fixtures/nodes.json";
import trackFixture from "../../contracts/fixtures/track.json";
import { App, rescaleThreshold } from "./App";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { StatusHero, STATUS_REFRESH_MS } from "./components/StatusHero";
import { TulceaMap } from "./components/TulceaMap";
import { computeReplayStateAtIndex, REPLAY_ENVELOPES } from "./data/replayPlayer";
import { loadOfflineGeoBundle } from "./data/geoLoader";
import { buildSimPath, planSimulation, simStateAt, SIM_DURATION_S } from "./data/threatSim";
import { buildWebEdges, haversineKm, revealOrder } from "./data/web";
import { FOOTER_CAPTION } from "./labels";

const nodes = nodesFixture as NodeStatus[];
const region = (name: RegExp) => within(screen.getByRole("region", { name }));

/** Visible stage text: everything except the collapsed Technical Audit drawer. */
function stageText(): string {
  const clone = document.body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll("details").forEach((d) => d.remove());
  return clone.textContent ?? "";
}

const FORBIDDEN = [
  /nanosecond\s+sync\s+is\s+required/i,
  /osnma\s+(protects|stops|prevents)\s+(against\s+)?(jamming|spoofing)/i,
  /cars\s+have\s+no\s+harmonics/i,
  /kin[eé]is\s+carries\s+alerts/i,
  /sky\s+fortress\s+uses\s+phones/i,
  /recogni[sz](es|ing)\s+shahed\s+drones/i,
  /integrates\s+ro-?alert/i,
];

afterEach(() => {
  vi.useRealTimers();
});

describe("OrbWeaver English stage site", () => {
  it("is dark-first, English, honest and free of forbidden claims or RO-ALERT triggers", () => {
    document.documentElement.dataset.theme = "";
    window.localStorage?.removeItem?.("orbweaver-theme");
    render(<App />);
    expect(document.documentElement.dataset.theme).toBe("dark");
    const hero = within(screen.getByRole("heading", { level: 1 }));
    expect(hero.getByText("OrbWeaver.")).toBeInTheDocument();
    expect(hero.getByText("Hear what radar")).toBeInTheDocument();
    expect(hero.getByText("misses.")).toBeInTheDocument();
    expect(screen.getByText(/Acoustic border resilience · Passive sensor web/)).toBeInTheDocument();
    // Brand-first opening: the pilot sector appears below, not in the headline.
    expect(screen.getByRole("heading", { level: 1 }).textContent).not.toMatch(/Tulcea/i);
    expect(screen.getByTestId("footer-caption")).toHaveTextContent(FOOTER_CAPTION);
    expect(screen.queryByRole("button", { name: /RO-ALERT/i })).not.toBeInTheDocument();
    const text = stageText();
    expect(text).not.toMatch(/HYPOTHETICAL/);
    for (const pattern of FORBIDDEN) expect(text).not.toMatch(pattern);
    expect(text).not.toMatch(/€|TCO/);
    expect(text).toMatch(/no raw audio/i);
  });

  it("has a single-row header with four links, LIVE/OFFLINE pill, theme toggle and CTA", () => {
    render(<App />);
    const nav = screen.getByRole("navigation", { name: /Page sections/i });
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "The Web",
      "Hardware",
      "Flight Demo",
      "Live Detection",
    ]);
    expect(screen.getByTestId("mode-indicator")).toHaveTextContent("OFFLINE");
    expect(screen.getByRole("button", { name: "Live Demo →" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Launch Live Demo →" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "See how the web listens" })).toBeInTheDocument();
    fireEvent.click(within(nav).getByRole("button", { name: "Live Detection" }));
    expect(within(nav).getByRole("button", { name: "Live Detection" })).toHaveAttribute("aria-current", "true");
    const before = document.documentElement.dataset.theme;
    fireEvent.click(screen.getByRole("button", { name: /Switch to (light|dark) theme/ }));
    expect(document.documentElement.dataset.theme).not.toBe(before);
  });

  it("reveals the spider-web progressively: dark border first, then 200 poles and mesh", () => {
    render(<App />);
    const web = region(/The OrbWeaver web/i);
    expect(web.getAllByRole("article")).toHaveLength(4);
    expect(screen.getByTestId("revealed-count")).toHaveTextContent("0 poles lit");
    expect(screen.getByTestId("story-illustrative")).toHaveTextContent(/Illustrative layout · not real sensor sites/);
    expect(web.queryByTestId("svg-web")).not.toBeInTheDocument();
    fireEvent.click(web.getByRole("button", { name: /Beat 2:/ }));
    expect(screen.getByTestId("revealed-count")).toHaveTextContent("200 poles lit");
    expect(web.getByTestId("svg-web").querySelectorAll("line").length).toBeGreaterThan(150);
    fireEvent.click(web.getByRole("button", { name: /Beat 4:/ }));
    expect(screen.getByTestId("web-beat-counter")).toHaveTextContent("4 / 4");
  });

  it("builds the OrbWeaver mesh in memory and lights poles outward from the live kit", () => {
    const edges = buildWebEdges(nodes);
    expect(edges.length).toBeGreaterThan(200);
    for (const [i, j] of edges) {
      expect(haversineKm(nodes[i].lat, nodes[i].lon, nodes[j].lat, nodes[j].lon)).toBeLessThanOrEqual(8);
    }
    expect(revealOrder(nodes)[0]).toBe("N07");
  });

  it("shows a three-card hardware strip with no pricing", () => {
    render(<App />);
    const hw = region(/^Hardware$/);
    for (const title of ["Acoustic MEMS Microphone", "Solar Panel & Autonomous Power", "Galileo GNSS & Edge Compute"]) {
      expect(hw.getByText(title)).toBeInTheDocument();
    }
    expect(hw.getAllByText(/≤ 1 ms/).length).toBeGreaterThan(0);
    // Production design vs. the kit on stage, stated on every card.
    expect(hw.getAllByText("Production design")).toHaveLength(3);
    expect(hw.getByText(/Grove analog mic \(LM358\)/)).toBeInTheDocument();
    expect(hw.queryByText(/€|\$|price|budget/i)).not.toBeInTheDocument();
  });

  it("threat simulation escalates T0 → T1 → T2 deterministically", () => {
    const plan = planSimulation(trackFixture as Track, nodes);
    expect(plan.order.length).toBeGreaterThanOrEqual(3);
    const rank = { NONE: 0, T0: 1, T1: 2, T2: 3 } as const;
    const tiers = [0, 0.25, 0.5, 0.75, 1].map((f) => simStateAt(plan, f * SIM_DURATION_S).tier);
    for (let i = 1; i < tiers.length; i += 1) expect(rank[tiers[i]]).toBeGreaterThanOrEqual(rank[tiers[i - 1]]);
    expect(simStateAt(plan, SIM_DURATION_S).tier).toBe("T2");
    expect(simStateAt(plan, 0).heard).toHaveLength(0);
  });

  it("flies a curved, organic path that weaves around the poles (never dead-centre)", () => {
    const track = trackFixture as Track;
    const path = buildSimPath(track);
    // Pinned to the fixture's entry point; passes near the fixture's end at Tulcea.
    const entry = track.points[0];
    const exit = track.points[track.points.length - 1];
    const distTo = (p: { lat: number; lon: number }) =>
      Math.min(...path.points.map((q) => haversineKm(q.lat, q.lon, p.lat, p.lon)));
    expect(distTo(entry)).toBeLessThan(0.05);
    expect(distTo(exit)).toBeLessThan(1.2);
    // Heading really changes along the curve (banks), unlike a straight segment.
    const plan = planSimulation(track, nodes);
    const headings = Array.from({ length: 25 }, (_, i) => simStateAt(plan, (i / 24) * SIM_DURATION_S).headingDeg);
    expect(Math.max(...headings) - Math.min(...headings)).toBeGreaterThan(60);
    const steps = headings.slice(1).map((h, i) => Math.abs(((h - headings[i] + 540) % 360) - 180));
    expect(Math.max(...steps)).toBeLessThan(60); // smooth: no hard corners between samples
    // Lateral offsets: every heard pole stays ≥ 0.5 km from the path, several sit 1.8–2.8 km away.
    const heard = nodes.filter((n) => plan.windows.has(n.node_id));
    const offsets = heard.map((n) => distTo(n));
    expect(Math.min(...offsets)).toBeGreaterThanOrEqual(0.5);
    expect(offsets.some((d) => d >= 1.8 && d <= 2.8)).toBe(true);
    expect(heard.length).toBeGreaterThanOrEqual(6);
  });

  it("flight demo: play controls, alert card and an interactive Confirm T3", () => {
    render(<App />);
    const flight = region(/Flight demo/i);
    expect(flight.getByRole("button", { name: /Play Threat Simulation/ })).toBeInTheDocument();
    expect(flight.getByRole("button", { name: /Replay/ })).toBeInTheDocument();
    expect(flight.getByRole("button", { name: "2×" })).toBeInTheDocument();
    expect(flight.queryByText("MApN Liaison & ISU Dispatch Alerted")).not.toBeInTheDocument();
    fireEvent.change(flight.getByRole("slider", { name: /Simulation timeline/ }), {
      target: { value: String(SIM_DURATION_S) },
    });
    const hud = within(screen.getByTestId("sim-hud"));
    expect(hud.getByText("Acoustic Signature Detected")).toBeInTheDocument();
    expect(hud.getByText("Multi-Node TDoA Correlated")).toBeInTheDocument();
    expect(hud.getByText("Trajectory Locked")).toBeInTheDocument();
    const toast = within(screen.getByTestId("sim-toast"));
    expect(toast.getByText("MApN Liaison & ISU Dispatch Alerted")).toBeInTheDocument();
    expect(toast.getByText(/Awaiting human confirmation \(T3\)/)).toBeInTheDocument();
    fireEvent.click(toast.getByRole("button", { name: "Escalate to T3…" }));
    // Nothing is pre-written: the confirm stays disabled until the operator gives a reason.
    expect(toast.getByRole("textbox", { name: "Escalation reason" })).toHaveValue("");
    expect(toast.getByRole("button", { name: "I confirm T3" })).toBeDisabled();
    expect(toast.getByText(/no public alert, no sirens/)).toBeInTheDocument();
    fireEvent.click(toast.getByRole("button", { name: "Second sensor corroborates" }));
    fireEvent.click(toast.getByRole("button", { name: "I confirm T3" }));
    expect(screen.getByText("Escalated to T3 by the operator")).toBeInTheDocument();
  });

  it("live detection: calm English status driven by the offline replay, operator-only T3", () => {
    expect(REPLAY_ENVELOPES.length).toBeGreaterThanOrEqual(15);
    expect(computeReplayStateAtIndex(9).classification.features.f0_hz).toBe(124);
    render(<App />);
    const status = () => within(screen.getByTestId("status-hero"));
    // The console starts calm: frame 0, clear sky, no alerts — the escalation is performed live.
    expect(status().getByText("Clear sky")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: /T0–T3 alert feed/ })).getByText(/No alerts/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Simulated replay." })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Clear \(t=2s\)/ }));
    expect(status().getByText("Clear sky")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ground traffic" }));
    expect(status().getByText("GROUND_TRAFFIC")).toBeInTheDocument();
    expect(status().getByText("124 Hz")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "T2 alert" }));
    expect(status().getByText("Drone detected")).toBeInTheDocument();
    const feed = within(screen.getByRole("region", { name: /T0–T3 alert feed/ }));
    expect(feed.getAllByText(/superseded by T2/)).toHaveLength(2);
    fireEvent.click(feed.getByRole("button", { name: "Escalate to T3…" }));
    expect(feed.getByRole("button", { name: "I confirm T3" })).toBeDisabled();
    fireEvent.change(feed.getByRole("textbox", { name: "Escalation reason" }), { target: { value: "Visual sighting from the dyke" } });
    fireEvent.click(feed.getByRole("button", { name: "I confirm T3" }));
    expect(feed.getByText("Escalated to T3")).toBeInTheDocument();
    expect(feed.getByText(/simulated locally, not sent to a backend/)).toBeInTheDocument();
  });

  it("throttles the physical readout to ~1 Hz but shows a new label immediately", () => {
    vi.useFakeTimers();
    const base = classificationDroneFixture as Classification;
    const withF0 = (f0: number, label = base.label): Classification => ({
      ...base,
      label,
      features: { ...base.features, f0_hz: f0 },
    });
    const { rerender } = render(<StatusHero classification={withF0(110)} isMockMode={false} />);
    const readout = () => screen.getByTestId("status-readout");
    expect(readout()).toHaveTextContent("110 Hz");
    rerender(<StatusHero classification={withF0(117)} isMockMode={false} />);
    expect(readout()).toHaveTextContent("110 Hz");
    act(() => {
      vi.advanceTimersByTime(STATUS_REFRESH_MS + 10);
    });
    expect(readout()).toHaveTextContent("117 Hz");
    rerender(<StatusHero classification={withF0(140, "GROUND_TRAFFIC")} isMockMode={false} />);
    expect(readout()).toHaveTextContent("140 Hz");
    expect(screen.getByText("Ground traffic")).toBeInTheDocument();
  });

  it("LiveSpectrum is English with clip badge, 0–4,000 Hz, k slider, calibrate and waterfall", () => {
    const base = spectrumDroneFixture as SpectrumFrame;
    const seen: number[] = [];
    const { rerender } = render(
      <LiveSpectrum frame={{ ...base, source: "GROVE", clipped: true }} onCalibrate={() => {}} onChangeK={(k) => seen.push(k)} />,
    );
    expect(screen.getByTestId("adc-clip-badge")).toHaveTextContent("WARNING: ADC clipping");
    expect(screen.getByText(/Low-cost analog mic \(LM358\)/)).toBeInTheDocument();
    rerender(
      <LiveSpectrum frame={{ ...base, source: "MIC", clipped: false }} onCalibrate={() => {}} onChangeK={(k) => seen.push(k)} />,
    );
    expect(screen.getByTestId("adc-clip-badge")).toHaveTextContent("Signal not clipped");
    expect(screen.getByText(/laptop microphone \(prototype\)/)).toBeInTheDocument();
    expect(screen.getByText(/0–4,000 Hz/)).toBeInTheDocument();
    expect(screen.getByText(/analysis band 80–3500 Hz/)).toBeInTheDocument();
    const slider = screen.getByRole("slider", { name: /Detection sensitivity k/ });
    expect(slider).toHaveAttribute("min", "1.5");
    expect(slider).toHaveAttribute("max", "8");
    fireEvent.change(slider, { target: { value: "5.5" } });
    expect(seen).toEqual([5.5]);
    expect(screen.getByRole("button", { name: "Calibrate Floor" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Waterfall ON" }));
    expect(screen.getByRole("button", { name: "Waterfall OFF" })).toHaveAttribute("aria-pressed", "false");
    const scaled = rescaleThreshold(base, 6);
    const mad = (base.threshold_db[40] - base.noise_floor_db[40]) / base.k;
    expect(scaled.threshold_db[40]).toBeCloseTo(base.noise_floor_db[40] + 6 * mad, 6);
  });

  it("docks the security injections by the map; audit, OSNMA and Annex B7 labels stay in one drawer", () => {
    render(<App />);
    const dock = within(screen.getByRole("region", { name: "Security demo" }));
    for (const label of ["Tamper", "Mute Zone", "Forged Msg", "Replay"]) {
      expect(dock.getByRole("button", { name: label })).toBeInTheDocument();
    }
    const drawer = screen.getByText("Technical Audit, Security & OSNMA").closest("details") as HTMLElement;
    expect(drawer).not.toHaveAttribute("open");
    const d = within(drawer);
    fireEvent.click(dock.getByRole("button", { name: "Forged Msg" }));
    expect(d.getAllByText(/invalid HMAC-SHA256/).length).toBeGreaterThan(0);
    expect(d.getByRole("button", { name: /Verify OSNMA/ })).toBeInTheDocument();
    expect(screen.getByTestId("osnma-status")).toHaveTextContent("VERIFIED");
    expect(screen.getByTestId("osnma-no-jamming")).toHaveTextContent("NO");
    expect(screen.getByTestId("osnma-no-meaconing")).toHaveTextContent("NO");
    expect(d.getByRole("list", { name: /Independent physical features/ })).toBeInTheDocument();
    expect(d.getByText(new RegExp(HONESTY_LABELS.classifier))).toBeInTheDocument();
    expect(d.getAllByText(/Estimated range/).length).toBeGreaterThan(0);
    // The live section closes <main>; only the page footer follows it.
    expect(document.querySelector("#live")?.nextElementSibling).toBeNull();
    expect(document.querySelector("main")?.nextElementSibling?.tagName).toBe("FOOTER");
  });

  it("map: honest nodata banner, 200 illustrative poles, layers panel in English", () => {
    const bundle = loadOfflineGeoBundle();
    const { unmount } = render(
      <TulceaMap nodes={nodes} track={null} variant="full" geoBundle={{ ...bundle, hillshade: null, landcover: null, losScreen: null }} />,
    );
    expect(screen.getByText(/Unfabricated EO coverage/)).toBeInTheDocument();
    unmount();
    expect(nodes).toHaveLength(200);
    expect(nodes.every((n) => n.position_provenance === "HYPOTHETICAL")).toBe(true);
    expect(nodes.filter((n) => n.is_live_kit).map((n) => n.node_id)).toEqual(["N07"]);
    render(<TulceaMap nodes={nodes} track={null} variant="full" geoBundle={bundle} />);
    fireEvent.click(screen.getByRole("button", { name: "Layers" }));
    expect(screen.getByRole("button", { name: "Poles (200)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /DEM Hillshade 30 m/ })).toBeInTheDocument();
    expect(screen.getByText(/OSNMA anchor gateway \(10\)/)).toBeInTheDocument();
    expect(screen.getByText("N07 · LIVE")).toBeInTheDocument();
    const rivers = bundle.basemap?.features
      .filter((f) => f.properties.layer === "river")
      .map((f) => f.properties.name_ro);
    expect(rivers).toEqual(expect.arrayContaining(["Dunărea", "Brațul Sulina", "Brațul Chilia"]));
  });
});
