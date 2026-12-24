param(
  [switch]$CliOnly
)

$ErrorActionPreference = "Stop"
Write-Host "=== NIRNAY: One-Command Setup ===" -ForegroundColor Cyan

python -m pip install -r requirements.txt

if ($CliOnly) {
  python nirnay.py status
  Write-Host "`nCLI ready! Run interactive agents with: python nirnay.py interactive" -ForegroundColor Green
  exit 0
}

Set-Location frontend
npm install --no-audit --no-fund
npm run build
Set-Location ..

python -m pytest -v
python -m backend.cli export-deliverables

Write-Host "`nSetup complete! Launch Web + Backend with: python run.py" -ForegroundColor Green
