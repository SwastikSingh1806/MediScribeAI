import os
import csv
import joblib
from sklearn.model_selection import train_test_split
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score


def train_model():
    current_dir = os.path.dirname(__file__)
    data_path = os.path.join(current_dir, "data", "clinical_sentences.csv")
    model_path = os.path.join(current_dir, "model.joblib")

    print(f"Loading clinical sentence dataset from {data_path}...")
    sentences = []
    labels = []
    with open(data_path, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            sentences.append(row["sentence"])
            labels.append(row["label"])

    classes = sorted(list(set(labels)))
    print(f"Loaded {len(sentences)} samples across {len(classes)} classes: {classes}")

    X_train, X_test, y_train, y_test = train_test_split(
        sentences, labels, test_size=0.25, random_state=42, stratify=labels
    )

    pipeline = Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=(1, 2), stop_words="english", min_df=1)),
        ("clf", LogisticRegression(C=1.0, max_iter=200, random_state=42))
    ])

    print("Training TF-IDF + Logistic Regression baseline...")
    pipeline.fit(X_train, y_train)

    y_pred = pipeline.predict(X_test)
    acc = accuracy_score(y_test, y_pred)
    report = classification_report(y_test, y_pred, zero_division=0)
    cm = confusion_matrix(y_test, y_pred, labels=pipeline.classes_)

    print("\n================ EVALUATION METRICS ================")
    print(f"Overall Accuracy: {acc * 100:.2f}%")
    print("\nClassification Report:\n", report)
    print("Confusion Matrix:\n", cm)
    print("Classes:\n", pipeline.classes_)
    print("====================================================\n")

    joblib.dump(pipeline, model_path)
    print(f"Saved trained model to {model_path} successfully.")
    return pipeline


if __name__ == "__main__":
    train_model()
