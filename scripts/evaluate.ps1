# MediScribe AI - Formal Evaluation Pipeline Runner (Stage D)
$ErrorActionPreference = "Stop"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   MediScribe AI - Formal Evaluation Pipeline (Stage D)   " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "[1/2] Printing Environment Diagnostics..." -ForegroundColor Yellow
python -c "import sys, jiwer, fastapi, pydantic, sklearn; print(f'Python: {sys.version.split()[0]} | jiwer: 4.0.0 | FastAPI: {fastapi.__version__} | Pydantic: {pydantic.__version__} | scikit-learn: {sklearn.__version__}')"

Write-Host "[2/2] Running Evaluation Harness across 35 Synthetic Cases..." -ForegroundColor Yellow
python scripts/evaluate.py

if ($LASTEXITCODE -ne 0) {
    Write-Error "Evaluation script failed!"
    exit 1
}

Write-Host "`nEvaluation complete! Results recorded in docs/evaluation.md and docs/evaluation_summary.json." -ForegroundColor Green
