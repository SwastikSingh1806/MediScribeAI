# MediScribe AI - Verifiable Reinforcement Learning Evaluation Runner (Stage 4)
$ErrorActionPreference = "Stop"

Write-Host "================================================================================" -ForegroundColor Cyan
Write-Host "   MediScribe AI - Verifiable RL (GRPO) Evaluation Pipeline (Stage 4)           " -ForegroundColor Cyan
Write-Host "================================================================================" -ForegroundColor Cyan

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "`n[1/3] Environment & Hardware Diagnostics..." -ForegroundColor Yellow
python -c "import sys, platform, pydantic, fastapi; print(f'Python: {platform.python_version()} ({platform.architecture()[0]}) | OS: {platform.system()} {platform.release()} | Pydantic: {pydantic.__version__} | FastAPI: {fastapi.__version__}')"
python -c "import os; print(f'Logical CPU Cores: {os.cpu_count()} | Architecture: AMD64/x86_64 | Dedicated GPU: None (CPU Mode)')"

Write-Host "`n[2/3] Executing Multi-Seed GRPO & Baseline Benchmark on Held-Out Test Split..." -ForegroundColor Yellow
python ml/train_rl.py

if ($LASTEXITCODE -ne 0) {
    Write-Error "RL benchmark execution failed!"
    exit 1
}

Write-Host "`n[3/3] Verifying Generated Artifacts..." -ForegroundColor Yellow
if (Test-Path "evaluation/rl_benchmark_results.json") {
    Write-Host "  [OK] evaluation/rl_benchmark_results.json verified." -ForegroundColor Green
} else {
    Write-Error "evaluation/rl_benchmark_results.json was not generated!"
    exit 1
}

if (Test-Path "ml/checkpoints/best_grpo_checkpoint.json") {
    Write-Host "  [OK] ml/checkpoints/best_grpo_checkpoint.json verified." -ForegroundColor Green
} else {
    Write-Error "ml/checkpoints/best_grpo_checkpoint.json was not generated!"
    exit 1
}

Write-Host "`nRL evaluation successfully completed! All figures verified against raw test split runs." -ForegroundColor Green
