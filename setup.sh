#!/usr/bin/env bash
set -euo pipefail

echo "=== Nidhan: One-Command Setup ==="
python3 -m pip install -r requirements.txt
(cd frontend && npm install --no-audit --no-fund && npm run build)
python3 -m pytest -v
python3 -m backend.cli export-deliverables

echo ""
echo "Setup complete! Launch server with: python3 run.py"
