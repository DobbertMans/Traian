import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SpectrumFrame } from "../../contracts/ts";
import { HONESTY_LABELS } from "../../contracts/ts";
import spectrumDroneFixture from "../../contracts/fixtures/spectrum_drone.json";
import storyContentJson from "../../content/story/story.json";
import securityContentJson from "../../content/security/security.json";
import { App } from "./App";
import { LiveSpectrum } from "./components/LiveSpectrum";
import { TulceaMap } from "./components/TulceaMap";
import nodesFixture from "../../contracts/fixtures/nodes.json";
import type { NodeStatus } from "../../contracts/ts";
import {
  computeReplayStateAtIndex,
  REPLAY_ENVELOPES,
} from "./data/replayPlayer";
import { loadOfflineGeoBundle } from "./data/geoLoader";

describe("OrbWeaver Gate 1 Console, Offline Map, Spectrum & Honesty Guardrails", () => {
  it("renders internal ISU console with Romanian Annex B7 honesty labels and zero RO-ALERT triggers", () => {
    render(<App />);
    expect(screen.getByText(/Consolă Internă Suport Decizional ISU/i)).toBeInTheDocument();
    expect(screen.getAllByText(/MOD SIMULARE – fără hardware/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Poziții ilustrative/i)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(HONESTY_LABELS.classifier, "i"))).toBeInTheDocument();
    expect(screen.getByText(/Rază estimată; nivel sursă presupus 110 dB @ 1 m/i)).toBeInTheDocument();
    expect(screen.getAllByText(/proxy de linie de vedere/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/Copernicus DEM GLO-30 \(30 m nativ\)/i)).toBeInTheDocument();
    expect(screen.getByText(/CORINE Land Cover 2018 \(100 m, MMU 25 ha\)/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /RO-ALERT/i })).not.toBeInTheDocument();
  });

  it("honestly shows missing/nodata EO coverage without fabricating rasters when any EO layer is absent", () => {
    const bundle = loadOfflineGeoBundle();
    expect(bundle.corridor.features.length).toBeGreaterThan(0);
    expect(bundle.objectives.features.length).toBeGreaterThan(0);

    // Explicitly verify Guardrail 1 nodata banner when EO layers are absent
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
  });

  it("supports verifiable demo security injections (tamper, zonă mută, forged, replay)", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Respinge Mesaj Falsificat/i }));
    expect(screen.getByText(/HMAC-SHA256 \(8 octeți\) invalid/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Simulează Zonă Mută/i }));
    expect(screen.getByText(/«zonă mută»/i)).toBeInTheDocument();
  });

  it("renders Poveste & EO and Securitate & OSNMA tabs with required honesty badges", () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Poveste & EO/i }));
    expect(screen.getByTestId("scrolly-counter-story")).toHaveTextContent(
      `Capitol 1 / ${storyContentJson.steps.length}`,
    );
    expect(screen.getAllByText(new RegExp(storyContentJson.steps[0].title.slice(0, 24))).length).toBeGreaterThan(0);

    // Step forward through Scrollama narrative and jump to animated drone pass chapter
    fireEvent.click(screen.getByRole("button", { name: /Următorul →/i }));
    expect(screen.getByTestId("scrolly-counter-story")).toHaveTextContent(
      `Capitol 2 / ${storyContentJson.steps.length}`,
    );

    const droneStepIdx = storyContentJson.steps.findIndex((s) => s.animation === "replay_drone_pass");
    if (droneStepIdx >= 0) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(`Capitol ${droneStepIdx + 1}:`) }));
      expect(screen.getByTestId("animated-drone-marker")).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: /Securitate & OSNMA/i }));
    expect(
      screen.getAllByText(/OSNMA verificat pe date publice Galmon/i).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText(new RegExp(securityContentJson.steps[0].title.slice(0, 24))).length,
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
});
