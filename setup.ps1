$ErrorActionPreference = "Stop"
Write-Host "=== Nidhan: One-Command Setup ===" -ForegroundColor Cyan

python -m pip install -r requirements.txt
Set-Location frontend
npm install --no-audit --no-fund
npm run build
Set-Location ..

python -m pytest -v
python -m backend.cli export-deliverables

Write-Host "`nSetup complete! Launch server with: python run.py" -ForegroundColor Green
