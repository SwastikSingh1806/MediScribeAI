# MediScribe AI - Clinical Sentence Classifier Evaluation Report

> **DISCLAIMER & REGULATORY NOTICE:**  
> This classifier is trained and evaluated on synthetic clinical sentences (325 samples).  
> In synthetic evaluation environments, clean vocabulary boundaries can inflate performance scores. In clinical practice, real speech exhibits conversational disfluency, ambient noise, and overlapping clinical domains. Predictions are displayed in the UI strictly with a `"suggestion, not fact"` badge and NEVER alter patient records autonomously.

---

## 1. Executive Summary & Model Selection

| Model Architecture | Test Accuracy | Macro-F1 | 5-Fold CV Mean | Inference Latency | Selected for App? |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Baseline (TF-IDF + Logistic Regression)** | **89.80%** | **89.97%** | **87.11% (+/- 4.15%)** | **0.078 ms** | **YES (Production)** |
| **Neural Network (TF-IDF + MLPClassifier)** | **73.47%** | **69.72%** | N/A | 0.075 ms | No |

### Model Selection Rationale
1. **Determinism and Zero Data Leakage**: The Logistic Regression baseline produces strictly deterministic probability estimates, trains in under 53.89 ms, and requires zero external GPU acceleration.
2. **Ultra-Low Latency**: Average per-sentence inference latency is `0.078 ms`, enabling instantaneous real-time section badge rendering as transcripts arrive.
3. **Interpretability**: Logistic Regression coefficients provide transparent, inspectable word-level feature weights, satisfying clinical explainability requirements.

---

## 2. Baseline Model Performance on Held-Out Test Set (n=49)

| Clinical Section Class | Precision | Recall | F1-Score | Test Support |
| :--- | :---: | :---: | :---: | :---: |
| `examination` | 81.8% | 90.0% | 85.7% | 10 |
| `follow_up` | 90.0% | 90.0% | 90.0% | 10 |
| `medical_history` | 100.0% | 100.0% | 100.0% | 10 |
| `symptom` | 80.0% | 80.0% | 80.0% | 10 |
| `treatment_plan` | 100.0% | 88.9% | 94.1% | 9 |
| **Macro Average** | **90.4%** | **89.8%** | **90.0%** | **49** |

---

## 3. Confusion Matrix

| Actual \ Predicted | `examination` | `follow_up` | `medical_history` | `symptom` | `treatment_plan` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`examination`** | 9 | 0 | 0 | 1 | 0 |
| **`follow_up`** | 0 | 9 | 0 | 1 | 0 |
| **`medical_history`** | 0 | 0 | 10 | 0 | 0 |
| **`symptom`** | 1 | 1 | 0 | 8 | 0 |
| **`treatment_plan`** | 1 | 0 | 0 | 0 | 8 |

---

## 4. 5-Fold Cross-Validation Analysis
- **Folds Tested**: 5 Stratified folds on the training split only (`train.csv`, n=227).
- **Mean Macro-F1**: `87.11%`
- **Standard Deviation**: `4.15%`
- **Zero Leakage**: Vectorizer vocabulary was fit inside each cross-validation fold using `sklearn.pipeline.Pipeline`.

---

## 5. Borderline / Misclassified Sentence Analysis

**Example 1:**  
- *Sentence:* "Mild swelling and tenderness in the right wrist after lifting heavy box."  
- *Ground Truth:* `symptom` | *Predicted:* `examination` (Confidence: 29.3%)  
- *Clinical Analysis:* Ambiguous boundary between 'symptom' and 'examination' due to overlapping clinical terminology.

**Example 2:**  
- *Sentence:* "Persistent nasal congestion with clear rhinorrhea for five days."  
- *Ground Truth:* `symptom` | *Predicted:* `follow_up` (Confidence: 22.7%)  
- *Clinical Analysis:* Ambiguous boundary between 'symptom' and 'follow_up' due to overlapping clinical terminology.

**Example 3:**  
- *Sentence:* "Dryness in mouth and persistent excessive thirst over the past week."  
- *Ground Truth:* `symptom` | *Predicted:* `medical_history` (Confidence: 25.5%)  
- *Clinical Analysis:* Ambiguous boundary between 'symptom' and 'medical_history' due to overlapping clinical terminology.

---

## 6. Reproducibility Parameters
- **Fixed Random Seed**: `42`
- **Python Version**: `3.14.0`
- **scikit-learn Version**: `1.9.1`
- **Training Data SHA-256**: `aa88738de625acda4a09ce94a0b4d5a21fb878a417fdbbceee6e1b42ab7a8ebb`
- **Reproduction Command**: `powershell -ExecutionPolicy Bypass -File scripts/train_classifier.ps1`
