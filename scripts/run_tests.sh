#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

export PATH="$HOME/.nvm/versions/node/v26.13.1/bin:$PATH"

if [ -z "${PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH:-}" ]; then
  CACHED_SHELL="$HOME/.cache/ms-playwright/chromium_headless_shell-1259/chrome-headless-shell-linux64/chrome-headless-shell"
  if [ -x "$CACHED_SHELL" ]; then
    export PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH="$CACHED_SHELL"
  fi
fi

echo "==> 1. Running Ruff lint checks"
.venv/bin/ruff check .

echo "==> 2. Running Backend API tests (pytest)"
.venv/bin/pytest -v

echo "==> 3. Running Frontend E2E UI tests (Playwright)"
npx playwright test

echo "All pipeline stages passed."
