# MediScribe AI - Clinical Sentence Classification Labelling Guide

> **DATASET GOAL & ARCHITECTURE:**  
> This dataset provides 325 synthetic clinical sentences balanced across 5 canonical sections of a standard clinical consultation record (SOAP / clinical summary structure).  
> Fixed Random Seed: `42` | Train (70%, n=227) | Validation (15%, n=49) | Test (15%, n=49)  
> Training Data SHA-256 Hash: `aa88738de625acda4a09ce94a0b4d5a21fb878a417fdbbceee6e1b42ab7a8ebb`

---

## 1. Section Taxonomy and Annotation Criteria

### Class 1: `symptom` (Subjective Chief Complaint & HPI)
- **Definition**: Subjective experiences, symptoms, duration, intensity, or complaints verbalized by the patient.
- **Key Indicators**: "complains of", "reports persistent", "feels scratchy", "pain radiating", "shortness of breath", "nausea", "headache".
- **Boundary Rule**: Does not include doctor-observed signs (which belong in `examination`) or prior illnesses (which belong in `medical_history`).

### Class 2: `medical_history` (Past Medical, Surgical & Family History)
- **Definition**: Historical conditions, chronic diagnoses, past surgeries, family medical predispositions, and long-term medications predating the current visit.
- **Key Indicators**: "history of", "diagnosed ... years ago", "underwent ... in 2018", "family history positive for", "penicillin allergy".
- **Boundary Rule**: Current acute presentation symptoms belong to `symptom`, not `medical_history`.

### Class 3: `examination` (Objective Physical Findings)
- **Definition**: Objective physical exam findings, vital signs, auscultation, palpation, and clinical maneuvers performed by the clinician.
- **Key Indicators**: "lungs are clear to auscultation", "heart regular rate and rhythm", "blood pressure measured at", "pupils are equal and reactive", "abdomen soft non-tender".
- **Boundary Rule**: Patient self-reported signs without clinical confirmation remain in `symptom`.

### Class 4: `treatment_plan` (Pharmacologic & Non-Pharmacologic Management)
- **Definition**: Therapeutic orders, newly initiated medications, dose adjustments, vaccinations, lifestyle advice, diagnostic lab orders, and referrals.
- **Key Indicators**: "prescribe ...", "initiate ...", "increase dose to", "apply topical", "order complete blood count", "recommend hydration".
- **Boundary Rule**: Scheduling future checkups belongs in `follow_up`.

### Class 5: `follow_up` (Disposition & Safety-Netting)
- **Definition**: Instructions on when to return, future clinic visits, red-flag return precautions, and monitoring milestones.
- **Key Indicators**: "follow up in clinic in ...", "return immediately if ...", "schedule repeat ... in 3 months", "call nurse triage line if".
- **Boundary Rule**: Initial prescription instructions belong to `treatment_plan`.

---

## 2. Ethical and Regulatory Annotation Integrity
1. **Synthetic Patient Safeguard**: All 325 sentences represent synthetic, de-identified clinical dialogues.
2. **Deterministic Partitions**: Data splits are stratified by class to prevent class imbalance skew.
3. **Zero Data Leakage**: Vectorizer vocabulary and classifier parameters are fit exclusively on `train.csv`.
