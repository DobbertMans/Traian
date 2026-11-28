import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Classification, SpectrumFrame } from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import spectrumDroneFixture from "../../contracts/fixtures/spectrum_drone.json";
import classificationDroneFixture from "../../contracts/fixtures/classification_drone.json";
import storyContentJson from "../../content/story/story.json";
import securityContentJson from "../../content/security/security.json";
import { App, rescaleThreshold } from "./App";
import { ClassificationCard } from "./components/ClassificationCard";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { TulceaMap } from "./components/TulceaMap";
import nodesFixture from "../../contracts/fixtures/nodes.json";
import type { NodeStatus } from "../../contracts/ts";
import {
  computeReplayStateAtIndex,
  LABEL_HISTORY_LEN,
  REPLAY_ENVELOPES,
} from "./data/replayPlayer";
import { loadOfflineGeoBundle } from "./data/geoLoader";

const section = (name: RegExp) => within(screen.getByRole("region", { name }));

describe("OrbWeaver Gate 1 Console, Offline Map, Spectrum & Honesty Guardrails", () => {
  it("renders internal ISU console with Romanian Annex B7 honesty labels and zero RO-ALERT triggers", () => {
    render(<App />);
    expect(screen.getByText(/Consolă Internă Suport Decizional ISU/i)).toBeInTheDocument();
    expect(screen.getAllByText(/MOD SIMULARE – fără hardware/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Poziții ilustrative/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(new RegExp(HONESTY_LABELS.classifier, "i")).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/Rază estimată; nivel sursă presupus 110 dB @ 1 m/i).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/proxy de linie de vedere/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Copernicus DEM GLO-30 \(30 m nativ\)/i).length).toBeGreaterThan(0);
    expect(
      screen.getAllByText(/CORINE Land Cover 2018 \(100 m, MMU 25 ha\)/i).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /RO-ALERT/i })).not.toBeInTheDocument();
  });

  it("is a single page: sticky header anchors, live/offline switch and all three sections rendered", () => {
    render(<App />);
    const nav = screen.getByRole("navigation", { name: /Secțiuni pagină/i });
    for (const label of [/Poveste & EO/, /Securitate & OSNMA/, /Consolă Live/]) {
      expect(within(nav).getByRole("button", { name: label })).toBeInTheDocument();
    }
    // All sections exist at once (no tabs): story, security and the live console.
    expect(screen.getByRole("region", { name: /Poveste și date EO/i })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Securitate și OSNMA/i })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Consolă live/i })).toBeInTheDocument();
    expect(screen.getByTestId("scrolly-counter-story")).toBeInTheDocument();
    expect(screen.getByTestId("scrolly-counter-security")).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: /Consolă Live/ }));
    expect(within(nav).getByRole("button", { name: /Consolă Live/ })).toHaveAttribute(
      "aria-current",
      "true",
    );

    const modes = screen.getByRole("group", { name: /Sursă date consolă/i });
    expect(within(modes).getByRole("button", { name: /Offline \(VITE_MOCK\)/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("honestly shows missing/nodata EO coverage without fabricating rasters when any EO layer is absent", () => {
    const bundle = loadOfflineGeoBundle();
    expect(bundle.corridor.features.length).toBeGreaterThan(0);
    expect(bundle.objectives.features.length).toBeGreaterThan(0);

    render(
      <TulceaMap
        nodes={nodesFixture as NodeStatus[]}
        track={null}
        geoBundle={{
          ...bundle,
          hillshade: null,
          landcover: null,
          losScreen: null,
        }}
      />,
    );
    expect(screen.getByText(/Acoperire EO nefabricată/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /DEM Hillshade 30 m/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Proxy linie de vedere/i })).toBeInTheDocument();
  });

  it("requires explicit human operator confirmation to promote T2 to T3", () => {
    render(<App />);
    const confirmBtn = screen.getByRole("button", { name: /Confirmă T3/i });
    fireEvent.click(confirmBtn);
    expect(screen.getByText(/T3 · ALT-20261128-0003 \(CONFIRMED\)/i)).toBeInTheDocument();
  });

  it("drives deterministic VITE_MOCK=1 replay across CLEAR, GROUND_TRAFFIC, DRONE, and T2", () => {
    expect(REPLAY_ENVELOPES.length).toBeGreaterThanOrEqual(15);
    const stateAtClear = computeReplayStateAtIndex(7);
    expect(stateAtClear.classification.label).toBe("CLEAR");

    const stateAtTraffic = computeReplayStateAtIndex(9);
    expect(stateAtTraffic.classification.label).toBe("GROUND_TRAFFIC");
    expect(stateAtTraffic.classification.features.f0_hz).toBe(124);

    const stateAtT2 = computeReplayStateAtIndex(18);
    expect(stateAtT2.classification.label).toBe("DRONE");
    expect(stateAtT2.track?.track_id).toBe("TRK-20261128-01");
    expect(stateAtT2.alerts.some((a) => a.tier === "T2")).toBe(true);
    expect(stateAtT2.labelHistory.length).toBeGreaterThan(0);
    expect(stateAtT2.labelHistory.length).toBeLessThanOrEqual(LABEL_HISTORY_LEN);
    expect(stateAtT2.labelHistory[stateAtT2.labelHistory.length - 1]).toBe("DRONE");

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Clar \(t=2s\)/i }));
    expect(screen.getByText("CLEAR")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Trafic sol/i }));
    expect(screen.getByText("GROUND_TRAFFIC")).toBeInTheDocument();
    expect(screen.getByText("124.0 Hz")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Alertă T2/i }));
    expect(screen.getByText("DRONE")).toBeInTheDocument();
    expect(screen.getByText(/T2 · ALT-20261128-0003 \(OPEN\)/i)).toBeInTheDocument();
  });

  it("displays ADC clipping warning badge and correct source honesty label in LiveSpectrum", () => {
    const baseFrame = spectrumDroneFixture as SpectrumFrame;
    const clippedGrove: SpectrumFrame = {
      ...baseFrame,
      source: "GROVE",
      provenance: "OBSERVED",
      clipped: true,
    };

    const { rerender } = render(<LiveSpectrum frame={clippedGrove} />);
    expect(screen.getByTestId("adc-clip-badge")).toHaveTextContent(
      /ATENȚIE: saturație ADC \(clipping\)/i,
    );
    expect(screen.getByText(new RegExp(HONESTY_LABELS.grove_mic.replace(/[()]/g, "\\$&"), "i"))).toBeInTheDocument();

    const cleanMic: SpectrumFrame = {
      ...baseFrame,
      source: "MIC",
      provenance: "OBSERVED",
      clipped: false,
    };
    rerender(<LiveSpectrum frame={cleanMic} />);
    expect(screen.getByTestId("adc-clip-badge")).toHaveTextContent(/Semnal nesaturat/i);
    expect(screen.getByText(/microfonul laptopului \(prototip\)/i)).toBeInTheDocument();
    // Full 0–4 kHz contract range and the D-36 wideband analysis band are labelled.
    expect(screen.getByText(/0–4000 Hz/)).toBeInTheDocument();
    expect(screen.getByText(/bandă analiză 80–\s*3500 Hz/)).toBeInTheDocument();
  });

  it("sensitivity slider (k·MAD) calls back within 1.5–8.0 and offline preview rescales the threshold", () => {
    const frame = spectrumDroneFixture as SpectrumFrame;
    const seen: number[] = [];
    render(<LiveSpectrum frame={frame} onChangeK={(k) => seen.push(k)} onCalibrate={() => {}} />);
    const slider = screen.getByRole("slider", { name: /Sensibilitate detecție k/i });
    expect(slider).toHaveAttribute("min", "1.5");
    expect(slider).toHaveAttribute("max", "8");
    fireEvent.change(slider, { target: { value: "5.5" } });
    expect(seen).toEqual([5.5]);
    expect(screen.getByRole("button", { name: /Re-calibrează podea/i })).toBeInTheDocument();

    const scaled = rescaleThreshold(frame, 6.0);
    expect(scaled.k).toBe(6);
    const b = 40;
    const mad = (frame.threshold_db[b] - frame.noise_floor_db[b]) / frame.k;
    expect(scaled.threshold_db[b]).toBeCloseTo(frame.noise_floor_db[b] + 6 * mad, 6);
    expect(scaled.noise_floor_db).toBe(frame.noise_floor_db);
  });

  it("shows label persistence and f0 stability against the physical threshold", () => {
    const c = classificationDroneFixture as Classification;
    render(
      <ClassificationCard
        classification={c}
        isMockMode={false}
        labelHistory={["CLEAR", "DRONE", "DRONE", "DRONE", "DRONE"]}
      />,
    );
    expect(screen.getByTestId("label-persistence").children).toHaveLength(5);
    expect(screen.getByText(/Etichetă menținută:/)).toHaveTextContent("4 clasificări");
    expect(screen.getByText(/Tranziții în ultimele 5:/)).toHaveTextContent("1");
    expect(screen.getByTestId("f0-stability-gauge")).toHaveTextContent(/stabil|în derivă/);
    expect(screen.getByText(/nu este un scor de risc fuzionat/)).toBeInTheDocument();
  });

  it("supports verifiable demo security injections (tamper, zonă mută, forged, replay)", () => {
    render(<App />);
    const console = section(/Consolă live/i);
    fireEvent.click(console.getByRole("button", { name: /Respinge Mesaj Falsificat/i }));
    expect(console.getAllByText(/HMAC-SHA256 \(8 octeți\) invalid/i).length).toBeGreaterThan(0);

    fireEvent.click(console.getByRole("button", { name: /Simulează Zonă Mută/i }));
    expect(console.getAllByText(/«zonă mută»/i).length).toBeGreaterThan(0);
    // The security narrative shows the same events read-only (no injection buttons there).
    expect(
      section(/Securitate și OSNMA/i).queryByRole("button", { name: /Respinge Mesaj Falsificat/i }),
    ).not.toBeInTheDocument();
  });

  it("renders Poveste & EO and Securitate & OSNMA scrollytelling with required honesty badges", () => {
    render(<App />);
    const story = section(/Poveste și date EO/i);
    expect(screen.getByTestId("scrolly-counter-story")).toHaveTextContent(
      `Capitol 1 / ${storyContentJson.steps.length}`,
    );
    expect(story.getAllByText(new RegExp(storyContentJson.steps[0].title.slice(0, 24))).length).toBeGreaterThan(0);

    fireEvent.click(story.getByRole("button", { name: /Următorul →/i }));
    expect(screen.getByTestId("scrolly-counter-story")).toHaveTextContent(
      `Capitol 2 / ${storyContentJson.steps.length}`,
    );
    expect(story.getByRole("progressbar", { name: /Progres capitole/i })).toHaveAttribute(
      "aria-valuenow",
      "2",
    );

    const droneStepIdx = storyContentJson.steps.findIndex((s) => s.animation === "replay_drone_pass");
    if (droneStepIdx >= 0) {
      fireEvent.click(story.getByRole("button", { name: new RegExp(`Capitol ${droneStepIdx + 1}:`) }));
      expect(screen.getByTestId("animated-drone-marker")).toBeInTheDocument();
    }

    const security = section(/Securitate și OSNMA/i);
    expect(security.getAllByText(/OSNMA verificat pe date publice Galmon/i).length).toBeGreaterThan(0);
    expect(
      security.getAllByText(new RegExp(securityContentJson.steps[0].title.slice(0, 24))).length,
    ).toBeGreaterThan(0);
    expect(screen.getByTestId("osnma-status")).toHaveTextContent("VERIFIED");
    expect(screen.getByTestId("osnma-no-jamming")).toHaveTextContent("NU");
    expect(screen.getByTestId("osnma-no-meaconing")).toHaveTextContent("NU");
  });

  it("loads P4 real Copernicus DEM 30 m hillshade and 82 RO OSM civil objectives offline", () => {
    const bundle = loadOfflineGeoBundle();
    expect(bundle.hillshade).not.toBeNull();
    expect(bundle.hillshade?.coordinates).toHaveLength(4);
    expect(bundle.objectives.features.length).toBeGreaterThanOrEqual(50);
  });

  it("loads the offline regional basemap and an extended 24–30 node HYPOTHETICAL network", () => {
    const bundle = loadOfflineGeoBundle();
    expect(bundle.basemap).not.toBeNull();
    const layers = new Set(bundle.basemap?.features.map((f) => f.properties.layer));
    for (const l of ["land", "river", "lake", "place", "graticule", "eo_aoi"]) {
      expect(layers.has(l)).toBe(true);
    }
    const rivers = bundle.basemap?.features
      .filter((f) => f.properties.layer === "river")
      .map((f) => f.properties.name_ro);
    expect(rivers).toEqual(expect.arrayContaining(["Dunărea", "Brațul Sulina", "Brațul Chilia"]));

    const nodes = nodesFixture as NodeStatus[];
    expect(nodes.length).toBeGreaterThanOrEqual(24);
    expect(nodes.length).toBeLessThanOrEqual(30);
    expect(nodes.every((n) => n.position_provenance === "HYPOTHETICAL")).toBe(true);
    expect(nodes.filter((n) => n.is_live_kit).map((n) => n.node_id)).toEqual(["N07"]);

    render(<TulceaMap nodes={nodes} track={null} geoBundle={bundle} />);
    expect(screen.getByRole("button", { name: `Noduri (${nodes.length})` })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Rază ~2.5 km/ }));
    fireEvent.click(screen.getByRole("button", { name: /Regiune/ }));
    expect(screen.getByText(/Gateway ancoră OSNMA \(10\)/)).toBeInTheDocument();
    expect(screen.getByText(/Fără acoperire EEA la nord de/)).toBeInTheDocument();
  });
});
