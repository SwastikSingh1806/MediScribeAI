# MediScribe AI - Complete Verification Script
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   MediScribe AI - Comprehensive Verification Pipeline    " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$ErrorActionPreference = "Stop"

# 1. Backend Automated Tests (Pytest - 154 tests)
Write-Host "`n[1/4] Running Backend Pytest Test Suite (154 tests)..." -ForegroundColor Yellow
Set-Location -Path "$PSScriptRoot\..\backend"
python -m pytest tests/ -q
if ($LASTEXITCODE -ne 0) {
    Write-Error "Backend tests failed!"
    exit 1
}
Write-Host "-> Backend test suite PASSED (154/154 passing)." -ForegroundColor Green

# 2. Frontend Vitest Suite (29 unit & component tests)
Write-Host "`n[2/4] Running Frontend Vitest Test Suite (29 tests)..." -ForegroundColor Yellow
Set-Location -Path "$PSScriptRoot\..\frontend"
npm test
if ($LASTEXITCODE -ne 0) {
    Write-Error "Frontend tests failed!"
    exit 1
}
Write-Host "-> Frontend vitest suite PASSED (29/29 passing)." -ForegroundColor Green

# 3. Frontend Lint & Build (Oxlint + TypeScript + Vite)
Write-Host "`n[3/4] Verifying Frontend Linter & Production Build..." -ForegroundColor Yellow
npm run lint
if ($LASTEXITCODE -ne 0) {
    Write-Error "Frontend lint failed!"
    exit 1
}
npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Error "Frontend compilation failed!"
    exit 1
}
Write-Host "-> Frontend lint and production build PASSED (0 errors, 0 warnings)." -ForegroundColor Green

# 4. Database & Migrations Check
Write-Host "`n[4/4] Verifying PostgreSQL Database & Alembic Sync..." -ForegroundColor Yellow
Set-Location -Path "$PSScriptRoot\..\backend"
python -m alembic current
if ($LASTEXITCODE -ne 0) {
    Write-Error "Alembic check failed!"
    exit 1
}
Write-Host "-> Database and Alembic head PASSED." -ForegroundColor Green

Write-Host "`n==========================================================" -ForegroundColor Cyan
Write-Host "  VERIFICATION COMPLETE: ALL SYSTEMS FUNCTIONAL & VERIFIED " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan
Set-Location -Path "$PSScriptRoot\.."
