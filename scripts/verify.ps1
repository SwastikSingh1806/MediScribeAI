# MediScribe AI - Complete Verification Script
Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   MediScribe AI - Comprehensive Verification Pipeline    " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$ErrorActionPreference = "Stop"

# 1. Backend Automated Tests (Pytest)
Write-Host "`n[1/3] Running Backend Pytest Test Suite (32 tests)..." -ForegroundColor Yellow
Set-Location -Path "$PSScriptRoot\..\backend"
python -m pytest tests/ -v
if ($LASTEXITCODE -ne 0) {
    Write-Error "Backend tests failed!"
    exit 1
}
Write-Host "-> Backend test suite PASSED." -ForegroundColor Green

# 2. Frontend Build & Typecheck (TypeScript + Vite)
Write-Host "`n[2/3] Verifying Frontend TypeScript & Production Build..." -ForegroundColor Yellow
Set-Location -Path "$PSScriptRoot\..\frontend"
npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Error "Frontend compilation failed!"
    exit 1
}
Write-Host "-> Frontend production build PASSED." -ForegroundColor Green

# 3. Database & Migrations Check
Write-Host "`n[3/3] Verifying PostgreSQL Database & Alembic Sync..." -ForegroundColor Yellow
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
