#!/usr/bin/env bash
set -euo pipefail

CLI_ONLY=0
if [[ "${1:-}" == "--cli" ]]; then
  CLI_ONLY=1
fi

echo "=== NIRNAY: One-Command Setup ==="
python3 -m pip install -r requirements.txt

if [[ "$CLI_ONLY" -eq 1 ]]; then
  python3 nirnay.py status
  echo ""
  echo "CLI ready! Run interactive agents with: python3 nirnay.py interactive"
  exit 0
fi

(cd frontend && npm install --no-audit --no-fund && npm run build)
python3 -m pytest -v
python3 -m backend.cli export-deliverables

echo ""
echo "Setup complete! Launch Web + Backend with: python3 run.py"
