import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Classification, NodeStatus, SpectrumFrame } from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import spectrumDroneFixture from "../../contracts/fixtures/spectrum_drone.json";
import classificationDroneFixture from "../../contracts/fixtures/classification_drone.json";
import storyContentJson from "../../content/story/story.json";
import securityContentJson from "../../content/security/security.json";
import nodesFixture from "../../contracts/fixtures/nodes.json";
import { App, nodesByZone, rescaleThreshold } from "./App";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { StatusHero, STATUS_REFRESH_MS } from "./components/StatusHero";
import { TulceaMap } from "./components/TulceaMap";
import { computeReplayStateAtIndex, LABEL_HISTORY_LEN, REPLAY_ENVELOPES } from "./data/replayPlayer";
import { loadOfflineGeoBundle } from "./data/geoLoader";

const region = (name: RegExp) => within(screen.getByRole("region", { name }));

afterEach(() => {
  vi.useRealTimers();
});

describe("OrbWeaver editorial single page — console, map, spectrum & honesty guardrails", () => {
  it("keeps every Annex B7 honesty label and zero RO-ALERT triggers", () => {
    render(<App />);
    expect(screen.getByText(/Consolă internă suport decizional ISU/i)).toBeInTheDocument();
    expect(screen.getAllByText(/MOD SIMULARE – fără hardware/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Poziții ilustrative/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(new RegExp(HONESTY_LABELS.classifier, "i")).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Rază estimată; nivel sursă presupus 110 dB @ 1 m/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/proxy de linie de vedere/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Copernicus DEM GLO-30 \(30 m nativ\)/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/CORINE Land Cover 2018 \(100 m, MMU 25 ha\)/i).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /RO-ALERT/i })).not.toBeInTheDocument();
  });

  it("has a one-row nav (4 links, theme toggle, LIVE/OFFLINE, primary pill) and all sections", () => {
    render(<App />);
    const nav = screen.getByRole("navigation", { name: /Secțiuni pagină/i });
    const links = within(nav).getAllByRole("button");
    expect(links.map((b) => b.textContent)).toEqual(["Poveste", "Hartă", "Securitate", "Demo Live"]);
    for (const name of [/Poveste și date EO/i, /Harta rețelei/i, /Securitate și OSNMA/i, /Consolă live/i]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: /Deschide Demo Live →/ })).toBeInTheDocument();
    expect(screen.getByTestId("mode-indicator")).toHaveTextContent("OFFLINE");

    fireEvent.click(within(nav).getByRole("button", { name: "Demo Live" }));
    expect(within(nav).getByRole("button", { name: "Demo Live" })).toHaveAttribute("aria-current", "true");

    const before = document.documentElement.dataset.theme;
    fireEvent.click(screen.getByRole("button", { name: /Temă (întunecată|luminoasă)/ }));
    expect(document.documentElement.dataset.theme).not.toBe(before);
  });

  it("shows the hero and the four big-number moments", () => {
    render(<App />);
    expect(screen.getByText("Cerul Tulcei.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Deschide Consola Live →/ })).toBeInTheDocument();
    expect(screen.getByText(/Fără audio brut · Copernicus DEM 30 m/i)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^200 — stâlpi acustici/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^~€215 — estimat per nod/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^≤ 1 ms — ajunge pentru localizare/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /^0 — declanșări automate RO-ALERT/ })).toBeInTheDocument();
    expect(screen.getAllByText(/~€493/).length).toBeGreaterThan(0);
  });

  it("honestly shows missing/nodata EO coverage without fabricating rasters", () => {
    const bundle = loadOfflineGeoBundle();
    render(
      <TulceaMap
        nodes={nodesFixture as NodeStatus[]}
        track={null}
        variant="full"
        geoBundle={{ ...bundle, hillshade: null, landcover: null, losScreen: null }}
      />,
    );
    expect(screen.getByText(/Acoperire EO nefabricată/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Straturi" }));
    expect(screen.getByRole("button", { name: /DEM Hillshade 30 m/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Proxy linie de vedere/i })).toBeInTheDocument();
  });

  it("requires explicit human operator confirmation to promote T2 to T3", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Confirmă T3/i }));
    expect(screen.getByText(/T3 · ALT-20261128-0003 \(CONFIRMED\)/i)).toBeInTheDocument();
  });

  it("drives the VITE_MOCK=1 replay across CLEAR, GROUND_TRAFFIC, DRONE and T2 on the calm status", () => {
    expect(REPLAY_ENVELOPES.length).toBeGreaterThanOrEqual(15);
    expect(computeReplayStateAtIndex(7).classification.label).toBe("CLEAR");
    const traffic = computeReplayStateAtIndex(9);
    expect(traffic.classification.label).toBe("GROUND_TRAFFIC");
    expect(traffic.classification.features.f0_hz).toBe(124);
    const t2 = computeReplayStateAtIndex(18);
    expect(t2.classification.label).toBe("DRONE");
    expect(t2.track?.track_id).toBe("TRK-20261128-01");
    expect(t2.alerts.some((a) => a.tier === "T2")).toBe(true);
    expect(t2.labelHistory.length).toBeLessThanOrEqual(LABEL_HISTORY_LEN);

    render(<App />);
    const status = () => within(screen.getByTestId("status-hero"));
    fireEvent.click(screen.getByRole("button", { name: /Clar \(t=2s\)/i }));
    expect(status().getByText("CLEAR")).toBeInTheDocument();
    expect(status().getByText("Cer liniștit")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Trafic sol/i }));
    expect(status().getByText("GROUND_TRAFFIC")).toBeInTheDocument();
    expect(status().getByText("124 Hz")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Alertă T2/i }));
    expect(status().getByText("Dronă detectată")).toBeInTheDocument();
    expect(screen.getByText(/T2 · ALT-20261128-0003 \(OPEN\)/i)).toBeInTheDocument();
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
    expect(screen.getByText("Trafic sol")).toBeInTheDocument();
  });

  it("LiveSpectrum keeps the clip badge, source label, 0–4 kHz band and a waterfall toggle", () => {
    const base = spectrumDroneFixture as SpectrumFrame;
    const { rerender } = render(
      <LiveSpectrum frame={{ ...base, source: "GROVE", provenance: "OBSERVED", clipped: true }} onCalibrate={() => {}} />,
    );
    expect(screen.getByTestId("adc-clip-badge")).toHaveTextContent(/ATENȚIE: saturație ADC \(clipping\)/i);
    expect(screen.getByText(new RegExp(HONESTY_LABELS.grove_mic.replace(/[()]/g, "\\$&"), "i"))).toBeInTheDocument();
    rerender(<LiveSpectrum frame={{ ...base, source: "MIC", provenance: "OBSERVED", clipped: false }} onCalibrate={() => {}} />);
    expect(screen.getByTestId("adc-clip-badge")).toHaveTextContent(/Semnal nesaturat/i);
    expect(screen.getByText(/microfonul laptopului \(prototip\)/i)).toBeInTheDocument();
    expect(screen.getByText(/0–4000 Hz/)).toBeInTheDocument();
    expect(screen.getByText(/bandă analiză 80–3500 Hz/)).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Waterfall ON" });
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Waterfall OFF" })).toHaveAttribute("aria-pressed", "false");
  });

  it("sensitivity slider (k·MAD) and offline threshold preview", () => {
    const frame = spectrumDroneFixture as SpectrumFrame;
    const seen: number[] = [];
    render(<LiveSpectrum frame={frame} onChangeK={(k) => seen.push(k)} onCalibrate={() => {}} />);
    const slider = screen.getByRole("slider", { name: /Sensibilitate detecție k/i });
    expect(slider).toHaveAttribute("min", "1.5");
    expect(slider).toHaveAttribute("max", "8");
    fireEvent.change(slider, { target: { value: "5.5" } });
    expect(seen).toEqual([5.5]);
    expect(screen.getByRole("button", { name: /Calibrează podea/i })).toBeInTheDocument();

    const scaled = rescaleThreshold(frame, 6.0);
    const b = 40;
    const mad = (frame.threshold_db[b] - frame.noise_floor_db[b]) / frame.k;
    expect(scaled.threshold_db[b]).toBeCloseTo(frame.noise_floor_db[b] + 6 * mad, 6);
  });

  it("security demo: four compact actions in the console, audit log behind 'Detalii tehnice & Audit'", () => {
    render(<App />);
    const demo = region(/Consolă live/i);
    for (const label of ["Sabotaj", "Zonă mută", "Mesaj fals", "Replay"]) {
      expect(demo.getByRole("button", { name: label })).toBeInTheDocument();
    }
    fireEvent.click(demo.getByRole("button", { name: "Mesaj fals" }));
    expect(demo.getAllByText(/HMAC-SHA256 \(8 octeți\) invalid/i).length).toBeGreaterThan(0);
    fireEvent.click(demo.getByRole("button", { name: "Zonă mută" }));
    expect(demo.getAllByText(/«zonă mută»/i).length).toBeGreaterThan(0);
    expect(demo.getByText("Detalii tehnice & Audit")).toBeInTheDocument();
    expect(demo.getByRole("list", { name: /Trăsături fizice independente/i })).toBeInTheDocument();
    expect(region(/Securitate și OSNMA/i).queryByRole("button", { name: "Mesaj fals" })).not.toBeInTheDocument();
  });

  it("scrollytelling chapters and the security/OSNMA section keep their honesty", () => {
    render(<App />);
    const story = region(/Poveste și date EO/i);
    expect(screen.getByTestId("scrolly-counter-story")).toHaveTextContent(`Capitol 1 / ${storyContentJson.steps.length}`);
    fireEvent.click(story.getByRole("button", { name: /Următorul →/i }));
    expect(screen.getByTestId("scrolly-counter-story")).toHaveTextContent(`Capitol 2 / ${storyContentJson.steps.length}`);
    expect(story.getByRole("progressbar", { name: /Progres capitole/i })).toHaveAttribute("aria-valuenow", "2");
    const droneIdx = storyContentJson.steps.findIndex((s) => s.animation === "replay_drone_pass");
    if (droneIdx >= 0) {
      fireEvent.click(story.getByRole("button", { name: new RegExp(`Capitol ${droneIdx + 1}:`) }));
      expect(screen.getByTestId("animated-drone-marker")).toBeInTheDocument();
    }

    const security = region(/Securitate și OSNMA/i);
    expect(security.getAllByText(/OSNMA verificat offline pe vector sintetic structurat ICD/i).length).toBeGreaterThan(0);
    expect(security.getAllByText(new RegExp(securityContentJson.steps[0].title.slice(0, 24))).length).toBeGreaterThan(0);
    expect(screen.getByTestId("osnma-status")).toHaveTextContent("VERIFIED");
    expect(screen.getByTestId("osnma-no-jamming")).toHaveTextContent("NU");
    expect(screen.getByTestId("osnma-no-meaconing")).toHaveTextContent("NU");
  });

  it("loads the offline EO bundle and the regional basemap", () => {
    const bundle = loadOfflineGeoBundle();
    expect(bundle.hillshade?.coordinates).toHaveLength(4);
    expect(bundle.objectives.features.length).toBeGreaterThanOrEqual(50);
    const rivers = bundle.basemap?.features.filter((f) => f.properties.layer === "river").map((f) => f.properties.name_ro);
    expect(rivers).toEqual(expect.arrayContaining(["Dunărea", "Brațul Sulina", "Brațul Chilia"]));
  });

  it("renders 200 HYPOTHETICAL poles with N07 as the only live kit", () => {
    const nodes = nodesFixture as NodeStatus[];
    expect(nodes).toHaveLength(200);
    expect(nodes.every((n) => n.position_provenance === "HYPOTHETICAL")).toBe(true);
    expect(nodes.filter((n) => n.is_live_kit).map((n) => n.node_id)).toEqual(["N07"]);
    expect(nodesByZone(nodes).reduce((a, b) => a + b.value, 0)).toBe(200);

    render(<TulceaMap nodes={nodes} track={null} variant="full" geoBundle={loadOfflineGeoBundle()} />);
    fireEvent.click(screen.getByRole("button", { name: "Straturi" }));
    expect(screen.getByRole("button", { name: "Noduri (200)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Rază ~2.5 km/ }));
    fireEvent.click(screen.getByRole("button", { name: /Regiune/ }));
    expect(screen.getByText(/Gateway ancoră OSNMA \(10\)/)).toBeInTheDocument();
    expect(screen.getByText(/Fără acoperire EEA la nord de Dunăre/)).toBeInTheDocument();
    expect(screen.getByText("N07 · LIVE")).toBeInTheDocument();
  });
});
