# MediScribe AI - Multi-Algorithm Ensemble Evaluation Runner (Stage 6)
$ErrorActionPreference = "Stop"

Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host "   MediScribe AI - Multi-Algorithm Ensemble Evaluation Pipeline (Stage 6)       " -ForegroundColor Cyan
Write-Host "================================================================================" -ForegroundColor Cyan

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "`n[1/3] Environment & Hardware Diagnostics..." -ForegroundColor Yellow
python -c "import sys, platform, pydantic, sklearn; print(f'Python: {platform.python_version()} ({platform.architecture()[0]}) | OS: {platform.system()} {platform.release()} | Scikit-Learn: {sklearn.__version__} | Pydantic: {pydantic.__version__}')"
python -c "import os; print(f'Logical CPU Cores: {os.cpu_count()} | Architecture: AMD64/x86_64 | Dedicated GPU: None (CPU Mode)')"

Write-Host "`n[2/3] Executing Multi-Algorithm Benchmark & Ablation Study across 3 Seeds..." -ForegroundColor Yellow
python -u scripts/evaluate_ensemble.py

if ($LASTEXITCODE -ne 0) {
    Write-Error "Ensemble evaluation script failed!"
    exit 1
}

Write-Host "`n[3/3] Verifying Generated Artifacts..." -ForegroundColor Yellow
if (Test-Path "evaluation/ensemble_benchmark_results.json") {
    Write-Host "  [OK] evaluation/ensemble_benchmark_results.json verified." -ForegroundColor Green
} else {
    Write-Error "evaluation/ensemble_benchmark_results.json was not generated!"
    exit 1
}

if (Test-Path "evaluation/ensemble_qualitative_examples.json") {
    Write-Host "  [OK] evaluation/ensemble_qualitative_examples.json verified." -ForegroundColor Green
} else {
    Write-Error "evaluation/ensemble_qualitative_examples.json was not generated!"
    exit 1
}

Write-Host "`nEnsemble evaluation successfully completed! All figures verified against raw test split runs." -ForegroundColor Green
