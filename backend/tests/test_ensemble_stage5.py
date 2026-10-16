import pytest
from app.ensemble.transcription_ensemble import TranscriptionEnsemble
from app.ensemble.classifier_ensemble import SectionClassifierEnsemble


def test_transcription_ensemble_word_alignment_and_discrepancy():
    ens = TranscriptionEnsemble(weight_a=0.6, weight_b=0.4)

    text_a = "patient has severe dry cough for four days"
    text_b = "patient has mild dry cough for 4 days"
    reference = "patient has dry cough for four days"

    res = ens.evaluate_wer(reference, text_a, text_b)

    assert len(res.aligned_words) > 0
    assert res.discrepancy_count > 0
    # Confirm that differing words (severe vs mild) are flagged as discrepancies
    discrepancy_words = [item for item in res.aligned_words if item.is_discrepancy]
    assert len(discrepancy_words) > 0
    assert any(item.confidence <= 0.65 for item in discrepancy_words)

    # WER is computed and numeric
    assert res.model_a_wer is not None
    assert res.model_b_wer is not None
    assert res.ensemble_wer is not None


def test_section_classifier_ensemble_averaging_and_stacking():
    classifier_ens = SectionClassifierEnsemble(random_state=42)

    train_texts = [
        "patient reports severe dry cough and fever",
        "throat pain and difficulty swallowing since yesterday",
        "past history of asthma and seasonal allergies",
        "diagnosed with type 2 diabetes five years ago",
        "lungs sound clear bilaterally on auscultation",
        "heart sounds normal S1 and S2 without murmur",
        "prescribe Amoxicillin 500mg twice daily for 7 days",
        "take Dextromethorphan syrup 10mL every 8 hours as needed",
        "follow up in clinic in two weeks",
        "return immediately if symptoms worsen or fever spikes"
    ] * 6  # 60 samples

    train_labels = [
        "symptom", "symptom",
        "medical_history", "medical_history",
        "examination", "examination",
        "treatment_plan", "treatment_plan",
        "follow_up", "follow_up"
    ] * 6

    test_texts = [
        "complaining of sharp headache and nausea",
        "history of hypertension managed with Lisinopril",
        "erythematous pharynx with no tonsillar exudate",
        "start Ibuprofen 400mg every 6 hours with food",
        "recheck blood pressure in one month"
    ]
    test_labels = [
        "symptom",
        "medical_history",
        "examination",
        "treatment_plan",
        "follow_up"
    ]

    results = classifier_ens.fit_and_evaluate(train_texts, train_labels, test_texts, test_labels)

    assert "TF-IDF + Logistic Regression" in results
    assert "TF-IDF + Multinomial Naive Bayes" in results
    assert "Probability Averaging Ensemble" in results
    assert "Stacking Meta-Classifier Ensemble" in results

    for model_name, metrics in results.items():
        assert "accuracy" in metrics
        assert "precision" in metrics
        assert "recall" in metrics
        assert "f1_score" in metrics
        assert 0.0 <= metrics["accuracy"] <= 100.0
