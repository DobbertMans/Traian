# OrbWeaver — TAIKAI Submission Draft (`P6`)

> **Platform:** TAIKAI — 12th CASSINI Hackathon
> **Location / Tag:** `Romania` (ROTSA)
> **Category:** `Challenge #2 — Space-enabled crisis response and civil resilience` *(with Challenge #1 cybersecurity & resilience component)*
> **Target Freeze & Publish:** Sun 29 Nov 2026 **14:30 EET** *(hard deadline 15:00 EET; pitches start 15:05 EET)*
> **Status:** Gate 1 Draft (to be finalized with live metrics, screenshots, deck PDF, and 60-second backup video in Gate 4).

---

## 1. Project Name & Tagline

- **Project Name:** **OrbWeaver**
- **One-Line Tagline:** Solar-autonomous, privacy-by-design acoustic early warning along the Danube — anchored by Copernicus EO siting and Galileo timing resilience for internal ISU/CJSU decision support.

---

## 2. The Problem

Between 1 January and 27 September 2026, Romania recorded **30 drone violations** of national airspace or territorial waters (triple the 9 incursions recorded in all of 2025), alongside 78 strikes on Ukrainian Danube targets. On 29 May 2026, a low-flying Geran-2 drone struck a residential apartment block in Galați (~70 residents evacuated). As Romanian defence officials have noted, drones flying at 70–150 m are frequently masked by terrain from conventional radar.

While Romania's SAFE air-defence procurement programme (€16.68 bn package) contracts military C-UAS systems with deliveries starting mid-2027, two concrete gaps remain today:
1. **The 2026–2028 interim gap** along the Tulcea – Danube Delta – Galați corridor.
2. **The civil "last mile" gap:** emergency services (ISU/CJSU) and Danube settlements need timely, localized, low-false-alarm situational awareness — especially in Delta areas with weak cellular coverage and growing public RO-ALERT fatigue.

---

## 3. Our Solution

**OrbWeaver** is a low-power, solar-autonomous acoustic sensor network specifically scoped to detect loud piston-engine attack drones (Shahed-136 / Geran-2 class; small quadcopters and jet-powered Geran-3 drones are explicitly out of scope) and deliver a cryptographically signed, tiered decision-support feed (`T0` → `T3`) to **internal ISU/CJSU dispatch** and the **MApN liaison officer**.

- **Strict Human-in-the-Loop Governance:** Per Romanian Law 481/2004 art. 40 and OUG 46/2019, OrbWeaver **never triggers RO-ALERT or public sirens**. Tier `T3` strictly requires an explicit human operator `CONFIRM` decision, and the UI is framed solely as an internal dispatch console (no public live map of sensor coordinates — OPSEC).
- **Physics-Based False-Alarm Discipline:** Rather than relying on naive harmonic thresholds (since 4-cylinder cars, Danube motorboats, mopeds, and chainsaws all emit harmonics in 120–900 Hz), OrbWeaver widens spectral analysis toward ~50 Hz–4 kHz and combines fundamental-frequency stability (`f0_stability_hz`), coordinated Doppler shift (+17% / −13% at ~50 m/s), multi-node rectilinear aerial trajectories (40–55 m/s) filtered against EO land-cover masks, and ADS-B/AIS cooperative-traffic exclusion. All physical features are displayed transparently with zero opaque fused risk scores.
- **Privacy-by-Design (GDPR):** Addressing the EU acoustic-monitoring precedents in **Saint-Étienne (2019, CNIL)** and **Antwerp (2025, Belgian DPA 29/2025)**, production nodes never store or transmit raw audio — only decimated spectral features and ≤16-byte signed event metadata leave the device, under ISU's life-safety legal mandate and subject to a formal DPIA + ANSPDCP consultation.

---

## 4. How We Use EU Space Technologies

| Space Asset | Role in OrbWeaver | Resolution / Honest Technical Boundary |
| :--- | :--- | :--- |
| **Copernicus DEM GLO-30** | Offline hillshade and terrain screening over the Măcin–Babadag hills along the Isaccea → Tulcea corridor. | **30 m native resolution.** Viewshed is explicitly labeled **"proxy de linie de vedere"** (sound diffracts over terrain; the DEM primarily highlights radar-shadow zones where passive acoustics add value). Nodata masked cleanly. |
| **CORINE Land Cover 2018** | Water, reedbed, road, and port masks for node siting and false-alarm exclusion (boats & road traffic). | **100 m resolution, 25 ha MMU.** Paired with OSM civil objectives (schools, hospitals, town halls, ports, siren masts). |
| **Galileo Timing (1PPS) & OSNMA** | Provides a common sub-microsecond clock (`~30 ns RMS` PPS) giving a ~30,000× margin over the ≤ 1 ms acoustic TDoA requirement (100 µs target), enabling cheap **TCXO holdover** (30 min–3 h) + **LoRa time beacons** (~15 µs) during Black Sea GNSS jamming. **OSNMA** runs on **anchor gateways** to authenticate navigation data & timestamps and flag crude spoofing. | Explicitly states OSNMA **does not stop RF jamming or meaconing/replay**; kit prototype verifies OSNMA against public Galmon / ICD test vectors since the bench kit lacks a GNSS receiver. Nodes can also log AGC/C/N0 as a ground-level GNSS interference monitor. |
| **Kinéis Satellite IoT** | Out-of-band telemetry for daily node health, physical tamper alerts, and audit evidence logs on isolated Delta gateways/nodes. | Latency is **minutes (max ~15 min)** with **19-byte payloads** — used strictly for health/tamper/evidence telemetry, never real-time alerts (which use LoRa EU868 star topology on sub-band P, 10% duty cycle). |
| **PVGIS / ERA5** | Winter solar autonomy sizing for Tulcea (2.26 kWh/m²/day Dec avg, 1.15 worst Dec) → ~0.25 W node passes winter with 20 W panel + 64 Wh LiFePO4 (0% empty-battery days, with sub-0 °C thermal design). | ERA5 seasonal propagation mapping noted as a future unvalidated Copernicus extension; local node T/RH/wind sensors handle live corrections. |

---

## 5. Honest Prototype & 100% Offline Demo Scope

Every API payload, WebSocket frame, and UI card enforces strict 3-way provenance separation (`OBSERVED` | `MODELED` | `HYPOTHETICAL`) and Romanian honesty labels:

- **`OBSERVED`:** Live Grove Beginner Kit (Seeeduino Lotus ATmega328P @ 500,000 baud binary serial protocol) audio waveform on A2 (or `--source mic` fallback), D6 button noise-floor calibration, A0 rotary threshold control, LIS3DHTR tamper shock sensor, light sensor, and Temp/RH/Pressure readings; OSM civil objectives; Copernicus DEM & CORINE layers.
- **`MODELED`:** 2,048-pt Rust FFT (`rustfft`) @ 8 kHz with 512-bin decimation, adaptive `k·MAD` threshold, lab classifier (`CLEAR / GROUND_TRAFFIC / DRONE`, `lab_only: true`, session-split on team-recorded clips — unvalidated in the field), speed of sound & estimated detection range.
- **`HYPOTHETICAL`:** Illustrative Isaccea → Tulcea node positions (OPSEC), simulated LoRa/Kinéis transport over USB, simulated 50 m/s night drone pass replay (`VITE_MOCK=1` offline mode), speaker-played lab clips, and injected HMAC/replay security test frames.

The entire stack boots **100% offline in Airplane Mode** with zero external map tile or cloud API calls.

---

## 6. Business Model, Unit Economics & Pilot Roadmap

- **Realistic Unit Economics (EUR, excl. VAT, grounded in `docs/research/`):**
  - Core electronics at 1,000+ volume (without OSNMA): ~$27–30 (~€24–26)
  - Complete Node BOM (realistic, OSNMA on anchor gateways): **€110**
  - Installed Capex / Node: **€215** (Lean €105 / Pilot batch €400)
  - 3-Year TCO / Node (maintenance, pole rental, replacements): **≈€493** (Lean ≈€236 / Pilot ≈€956)
  - Network 3-Year TCO (realistic, incl. gateways & ops, estimates): **~€196,000 / 1,000 km²** at ~2 km critical-corridor TDoA spacing (289 nodes); **~€25,000** for a 100 km river barrier; **~€11,000** for a 5 km port perimeter ring.
- **Honest Competitive Positioning:** Combat-proven Sky Fortress (Gen 3 dedicated hardware on cellular, $400–1,000/node) leads on military signature libraries. OrbWeaver competes on **~0.25 W winter solar off-cellular autonomy**, **Copernicus EO siting & false-alarm masks**, **GDPR privacy-by-design**, and **civil ISU/CJSU last-mile integration**.
- **Pilot & Funding Path:**
  1. **Immediate Milestone:** Field propagation campaign with a piston-engine acoustic source along Isaccea–Tulcea in wind and rain + DPIA pre-consultation with ANSPDCP and ISU Tulcea.
  2. **Phase 1 County Pilot:** 30–60 nodes + server (~€30k–60k est.) fits under Romania's **270,120 lei (~€54k excl. VAT)** direct-procurement threshold for County Councils / ISU (mounting on existing siren masts or municipal poles).
  3. **Phase 2–3 Scale-Up:** Danube port perimeter rings under Law 294/2024 (CER Directive), EU **UCPM KAPP** (90% funding, up to €1M), and EU Drone Action Plan **COM(2026) 81**.

---

## 7. Gate 4 Submission Checklist (Freeze: Sun 29 Nov 2026 14:30 EET)

- [ ] Verify TAIKAI tag = **`Romania`** and category = **`Challenge #2`**
- [ ] Attach GitHub repository link (`https://github.com/DobbertMans/Traian`)
- [ ] Attach exported 3-minute Pitch Deck PDF (from `pitch/deck_outline.md`)
- [ ] Attach 60-second Airplane-Mode backup demo video (recorded in Gate 3 with `P3`)
- [ ] Attach 3–4 crisp console screenshots showing Romanian honesty badges (`OBSERVED` / `MODELED` / `HYPOTHETICAL`)
- [ ] Final check against `AGENTS.md` §4.8 (Forbidden Claims) before clicking Publish
