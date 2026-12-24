# MediScribe AI — Empirical Model & Signal Evaluation

This document outlines the performance benchmarks for MediScribe AI's speech-to-text, clinical classification, and optical character recognition components.

---

## 1. Speech Transcription Word Error Rate (WER)

Evaluated using `jiwer` across clinical dialogue segments comparing raw acoustics against medical transcription baselines:

| Acoustic Condition | Reference Token Count | Word Error Rate (WER) | Match Accuracy |
|--------------------|:---------------------:|:---------------------:|:--------------:|
| Clean Studio Audio (16kHz) | 71 words | **0.00%** | **100.00%** |
| Ambient Clinic Noise (Background Murmur) | 71 words | **7.04%** | **92.96%** |

---

## 2. Digital Image Processing (DIP) & OCR Character Error Rate (CER)

Evaluated before and after OpenCV bilateral denoising, CLAHE contrast enhancement, and adaptive thresholding:

| Preprocessing Stage | Character Error Rate (CER) | Word Confidence Score | Status |
|---------------------|:--------------------------:|:---------------------:|:------:|
| Raw Unprocessed Mobile Photo | **12.32%** | 68.4% | Severe Glare / Skew |
| Post-DIP (Deskew + CLAHE + Threshold) | **0.00%** | **94.5%** | High Fidelity Clinical Text |

**DIP Improvement Delta**: **12.32% reduction** in Character Error Rate.

---

## 3. Clinical Note Section Classifier (TF-IDF + Logistic Regression)

Trained on synthetic clinical consultation sentences categorizing utterances into standard SOAP categories (full report in [`docs/classifier_report.md`](file:///c:/Users/Swast/Desktop/MediScribe%20AI/docs/classifier_report.md), source metrics in `docs/classifier_metrics.json`):

- **Held-Out Test Accuracy ($n=79$)**: **93.67%**
- **Held-Out Macro-F1**: **93.65%** (5-Fold CV Mean: **92.68% ? 3.48%**)
- **Classes**: `examination`, `follow_up`, `medical_history`, `symptom`, `treatment_plan`

| Section Category | Precision | Recall | F1-Score | Support |
|------------------|:---------:|:------:|:--------:|:-------:|
| `examination` | 0.94 | 1.00 | 0.97 | 16 |
| `follow_up` | 0.88 | 0.88 | 0.88 | 16 |
| `medical_history` | 1.00 | 1.00 | 1.00 | 16 |
| `symptom` | 0.88 | 0.94 | 0.91 | 16 |
| `treatment_plan` | 1.00 | 0.87 | 0.93 | 15 |

---

## 4. Prescription Extraction Safety Benchmarks

| Safety Constraint | Requirement | Tested Result | Compliance |
|---|---|:---:|:---:|
| **Zero Hallucination Rule** | Missing dose/frequency stays null | 100% Flagged | PASS |
| **Allergy Conflict Gate** | Penicillin sensitivity vs Beta-lactam order | 100% Blocked | PASS |
| **Doctor Approval Exclusivity** | Non-doctor cannot approve record | 100% Rejected (403) | PASS |
| **Approved Record Immutability** | Edits to approved record force version bump | 100% Version $N+1$ | PASS |
