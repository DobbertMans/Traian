#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> [1/6] Verifying AGENTS.md symlinks..."
for link in CLAUDE.md GEMINI.md; do
  if [[ ! -L "$link" ]] || [[ "$(readlink "$link")" != "AGENTS.md" ]]; then
    echo "ERROR: $link must be a symlink to AGENTS.md" >&2
    exit 1
  fi
done
echo "OK: CLAUDE.md and GEMINI.md -> AGENTS.md"

echo "==> [2/6] Running Git Leak-Guard..."
while IFS= read -r file; do
  [[ -z "$file" ]] && continue
  base="$(basename "$file")"
  lower="$(printf '%s' "$file" | tr '[:upper:]' '[:lower:]')"
  if [[ "$base" == ".env" || ( "$base" == .env.* && "$base" != ".env.example" ) ]]; then
    echo "LEAK-GUARD BLOCKED secret file: $file" >&2
    exit 1
  fi
  if [[ "$file" == audio_lab/raw/* || "$file" == data/raw/* ]]; then
    echo "LEAK-GUARD BLOCKED raw directory file: $file" >&2
    exit 1
  fi
  case "$lower" in
    *.tif|*.tiff|*.jp2|*.zip|*.tar|*.gz|*.tgz|*.nc|*.hdf|*.hdf5|*.gpkg|*.shp)
      echo "LEAK-GUARD BLOCKED raw raster/archive: $file" >&2
      exit 1
      ;;
    *.wav|*.mp3|*.flac|*.ogg|*.m4a|*.aac)
      if [[ "$file" != audio_lab/committed/* ]]; then
        echo "LEAK-GUARD BLOCKED audio file outside audio_lab/committed/: $file" >&2
        exit 1
      fi
      size="$(wc -c < "$file")"
      if (( size >= 1048576 )); then
        echo "LEAK-GUARD BLOCKED committed audio >= 1 MB ($size bytes): $file" >&2
        exit 1
      fi
      ;;
  esac
done < <(git ls-files)
echo "OK: Leak-guard clean"

echo "==> [3/6] Running contract, manifest & guardrail tests..."
if command -v uv >/dev/null 2>&1; then
  uv run --with pytest --with jsonschema --with pyyaml pytest -q tests/test_contracts_and_guards.py
elif command -v pytest >/dev/null 2>&1; then
  pytest -q tests/test_contracts_and_guards.py
elif [[ -x ".venv/bin/pytest" ]]; then
  .venv/bin/pytest -q tests/test_contracts_and_guards.py
else
  python3 tests/test_contracts_and_guards.py
fi

echo "==> [4/6] Running Rust fmt, clippy, and tests..."
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace

echo "==> [5/6] Running Python GIS pipeline lint & tests..."
if command -v uv >/dev/null 2>&1; then
  uv run --with ruff --with pytest ruff check pipeline
  uv run --with pytest pytest -q pipeline
elif [[ -x ".venv/bin/ruff" && -x ".venv/bin/pytest" ]]; then
  .venv/bin/ruff check pipeline
  .venv/bin/pytest -q pipeline
elif command -v ruff >/dev/null 2>&1 && command -v pytest >/dev/null 2>&1; then
  ruff check pipeline
  pytest -q pipeline
else
  python3 -m py_compile pipeline/src/orbweaver_pipeline/__init__.py pipeline/src/orbweaver_pipeline/manifest_helper.py
  python3 -c "import sys; sys.path.insert(0, 'pipeline/tests'); import test_pipeline_smoke as t; t.test_eo_native_resolution_constants(); t.test_committed_geo_files_respect_budget_and_manifest_sha(); print('PASS: pipeline smoke')"
fi

echo "==> [6/6] Running Frontend lint, unit tests, and production build..."
(
  cd frontend
  if [[ ! -d node_modules ]]; then
    npm ci
  fi
  npm run lint
  npm test
  npm run build
)

echo "ALL SMOKE CHECKS PASSED 100%."
