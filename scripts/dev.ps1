param([switch]$SkipSeed)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$py = Join-Path $backend ".venv\Scripts\python.exe"

function Step($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Check($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)" } }

Step "Checking backend/.env"
$envFile = Join-Path $backend ".env"
if (-not (Test-Path $envFile)) {
    Copy-Item (Join-Path $backend ".env.example") $envFile
    Write-Host "Created .env from .env.example. Fill in your values and run again." -ForegroundColor Yellow
    exit 1
}
$dbLine = Get-Content $envFile |
Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } |
Select-Object -Last 1
if (-not $dbLine) { throw "DATABASE_URL is missing in backend/.env" }
if ($dbLine -match '<[^>]+>') { throw "DATABASE_URL still contains placeholders like <project-ref>." }

Step "Python environment"
if (-not (Test-Path $py)) { python -m venv (Join-Path $backend ".venv") }
& $py -m pip install -q -r (Join-Path $backend "requirements.txt"); Check "pip install"

Push-Location $backend
try {
    Step "Testing database connection"
    & $py -c "from app.db.session import engine; engine.connect().exec_driver_sql('select 1'); print('database OK')"
    Check "Database connection"

    Step "Applying migrations"
    & $py -m alembic upgrade head; Check "Migrations"

    if (-not $SkipSeed) {
        Step "Seeding synthetic data"
        & $py -m app.db.seed; Check "Seed"      # change to your real seed command
    }
}
finally { Pop-Location }

Step "Frontend dependencies"
Push-Location $frontend
if (-not (Test-Path "node_modules")) { npm install; Check "npm install" }
Pop-Location

Step "Starting servers"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$backend'; & '$py' -m uvicorn app.main:app --reload --port 8000"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$frontend'; npm run dev"
Write-Host "`nBackend: http://localhost:8000/docs   Frontend: http://localhost:5173" -ForegroundColor Green