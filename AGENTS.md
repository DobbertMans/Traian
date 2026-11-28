# AGENTS.md — OrbWeaver Canonical Engineering Law

> **Canonical Law** for `DobbertMans/Traian` (**OrbWeaver** — 12th CASSINI Hackathon, Romania / ROTSA, Challenge #2 "Space-enabled crisis response and civil resilience" + Challenge #1 cybersecurity component).
> `CLAUDE.md` and `GEMINI.md` are symlinks to this file. Every AI coding agent (`P1`–`P6`) and human contributor MUST obey this document verbatim.

---

## 1. Mission, Anchor Demo Scope & Offline Reproducibility

- **Product:** **OrbWeaver** — a low-cost, solar-powered acoustic sensor network that detects low-flying piston-engine attack drones (Shahed-136 / Geran-2 class) in the **Tulcea – Danube Delta – Galați** corridor, localizes them with Galileo-synchronized TDoA, and feeds a signed, tiered decision-support stream (`T0` → `T3`) to internal **ISU/CJSU dispatch** and the **MApN liaison officer**. OrbWeaver **never triggers RO-ALERT or public sirens**.
- **Product Name Rule:** `"Urechea"` was the working research name in `docs/research/`. Use **OrbWeaver** everywhere in code, UI, content, and pitch. **Never rename files inside `docs/research/`.**
- **Anchor Demo Scenario:** Tulcea county, illustrative corridor **Isaccea → Tulcea** along the Danube; night pass of a Geran-2-class drone at ~50 m/s. 3-minute pitch including a **60-second live demo**:
  1. Live FFT from the Grove mic (or laptop-mic fallback) with button-calibrated noise floor and pot-controlled threshold.
  2. Live classification (`CLEAR / GROUND_TRAFFIC / DRONE`) on team-recorded lab clips played through a speaker.
  3. Live node lights up on the Tulcea map and raises `T1` / `T2` tiers (with `T3` strictly requiring human operator `CONFIRM`).
  4. Visible security: tamper alarm (board tap), `"zonă mută"` (USB unplug), forged & replayed messages rejected.
  5. **100% Offline Reproducibility:** Demo Day MUST boot completely offline (airplane mode) from committed `data/processed/` + `contracts/fixtures/` with zero external map tile or API dependencies.
- **Language Convention:** Code, contracts, commit messages, PRs, and engineering docs in **English**; UI copy and honesty labels in **Romanian** (strings live in `content/`).

---

## 2. Canonical Commands & Local Dev

Run from repository root (`/Users/alexandrumoldoveanu/Traian` or your local clone):

```bash
# Full verification suite (CI parity: symlinks, leak-guard, contracts, Rust, Python, Frontend)
./tests/smoke_test.sh

# Rust workspace (contracts + backend)
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

# GIS Python pipeline (uv)
uv run ruff check pipeline
uv run pytest pipeline

# Frontend (React + TypeScript + Vite + MapLibre)
cd frontend && npm ci && npm run lint && npm test && npm run build

# Local dev — Backend (serves REST + /ws/live on 127.0.0.1:8787)
cargo run -p orbweaver-backend -- --source mock          # deterministic replay (no hardware)
cargo run -p orbweaver-backend -- --source grove --port /dev/cu.usbserial-XXXX
cargo run -p orbweaver-backend -- --source mic           # laptop mic fallback

# Local dev — Frontend (serves on http://127.0.0.1:5173)
cd frontend && VITE_API_BASE=http://127.0.0.1:8787 npm run dev
cd frontend && VITE_MOCK=1 npm run dev                   # pure offline fixture replay (no backend)
```

---

## 3. Zero-Overlap Station Ownership Table ("Stay in Your Lane")

Every station owns **strictly non-overlapping directories**. No station may edit another station's lane without an explicit handoff entry in `HANDOFF.md` and `P1` approval. **Never push directly to `main` after Day 0** — always work on `feat/p<N>-<topic>` and open a PR.

| Station | Owner & Agent | Role | Owned Directories / Files | Branch Pattern |
| :--- | :--- | :--- | :--- | :--- |
| **`P1`** | Alex (`Antigravity / Gemini`) | System Architect, Lead Integrator & Frontend | `contracts/`, `frontend/`, `docs/research/` (read-only), `.github/`, `tests/`, `data/processed/manifest.json`, root governance files (`AGENTS.md`, `PLAN.md`, `DECISIONS.md`, `HANDOFF.md`, `WORKFLOW.md`, `README.md`, `Cargo.toml`, `.gitignore`) | `main` (merges PRs) / `feat/p1-<topic>` |
| **`P2`** | Guriță (`Claude Code`) | Rust Backend, DSP & Core Engine | `backend/` | `feat/p2-<topic>` |
| **`P3`** | Adelina (`Gemini`) | Firmware & Audio Lab Validation | `firmware/`, `audio_lab/` | `feat/p3-<topic>` |
| **`P4`** | Tzu (`Gemini`) | EO / GIS Data Pipeline | `pipeline/`, `data/processed/geo/` | `feat/p4-<topic>` |
| **`P5`** | Denisa (`Claude`) | Security, Resilience & Legal/GDPR Content | `content/security/`, `docs/security/`, `docs/legal/` | `feat/p5-<topic>` |
| **`P6`** | Ionuț (`Gemini`) | Pitch, Story Copy, Business Case & TAIKAI | `content/story/`, `pitch/`, `docs/taikai/` | `feat/p6-<topic>` |

> **Shared Append-Only Governance Files:** Stations `P2`–`P6` may update only their own checklist lines in `PLAN.md`, append new numbered decisions at EOF in `DECISIONS.md`, and update `HANDOFF.md` on shift-change. `P1` resolves any trivial EOF merge conflicts cleanly during `review`.

---

## 4. Non-Negotiable Guardrails (Auto-PR-Rejection if Violated)

Any PR violating any guardrail below MUST be blocked by `P1` and CI:

### 4.1 EO Resolution & Quality Honesty (Guardrail 1)
- Always display native EO resolution: **Copernicus DEM GLO-30 (30 m native)** and **CORINE Land Cover 2018 (100 m, 25 ha MMU)**.
- Mask clouds/nodata honestly; render missing coverage cleanly as missing/gray — **never fabricate or interpolate over missing data**.
- Always label the DEM viewshed **"proxy de linie de vedere"** (sound diffracts over terrain; optical line-of-sight is only a screening proxy).

### 4.2 Strict 3-Way Provenance Separation (Guardrail 2)
Every API DTO, WebSocket message, fixture, and UI chart/badge/tooltip MUST explicitly tag `provenance`:
- **`OBSERVED`**: live kit sensors (mic, button, pot, light, accelerometer, temp/RH/pressure), OSM open data, Copernicus DEM / Land Cover.
- **`MODELED`**: FFT spectral features, classifier output (`lab_only: true`), estimated detection range, TDoA/track estimates, ETAs.
- **`HYPOTHETICAL`**: illustrative node positions, simulated LoRa/Kinéis transport, simulated GNSS/PPS timing, replayed drone pass, Mock Mode, synthetic/speaker-played "Shahed-like" audio.
- Keep event timestamps strictly separate from satellite/EO acquisition dates.
- Display the mandated Romanian honesty labels (defined in `contracts/ts/index.ts` and `contracts/rust/src/lib.rs`) on every corresponding UI surface.

### 4.3 No Unsafe Automated Commands & No Black-Box Score Fusion (Guardrail 3)
- OrbWeaver **never emits, automates, or simulates RO-ALERT or public sirens**.
- Allowed `recipients` enum is strictly `ISU_DISPATCH | CJSU | MAPN_LIAISON` (`RO_ALERT` MUST fail schema & Rust validation).
- Tier `T3` **strictly requires a human operator decision** (`POST /api/alerts/{id}/decision` with `decision: "CONFIRM"`).
- **No opaque fused risk score:** display `f0_hz`, `harmonic_count`, `f0_stability_hz` / Doppler, node count, physical units, timestamps, and `provenance` independently.

### 4.4 Data License, Attribution & Leak Firewall (Guardrail 4)
- **Never commit** `.env`/secrets, raw rasters (`*.tif`, `*.tiff`, `*.jp2`, `*.zip`, `*.gpkg`, `*.nc`), or restricted/non-commercial third-party datasets.
- **Audio license firewall:** NEVER commit third-party Shahed recordings (news/YouTube), **DroneAudioDataset** (license forbids military/security use), or **ESC-50** clips (CC BY-NC).
- Raw audio lives ONLY in git-ignored `audio_lab/raw/`. Team-recorded clips may be committed ONLY in `audio_lab/committed/`, each **< 1 MB** and registered in `audio_lab/clips_manifest.json`; otherwise commit extracted feature CSVs only.
- Each P4 file in `data/processed/geo/` must be **≤ 2 MB** (total **≤ 10 MB**), registered with SHA-256 hash and attribution/license (OSM ODbL, Copernicus DEM, CLC) in `data/processed/manifest.json`.

### 4.5 GDPR & Privacy-by-Design (Guardrail 5)
- By architecture, **no raw audio leaves the acoustic node** in production; the backend never persists raw audio by default; `/ws/live` carries only decimated spectra (512 bins) and feature metadata; zero PII or raw citizen recordings logged or written to disk.
- All DTOs enforce `#[serde(deny_unknown_fields)]` (Rust) and `"additionalProperties": false` (JSON Schema) — any `raw_audio` or unapproved PII field MUST fail validation.
- Operator IDs in alert decisions MUST be pseudonymous.
- `docs/legal/` MUST explicitly address EU acoustic surveillance precedents: **Saint-Étienne 2019** (CNIL warning, project dropped) and **Antwerp 2025** (Belgian DPA decision 29/2025), plus Romanian **Law 481/2004 art. 40** and **OUG 46/2019**.

### 4.6 OPSEC (Operational Security)
- **No public map of real sensor locations.** Every node coordinate in this repo is strictly illustrative (`position_provenance: "HYPOTHETICAL"`).
- The web application is framed exclusively as an **internal ISU/CJSU decision-support console**, never a public live drone tracker.

### 4.7 Frozen Contracts First (Guardrail 6)
- `contracts/schemas/*.schema.json` (JSON Schema 2020-12), `contracts/api.yaml` (OpenAPI 3.1), and `contracts/serial_protocol.md` are the **frozen source of truth**.
- `contracts/rust/` (`orbweaver-contracts`) and `contracts/ts/` are synchronized mirrors owned by `P1`.
- **Never edit any contract without `P1` review AND updating Rust structs, TypeScript types, `contracts/fixtures/`, and tests in the exact same commit.**

### 4.8 Forbidden Claims (Auto-Reject in UI, Content & Pitch)
Never write or imply any of the following (enforced by automated guardrails and PR review):
1. `"nanosecond sync is required"` (acoustic TDoA needs ≤ 1 ms, target 100 µs; sound speed & wind dominate errors).
2. `"OSNMA protects against jamming/spoofing"` (say: OSNMA authenticates navigation data and time stamps and flags crude spoofing; it does not stop jamming or meaconing/replay).
3. `"cars have no harmonics"` (4-cylinder cars at 2,000–3,000 rpm produce harmonics in 120–900 Hz; real separation uses f0 stability, Doppler, multi-node track velocity).
4. `"Kinéis carries alerts"` (Kinéis latency is minutes, 19-byte payloads → node health / tamper / evidence telemetry only).
5. `"Sky Fortress uses phones"` (Gen 3 uses dedicated hardware on cellular).
6. `"recognises Shahed drones"` (say: laboratory separation of team-recorded clips; unvalidated in the field).
7. `"integrates RO-ALERT"` (OrbWeaver feeds ISU/CJSU dispatch; DSU/IGSU sends RO-ALERT on MApN info).
8. `"~$40 per node"` without qualifying `"electronics, at volume"` (realistic installed node ≈ €215; 3-yr TCO ≈ €493).

### 4.9 Research Single Source of Truth & Hardware Facts
- `docs/research/Urechea cercetare aprofundată.md` (and `docs/research/notes/`) is the **read-only single source of truth**. Do not contradict validated figures; label unvalidated propagation/cost numbers as estimates.
- **Hardware Facts (verify silkscreen before flashing):** Grove Beginner Kit for Arduino — Seeeduino Lotus (ATmega328P, 16 MHz, 2 KB RAM, CP2102N USB-serial); Sound sensor **A2** (electret + 2× LM358, ~42 dB gain, half-wave clipped); Button **D6**; Rotary Pot **A0**; LED **D4**; Buzzer **D5**; Light **A6**; OLED 0.96" I2C (SSD1315 — U8g2 page mode / U8x8); Accelerometer LIS3DHTR (I2C); Temp/RH DHT20 (I2C) or DHT11 (D3); Pressure SPA06-003 or BMP280 (I2C). **No GNSS, LoRa, I2S mic, or Kinéis modem in the kit.**

---

## 5A. Mandatory Before-Task Auto-Sync

Before reading files, planning, or writing code, every agent MUST execute:

1. `git fetch origin`
2. Sync branch:
   - `P1` on `main`: `git pull --ff-only origin main`
   - `P2`–`P6` on `feat/p<N>-<topic>`: `git pull --rebase origin <branch>` (if remote exists) and `git rebase origin/main`. If a rebase conflict touches another station's lane, run `git rebase --abort` immediately and report it under **`Needs Human Attention`**.
3. Sync dependencies if `Cargo.lock`, `frontend/package-lock.json`, or `pipeline/uv.lock` changed.
4. Read `PLAN.md` (`## Current State`), `HANDOFF.md`, `DECISIONS.md`, and the relevant files in `contracts/` before editing.

---

## 5B. Mandatory After-Task Checklist & Shift-Change Rule

Before ending ANY task or session, every agent MUST:

1. Run lint + full test suite (`./tests/smoke_test.sh` + any station-specific tests) until **100% green**.
2. Run `git status` and inspect staged files to verify zero `.env`, zero raw rasters, zero forbidden audio files, and zero edits outside your owned lane.
3. Update `PLAN.md` (tick completed `[x]` items + refresh `## Current State`) and append any non-obvious engineering/scientific decision as a dated `D-XX` one-liner in `DECISIONS.md`.
4. Commit small, conventional commits (`feat(p2): ...`, `fix(p3): ...`, `docs(p5): ...`), rebase cleanly onto `origin/main`, and push the station branch (`git push -u origin feat/p<N>-<topic>`).
5. **Open or update your own Pull Request** via `gh pr create` / `gh pr edit` (never leave PR creation to the human unless `gh` auth is blocked).
6. **Mandatory Callouts in BOTH the PR description and final chat reply:**
   - **`Next Step & Owner`** — exact next `[ ]` task/Gate from `PLAN.md` and the exact station ID + person responsible (`P1`–`P6`).
   - **`Needs Human Attention`** — any PR review/merge, hardware/dataset action, secret/key, UX decision, or blocker (explicitly write `None` if zero human action is needed).

### 80–90% Context / Token Quota Shift-Change Rule
The instant an agent reaches **80–90% of its context window or token/subscription quota**, it MUST **STOP CODING IMMEDIATELY**:
1. Fill out `HANDOFF.md` (exact branch, commit SHA, completed items, exact file paths & line numbers in progress, any failing tests, next 3 concrete steps with explicit owners, and gotchas).
2. Commit, push, and update the open PR with the handoff state so the next shift resumes with zero lost momentum.

---

## 6. Automated `P1` `"review"` Command Protocol

Whenever the human sends just **`review`** to `P1`, `P1` MUST automatically execute:

1. Sync `main` (`git fetch origin && git pull --ff-only origin main`) and inspect open PRs:
   ```bash
   gh pr list --state open --json number,title,headRefName,author,mergeable,statusCheckRollup,files
   ```
2. Audit every open PR against:
   - Passing CI & local tests (verify no validators or guardrails were weakened or skipped).
   - Strict station lane ownership (Section 3).
   - All Non-Negotiable Guardrails & Forbidden Claims (Section 4).
   - Clean mergeability.
3. For passing PRs:
   - Resolve trivial `DECISIONS.md` / `PLAN.md` EOF numbering conflicts cleanly via regular merge commits (never force-push teammate branches).
   - Post a concise audit comment (`gh pr comment <num> --body "..."`).
   - Squash-merge (`gh pr merge <num> --squash`).
4. For failing PRs:
   - Do NOT merge; post a concrete fix comment (`gh pr comment <num> --body "..."`) naming the exact failing guardrail/test, file/line, and responsible station owner.
5. Post-merge verification on `main`:
   - `git pull --ff-only origin main`
   - Run `./tests/smoke_test.sh` (plus frontend lint/test/build if frontend touched).
   - Register any newly delivered `data/processed/geo/` artifacts with SHA-256 hashes, record counts, and licenses in `data/processed/manifest.json`, and promote corresponding `xfail` tests in `tests/test_contracts_and_guards.py` to strict CI.
6. End with:
   - A merged/blocked summary table
   - **`Next Step & Owner`**
   - **`Needs Human Attention`**
