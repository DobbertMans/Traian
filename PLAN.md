# PLAN.md — OrbWeaver Execution Plan & Acceptance Gates

## Current State

- **Date / Time (EET):** 2026-11-29 ~01:50 EET
- **Current Milestone:** Gate 2 — Core Features & Guardrails (`P1` scrollytelling + OSNMA UI ready; `P2`–`P6` executing Gate 2 in parallel)
- **Next Gate:** Gate 2 — Core Features & Guardrails (Deadline: **Sun 29 Nov 2026 10:00 EET**; Stop-Loss **Sun 03:00 EET**)
- **Hard Submission Freeze:** Sun 29 Nov 2026 **14:30 EET** (TAIKAI hard deadline 15:00; pitches start 15:05)
- **Station Progress:**
  - `P1` (Alex — Architect + Frontend): `[x]` Gate 0 & Gate 1 complete; `[x]` Gate 2 Scrollama scrollytelling (`story.json` + `security.json`), animated 50 m/s drone pass, `OsnmaCard` (`GET /api/osnma/demo` + offline vector), and live backend controls merged (#9)
  - `P2` (Guriță — Rust Backend & DSP): `[x]` Gate 1 merged; Gate 2: `[x]` HMAC-SHA256 + anti-replay, tamper & `ZONE_MUTE` merged (#4); `[x]` explainable lab classifier (P3-parity features, physics baseline + P3 `lab-v0.2` logreg via `--model`), T0–T3 tier engine (stationary rejection, 30–70 m/s CPA track, ETAs, T3 operator gate), offline OSNMA `GET /api/osnma/demo`, hybrid `--source mic --port` (`D-26`) ready on PR #11
  - `P3` (Adelina — Firmware & Audio Lab): `[~]` Gate 1/2 firmware (`orbweaver_node.ino` + host C++ tests), `bench_test_report.md` (`HYPOTHETICAL` simulation + Stop-Loss provisional `mic` primary-source decision), 6 committed `<1 MB` team proxy clips (`clips_manifest.json`), `features_session_split.csv` (36 clips, 4 disjoint sessions), and `eval_classifier.py` → `confusion_matrix.json` (94.44% held-out val accuracy, exported model for `P2`) delivered on `feat/p3-gate2-bench-and-clips`; physical Seeeduino Lotus flash + live speaker `OBSERVED` bench/clip capture pending physical kit connection
  - `P4` (Tzu — EO / GIS Pipeline): `[x]` Gate 1 merged (#7); `[x]` Gate 2 `landcover_masks.geojson` (real EEA CLC 2018 100 m / 25 ha MMU, 181 polygons, Ukraine `-128` nodata honestly omitted), `los_screen.geojson` (30 m Copernicus DEM Măcin–Babadag proxy de linie de vedere, 65.2% shadow), `corridor.geojson`, `nodes_illustrative.geojson` (12 OPSEC nodes), `drone_track_replay.geojson` complete on `feat/p4-gate2-eo-layers` (total `data/processed/geo/` = 2.00 MB / 10 MB limit)
  - `P5` (Denisa — Security & Legal/GDPR): `[x]` Gate 1 merged (#5); `[x]` Gate 2 `docs/legal/institutional_mapping.md` + `docs/security/jury_qa.md` (12 Q&A) + `security.json` v0.3.0 and `threat_model.md` synced to `D-17`/`D-18`/`D-25` (PR `feat/p5-gate2-legal-qa`); `[x]` **demo sprint (cross-lane, needs `P1` approval)** on `feat/p5-demo-sprint`: wideband/latched classifier `D-36`, `POST /api/sensitivity` `D-37`, 30 nodes + regional basemap `D-38`, single-page scrollytelling `D-39`, `security.json` v0.4.0
  - `P6` (Ionuț — Pitch, Story & TAIKAI): `[x]` Gate 1 `content/story/story.json` + `pitch/deck_outline.md` + `docs/taikai/submission_draft.md` complete; `[ ]` Gate 2 final copy, business case polish & 3-min script
- **Active Blockers:** None (research folder `docs/research/` verified present on `main`).

---

## Stop-Loss Rule (Sun 29 Nov 2026 03:00 EET)

> **CRITICAL CHECKPOINT — Sun 03:00 EET:**
> If the core end-to-end vertical slice (**Grove kit or laptop mic → Rust FFT → `/ws/live` WebSocket → live Tulcea map + spectrum + T0/T1/T2 alert**) is NOT working reliably by **03:00 EET**, IMMEDIATELY FREEZE all secondary scrollytelling polish (animated drone path extras, interactive siting simulator, extra map layers) and concentrate all engineering effort on the rock-solid **60-second live console demo** + offline fallback.

---

## Gate 0 — Day-0 Bootstrap (Target: Sat 19:30 EET)

- [x] `[P1]` Create governance suite: `AGENTS.md`, symlinks `CLAUDE.md -> AGENTS.md` & `GEMINI.md -> AGENTS.md`, `PLAN.md`, `DECISIONS.md`, `HANDOFF.md`, `WORKFLOW.md`, `README.md`, `.gitignore`
- [x] `[P1]` Freeze contracts: `contracts/schemas/*.schema.json` (JSON Schema 2020-12), `contracts/api.yaml` (OpenAPI 3.1), `contracts/serial_protocol.md`, `contracts/rust/` (`orbweaver-contracts`), `contracts/ts/`
- [x] `[P1]` Create deterministic valid & invalid fixtures (`contracts/fixtures/`, `contracts/fixtures/invalid/`, `ws_replay_drone_pass.jsonl`) and `data/processed/manifest.json`
- [x] `[P1]` Scaffold runnable skeletons: Rust `backend/`, React/Vite `frontend/`, Python `pipeline/`, Arduino `firmware/`, `audio_lab/`, `content/`, `docs/security/`, `docs/legal/`, `pitch/`, `docs/taikai/`
- [x] `[P1]` Implement `./tests/smoke_test.sh`, `tests/test_contracts_and_guards.py` (with `xfail` acceptance stubs), and `.github/workflows/ci.yml` — verify 100% green on `main`

---

## Gate 1 — Vertical Slice (Target: Sat 23:00 EET)

- [x] `[P2]` Implement Grove serial reader (500,000 baud, frame parser + CRC-8 per `contracts/serial_protocol.md`), 2,048-pt Rust FFT (`rustfft`) @ 8 kHz with de-mean + 512-bin decimation, rolling noise floor + `k·MAD` threshold, and live `/ws/live` streaming for `--source mock|grove|mic`
- [x] `[P1]` Wire `frontend/` MapLibre offline map (local GeoJSON + hillshade support), live 512-bin canvas spectrum (floor + threshold + clip badge), `VITE_MOCK=1` deterministic replay player, and Romanian honesty badges (Annex B7)
- [ ] `[P3]` Complete 20-min 200 Hz / 440 Hz bench test (decide primary live source: `grove` vs `mic`) and implement Arduino sketch (`firmware/orbweaver_node/orbweaver_node.ino`) with timer-driven 8 kHz A2 ISR ring buffer, 10 Hz `STATUS` (D6 button, A0 pot, A6 light, LIS3DHTR accel, temp/RH/pressure), and `0x10 ALERT` handler (OLED ≤ 2 Hz, LED D4, buzzer D5) — *firmware + host tests + bench CLI + provisional `mic` decision (`bench_test_report.md`, `D-26`) delivered; physical kit flash & `OBSERVED` 200/440 Hz speaker capture pending physical hardware*
- [x] `[P4]` Build Copernicus DEM GLO-30 hillshade (`tulcea_hillshade.png` + `.bounds.json`) and OSM `objectives.geojson` (schools, hospitals, town halls, ports, siren masts) in `data/processed/geo/` (each ≤ 2 MB)
- [x] `[P5]` Populate `content/security/security.json` skeleton (Romanian copy, schema-valid) and draft threat model (`docs/security/threat_model.md`) + GDPR/legal outline (`docs/legal/gdpr_dpia_outline.md` covering Saint-Étienne 2019, Antwerp 2025, Law 481/2004 art. 40)
- [x] `[P6]` Populate `content/story/story.json` skeleton (Romanian scrollytelling steps, schema-valid, zero forbidden claims) and pitch deck outline (`pitch/deck_outline.md`)

---

## Gate 2 — Core Features & Guardrails (Target: Sun 10:00 EET)

- [x] `[P3]` Record team audio clips through large speaker → Grove mic (ambient/clear, car/ground traffic, Shahed-like synthetic/propeller proxy), produce session-split feature CSVs and `audio_lab/clips_manifest.json` (< 1 MB per committed clip, zero restricted datasets) — *delivered 6 `<1 MB` team synthetic proxy clips (`HYPOTHETICAL`, registered in `clips_manifest.json`), 36-clip 4-session `features_session_split.csv`, and `eval_classifier.py` → `confusion_matrix.json` (`lab-v0.2-session-split`, 94.44% held-out val acc, exported model for `P2`); physical speaker→mic re-capture supported via `build_dataset.py --ingest-index` once kit is attached*
- [x] `[P2]` Implement lab classifier (`CLEAR / GROUND_TRAFFIC / DRONE` with `lab_only: true`, session-split confusion matrix logged), T0–T3 correlation & tier engine (stationary rejection, 30–70 m/s track check, T3 operator `CONFIRM` gate), HMAC-SHA256 + frame-counter anti-replay verification, tamper/`ZONE_MUTE` detection, and Galileo OSNMA verification demo endpoint (public Galmon / test vectors)
- [x] `[P4]` Deliver remaining EO/GIS products: `landcover_masks.geojson` (CLC 2018, 100 m / 25 ha MMU), `los_screen.geojson` (Măcin–Babadag proxy de linie de vedere), `corridor.geojson`, `nodes_illustrative.geojson`, `drone_track_replay.geojson` (total ≤ 10 MB, verified in `manifest.json`)
- [ ] `[P1]` Complete full scrollytelling narrative (Scrollama + map camera transitions driven by `content/story/story.json` & `content/security/security.json`), live console operator T3 decision workflow, security injection buttons (tamper, zonă mută, forged, replay), and `review`-merge all Gate 2 PRs — *single-page UI, map, spectrum and classifier work delivered cross-lane on `feat/p5-demo-sprint` (`D-36`–`D-39`); awaiting `P1` review/merge*
- [x] `[P5]` Finalize security copy/diagrams JSON, Law 481/2004 + OUG 46/2019 mapping, DPIA outline, and jury security/legal Q&A (`docs/security/jury_qa.md`)
- [ ] `[P6]` Finalize Romanian scrollytelling copy, business case / unit economics (grounded strictly in `docs/research/`), 3-min pitch script + 60-s live demo choreography

---

## Gate 3 — Feature Freeze & Offline Airplane-Mode Verification (Target: Sun 12:30 EET)

- [ ] `[P1]` Freeze features; verify every `data/processed/geo/` artifact in `manifest.json` has `REAL_PROCESSED` status, SHA-256 hash, license, and strict CI tests enabled
- [ ] `[P1][P5]` Live `--source mic` rehearsal of the D-36 classifier on stage hardware (speaker-replayed clip + presenter speaking over it; tune `k` with the console slider; re-calibrate in the room)
- [ ] `[P1][P2][P3]` Full **Airplane-Mode Rehearsal**: turn Wi-Fi OFF, boot backend + frontend from committed data, verify all 5 live-demo KPIs (live FFT + calibrate + pot threshold, clip classification, Tulcea map T0→T3 flow, tamper/mute/forged/replay rejections, `VITE_MOCK=1` fallback)
- [ ] `[P6][P3]` Record 60-second backup demo video in case of stage hardware/AV failure

---

## Gate 4 — Timed Pitch Rehearsal & Submission (Target: Sun 14:30 EET)

- [ ] `[P6][P1]` Run 2× timed 3-minute pitch rehearsals (including 60-s live demo + jury Q&A check against Forbidden Claims list)
- [ ] `[P6]` Publish TAIKAI submission (`docs/taikai/`), tag **Romania**, category **Challenge #2**, attach repo link, deck, and backup video by **14:30 EET** (hard deadline **15:00 EET**; local pitches **15:05 EET**)
