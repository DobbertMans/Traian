"""OrbWeaver Audio Lab Session-Split Classifier Evaluator (Station P3).

Pure Python 3 (stdlib only) so it runs offline in Airplane Mode and CI without numpy/sklearn.
Reads `audio_lab/features_session_split.csv`, enforces strict train/validation session
disjointness (zero session leakage), trains a data-driven standardized multinomial logistic
regression (plus a standardized k-NN k=5 cross-check) ONLY on train sessions, evaluates ONLY
on held-out validation sessions, and writes `audio_lab/confusion_matrix.json` for `P2` and `P6`.

Honesty Guardrails (`AGENTS.md` §4.2, §4.3, §4.8):
  - `lab_only` is strictly `true`; `provenance` is strictly `MODELED`.
  - No hand-tuned per-class frequency thresholds: all weights are learned from training sessions.
  - Hard negatives (e.g., steady 2-stroke moped/chainsaw) and any misclassifications are
    reported transparently in `confusion_matrix.json`.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
from pathlib import Path
from typing import Any

CLASSES = ("CLEAR", "GROUND_TRAFFIC", "DRONE")
CLASS_TO_IDX = {c: i for i, c in enumerate(CLASSES)}
MODEL_VERSION = "lab-v0.2-session-split"
UI_LABEL_RO = "Test de laborator pe clipuri proprii, separare pe sesiuni; nevalidat pe teren"

FEATURE_NAMES = (
    "has_f0",
    "f0_hz_or_0",
    "harmonic_count",
    "harmonicity",
    "spectral_flatness",
    "f0_stability_hz",
    "log1p_band_ratio",
)


def load_feature_rows(csv_path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8", newline="") as fh:
        for raw in csv.DictReader(fh):
            f0_str = raw.get("f0_hz", "").strip()
            f0_val = float(f0_str) if f0_str != "" else None
            rows.append(
                {
                    "clip_id": raw["clip_id"],
                    "file": raw["file"],
                    "session_id": raw["session_id"],
                    "split": raw["split"].strip().lower(),
                    "label": raw["label"].strip().upper(),
                    "provenance": raw.get("provenance", "HYPOTHETICAL"),
                    "f0_hz": f0_val,
                    "harmonic_count": float(raw["harmonic_count"]),
                    "harmonicity": float(raw["harmonicity"]),
                    "spectral_flatness": float(raw["spectral_flatness"]),
                    "f0_stability_hz": float(raw["f0_stability_hz"]),
                    "band_ratio": float(raw["band_ratio"]),
                    "notes": raw.get("notes", ""),
                }
            )
    if not rows:
        raise ValueError(f"Empty feature CSV: {csv_path}")
    return rows


def row_to_vector(row: dict[str, Any]) -> list[float]:
    f0 = row["f0_hz"]
    has_f0 = 1.0 if f0 is not None else 0.0
    f0_num = float(f0) if f0 is not None else 0.0
    return [
        has_f0,
        f0_num,
        float(row["harmonic_count"]),
        float(row["harmonicity"]),
        float(row["spectral_flatness"]),
        float(row["f0_stability_hz"]),
        math.log1p(max(0.0, float(row["band_ratio"]))),
    ]


def fit_standardizer(xs: list[list[float]]) -> tuple[list[float], list[float]]:
    n = len(xs)
    d = len(xs[0])
    means = [sum(x[j] for x in xs) / n for j in range(d)]
    stds: list[float] = []
    for j in range(d):
        var = sum((x[j] - means[j]) ** 2 for x in xs) / max(n, 1)
        sd = math.sqrt(var)
        stds.append(sd if sd > 1e-6 else 1.0)
    return means, stds


def apply_standardizer(xs: list[list[float]], means: list[float], stds: list[float]) -> list[list[float]]:
    return [[(x[j] - means[j]) / stds[j] for j in range(len(means))] for x in xs]


def softmax(logits: list[float]) -> list[float]:
    m = max(logits)
    exps = [math.exp(v - m) for v in logits]
    s = sum(exps)
    return [e / s for e in exps]


def fit_multinomial_logreg(
    xs_std: list[list[float]],
    ys: list[int],
    lr: float = 0.15,
    l2: float = 0.05,
    epochs: int = 800,
) -> tuple[list[list[float]], list[float]]:
    """Deterministic L2-regularized multinomial logistic regression via batch GD."""
    n = len(xs_std)
    d = len(xs_std[0])
    k = len(CLASSES)
    weights = [[0.0] * d for _ in range(k)]
    biases = [0.0] * k

    for _ in range(epochs):
        grad_w = [[0.0] * d for _ in range(k)]
        grad_b = [0.0] * k
        for x, y in zip(xs_std, ys):
            logits = [
                biases[c] + sum(weights[c][j] * x[j] for j in range(d))
                for c in range(k)
            ]
            probs = softmax(logits)
            for c in range(k):
                err = probs[c] - (1.0 if c == y else 0.0)
                grad_b[c] += err
                for j in range(d):
                    grad_w[c][j] += err * x[j]
        for c in range(k):
            biases[c] -= lr * (grad_b[c] / n)
            for j in range(d):
                weights[c][j] -= lr * ((grad_w[c][j] / n) + l2 * weights[c][j])

    return weights, biases


def predict_logreg(
    x_raw: list[float],
    means: list[float],
    stds: list[float],
    weights: list[list[float]],
    biases: list[float],
) -> tuple[str, float, dict[str, float]]:
    x_std = [(x_raw[j] - means[j]) / stds[j] for j in range(len(means))]
    logits = [
        biases[c] + sum(weights[c][j] * x_std[j] for j in range(len(means)))
        for c in range(len(CLASSES))
    ]
    probs = softmax(logits)
    best_idx = max(range(len(CLASSES)), key=lambda i: probs[i])
    prob_map = {CLASSES[i]: round(probs[i], 4) for i in range(len(CLASSES))}
    return CLASSES[best_idx], round(probs[best_idx], 4), prob_map


def predict_knn(
    x_std: list[float],
    train_x_std: list[list[float]],
    train_y: list[int],
    k: int = 5,
) -> int:
    dists = []
    for tx, ty in zip(train_x_std, train_y):
        dist2 = sum((x_std[j] - tx[j]) ** 2 for j in range(len(x_std)))
        dists.append((dist2, ty))
    dists.sort(key=lambda pair: pair[0])
    votes = [0.0] * len(CLASSES)
    for dist2, ty in dists[:k]:
        votes[ty] += 1.0 / (math.sqrt(dist2) + 1e-4)
    return max(range(len(CLASSES)), key=lambda i: votes[i])


def compute_metrics(y_true: list[int], y_pred: list[int]) -> dict[str, Any]:
    k = len(CLASSES)
    mat = [[0] * k for _ in range(k)]
    for yt, yp in zip(y_true, y_pred):
        mat[yt][yp] += 1

    total = len(y_true)
    correct = sum(mat[i][i] for i in range(k))
    acc = correct / max(total, 1)

    per_class: dict[str, dict[str, Any]] = {}
    f1s: list[float] = []
    for i, cname in enumerate(CLASSES):
        tp = mat[i][i]
        fp = sum(mat[r][i] for r in range(k) if r != i)
        fn = sum(mat[i][c] for c in range(k) if c != i)
        support = sum(mat[i])
        prec = tp / (tp + fp) if (tp + fp) > 0 else 0.0
        rec = tp / (tp + fn) if (tp + fn) > 0 else 0.0
        f1 = (2.0 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
        f1s.append(f1)
        per_class[cname] = {
            "precision": round(prec, 4),
            "recall": round(rec, 4),
            "f1": round(f1, 4),
            "support": support,
        }

    labeled = {
        CLASSES[r]: {CLASSES[c]: mat[r][c] for c in range(k)}
        for r in range(k)
    }
    return {
        "matrix": mat,
        "labeled": labeled,
        "accuracy": round(acc, 4),
        "macro_f1": round(sum(f1s) / k, 4),
        "per_class": per_class,
    }


def evaluate_session_split(csv_path: Path, out_json: Path | None = None) -> dict[str, Any]:
    rows = load_feature_rows(csv_path)
    train_rows = [r for r in rows if r["split"] == "train"]
    val_rows = [r for r in rows if r["split"] == "val"]
    if not train_rows or not val_rows:
        raise ValueError("Feature CSV must contain both 'train' and 'val' rows")

    train_sessions = sorted({r["session_id"] for r in train_rows})
    val_sessions = sorted({r["session_id"] for r in val_rows})
    overlap = sorted(set(train_sessions) & set(val_sessions))
    if overlap:
        raise ValueError(f"Session leakage detected! Overlapping sessions: {overlap}")

    train_x_raw = [row_to_vector(r) for r in train_rows]
    train_y = [CLASS_TO_IDX[r["label"]] for r in train_rows]
    val_x_raw = [row_to_vector(r) for r in val_rows]
    val_y = [CLASS_TO_IDX[r["label"]] for r in val_rows]

    means, stds = fit_standardizer(train_x_raw)
    train_x_std = apply_standardizer(train_x_raw, means, stds)
    val_x_std = apply_standardizer(val_x_raw, means, stds)

    weights, biases = fit_multinomial_logreg(train_x_std, train_y)

    lr_preds: list[int] = []
    misclassified: list[dict[str, Any]] = []
    for row, x_raw, yt in zip(val_rows, val_x_raw, val_y):
        pred_label, conf, probs = predict_logreg(x_raw, means, stds, weights, biases)
        yp = CLASS_TO_IDX[pred_label]
        lr_preds.append(yp)
        if yp != yt:
            misclassified.append(
                {
                    "clip_id": row["clip_id"],
                    "session_id": row["session_id"],
                    "actual": row["label"],
                    "predicted": pred_label,
                    "confidence": conf,
                    "probabilities": probs,
                    "notes": row["notes"],
                }
            )

    lr_metrics = compute_metrics(val_y, lr_preds)

    # Cross-check with standardized k-NN (k=5)
    knn_k = min(5, len(train_x_std))
    knn_preds = [predict_knn(vx, train_x_std, train_y, k=knn_k) for vx in val_x_std]
    knn_metrics = compute_metrics(val_y, knn_preds)

    dataset_provs = sorted({r["provenance"] for r in rows})
    dataset_prov = dataset_provs[0] if len(dataset_provs) == 1 else "MIXED"

    result: dict[str, Any] = {
        "schema_version": "1.0",
        "owner": "P3",
        "model_version": MODEL_VERSION,
        "lab_only": True,
        "provenance": "MODELED",
        "dataset_provenance": dataset_prov,
        "ui_label": UI_LABEL_RO,
        "classes": list(CLASSES),
        "train_sessions": train_sessions,
        "val_sessions": val_sessions,
        "zero_session_leakage": True,
        "train_count": len(train_rows),
        "val_count": len(val_rows),
        "confusion_matrix": lr_metrics["matrix"],
        "confusion_matrix_labeled": lr_metrics["labeled"],
        "accuracy": lr_metrics["accuracy"],
        "macro_f1": lr_metrics["macro_f1"],
        "per_class": lr_metrics["per_class"],
        "misclassified_val_clips": misclassified,
        "knn_baseline": {
            "k": knn_k,
            "accuracy": knn_metrics["accuracy"],
            "macro_f1": knn_metrics["macro_f1"],
            "confusion_matrix": knn_metrics["matrix"],
            "confusion_matrix_labeled": knn_metrics["labeled"],
        },
        "exported_model": {
            "type": "standardized_multinomial_logreg",
            "classes": list(CLASSES),
            "feature_names": list(FEATURE_NAMES),
            "band_ratio_transform": "log1p",
            "means": [round(m, 6) for m in means],
            "stds": [round(s, 6) for s in stds],
            "weights": [[round(w, 6) for w in row] for row in weights],
            "biases": [round(b, 6) for b in biases],
        },
        "honesty_notes": [
            "Lab-only evaluation on disjoint recording/generation sessions; not field-validated.",
            "GROUND_TRAFFIC clips intentionally include 4-cylinder harmonics in 120-900 Hz; "
            "single-node separation relies on f0 stability, spectral flatness, harmonicity, and band ratio.",
            "Steady 2-stroke moped/chainsaw hard negatives motivate multi-node 30-70 m/s track velocity checks "
            "and CORINE road/settlement masking (P2/P4).",
        ],
    }

    if out_json is not None:
        out_json.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def main() -> int:
    parser = argparse.ArgumentParser(
        description="OrbWeaver P3 session-split classifier evaluator (outputs confusion_matrix.json)."
    )
    parser.add_argument(
        "--csv",
        type=Path,
        default=Path(__file__).resolve().parent / "features_session_split.csv",
        help="Input session-split feature CSV.",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parent / "confusion_matrix.json",
        help="Output confusion matrix + exported model JSON.",
    )
    args = parser.parse_args()

    res = evaluate_session_split(args.csv, args.out)
    print(f"Model: {res['model_version']} | lab_only={res['lab_only']} | provenance={res['provenance']}")
    print(f"Dataset provenance: {res['dataset_provenance']} | zero_session_leakage={res['zero_session_leakage']}")
    print(f"Train ({res['train_count']} clips): {res['train_sessions']}")
    print(f"Val   ({res['val_count']} clips): {res['val_sessions']}")
    print(f"LogReg Val Accuracy: {res['accuracy']:.2%} | Macro-F1: {res['macro_f1']:.4f}")
    print(f"k-NN   Val Accuracy: {res['knn_baseline']['accuracy']:.2%} | Macro-F1: {res['knn_baseline']['macro_f1']:.4f}")
    print("Confusion Matrix (rows=actual, cols=predicted):")
    print(f"  Classes: {res['classes']}")
    for cname, row in zip(res["classes"], res["confusion_matrix"]):
        print(f"  {cname:16s}: {row}")
    if res["misclassified_val_clips"]:
        print("Misclassified validation clips (honest hard-negative report):")
        for m in res["misclassified_val_clips"]:
            print(f"  - {m['clip_id']} ({m['session_id']}): actual={m['actual']} pred={m['predicted']} conf={m['confidence']}")
    print(f"Saved -> {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
