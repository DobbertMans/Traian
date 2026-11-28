# OrbWeaver Threat Model (Gate 2)

> **Owner:** `P5` (Denisa) · **Status:** Gate 2, 2026-11-29 · **Scope:** demo prototype + intended production design.
> **Synced with:** `D-17` (uplink MAC and keys), `D-18` (tamper and `ZONE_MUTE`), `D-25` (`GET /api/osnma/demo`), and the merged backend (`backend/src/security.rs`, `backend/src/integrity.rs`).
> **Ground truth:** `docs/research/` (read-only). Every unvalidated figure below is marked **(estimate)**.
> **Companion files:** `content/security/security.json` (Romanian UI copy), `docs/security/jury_qa.md` (jury answers), `docs/legal/gdpr_dpia_outline.md` (privacy), `docs/legal/institutional_mapping.md` (law and procurement), `contracts/` (frozen DTOs).

---

## 1. Scope and assumptions

OrbWeaver is a passive acoustic sensor network that gives **decision support** to ISU/CJSU dispatch and the MApN liaison officer. It does not issue public warnings. This threat model covers two configurations, and every threat states which one it applies to:

| Configuration | Node | Transport | Timing | Provenance in UI |
| :--- | :--- | :--- | :--- | :--- |
| **Demo (Gate 1–3)** | Grove Beginner Kit (Seeeduino Lotus) or laptop mic | USB serial, 500,000 baud | Laptop clock | Transport and GNSS are `HYPOTHETICAL` |
| **Production (target)** | ESP32-S3 + MEMS mic + GNSS, solar | LoRa EU868 star to high gateways; Kinéis for health/tamper telemetry | Galileo PPS + TCXO holdover + gateway LoRa beacons | Real |

Assumptions:
- The backend and console run on an **internal ISU/CJSU network**, not on the public internet.
- Node positions in this repository are illustrative (`position_provenance: "HYPOTHETICAL"`, `D-10`).
- The demo backend listens on `127.0.0.1:8787` only. `contracts/api.yaml` declares `security: []` for the localhost demo and documents a production-only `productionMtlsAndMfa` scheme (mTLS for gateway and dispatch links, MFA for operators). No authentication is acceptable for the demo and **not** for production (see TM-11).
- **Key handling (`D-17`):** the backend holds one fleet master key, read from `ORBWEAVER_FLEET_KEY_HEX` or generated at random on each start. Nothing secret is committed. Each node key is `HMAC(master, "orbweaver/node-key/v1" ‖ node_id)`. In production a node is provisioned with **its own derived key only**; the master key never leaves the backend (`D-26`).

## 2. Assets

| ID | Asset | Why it matters |
| :--- | :--- | :--- |
| A1 | Integrity of detections and tiers (`T0`–`T3`) | A false or suppressed detection misleads dispatch. |
| A2 | Availability of the node → backend link | Silence during a raid is the worst outcome. |
| A3 | Fleet master key (backend only) and per-node derived keys | The master key forges any node; one node key forges only that node. |
| A4 | Node timing (≤ 1 ms inter-node, target 100 µs) | TDoA localisation depends on it. |
| A5 | Privacy of people near nodes | Public-space sound capture is personal-data territory (Saint-Étienne 2019, Antwerp 2025). |
| A6 | Real sensor locations and the exposed-objectives list | Reveal coverage gaps and target lists (OPSEC). |
| A7 | Operator decisions and audit trail | Accountability for `T3` confirmations. |
| A8 | Firmware and build pipeline | A modified build could record audio or leak keys. |

## 3. Data flow and trust boundaries

```
 [Acoustic node]  ──(B1: radio / USB)──▶  [Gateway]  ──(B2: backhaul)──▶  [Backend, internal ISU net]
   mic → FFT                                 OSNMA (anchor)                 verify HMAC + counter
   tamper sensors                            LoRa time beacons              correlate, tier T0–T2
   HMAC-SHA256 sign (own key only)                                          │
                                                                            ▼ (B3: internal web)
                                                              [Console: ISU / CJSU / MApN liaison]
                                                               human CONFIRM → T3
                                                                            │
                                                                            ▼ (B4: organisational)
                                                     ISU / DSU / IGSU decide on notification,
                                                     warning, RO-ALERT, sirens (outside OrbWeaver)
```

- **B0 (physical):** the node enclosure on a pole or siren mast. Anyone can reach it.
- **B1 (radio):** LoRa EU868 is licence-exempt shared spectrum (ANCOM Decision 311/2016). Treat it as hostile: anyone can transmit, record and replay.
- **B2 (backhaul):** gateway to backend. Production must use an authenticated, encrypted channel **(estimate: mTLS or VPN)**.
- **B3 (console):** internal web UI. Must require operator authentication in production.
- **B4 (institutional):** OrbWeaver's output stops at a human. It has no technical path to RO-ALERT or sirens (recipient enum is `ISU_DISPATCH | CJSU | MAPN_LIAISON`, `D-04`).

## 4. Adversaries

| ID | Adversary | Capability | Likely goal |
| :--- | :--- | :--- | :--- |
| ADV-1 | State actor conducting the drone raid | Airborne, shipborne or cross-river EW; GNSS jamming/spoofing; reactive SDR jamming of EU868 | Blind or confuse the network during a raid |
| ADV-2 | Local saboteur / thief | Physical access to a pole, basic tools | Destroy, steal or open a node; extract keys |
| ADV-3 | Prankster / disinformation actor | SDR, speaker, web skills | Trigger false alarms, discredit the system |
| ADV-4 | Insider or careless operator | Console access | Wrong `T3` confirmations, data leaks |
| ADV-5 | Privacy-curious party (incl. regulator test) | Requests, audits, hardware analysis | Show the network can capture speech |

Context from research: GNSS interference over the Tulcea–Babadag–Galați–Brăila corridor is documented repeatedly in 2024–2025, though almost all evidence comes from aircraft, ships and a balloon, not ground receivers. Distant jammers (Crimea, ~300 km) are below the radio horizon of ground nodes, so ground-level outages need **local** sources (airborne, shipborne, or across the Danube, 1–10 km from Isaccea/Galați). Expect intermittent jamming **correlated with raids** (`sincronizare_comunicatii.md` §4).

## 5. Threat register

STRIDE key: **S** spoofing, **T** tampering, **R** repudiation, **I** information disclosure, **D** denial of service, **E** elevation of privilege.

| ID | Threat | STRIDE | Assets | Mitigation (production) | Demo evidence (`security_event.kind`) | Residual risk |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TM-01** | RF jamming of LoRa EU868 (wideband or reactive SDR) | D | A2 | Heartbeat loss is itself an alarm ("silence is a signal"). Star topology to several high gateways. Alerts on low SF and the 10% P sub-band (869.4–869.65 MHz). Health and tamper telemetry over Kinéis (minutes of latency, 19-byte payloads, so never real-time alerts, `D-09`). The acoustic sensing itself is passive and hard to detect or jam (NATO JALLC, Jan 2026). | `ZONE_MUTE` (USB unplug: no valid frame for ≥ 2 s, `D-18`), `RF_JAMMING` (simulated) | High during a determined local jam: alerts are delayed, but the outage is visible to dispatch, not silent. |
| **TM-02** | Forged uplink (attacker injects fake detections) | S, T | A1 | Per-node derived key. HMAC-SHA256 over `node_id ‖ 0x00 ‖ frame_counter (u32 LE) ‖ payload`, truncated to 8 bytes (64-bit tag), constant-time verify (`D-17`). The `0x00` separator and the counter inside the MAC stop a payload being moved to another node or counter. The MAC is checked **before** the counter, so a forgery can never advance ("burn") a node's counter. Online brute force of a 64-bit tag is impractical within EU868 duty-cycle limits **(estimate)**. | `SIGNATURE_INVALID` via `/api/demo/inject` `FORGED_MESSAGE`, run through the real verifier (transport `HYPOTHETICAL`) | Low, unless a key is stolen (TM-04). |
| **TM-03** | Replay of a captured valid message | S, T | A1 | Monotonic `u32 frame_counter` inside the MAC input; the backend keeps the last accepted counter per node and rejects `counter ≤ last` after a valid MAC (`D-17`). The serial `seq` (`u16`, wraps at 65,535) is transport framing only and is **not** a security control. | `REPLAY_REJECTED` via `REPLAY`, run through the real verifier | Low in the demo. **Production gap:** the last-accepted counter lives in memory. With the default random key per start, old messages fail the MAC after a restart, so the gap is closed by accident. With a fixed `ORBWEAVER_FLEET_KEY_HEX`, a message captured before a restart would be accepted once after it. Production must persist counters (or rotate keys on restart). Owner `P2`. |
| **TM-04** | Physical tamper, theft or capture of a node | T, I | A2, A3 | Live kit (`D-18`): firmware `STATUS.flags` bit 0/1 **or** backend jolt detection, `|a − baseline| > 350 mg` with a ~5 s EMA baseline frozen during a jolt and a 3 s hold-off (one event per tap; slow tilt and drift do not alarm). Enclosure light check (A6). On tamper: event to console; in production, node excluded from TDoA and its key revoked. Unique derived key per node, master key never on a node, limits the blast radius to one node. Production: flash readout protection / secure key storage on the MCU **(estimate)**. Prefer siren masts or municipal poles over isolated masts. | `TAMPER` (board tap), `NODE_EXCLUDED` | Medium: a skilled attacker with time may still extract a key. Annual hardware loss of 10–15% from theft, lightning and water is budgeted (`costuri_noduri_retea.md`). |
| **TM-05** | GNSS jamming at nodes | D | A4 | TDoA needs ≤ 1 ms (target 100 µs), not sub-microsecond, so nodes ride out jamming on TCXO holdover plus gateway LoRa time beacons. Gateway with a better oscillator or wired backhaul acts as the cluster's time anchor. Nodes log AGC and C/N0 as jamming indicators. | `GNSS_ANOMALY` (simulated) | Low to medium: depends on holdover drift over long outages. |
| **TM-06** | GNSS spoofing or meaconing | S, T | A4 | Position-hold consistency checks on fixed nodes (a fixed node that "moves" is spoofed). Galileo OSNMA on anchor gateways authenticates navigation data and time stamps and flags crude synthetic spoofing. Spoofing is largely common-mode across nodes 3–4 km apart, so its effect on time *differences* is small. | `GNSS_ANOMALY` → `NODE_EXCLUDED`; `GET /api/osnma/demo` (`D-25`) verifies a committed public Galmon / ICD test vector for anchor gateways `N01`, `N04`, `N07`, `N10`, and the contract forces `protects_against_jamming: false` and `protects_against_meaconing: false` | Medium: meaconing and time-manipulation attacks have passed OSNMA checks (arXiv 2501.09246), so OSNMA is one signal among several, not a shield. |
| **TM-07** | Acoustic decoy (speaker playing engine sound, or a different aircraft) | S | A1 | No single-node `T2+`. Multi-node track consistency (stationary-source rejection, 30–70 m/s track speed check). Physical features shown separately (f0, harmonic count, f0 stability/Doppler). `T3` needs a human. | Demo uses speaker-played lab clips, labelled `HYPOTHETICAL` | Medium: the classifier is lab-only (`lab_only: true`) and unvalidated in the field. |
| **TM-08** | Attempt to push OrbWeaver into public alerting (automation abuse, misconfiguration) | E | A1, A7 | `RO_ALERT` is not a valid recipient in schema or Rust types. `T3` requires `POST /api/alerts/{id}/decision` with `decision: "CONFIRM"`. No siren interface exists in the codebase. | Invalid fixtures `alert_ro_alert_recipient.json`, `alert_t3_without_decision.json` fail validation | Low. |
| **TM-09** | Privacy leakage: raw audio or speech leaves the node or is stored | I | A5 | FFT on the node; only 512 decimated bins (~7.8 Hz/bin) plus features leave it. `deny_unknown_fields` / `additionalProperties: false` reject `raw_audio`. Backend never persists audio by default. Git leak-guard blocks audio outside `audio_lab/committed/`. See DPIA for the speech-reconstruction test. | Invalid fixture `spectrum_raw_audio_field.json` fails validation | Medium until the reconstruction test is done (DPIA §6). In the demo, raw samples cross USB into laptop RAM; this is inside the demo "node" boundary and is never persisted or streamed. |
| **TM-10** | OPSEC: disclosure of real sensor locations or the objectives list | I | A6 | Illustrative positions only; console framed as internal ISU/CJSU tool; no public tiles or public tracker. Real deployments: access-controlled, likely classified objective list **(estimate)**. | All nodes `HYPOTHETICAL` | Low in the repo; real-world handling is the controller's job. |
| **TM-11** | Compromise of backend, API or console | S, T, E | A1, A7 | Production: operator authentication (OIDC or mTLS **(estimate)**), TLS on B2/B3, internal network only, role separation for `T3`. Demo: localhost bind only. | n/a (demo API has no auth) | **Accepted for the demo:** `security: []` on localhost; production design documented as `productionMtlsAndMfa` in `contracts/api.yaml`. Must be implemented before any field pilot. |
| **TM-12** | Repudiation of `T3` decisions | R | A7 | Every decision logged with pseudonymous `operator_id`, timestamp and note; append-only audit log **(estimate: production)**. | Demo operator ID `ISU-TL-OP-DEMO` | Low. |
| **TM-13** | Malicious or modified firmware (records audio, leaks keys) | T, I | A5, A8 | Signed firmware and an auditable, reproducible build that **cannot** store or transmit audio; a regulator-checkable claim (DPIA). Radio devices with internet connectivity fall under the RED cybersecurity delegated act / EN 18031 from 1 Aug 2025 **(estimate, not verified)**. | n/a | Medium until signed builds exist. |
| **TM-14** | Licence contamination of training/demo audio | (legal) | A1 | Audio licence firewall: no third-party Shahed recordings, no DroneAudioDataset, no ESC-50. Team clips < 1 MB, registered in `audio_lab/clips_manifest.json`. | CI leak-guard | Low. |

## 6. Live demo security choreography

These map one-to-one to `/api/demo/inject` (`DemoInjectRequest.kind`) and the 60-second demo, step 4 in `AGENTS.md` §1.

| Action on stage | Inject kind | Expected `security_event.kind` | Provenance shown |
| :--- | :--- | :--- | :--- |
| Tap the Grove board | real accelerometer (jolt > 350 mg), or inject `TAMPER` | `TAMPER` (one event per tap, 3 s hold-off) | `OBSERVED` (real sensor) |
| Unplug USB | real watchdog (no valid frame for ≥ 2 s), or inject `ZONE_MUTE` | `ZONE_MUTE`; `N07` `link: MUTE`, back to `OK` on re-plug | `OBSERVED` |
| Send a forged message | `FORGED_MESSAGE` | `SIGNATURE_INVALID` | `HYPOTHETICAL` (simulated LoRa) |
| Replay a captured message | `REPLAY` | `REPLAY_REJECTED` | `HYPOTHETICAL` |
| Show Galileo OSNMA | `GET /api/osnma/demo` | `status: VERIFIED` on a public test vector; jamming and meaconing protection shown as `false` | `OBSERVED` (public vector), receiver not in kit |

Presenter line (Romanian, for `P6`): «Bat în placă: sabotaj detectat. Scot cablul: în două secunde, zonă mută. Trimit un mesaj fals și unul reluat: ambele respinse.»

Not in the demo: `NODE_EXCLUDED`, key revocation and `RF_JAMMING` exist in the contract enum and the fixtures, but the backend does not raise them live yet. Say "in production" when you mention them.

## 7. Honest scope (what we do not claim)

To stay inside `AGENTS.md` §4.8, our security story says:
- Galileo OSNMA **authenticates navigation data and time stamps and flags crude spoofing**. It is not presented as a defence against jamming or meaconing/replay. Resilience under jamming comes from holdover + LoRa time beacons.
- Acoustic TDoA needs **≤ 1 ms** sync (target 100 µs); wind and sound speed dominate errors.
- Kinéis carries **node health, tamper and evidence telemetry only**, never real-time alerts.
- OrbWeaver **feeds ISU/CJSU dispatch**; DSU/IGSU send RO-ALERT based on MApN information.
- Classification is **laboratory separation of team-recorded clips**, unvalidated in the field.
- In the demo, LoRa, GNSS/PPS and the second node are simulated and labelled as such.

## 8. Status of Gate 1 open items, and what is still open

| # | Item | Status |
| :--- | :--- | :--- |
| 1 | `[P5]` `docs/security/jury_qa.md` | **Done** (Gate 2). |
| 2 | `[P2]` HMAC input layout, constant-time compare | **Closed by `D-17`:** `node_id ‖ 0x00 ‖ frame_counter (u32 LE) ‖ payload`, `verify_truncated_left`. `D-19` (P5's earlier assumption) is superseded on the layout. |
| 3 | `[P2]` Tamper threshold and heartbeat timeout | **Closed by `D-18`:** 350 mg jolt vs EMA baseline, 3 s hold-off; `ZONE_MUTE` after 2 s with no valid frame. |
| 4 | `[P1]` `security: []` in `contracts/api.yaml` | **Closed:** kept for localhost; `productionMtlsAndMfa` documented. |
| 5 | `[P2]` Persist last-accepted counters across restarts (TM-03) | **Open** (production). |
| 6 | `[P2]` Raise `NODE_EXCLUDED` after `TAMPER` / `GNSS_ANOMALY` | **Open** (nice to have; demo says "in production"). |
| 7 | `[P1]` `contracts/fixtures/security_events.json` still says "> 1.8 g" and "> 5 s" | **Open:** update to 350 mg and 2 s to match `D-18`. |
| 8 | `[P5]` RED / EN 18031 and Law 333/2003 (security-system installer licensing) | **Open:** unverified in research; listed in `docs/legal/institutional_mapping.md` §9. |

## 9. Sources

All from `docs/research/` (read-only):
- `notes/sincronizare_comunicatii.md` §2–§5: holdover, OSNMA scope, Tulcea/Galați interference evidence (Spire, Sep 2025), EU868 duty cycle.
- `notes/galileo_tech_feasibility.md` §1: OSNMA mechanism and limits (GSC FAQ; arXiv 2501.09246).
- `notes/demo_kit_fezabilitate.md`: tamper sensors on the Grove kit, OSNMAlib on public data.
- `notes/urechea.md` §6: NATO JALLC (Jan 2026) on acoustic networks: passive and hard to jam, but vulnerable to decoys and cyberattack.
- `notes/costuri_noduri_retea.md`: maintenance and theft replacement assumptions.
- `notes/fezabilitate_institutionala_legala.md` §1, §6: Law 481/2004 art. 40, ANCOM 311/2016, OPSEC inferences.
- `Urechea cercetare aprofundată.md`: costs (NEO-F10T vs MAX-M10S), holdover drift (1 ppm TCXO ≈ 1 ms in ~17 min), radio horizon (~29 km), Kinéis latency.
- Repository: `DECISIONS.md` `D-17`, `D-18`, `D-25`; `backend/src/security.rs`; `backend/src/integrity.rs`; `contracts/schemas/osnma_demo.schema.json`.
