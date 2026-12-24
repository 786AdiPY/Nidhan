#!/usr/bin/env bash
# NIRNAY one-command setup (macOS / Linux).
#
#   ./setup.sh              install everything, then start the web app on http://127.0.0.1:8000
#   ./setup.sh --no-start   install everything, do not start
#   ./setup.sh --cli        terminal only: skip the web frontend, then check the CLI
#
# Set GEMINI_API_KEY (or OPENAI_API_KEY) before running, or add the key later
# from Configure in the web app or by running `nirnay`.
set -euo pipefail

CLI_ONLY=0
START=1
for arg in "$@"; do
  case "$arg" in
    --cli) CLI_ONLY=1; START=0 ;;
    --no-start) START=0 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $arg (use --cli, --no-start or --help)" >&2; exit 2 ;;
  esac
done

cd "$(dirname "$0")"

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }
fail() { printf '\n\033[1;31mSetup failed: %s\033[0m\n' "$1" >&2; exit 1; }

echo "=== NIRNAY: one-command setup ==="

# 1. Python 3.10+
step "Checking Python"
PY=""
for candidate in python3 python; do
  if command -v "$candidate" >/dev/null 2>&1 &&
     "$candidate" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' >/dev/null 2>&1; then
    PY="$candidate"; break
  fi
done
[ -n "$PY" ] || fail "Python 3.10 or newer is required (https://www.python.org/downloads/)."
"$PY" --version

# 2. Virtual environment and backend packages
step "Creating virtual environment in .venv"
[ -d .venv ] || "$PY" -m venv .venv
if [ -x .venv/bin/python ]; then VPY=.venv/bin/python; ACTIVATE=".venv/bin/activate"
else VPY=.venv/Scripts/python.exe; ACTIVATE=".venv/Scripts/activate"; fi

step "Installing backend packages"
"$VPY" -m pip install --quiet --upgrade pip
"$VPY" -m pip install --quiet -r requirements.txt
"$VPY" -m pip install --quiet -e .

# 3. Web frontend
if [ "$CLI_ONLY" -eq 0 ]; then
  step "Building the web frontend"
  command -v npm >/dev/null 2>&1 || fail "Node.js 20+ is required for the web app (https://nodejs.org). Use --cli for terminal only."
  (cd frontend && npm ci --no-audit --no-fund && npm run build)
fi

# 4. API key
step "Checking for an LLM API key"
if [ -n "${GEMINI_API_KEY:-}${GOOGLE_API_KEY:-}${OPENAI_API_KEY:-}" ] ||
   { [ -f .env ] && grep -qE '^(GEMINI_API_KEY|GOOGLE_API_KEY|OPENAI_API_KEY)=.+' .env; }; then
  echo "API key found."
else
  printf '\033[1;33mNo GEMINI_API_KEY or OPENAI_API_KEY found. Investigations need one:\n'
  printf 'add it from Configure in the web app, or run `nirnay` for guided setup.\033[0m\n'
fi

# 5. Start
if [ "$CLI_ONLY" -eq 1 ]; then
  step "Checking the CLI"
  "$VPY" -m backend.cli doctor || true
  printf '\n\033[1;32mCLI ready.\033[0m Run:  source %s && nirnay\n' "$ACTIVATE"
  exit 0
fi

if [ "$START" -eq 0 ]; then
  printf '\n\033[1;32mSetup complete.\033[0m Start the web app with:  %s run.py\n' "$VPY"
  exit 0
fi

printf '\n\033[1;32mSetup complete.\033[0m Starting NIRNAY (Ctrl+C to stop). Next time just run:  %s run.py\n' "$VPY"
exec "$VPY" run.py
