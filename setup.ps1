# NIRNAY one-command setup (Windows PowerShell).
#
#   .\setup.ps1             install everything, then start the web app on http://127.0.0.1:8000
#   .\setup.ps1 -NoStart    install everything, do not start
#   .\setup.ps1 -CliOnly    terminal only: skip the web frontend, then check the CLI
#
# Set $env:GEMINI_API_KEY (or $env:OPENAI_API_KEY) before running, or add the key
# later from Configure in the web app or by running `nirnay`.
param(
  [switch]$CliOnly,
  [switch]$NoStart
)

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

function Write-Step([string]$Text) { Write-Host "`n==> $Text" -ForegroundColor Cyan }
function Stop-Setup([string]$Text) { Write-Host "`nSetup failed: $Text" -ForegroundColor Red; exit 1 }
# Native programs do not throw on failure in Windows PowerShell, so check each exit code.
function Invoke-Native([string]$What, [scriptblock]$Command) {
  & $Command
  if ($LASTEXITCODE -ne 0) { Stop-Setup "$What (exit code $LASTEXITCODE)" }
}

Write-Host "=== NIRNAY: one-command setup ===" -ForegroundColor Cyan

# 1. Python 3.10+
Write-Step "Checking Python"
$py = $null
foreach ($candidate in @(@("py", "-3"), @("python"), @("python3"))) {
  if (-not (Get-Command $candidate[0] -ErrorAction SilentlyContinue)) { continue }
  $exe = $candidate[0]; $pre = @($candidate | Select-Object -Skip 1)
  & $exe @pre -c "import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)" 2>$null
  if ($LASTEXITCODE -eq 0) { $py = $candidate; break }
}
if (-not $py) { Stop-Setup "Python 3.10 or newer is required (https://www.python.org/downloads/)." }
$pyExe = $py[0]; $pyPre = @($py | Select-Object -Skip 1)
& $pyExe @pyPre --version

# 2. Virtual environment and backend packages
Write-Step "Creating virtual environment in .venv"
if (-not (Test-Path ".venv")) { Invoke-Native "creating .venv" { & $pyExe @pyPre -m venv .venv } }
$vpy = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"

Write-Step "Installing backend packages"
Invoke-Native "upgrading pip" { & $vpy -m pip install --quiet --upgrade pip }
Invoke-Native "installing requirements.txt" { & $vpy -m pip install --quiet -r requirements.txt }
Invoke-Native "installing nirnay" { & $vpy -m pip install --quiet -e . }

# 3. Web frontend
if (-not $CliOnly) {
  Write-Step "Building the web frontend"
  if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    Stop-Setup "Node.js 20+ is required for the web app (https://nodejs.org). Use -CliOnly for terminal only."
  }
  Push-Location frontend
  try {
    Invoke-Native "npm ci" { & npm.cmd ci --no-audit --no-fund }
    Invoke-Native "npm run build" { & npm.cmd run build }
  } finally { Pop-Location }
}

# 4. API key
Write-Step "Checking for an LLM API key"
$hasKey = $env:GEMINI_API_KEY -or $env:GOOGLE_API_KEY -or $env:OPENAI_API_KEY
if (-not $hasKey -and (Test-Path ".env")) {
  $hasKey = [bool](Select-String -Path ".env" -Pattern '^(GEMINI_API_KEY|GOOGLE_API_KEY|OPENAI_API_KEY)=.+' -Quiet)
}
if ($hasKey) { Write-Host "API key found." }
else {
  Write-Host "No GEMINI_API_KEY or OPENAI_API_KEY found. Investigations need one:" -ForegroundColor Yellow
  Write-Host "add it from Configure in the web app, or run 'nirnay' for guided setup." -ForegroundColor Yellow
}

# 5. Start
if ($CliOnly) {
  Write-Step "Checking the CLI"
  & $vpy -m backend.cli doctor
  Write-Host "`nCLI ready. Run:  .\.venv\Scripts\Activate.ps1; nirnay" -ForegroundColor Green
  exit 0
}

if ($NoStart) {
  Write-Host "`nSetup complete. Start the web app with:  .\.venv\Scripts\python.exe run.py" -ForegroundColor Green
  exit 0
}

Write-Host "`nSetup complete. Starting NIRNAY (Ctrl+C to stop). Next time just run:  .\.venv\Scripts\python.exe run.py" -ForegroundColor Green
& $vpy run.py
