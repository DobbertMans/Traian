# OrbWeaver — 3-Minute Pitch Deck Outline (`P6`)

> **Event:** 12th CASSINI Hackathon — Romania (ROTSA)
> **Challenge:** Challenge #2 (*"Space-enabled crisis response and civil resilience"*) + Challenge #1 cybersecurity component
> **Total Pitch Time:** **180 seconds (3:00)** — including a **60-second live demo** (`0:55–1:55`) + Q&A
> **Ground Truth:** Every figure, legal citation, and technical boundary below is verified against `docs/research/Urechea cercetare aprofundată.md` (read-only SSOT) and `AGENTS.md` §4.
> **Language:** Pitch slides & delivery in English (or Romanian per local jury format); on-screen UI honesty labels in Romanian per `contracts/ts/index.ts` (`HONESTY_LABELS`).

---

## 1. Time Budget Overview (180 Seconds)

| Block | Time | Duration | Slides | Goal |
| :--- | :--- | :--- | :--- | :--- |
| **Hook & Problem** | `0:00 – 0:25` | 25 s | Slides 1–2 | Establish the Danube 2026 drone incursion surge & the civil "last mile" gap. |
| **Solution & Space Tech** | `0:25 – 0:55` | 30 s | Slides 3–5 | Explain OrbWeaver's 3 differentiators: winter solar autonomy, Copernicus EO siting/masks, and Galileo PPS/holdover + OSNMA anchor architecture. |
| **60-Second Live Demo** | `0:55 – 1:55` | **60 s** | Slide 6 (Live Console) | Execute all 5 live-demo KPIs transparently with visible provenance tags & security rejections. |
| **Trust, Legal & Security** | `1:55 – 2:15` | 20 s | Slide 7 | Address GDPR (zero raw audio), Law 481/2004 art. 40 (no RO-ALERT trigger), and T0→T3 human gate. |
| **Economics, Competition & Pilot** | `2:15 – 2:45` | 30 s | Slides 8–9 | Present realistic unit economics (€215 installed / €493 3-yr TCO), honest Sky Fortress comparison, and Tulcea/Galați pilot path under 270,120 lei. |
| **Post-Hackathon Milestone & Close** | `2:45 – 3:00` | 15 s | Slide 10 | State the #1 honest engineering next step (Isaccea/Tulcea field acoustic campaign in wind & rain) and call to action. |

---

## 2. Slide-by-Slide Outline

### Slide 1 — Title & Mission Hook (`0:00 – 0:10`, 10 s)
- **Visual:** Clean dark tactical-civilian map of the Danube bend (**Isaccea → Tulcea**) overlaid with Copernicus DEM hillshade and the **OrbWeaver** wordmark.
- **On-Screen Honesty Badge:** `Poziții ilustrative` · `Copernicus DEM GLO-30 © ESA/UE`.
- **Core Message:** *"OrbWeaver is a low-power, solar-powered acoustic sensor network that detects low-flying Shahed/Geran-2 piston-engine drones along the Danube and feeds a signed, human-verified decision-support stream to ISU/CJSU and the MApN liaison officer."*
- **Scope Boundary Stated Upfront:** Strictly piston-engine Shahed/Geran-2 class; strictly internal civil decision support — **never triggers RO-ALERT or public sirens**.

### Slide 2 — The Problem: 30 Incursions in 2026 & the Civil Last Mile (`0:10 – 0:25`, 15 s)
- **Visual:** Timeline graphic of 2025–2026 Danube drone events + Tulcea/Galați corridor map with OSM civil objectives (schools, hospitals, ports, siren masts).
- **Verified Facts (from `docs/research/`):**
  - **30 drone airspace/territorial-water violations** in Romania between 1 Jan and 27 Sep 2026 (3× the 9 recorded in all of 2025), alongside 78 strikes on Ukrainian Danube targets.
  - **29 May 2026:** A Geran-2 flew low for ~10 km and struck a residential block in **Galați** (~70 residents evacuated).
  - Defence Minister Radu Miruță noted that drones at **70–150 m** are masked by terrain from classic radar.
  - Romania's SAFE air-defence contracts (€16.68 bn package) begin deliveries from **mid-2027** → **2026–2028 interim gap** + persistent **civil last-mile gap** (coarse/late alerts, Delta villages with poor cellular signal, RO-ALERT fatigue).
- **Key Line:** *"We don't claim the state has no plan. We fill the 2026–2028 interim window and the civil last mile for ISU and Tulcea's riverfront communities."*

### Slide 3 — Space-Enabled Siting & False-Alarm Filtering (Copernicus EO) (`0:25 – 0:40`, 15 s)
- **Visual:** Split-screen of `P4` offline GIS layers on Isaccea → Tulcea:
  1. **Copernicus DEM GLO-30 (30 m native)** viewshed over Măcin–Babadag hills, explicitly labeled **"proxy de linie de vedere"**.
  2. **CORINE Land Cover 2018 (100 m, 25 ha MMU)** masks separating Danube water, reedbeds, roads, and ports.
  3. **OSM Civil Objectives** (schools, hospitals, town halls, ports, siren masts).
- **Key Points:**
  - **EO Honesty:** Sound diffracts over terrain, so DEM viewshed is a screening proxy — and especially valuable for highlighting **radar-shadow zones** near Măcin–Babadag while the Delta itself is flat. Missing/cloud/nodata pixels are masked transparently, never fabricated.
  - **False-Alarm Discipline:** In the Delta, cars (4-cylinder at 2,000–3,000 rpm), motorboats, chainsaws, and mopeds **all** emit harmonics in 120–900 Hz. Real separation widens analysis to ~50 Hz–4 kHz and combines **f0 cruise stability**, **coordinated Doppler shift** (+17% approaching / −13% receding at ~50 m/s), **multi-node rectilinear aerial tracks** (40–55 m/s) rejecting road/water masks, and **ADS-B / AIS** cross-checks.
  - **Honest Spacing Estimate:** 3–4 km spacing suffices for single-node detection (~3 km conservative Shahed range), but ≥3-node TDoA (`R ≥ d`) degrades in rain (−6 to −9 dB) or upwind (−20 dB) → **~2 km estimate on critical corridors** (to be field-validated).

### Slide 4 — Space-Enabled Timing, Resilience & Telemetry (Galileo + LoRa + Kinéis) (`0:40 – 0:55`, 15 s)
- **Visual:** 4-layer timing resilience stack (`L0`–`L3`) + star topology diagram (Nodes → High Anchor Gateways → Internal ISU Server).
- **Key Points:**
  - **Acoustic Timing Reality:** Acoustic TDoA needs **≤ 1 ms** (target **100 µs**; wind & sound-speed temperature gradients dominate error budgets by orders of magnitude). A ~€10 GNSS receiver delivers **30 ns RMS PPS** (~30,000× margin), letting nodes survive Black Sea/Danube GNSS jamming via a cheap **0.5–2 ppm TCXO holdover** (~30 min – 3 h) + **LoRa time beacons** (~15 µs).
  - **Galileo OSNMA Where It Makes Economic Sense:** Placed on **anchor gateways** (not every low-cost node) to authenticate navigation data & timestamps as evidence and flag crude spoofing — while openly stating OSNMA **does not stop RF jamming or meaconing/replay**.
  - **Dual Comms Separation:** Real-time alerts (≤ 16 bytes) travel over **LoRa EU868** (sub-band P, 869.4–869.65 MHz, 10% duty cycle) in **star topology** to elevated gateways (~15–25 s sensor-to-track latency estimate). **Kinéis satellite IoT** (minutes delivery latency, max ~15 min, 19-byte payloads) is used strictly for **daily node health, tamper alarms, and evidence logs** — never real-time alerts.

### Slide 5 — Prototype Transparency Card (Transition to Live Demo) (`0:55 – 1:00`, 5 s)
- **Visual:** Compact 3-column provenance legend (`OBSERVED` / `MODELED` / `HYPOTHETICAL`) showing exactly what is real on the bench today vs. what is simulated (since the Grove Beginner Kit has no GNSS, LoRa, I2S MEMS mic, or Kinéis modem).
- **Key Line:** *"Before you see our live console, every element on screen carries a live provenance badge — OBSERVED, MODELED, or HYPOTHETICAL — so you always know what is measured hardware and what is simulated."*

---

### Slide 6 — 60-Second Live Demo Choreography (`0:55 – 1:55`, 60 s)

> **100% Offline Requirement:** Wi-Fi OFF (Airplane Mode). Runs from local Rust backend (`127.0.0.1:8787`) + local React/MapLibre frontend (`127.0.0.1:5173`) using committed `data/processed/geo/` and `contracts/fixtures/`.

| Window | Duration | Demo Beat | Operator Action | Visible On-Screen Verification & Mandatory Label | Provenance Tag |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `0:55 – 1:07` | 12 s | **1. Live FFT & Adaptive Threshold** | Press Grove button **D6** (5 s room-noise calibration) and turn rotary pot **A0** to adjust `k·MAD` threshold live. | 512-bin live spectrum (2,048-pt Rust FFT @ 8 kHz), noise floor & dynamic threshold line move live; clip badge ready. Label: `Microfon analogic ieftin (LM358); în producție: MEMS I2S` (or `Analiza audio: microfonul laptopului (prototip)` if `--source mic`). | `OBSERVED` (audio/controls) + `MODELED` (FFT/threshold) |
| `1:07 – 1:20` | 13 s | **2. Lab Classification (Transparent Features)** | Play team-recorded lab clips through large speaker: ambient/fan (`CLEAR`), vehicle/traffic (`GROUND_TRAFFIC`), synthetic/propeller Shahed-like proxy (`DRONE`). | Live readout of independent features (`f0_hz`, `harmonic_count`, `f0_stability_hz`, `harmonicity`) — **no black-box fused score**. Label: `Test de laborator pe clipuri proprii, separare pe sesiuni; nevalidat pe teren` + `Semnal tip Shahed, redat prin difuzor (sursă: clip propriu de laborator)`. | `MODELED` (`lab_only: true`) + `HYPOTHETICAL` (speaker playback) |
| `1:20 – 1:36` | 16 s | **3. Tulcea Map + Tiered T0 → T3 Human Gate** | Live node (`N07`, illustrative) lights up on offline Isaccea → Tulcea map alongside simulated corridor nodes (`N02–N04`), raising `T1` → `T2` with exposed OSM objectives & ETA. Operator clicks **`Confirmă T3 (Operator)`**. | `T3` status transitions to `CONFIRMED` with pseudonymous `operator_id` and recipients strictly `ISU_DISPATCH · CJSU · MAPN_LIAISON` (**zero RO-ALERT**). Labels: `Poziții ilustrative` + `Transport simulat prin USB; în producție: LoRa / IoT satelitar`. | `HYPOTHETICAL` (map positions/replay) + `OBSERVED` (operator decision) |
| `1:36 – 1:50` | 14 s | **4. Physical & Cyber Resilience Live** | (a) Tap Grove board (LIS3DHTR shock) → **`TAMPER`** event; (b) unplug USB (or trigger mute inject) → **`ZONE_MUTE`** (*„zonă mută”*); (c) click inject buttons for forged HMAC & replayed `frame_counter` → **`SIGNATURE_INVALID`** and **`REPLAY_REJECTED`**; (d) show OSNMA verification panel on Galmon/test vectors. | Security log updates in real time; forged & replayed frames rejected deterministically; OSNMA badge displays: `OSNMA verificat pe date publice Galmon / vectori de test; receptorul nodului nu e în kit`. | `OBSERVED` (tamper/unplug) + `HYPOTHETICAL` (injected crypto attacks) |
| `1:50 – 1:55` | 5 s | **5. Offline & Weather Context Check** | Point to live Grove Temp/RH/Pressure readout driving estimated range badge & confirm airplane-mode icon. | Speed of sound & range estimate update from kit sensors. Label: `Rază estimată; nivel sursă presupus 110 dB @ 1 m`. | `OBSERVED` (T/RH/p) + `MODELED` (est. range) |

**3-Tier Failure Fallback Protocol (Practiced in Gate 3):**
1. **Tier A (Grove mic noisy/fails bench):** Backend switches cleanly to `--source mic` (laptop mic) with label `Analiza audio: microfonul laptopului (prototip)`.
2. **Tier B (Serial/AV glitch on stage):** Frontend launches with `VITE_MOCK=1` deterministic 90-second WebSocket fixture replay (`MOD SIMULARE – fără hardware`).
3. **Tier C (Laptop/projector catastrophe):** Play pre-recorded 60-second Gate 3 backup video (`pitch/backup_demo_video.mp4`, recorded locally before Gate 4).

---

### Slide 7 — Privacy-by-Design (GDPR) & Legal Architecture (`1:55 – 2:15`, 20 s)
- **Visual:** Clean data-flow firewall diagram showing **"Audio stays in RAM on the node → Only spectral features & signed ≤16 B metadata leave"**.
- **Key Points:**
  - **GDPR Lessons Learned:** EU acoustic deployments failed in **Saint-Étienne (2019, CNIL warning — project dropped)** and **Antwerp (2025, Belgian DPA 29/2025 — intelligible speech ruled biometric data)**.
  - **OrbWeaver Privacy Architecture:** Verifiable firmware that **never stores or transmits raw audio**; spectral decimation below speech intelligibility; pole placement away from residential windows; ISU as data controller under **Law 481/2004 art. 40**; full **DPIA + ANSPDCP consultation** required prior to field pilot. (Enforced in code: `#[serde(deny_unknown_fields)]` & JSON Schema reject any `raw_audio` field.)
  - **Institutional Boundaries & OPSEC:** Per **Law 481/2004 art. 40** and **OUG 46/2019**, DSU/IGSU issues RO-ALERT based on MApN inputs — OrbWeaver is strictly an **internal ISU/CJSU decision-support feed** (never a public drone map like MApN-rejected `dimap.live`).

### Slide 8 — Honest Unit Economics & Network TCO (`2:15 – 2:30`, 15 s)
- **Visual:** Stacked bar chart comparing BOM vs. Installed Capex vs. 3-Year TCO (and highlighting why labor & spacing dominate electronics).
- **Grounded Cost Table (EUR, excl. VAT — source: `docs/research/Urechea cercetare aprofundată.md`):**

| Cost Tier | Lean (1,000+ units, no OSNMA) | **Realistic (OSNMA on anchors)** | Pilot Batch (50–100 units, NEO-F10T) |
| :--- | :---: | :---: | :---: |
| Electronics only (at volume, no OSNMA) | ~$27–30 (~€24–26) | — | — |
| Complete Node BOM (MCU, MEMS, LoRa, GNSS, solar/LiFePO4, IP67) | €45 | **€110** | €220 |
| **Installed Capex / Node** (incl. labor @ €13.6/h RO avg) | €105 | **€215** | €400 |
| **3-Year TCO / Node** (visits, replacements, pole rent, insurance) | ≈€236 | **≈€493** | ≈€956 |
| 3-Year TCO incl. 21% non-recoverable VAT | ≈€286 | **≈€597** | ≈€1,157 |

- **Network TCO by Spacing (Realistic Tier, incl. gateways, server & ops — *all estimates*):**
  - **1,000 km² @ 2 km spacing (289 nodes):** **~€196,000 / 3 yr** (€196/km²) — TDoA critical corridors.
  - **1,000 km² @ 3–4 km spacing (73–129 nodes):** **~€90,000–117,000 / 3 yr** (€90–117/km²) — detection-only zones.
  - **100 km river barrier @ 2 km (51 nodes):** **~€25,000** + 1 gateway per 15–30 km.
  - **5 km port perimeter ring (78.5 km², 23 nodes @ 2 km):** **~€11,000 / 3 yr** (outer acoustic ring for Tulcea, Galați, Brăila, Sulina ports).
- **Winter Solar Autonomy (PVGIS Tulcea, 60° tilt):** 2.26 kWh/m²/day Dec average (1.15 worst Dec, 2005–2023). A **~0.18–0.33 W (~6 Wh/day est.)** node passes December with **0% empty-battery days** using a **20 W panel + 64 Wh LiFePO4** (with thermal mass / sizing for sub-0 °C LiFePO4 charge cutoff).

### Slide 9 — Honest Competitive Positioning & Pilot Procurement Path (`2:30 – 2:45`, 15 s)
- **Visual:** 2×2 positioning chart (*Power/Off-Grid Autonomy* vs. *Civil EO/GDPR Readiness*) + 3-step Go-to-Market ladder.
- **Honest Comparison with Sky Fortress & Western Vendors:**
  - **Sky Fortress (Ukraine):** Combat-proven (~14,000 sensors; Gen 3 uses dedicated custom hardware on cellular networks; $400–1,000/node; NATO NSATU ~\$526/sensor all-in; piloted in Lithuania 2026). Their real moat is acoustic/RF signature libraries & military C2 integration — we do **not** try to beat them on unit price alone.
  - **Western Directional Arrays** (Airspeed £6.5k–12k/node, Squarehead £25k+): High bearing accuracy per node, priced for high-value military perimeters.
  - **OrbWeaver's Defensible Wedge:** Ultra-low power (~0.25 W vs. 1–10 W) enabling **winter solar autonomy in the Danube Delta without cellular dependency**, **Copernicus EO siting + false-alarm water/road masks**, **privacy-by-design GDPR architecture**, and **civil ISU/CJSU last-mile framing**.
- **Realistic Go-to-Market & Funding Path:**
  1. **Phase 1 — County Civil-Protection Pilot (2027):** 30–60 nodes + server + 1-yr service (**~€30k–60k est.**) fits under Romania's **270,120 lei (~€54k excl. VAT)** direct-procurement threshold (precedent: CJ Galați bought a SONIA siren controller for ISU Galați at ~70,000 lei; Galați pays 267,720 lei/yr for siren maintenance). Mounting on existing **siren masts** or municipal poles (ANCOM indicative 2.05–3.51 lei/pole/mo; Rețele Electrice 6.55 lei/pole/mo) with ARBDD permit in Delta settlements.
  2. **Phase 2 — Danube Ports & Critical Infrastructure (Law 294/2024 CER):** Affordable ~€11k outer acoustic warning rings around Galați, Tulcea, Brăila, and Sulina ports.
  3. **Phase 3 — European Non-Dilutive Scale-Up:** **UCPM KAPP** (90% EU funding, up to €1M, Priority 2 *"early warning to early action"*, ≥3 partners incl. civil protection authority) + EU Drone Action Plan **COM(2026) 81** (€250M border surveillance call) + NATO DIANA future cycles.

### Slide 10 — The Honest Next Step & Closing Ask (`2:45 – 3:00`, 15 s)
- **Visual:** 90-day post-hackathon validation roadmap + QR code to repo / offline console screenshot.
- **Key Line:** *"Distance between poles squares the budget — and field acoustic propagation is our biggest honest unknown. Our very first step after this hackathon is not another PCB spin: it is a **field measurement campaign** with a piston-engine acoustic source along Isaccea–Tulcea in real wind and rain, alongside an **ANSPDCP DPIA pre-consultation** with ISU Tulcea."*
- **Closing Callout:** *"OrbWeaver: solar-autonomous, privacy-by-design, space-anchored civil resilience on the Danube."*

---

## 3. Jury Q&A Cheat Sheet (Anticipated Hard Questions)

1. **"How many false alarms per day will you send to ISU?"**
   - We report **false alarms per node per hour and per county per day at a stated detection probability**, never headline "accuracy". At 1% FPR per 1 s window, a single node fires 36 false alarms/hour. OrbWeaver prevents alert fatigue via multi-stage gating: persistence (e.g., ≥20/30 s), ≥2–3 node rectilinear track at 40–55 m/s, CORINE road/water masks, ADS-B/AIS filtering, and mandatory human T3 confirmation.
2. **"Why not just buy Sky Fortress?"**
   - Sky Fortress is combat-proven and already piloted in Lithuania — we respect its signature libraries. Our wedge is not beating their unit price; it is **ultra-low power (~0.25 W) winter solar autonomy without cellular coverage** in the Danube Delta, **GDPR privacy-by-design** (zero raw audio), **Copernicus EO false-alarm masks**, and **civil ISU/CJSU last-mile decision support** mounted on existing municipal/siren masts.
3. **"Does Galileo OSNMA stop Russian GNSS jamming in Tulcea?"**
   - **No — and we state that openly.** OSNMA authenticates navigation messages and timestamps and flags crude spoofing, but cannot stop RF jamming or meaconing/replay. Because acoustic TDoA only needs ≤ 1 ms (vs. 30 ns PPS), we mitigate jamming via cheap **TCXO holdover** (0.5–2 ppm → 30 min–3 h) and **LoRa time beacons** (~15 µs) from elevated anchor gateways — and nodes double as ground-level GNSS interference monitors (AGC + C/N0) for Tulcea/Galați.
4. **"How do you survive GDPR after Saint-Étienne (2019) and Antwerp (2025)?"**
   - Both projects failed because they captured/transmitted intelligible human speech without an adequate legal basis. OrbWeaver never persists or transmits raw audio (verifiable firmware + strict schema rejection of `raw_audio`), decimates spectra below speech intelligibility, places poles away from residential windows, operates under ISU's life-safety mandate (Law 481/2004 art. 40), and requires a formal DPIA + ANSPDCP consultation before pilot deployment.
5. **"Why can't OrbWeaver trigger RO-ALERT directly?"**
   - Under Romanian Law 481/2004 art. 40 and OUG 46/2019, public alerting belongs exclusively to DSU/IGSU based on MApN inputs. Direct automated triggering would be both illegal and dangerous given existing RO-ALERT fatigue after the May 2026 Galați strike. OrbWeaver feeds signed, auditable intelligence to `ISU_DISPATCH`, `CJSU`, and `MAPN_LIAISON`, with a mandatory human `CONFIRM` gate for `T3`.
6. **"Can your network detect small FPV quadcopters or jet-powered Geran-3 drones?"**
   - **No — explicitly out of scope.** Quiet quadcopters are acoustically detectable only at ~200–300 m (requiring 12.8–18.5 nodes/km², €6.3k–9.1k/km² — only viable for tight point-defence like Zvook), and jet-powered Geran-3 drones produce a broadband hiss at 300–600 km/h rather than a piston harmonic comb. OrbWeaver is scoped honestly to loud piston-engine Shahed-136 / Geran-2 threats.
7. **"Isn't ~$40 per node unrealistic?"**
   - Yes if quoted for a deployed system! ~$27–30 (~€24–26) covers **only the core electronics at 1,000+ volume without OSNMA** (ESP32-S3, MEMS replacement for LTB ICS-43434, RAK3172 LoRa, MAX-M10S GNSS). Once you add winter solar + LiFePO4, IP67 housing, installation labor, gateways, and 3-year maintenance, a realistic node is **~€215 installed** and **~€493 3-year TCO**.
8. **"How did you validate your classifier without real Shahed battlefield audio?"**
   - We did **not** commit third-party Shahed YouTube rips, DroneAudioDataset (forbids security/military use), or ESC-50 (CC BY-NC). Our prototype classifier is trained strictly on **team-recorded lab clips** played through a large speaker into our mic, evaluated with **session-level splits** to prevent leakage, and permanently flagged `lab_only: true` (*nevalidat pe teren*). Real field libraries require an authorized ISU/MApN test campaign.

---

## 4. Guardrail & Forbidden-Claims Self-Audit (`AGENTS.md` §4.8)

- [x] **No ns-level sync overclaim:** States ≤ 1 ms requirement (100 µs target); 30 ns PPS used for holdover margin.
- [x] **No OSNMA anti-jamming claim:** Explicitly states OSNMA authenticates nav/time data and flags crude spoofing, does NOT stop jamming or meaconing/replay.
- [x] **No "vehicles lack harmonics" claim:** Explicitly explains I4 engines (2,000–3,000 rpm), boats, and mopeds produce harmonics in 120–900 Hz; relies on f0 stability, Doppler, tracks, and EO masks.
- [x] **No Kinéis real-time alert claim:** Kinéis limited strictly to health, tamper, and evidence telemetry (minutes / max ~15 min latency, 19-byte payloads).
- [x] **No outdated Sky Fortress phone claim:** Explicitly cites Gen 3 dedicated custom hardware on cellular networks.
- [x] **No field Shahed recognition claim:** Explicitly labeled lab separation on team-recorded clips (`lab_only: true`), unvalidated in the field.
- [x] **No RO-ALERT integration claim:** Strictly internal ISU/CJSU + MApN liaison decision support; DSU/IGSU decides on RO-ALERT.
- [x] **No unqualified $40 node claim:** Always distinguishes electronics-only at volume (~$27–30) from complete BOM (€110), installed (€215), and 3-yr TCO (€493).
- [x] **Product Name & OPSEC:** Uses **OrbWeaver** everywhere; all node coordinates strictly illustrative (`HYPOTHETICAL`); internal console framing only.
