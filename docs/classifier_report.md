# MediScribe AI - Clinical Sentence Classifier Evaluation Report

> **DISCLAIMER & REGULATORY NOTICE:**  
> This classifier is trained and evaluated on synthetic clinical sentences (525 samples).  
> In synthetic evaluation environments, clean vocabulary boundaries can inflate performance scores. In clinical practice, real speech exhibits conversational disfluency, ambient noise, and overlapping clinical domains. Predictions are displayed in the UI strictly with a `"suggestion, not fact"` badge and NEVER alter patient records autonomously.

---

## 1. Executive Summary & Model Selection

| Model Architecture | Test Accuracy | Macro-F1 | 5-Fold CV Mean | Inference Latency | Selected for App? |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Baseline (TF-IDF + Logistic Regression)** | **93.67%** | **93.65%** | **92.68% (+/- 3.48%)** | **0.03 ms** | **YES (Production)** |
| **Neural Network (TF-IDF + MLPClassifier)** | **81.01%** | **80.69%** | N/A | 0.037 ms | No |

### Model Selection Rationale
1. **Determinism and Zero Data Leakage**: The Logistic Regression baseline produces strictly deterministic probability estimates, trains in under 84.78 ms, and requires zero external GPU acceleration.
2. **Ultra-Low Latency**: Average per-sentence inference latency is `0.03 ms`, enabling instantaneous real-time section badge rendering as transcripts arrive.
3. **Interpretability**: Logistic Regression coefficients provide transparent, inspectable word-level feature weights, satisfying clinical explainability requirements.

---

## 2. Baseline Model Performance on Held-Out Test Set (n=79)

| Clinical Section Class | Precision | Recall | F1-Score | Test Support |
| :--- | :---: | :---: | :---: | :---: |
| `examination` | 94.1% | 100.0% | 97.0% | 16 |
| `follow_up` | 87.5% | 87.5% | 87.5% | 16 |
| `medical_history` | 100.0% | 100.0% | 100.0% | 16 |
| `symptom` | 88.2% | 93.8% | 90.9% | 16 |
| `treatment_plan` | 100.0% | 86.7% | 92.9% | 15 |
| **Macro Average** | **94.0%** | **93.6%** | **93.6%** | **79** |

---

## 3. Confusion Matrix

| Actual \ Predicted | `examination` | `follow_up` | `medical_history` | `symptom` | `treatment_plan` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`examination`** | 16 | 0 | 0 | 0 | 0 |
| **`follow_up`** | 0 | 14 | 0 | 2 | 0 |
| **`medical_history`** | 0 | 0 | 16 | 0 | 0 |
| **`symptom`** | 0 | 1 | 0 | 15 | 0 |
| **`treatment_plan`** | 1 | 1 | 0 | 0 | 13 |

---

## 4. 5-Fold Cross-Validation Analysis
- **Folds Tested**: 5 Stratified folds on the training split only (`train.csv`, n=367).
- **Mean Macro-F1**: `92.68%`
- **Standard Deviation**: `3.48%`
- **Zero Leakage**: Vectorizer vocabulary was fit inside each cross-validation fold using `sklearn.pipeline.Pipeline`.

---

## 5. Borderline / Misclassified Sentence Analysis

**Example 1:**  
- *Sentence:* "Order bilateral venous duplex ultrasound of lower extremities to exclude deep vein thrombosis."  
- *Ground Truth:* `treatment_plan` | *Predicted:* `examination` (Confidence: 30.8%)  
- *Clinical Analysis:* Ambiguous boundary between 'treatment_plan' and 'examination' due to overlapping clinical terminology.

**Example 2:**  
- *Sentence:* "Right lower quadrant is soft with no guarding, rebound, or rigidity."  
- *Ground Truth:* `examination` | *Predicted:* `symptom` (Confidence: 30.1%)  
- *Clinical Analysis:* Ambiguous boundary between 'examination' and 'symptom' due to overlapping clinical terminology.

**Example 3:**  
- *Sentence:* "Documented allergy to penicillin causing hives and facial swelling; avoids all beta-lactam antibiotics."  
- *Ground Truth:* `medical_history` | *Predicted:* `symptom` (Confidence: 26.3%)  
- *Clinical Analysis:* Ambiguous boundary between 'medical_history' and 'symptom' due to overlapping clinical terminology.

---

## 6. Reproducibility Parameters
- **Fixed Random Seed**: `42`
- **Python Version**: `3.14.0`
- **scikit-learn Version**: `1.9.1`
- **Training Data SHA-256**: `5e43e89bbe64606cbce267d987298f031edc3f7be72b7ac8eec31757d7c62b42`
- **Reproduction Command**: `powershell -ExecutionPolicy Bypass -File scripts/train_classifier.ps1`
