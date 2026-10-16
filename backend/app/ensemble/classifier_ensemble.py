import os
import json
import logging
import numpy as np
from typing import List, Dict, Any, Tuple, Optional
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.naive_bayes import MultinomialNB
from sklearn.metrics import accuracy_score, precision_recall_fscore_support
from sklearn.model_selection import StratifiedKFold

logger = logging.getLogger("mediscribe.ensemble.classifier")

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(CURRENT_DIR, "..", "..", ".."))


class SectionClassifierEnsemble:
    """
    Ensemble classifier for SOAP clinical section categorization:
    - Base Model 1: Discriminative TF-IDF + Logistic Regression
    - Base Model 2: Generative TF-IDF + Multinomial Naive Bayes
    - Fusion Method A: Soft Probability Averaging
    - Fusion Method B: Stacking Meta-Classifier (Logistic Regression meta-learner)
    """
    CLASSES = ["symptom", "medical_history", "examination", "treatment_plan", "follow_up"]

    def __init__(self, random_state: int = 42):
        self.random_state = random_state
        self.vectorizer = TfidfVectorizer(max_features=1500, ngram_range=(1, 2))
        self.model_lr = LogisticRegression(C=1.0, max_iter=300, random_state=random_state)
        self.model_nb = MultinomialNB(alpha=0.5)
        self.meta_classifier = LogisticRegression(C=1.0, max_iter=200, random_state=random_state)
        self.is_fitted = False

    def fit_and_evaluate(
        self,
        train_texts: List[str],
        train_labels: List[str],
        test_texts: List[str],
        test_labels: List[str]
    ) -> Dict[str, Dict[str, float]]:
        """
        Fits base classifiers with cross-validation stacking on training data,
        then evaluates Model 1, Model 2, Probability Averaging, and Stacking Meta-Classifier.
        """
        # Vectorize
        X_train = self.vectorizer.fit_transform(train_texts)
        X_test = self.vectorizer.transform(test_texts)
        y_train = np.array(train_labels)
        y_test = np.array(test_labels)

        # 1. Fit Base Models
        self.model_lr.fit(X_train, y_train)
        self.model_nb.fit(X_train, y_train)

        # 2. Build Stacking Meta-Features using 3-Fold Cross-Validation
        cv = StratifiedKFold(n_splits=3, shuffle=True, random_state=self.random_state)
        meta_features_train = np.zeros((len(train_texts), len(self.CLASSES) * 2))

        for train_idx, val_idx in cv.split(X_train, y_train):
            cv_lr = LogisticRegression(C=1.0, max_iter=300, random_state=self.random_state)
            cv_nb = MultinomialNB(alpha=0.5)

            cv_lr.fit(X_train[train_idx], y_train[train_idx])
            cv_nb.fit(X_train[train_idx], y_train[train_idx])

            # Get predicted probabilities aligned to CLASSES
            lr_probs = cv_lr.predict_proba(X_train[val_idx])
            nb_probs = cv_nb.predict_proba(X_train[val_idx])
            meta_features_train[val_idx] = np.hstack([lr_probs, nb_probs])

        # Fit Meta-Classifier
        self.meta_classifier.fit(meta_features_train, y_train)
        self.is_fitted = True

        # 3. Predict on Test Set
        probs_lr = self.model_lr.predict_proba(X_test)
        probs_nb = self.model_nb.predict_proba(X_test)
        preds_lr = self.model_lr.predict(X_test)
        preds_nb = self.model_nb.predict(X_test)

        # Method A: Probability Averaging
        probs_avg = 0.5 * (probs_lr + probs_nb)
        preds_avg = [self.model_lr.classes_[idx] for idx in np.argmax(probs_avg, axis=1)]

        # Method B: Stacking Meta-Classifier
        meta_features_test = np.hstack([probs_lr, probs_nb])
        preds_stack = self.meta_classifier.predict(meta_features_test)

        # Compute Metrics
        results = {}
        for name, preds in [
            ("TF-IDF + Logistic Regression", preds_lr),
            ("TF-IDF + Multinomial Naive Bayes", preds_nb),
            ("Probability Averaging Ensemble", preds_avg),
            ("Stacking Meta-Classifier Ensemble", preds_stack)
        ]:
            acc = round(accuracy_score(y_test, preds) * 100.0, 2)
            p, r, f1, _ = precision_recall_fscore_support(y_test, preds, average="weighted", zero_division=0)
            results[name] = {
                "accuracy": acc,
                "precision": round(p * 100.0, 2),
                "recall": round(r * 100.0, 2),
                "f1_score": round(f1 * 100.0, 2)
            }

        return results
