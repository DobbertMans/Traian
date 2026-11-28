# HANDOFF.md — Agent Shift-Change & Station Handoff Log

---

## Day-0 Bootstrap Handoff (`P1` — Sat 28 Nov 2026)

- **Branch / Commit:** `main` (Day-0 Bootstrap commit)
- **Completed:**
  - Governance & repo memory suite (`AGENTS.md`, symlinks `CLAUDE.md -> AGENTS.md` and `GEMINI.md -> AGENTS.md`, `PLAN.md`, `DECISIONS.md`, `HANDOFF.md`, `WORKFLOW.md`, `README.md`, `.gitignore`).
  - Frozen contracts: 13 JSON Schema 2020-12 files in `contracts/schemas/`, `contracts/api.yaml` (OpenAPI 3.1), `contracts/serial_protocol.md`, `contracts/rust/` (`orbweaver-contracts` crate with `#[serde(deny_unknown_fields)]`), `contracts/ts/index.ts`.
  - Deterministic valid fixtures (`contracts/fixtures/`, including 90-second `ws_replay_drone_pass.jsonl` and `geo_stub.geojson`) + 6 negative guardrail fixtures (`contracts/fixtures/invalid/`).
  - `data/processed/manifest.json` with SHA-256 tracking and offline `data/processed/geo/geo_stub.geojson`.
  - Runnable skeletons for `backend/` (Rust axum + `/ws/live` mock replay), `frontend/` (React + TypeScript + Vite + offline MapLibre + spectrum canvas + Vitest), `pipeline/` (Python + pytest/ruff), `firmware/` (Seeeduino Lotus sketch skeleton), `audio_lab/`, `content/story/`, `content/security/`, `docs/security/`, `docs/legal/`, `pitch/`, `docs/taikai/`.
  - Automated CI (`.github/workflows/ci.yml`), `./tests/smoke_test.sh`, and `tests/test_contracts_and_guards.py` (with `xfail` acceptance stubs for `P2`–`P6`).
- **Ready for Parallel Gate 1 Kickoff (Deadline: Sat 23:00 EET):**
  - `P2` (`backend/`): Implement serial reader (`contracts/serial_protocol.md`), 2,048-pt Rust FFT (`rustfft`), noise-floor/MAD threshold, `--source grove|mic|mock` live streaming.
  - `P3` (`firmware/`, `audio_lab/`): Run 20-min 200/440 Hz bench test (decide `grove` vs `mic`) and implement 8 kHz timer ISR streaming sketch.
  - `P4` (`pipeline/`, `data/processed/geo/`): Generate Copernicus DEM GLO-30 hillshade (`tulcea_hillshade.png` + `.bounds.json`) and OSM `objectives.geojson`.
  - `P5` (`content/security/`, `docs/security/`, `docs/legal/`): Populate `security.json`, threat model, and GDPR/Law 481/2004 outline.
  - `P6` (`content/story/`, `pitch/`, `docs/taikai/`): Populate `story.json` scrollytelling steps and pitch deck outline.
  - `P1` (`frontend/`): Upgrade map + spectrum console + Scrollama narrative and run `review` on incoming PRs.
- **Gotchas / Notes:**
  - `docs/research/` is already committed and verified present — read-only, do not rename any files inside it.
  - Check local Python `uv` installation on workstations (`brew install uv` if missing); `./tests/smoke_test.sh` supports `uv` when present and falls back to workspace Python/venv cleanly.

---

## Shift Handoff — [Station P5, cross-lane demo sprint] (2026-11-29 01:50 EET)

- **Branch:** `feat/p5-demo-sprint` (from `origin/main` @ `daf8411`)
- **Open PR:** see `gh pr list --head feat/p5-demo-sprint` (opened at end of this shift)
- **Cross-lane updates (explicit handoff — `P1` approval required before merge):**
  - `P2` `backend/`: `dsp.rs` (80–3500 Hz gate, floor gate, adaptive resampler), `classifier.rs` (comb + persistence gate + tracker + hysteresis), `live.rs` (classify every frame with calibrated floor, pot take-over), `lib.rs` (`POST /api/sensitivity`), tests `team_clips.rs` + updated `api_smoke.rs`, `gate2_flow.rs` (30 nodes / 10 anchors).
  - `P1` `contracts/`: additive `SensitivityRequest` in `api.yaml`, `contracts/rust`, `contracts/ts` + contract tests; `contracts/fixtures/nodes.json` (N13–N30), `osnma_demo.json` anchor list; `tests/test_contracts_and_guards.py` (node count from fixture, basemap, `/api/sensitivity` path).
  - `P4` `pipeline/` + `data/processed/geo/`: `illustrative_layers.py` (dynamic OPSEC notice, anchor ids), new `regional_basemap.py` + `cli basemap`, regenerated `nodes_illustrative.geojson`, new `regional_basemap.geojson`, `manifest.json` SHA-256 entries, tests.
  - `P1` `frontend/`: single-page `App.tsx`, `TulceaMap.tsx`, `LiveSpectrum.tsx`, `ClassificationCard.tsx`, `ScrollytellingView.tsx`, data loaders, CSS, `index.html` favicon, tests.
  - `P5` own lane: `content/security/security.json` v0.4.0 (anchor list; OSNMA demo described as a synthetic ICD-structured vector per `D-33`).
- **Completed This Shift:** `D-36` wideband + latched classifier, `D-37` sensitivity slider API, `D-38` 30 nodes + regional basemap, `D-39` single-page scrollytelling.
- **Current Test / Smoke Status:** `./tests/smoke_test.sh` green locally (Rust fmt/clippy/test, contracts + guards, pipeline ruff/pytest, frontend lint/test/build).
- **Next 3 Concrete Steps (with Explicit Owners):**
  1. `[P1]` Review the cross-lane PR (lanes above), merge, and decide whether `HONESTY_LABELS.osnma` ("…date publice Galmon…") should be reworded to match `D-33` (synthetic vector) — contract label, P5 did not change it.
  2. `[P1][P5]` Stage rehearsal with `--source mic`: calibrate in the room, play the drone clip from a speaker, talk over it, tune `k` with the console slider.
  3. `[P6]` Optional: point story chapter 6 (`highlight_anchor_gateways`) at the 10 anchors / a regional camera now that the map zooms out.
- **Gotchas / Pitfalls Discovered:**
  - The workstation had no `cargo`/`node`/`uv` on PATH; installed via Homebrew (`/opt/homebrew/bin`).
  - MapLibre's style-loaded check is false while any GeoJSON source is re-processing and `once("load")` never fires again — use the `whenReady` helper in `TulceaMap.tsx`.
  - `contracts/fixtures/osnma_demo.json` says `provenance: OBSERVED` while the backend returns `HYPOTHETICAL` (`D-33`) — left for `P1`.
  - Natural Earth downloads for `pipeline basemap --ne-dir` are not committed (inputs only); the clipped output is.

---

## Reusable Shift-Change Template (Copy When Hitting 80–90% Context / Token Quota)

```markdown
## Shift Handoff — [Station P<N>] ([YYYY-MM-DD HH:MM EET])

- **Branch:** `feat/p<N>-<topic>`
- **Latest Commit SHA:** `<sha>`
- **Open PR:** `#<number>` (or `Not yet created — reason`)
- **Completed This Shift:**
  - [x] ...
- **In Progress (Exact File Paths & Line Numbers):**
  - `path/to/file.rs:120-185` — ...
- **Current Test / Smoke Status:**
  - Passing: ...
  - Failing: ... (exact error summary)
- **Next 3 Concrete Steps (with Explicit Owners):**
  1. `[P<N>]` ...
  2. `[P<N>]` ...
  3. `[P1]` ...
- **Gotchas / Pitfalls Discovered:**
  - ...
```
