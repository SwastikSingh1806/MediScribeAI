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

Trained on synthetic clinical consultation sentences categorizing utterances into standard SOAP categories:

- **Overall Accuracy**: **97.71%**
- **Classes**: `symptom`, `medical_history`, `examination`, `treatment_plan`, `follow_up`

| Section Category | Precision | Recall | F1-Score | Support |
|------------------|:---------:|:------:|:--------:|:-------:|
| `symptom` | 0.94 | 0.98 | 0.96 | 105.0 |
| `medical_history` | 1.00 | 0.98 | 0.99 | 105.0 |
| `examination` | 0.97 | 0.99 | 0.98 | 105.0 |
| `treatment_plan` | 1.00 | 0.95 | 0.98 | 105.0 |
| `follow_up` | 0.97 | 0.98 | 0.98 | 105.0 |

---

## 4. Prescription Extraction Safety Benchmarks

| Safety Constraint | Requirement | Tested Result | Compliance |
|---|---|:---:|:---:|
| **Zero Hallucination Rule** | Missing dose/frequency stays null | 100% Flagged | PASS |
| **Allergy Conflict Gate** | Penicillin sensitivity vs Beta-lactam order | 100% Blocked | PASS |
| **Doctor Approval Exclusivity** | Non-doctor cannot approve record | 100% Rejected (403) | PASS |
| **Approved Record Immutability** | Edits to approved record force version bump | 100% Version $N+1$ | PASS |
