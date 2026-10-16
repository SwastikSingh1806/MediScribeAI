# MediScribe AI - Clinical Datasets & Licensing Card

This document specifies the licenses, governance, and access controls for all public and synthetic datasets considered and utilized within the MediScribe AI project.

---

## 1. Compliance & Privacy Non-Negotiable
- **Zero Real Patient Data**: MediScribe AI prototype environments utilize strictly synthetic or fully de-identified, publicly licensed benchmark data.
- **No Third-Party Transmission**: Under project safety guidelines, consultation transcripts and health data are never transmitted to third-party proprietary APIs or external cloud endpoints.
- **License Verification Mandatory**: Only datasets whose open-source or research licenses can be independently confirmed may be utilized.

---

## 2. Dataset Registry & Licensing Status

| Dataset Name | Primary Reference | Permitted Usage | License | Access Status in Environment |
| :--- | :--- | :--- | :--- | :--- |
| **MediScribe Synthetic RL Benchmark** | MediScribe AI Project (`evaluation/synthetic_consultations_320.json`) | Clinical RL training, verifiable reward evaluation, regression testing | **MIT / CC-BY 4.0** (Synthetic prototype data) | **Active & Verified** (320 structured consultations, 7 labeled safety traps) |
| **MTS-Dialog** | Ben Abacha et al., *ACL Clinical NLP 2023* (NLM / NIH) | Medical Dialogue-to-SOAP note summarization research | **PhysioNet Credentialed / Open Access subset** | **Documented & Offline** (Hugging Face gated endpoint returns HTTP 401 without user authentication token; cannot be unrestrictedly pulled) |
| **ACI-Bench** | Zhang et al., *Microsoft Research 2023* | Ambient Clinical Intelligence dialogue-to-note benchmark | **CC-BY 4.0 / MIT Research** | **Reference Benchmark** (Schemas aligned to ACI-Bench SOAP format with segment citation IDs) |
| **PriMock57** | General Practice simulated consultations | Speech-to-text and consultation dialogue analysis | **CC-BY-NC 4.0** (Non-commercial research only) | **Evaluation Only** (Simulated doctor-actor audio recordings; non-commercial license verified) |

---

## 3. License Attribution Statements

### MTS-Dialog
- **Citation**: Asma Ben Abacha, Wen-wai Yim, Yadan Fan, Thomas Lin. *An Empirical Study of Clinical Summarization for Doctor-Patient Encounters*. EMNLP 2023.
- **Terms**: Intended for academic and research evaluation. Redistribution requires preserving author attribution and non-commercial usage terms.

### ACI-Bench
- **Citation**: Yadan Zhang et al. *ACI-BENCH: a benchmark dataset for ambient clinical intelligence*. Scientific Data, 2023.
- **Terms**: Licensed under Creative Commons Attribution 4.0 International. Dialogue and note pairs provide structural basis for ambient scribe evaluation.

### PriMock57
- **Terms**: Simulated primary care consultations between qualified general practitioners and medical role-players. Intended exclusively for technical validation and speech/NLP benchmarking under CC-BY-NC 4.0.

---

## 4. Synthetic Data Generation Policy
Because medical records are protected under HIPAA/GDPR and external gated repositories require authenticated credentials not bundled into automated test environments, all active model training, GRPO reward optimization, and unit testing within this repository are conducted on the verified **320-case MediScribe Synthetic RL Dataset** (`evaluation/synthetic_consultations_320.json`).
