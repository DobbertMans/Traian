# OrbWeaver (`DobbertMans/Traian`)

**12th CASSINI Hackathon — "EU Space for Peace and Resilience" (Romania / ROTSA, Bucharest)**
- **Track:** Challenge #2 — *Space-enabled crisis response and civil resilience* (with Challenge #1 cybersecurity component)
- **Target Area:** Tulcea – Danube Delta – Galați (anchor illustrative corridor: **Isaccea → Tulcea**)

---

## Overview

**OrbWeaver** is a low-cost, solar-powered acoustic sensor network designed to detect low-flying piston-engine attack drones (Shahed-136 / Geran-2 class), localize them via Galileo-synchronized Time Difference of Arrival (TDoA), and deliver a cryptographically signed, tiered decision-support stream (`T0` → `T3`) to internal **ISU/CJSU dispatch** and the **MApN liaison officer**.

- **Decision-support only:** OrbWeaver **never triggers RO-ALERT or public sirens** (`T3` requires human operator `CONFIRM`, aligned with Romanian Law 481/2004 art. 40 and OUG 46/2019).
- **EU Space integration:**
  - **Copernicus DEM GLO-30** (30 m native) — relief hillshade, Măcin–Babadag terrain line-of-sight proxy screening, node siting.
  - **Copernicus Land Cover (CLC 2018)** (100 m, 25 ha MMU) — water/reed/urban/road masks and ambient noise proxies.
  - **Galileo** — PPS common clock for acoustic TDoA (≤ 1 ms required, target 100 µs) + **OSNMA** authenticated navigation/time stamps on gateways/anchor nodes.
  - **Kinéis satellite IoT** — node health, tamper, and evidence telemetry only (never real-time alerts).
- **Privacy & Security by Design:** No raw audio leaves the sensor node in production; HMAC-SHA256 + monotonic frame counters reject forged/replayed uplinks; hardware tamper + `"zonă mută"` heartbeat alarms; 100% offline Demo-Day operation.

---

## Architecture

```text
[Grove / Seeeduino Lotus] ──(500k baud binary)──▶ [Rust Backend & DSP (axum + rustfft)]
      (or Laptop Mic / Mock Replay)                       │ REST + /ws/live (decimated spectra + T0-T3)
                                                          ▼
[Copernicus DEM + CLC + OSM] ──(offline GeoJSON/PNG)──▶ [React + TypeScript + MapLibre Console & Scrollytelling]
```

## Quickstart (100% Offline Capable)

```bash
# 1. Verify entire repo (symlinks, leak-guard, contracts, Rust, Python, Frontend)
./tests/smoke_test.sh

# 2. Run Rust backend in deterministic mock mode (127.0.0.1:8787)
cargo run -p orbweaver-backend -- --source mock

# 3. Run Frontend connected to local backend (127.0.0.1:5173)
cd frontend && npm ci && VITE_API_BASE=http://127.0.0.1:8787 npm run dev

# Or run Frontend completely standalone without backend (fixture replay)
cd frontend && VITE_MOCK=1 npm run dev
```

## Repository Layout & Station Ownership

See [`AGENTS.md`](./AGENTS.md) for canonical rules and [`PLAN.md`](./PLAN.md) for current gate status.

| Directory | Purpose | Station Owner |
| :--- | :--- | :--- |
| `contracts/` | Frozen JSON Schema 2020-12, OpenAPI 3.1, serial protocol, Rust & TS mirrors, fixtures | `P1` (Alex) |
| `frontend/` | Offline MapLibre console, live spectrum, scrollytelling app | `P1` (Alex) |
| `backend/` | Rust axum server, serial reader, FFT/DSP, classifier, T0–T3 engine, security checks | `P2` (Guriță) |
| `firmware/`, `audio_lab/` | Arduino Seeeduino Lotus sketch, bench tests, team-recorded clip validation | `P3` (Adelina) |
| `pipeline/`, `data/processed/geo/` | Copernicus DEM/CLC & OSM GIS pipeline + offline GeoJSON/PNG outputs | `P4` (Tzu) |
| `content/security/`, `docs/security/`, `docs/legal/` | Security narrative/diagrams, threat model, GDPR DPIA, Law 481/2004 | `P5` (Denisa) |
| `content/story/`, `pitch/`, `docs/taikai/` | Romanian scrollytelling copy, pitch deck, 3-min script, TAIKAI submission | `P6` (Ionuț) |
| `docs/research/` | Read-only validated research corpus (do not rename) | `P1` (read-only) |

## Provenance & Attributions

Every datum in OrbWeaver is explicitly tagged `OBSERVED`, `MODELED`, or `HYPOTHETICAL`.
- Map features: OpenStreetMap © contributors (ODbL)
- Elevation: Copernicus DEM GLO-30 © ESA / EU (30 m native; viewshed labeled *proxy de linie de vedere*)
- Land cover: Copernicus CORINE Land Cover 2018 © EEA / EU (100 m, 25 ha MMU)
