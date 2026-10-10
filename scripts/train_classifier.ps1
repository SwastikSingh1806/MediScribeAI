# MediScribe AI - Clinical Sentence Classifier Reproducible Training Pipeline (Stage F)
$ErrorActionPreference = "Stop"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " MediScribe AI - Sentence Classifier Training Pipeline    " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "[1/3] Generating & Verifying 325-Sentence Clinical Dataset..." -ForegroundColor Yellow
python scripts/generate_ml_dataset.py
if ($LASTEXITCODE -ne 0) {
    Write-Error "Dataset generation failed!"
    exit 1
}

Write-Host "[2/3] Training Baseline & Neural Network with Fixed Random Seed (42)..." -ForegroundColor Yellow
python scripts/train_classifier.py
if ($LASTEXITCODE -ne 0) {
    Write-Error "Training and evaluation failed!"
    exit 1
}

Write-Host "[3/3] Verifying Output Artifacts..." -ForegroundColor Yellow
if (!(Test-Path "ml/model.joblib")) { Write-Error "model.joblib not found!"; exit 1 }
if (!(Test-Path "ml/model_metadata.json")) { Write-Error "model_metadata.json not found!"; exit 1 }
if (!(Test-Path "docs/classifier_report.md")) { Write-Error "docs/classifier_report.md not found!"; exit 1 }

Write-Host "`nClassifier Training and Evaluation Complete! Outputs verified in ml/ and docs/." -ForegroundColor Green
