# WORKFLOW.md — Multi-Agent Development & PR Workflow

This repository supports **6 parallel engineering stations (`P1`–`P6`)** working concurrently without merge conflicts.

## 1. Starting a Task (Before-Task Auto-Sync — `AGENTS.md` §5A)

```bash
git fetch origin

# For P2–P6 on your station branch:
git checkout -B feat/p2-dsp-engine origin/main   # first time
# or if resuming an existing branch:
git pull --rebase origin feat/p2-dsp-engine
git rebase origin/main
```

Read `PLAN.md` (`## Current State`), `HANDOFF.md`, `DECISIONS.md`, and the relevant files in `contracts/` before writing code.

## 2. Staying in Your Lane

Check the ownership table in `AGENTS.md` §3. Never modify another station's directory without a handoff note in `HANDOFF.md` and `P1` approval.

| Need to change... | How |
| :--- | :--- |
| A frozen contract (`contracts/`) | Request `P1` to update `contracts/schemas/`, `contracts/rust/`, `contracts/ts/`, `contracts/fixtures/`, and tests in one atomic commit. |
| A new GIS artifact in `data/processed/geo/` | `P4` commits the file (≤ 2 MB) in their PR; `P1` registers its SHA-256 hash & license in `data/processed/manifest.json` during `review`. |
| Copy displayed in the frontend UI | `P5` edits `content/security/security.json`; `P6` edits `content/story/story.json`. Frontend reads both dynamically. |

## 3. Running Verification Locally

```bash
# Single command covering all guardrails, schemas, Rust, Python, and Frontend
./tests/smoke_test.sh
```

Individual station loops:
- **P2 (Rust):** `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
- **P1 (Frontend):** `cd frontend && npm run lint && npm test && npm run build`
- **P4 (Pipeline):** `uv run ruff check pipeline && uv run pytest pipeline`
- **P3 (Firmware):** Verify frame byte layout against `contracts/serial_protocol.md`; keep raw recordings in `audio_lab/raw/` (git-ignored) and commit only `< 1 MB` team clips in `audio_lab/committed/` listed in `audio_lab/clips_manifest.json`.

## 4. Finishing a Task (After-Task Checklist — `AGENTS.md` §5B)

1. Ensure `./tests/smoke_test.sh` passes 100%.
2. Check `git status` — confirm zero `.env`, raw rasters, restricted audio, or out-of-lane files.
3. Update your `[x]` tasks in `PLAN.md` and append any new architectural decisions to `DECISIONS.md`.
4. Commit using Conventional Commits (`feat(p2): ...`, `fix(p3): ...`, `docs(p5): ...`), rebase onto `origin/main`, and push.
5. Open/update your PR via `gh pr create` / `gh pr edit` and include **`Next Step & Owner`** and **`Needs Human Attention`**.
6. Notify the lead to run **`review`** with `P1`.

## 5. Offline Demo-Day Runbook (Airplane Mode)

```bash
# Terminal 1 — Rust backend (choose --source grove --port <dev>, mic, or mock)
cargo run --release -p orbweaver-backend -- --source mock

# Terminal 2 — Built static frontend or dev server (no internet needed)
cd frontend && VITE_API_BASE=http://127.0.0.1:8787 npm run preview

# Emergency zero-backend mode (pure frontend replay of committed fixtures)
cd frontend && VITE_MOCK=1 npm run dev
```
