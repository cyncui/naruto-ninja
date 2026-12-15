"""Fit a private browser model. Reserve whole sessions for tuning and testing."""
import argparse
import json
from collections import Counter
from itertools import groupby
from pathlib import Path

import numpy as np
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from dataset import CLASSES, matrix, samples, slots
from load import NONE, load
from matchers import StableSeal
from train import ROOT, Score, choose, decide, training_set


def images(rows):
    return np.asarray([r.frame.embedding for r in rows], dtype=np.float32)


def usable(row, hybrid):
    return bool(slots(row.frame)) and (not hybrid or len(row.frame.embedding or []) == 1024)


def fit_browser(rows, hybrid):
    x, y = training_set(rows, "B")
    if hybrid:
        image = images(rows)
        x = np.column_stack((x, np.vstack((image, image.repeat(2, axis=0)))))
    model = make_pipeline(StandardScaler(), MLPClassifier(
        hidden_layer_sizes=(64, 32), alpha=1e-3, max_iter=1500, random_state=0))
    return model.fit(x, y)


def predict(model, rows, hybrid):
    valid = [i for i, row in enumerate(rows) if usable(row, hybrid)]
    out = np.zeros((len(rows), len(CLASSES)))
    out[:, -1] = 1
    if valid:
        kept = [rows[i] for i in valid]
        x, _ = matrix(kept, "B")
        out[valid] = model.predict_proba(np.column_stack((x, images(kept))) if hybrid else x)
    return out


def weights(model, hybrid, p, m):
    scale, network = model.steps[0][1], model.steps[1][1]
    return dict(version=1, hybrid=hybrid, labels=CLASSES, p=p, m=m,
                mean=scale.mean_.tolist(), scale=scale.scale_.tolist(),
                layers=[dict(weights=w.T.tolist(), bias=b.tolist())
                        for w, b in zip(network.coefs_, network.intercepts_)])


def partitions(sessions, validation, test, hybrid):
    groups = {"fit": [], "validation": [], "test": []}
    seen = set()
    if validation == test:
        raise ValueError("Choose different validation and test sessions")
    for session in sessions:
        key = session.info.get("session")
        if not key or key in seen:
            raise ValueError(f"Missing or duplicate session id in {session.name}")
        seen.add(key)
        group = {validation: "validation", test: "test"}.get(key, "fit")
        groups[group].extend(samples(session))
    for name, rows in groups.items():
        valid = [r for r in rows if usable(r, hybrid)]
        missing = set(CLASSES) - {r.label for r in valid}
        if missing:
            raise ValueError(f"{name} needs usable examples of {', '.join(sorted(missing))}. "
                             "Include non-seal poses with hands visible.")
    return [r for r in groups["fit"] if usable(r, hybrid)], groups["validation"], groups["test"]


def hold_results(rows, said):
    """Score the first stable decision per positive clip, counting silence as a miss."""
    counts, latency = Counter(), []
    pairs = zip(rows, said, strict=True)
    for _, group in groupby(pairs, lambda pair: (pair[0].session, pair[0].clip)):
        clip = list(group)
        first = clip[0][0]
        if first.label == NONE:
            continue
        stable = StableSeal()
        for row, label in clip:
            accepted = stable.update(None if label == NONE else label, row.frame.t)
            if accepted:
                counts[first.label, accepted] += 1
                if accepted == first.label:
                    latency.append(row.frame.t - first.frame.t)
                break
        else:
            counts[first.label, NONE] += 1
    return counts, latency


def evaluate(model, validation, test, hybrid):
    probs = predict(model, validation, hybrid)
    p, m, note = choose(probs, [r.label for r in validation])
    print(f"Validation: {note} (p={p}, margin={m})")
    errors = Counter((row.label, pred) for row, pred in zip(validation, decide(probs, p, m))
                     if row.label != pred)
    for (truth, pred), count in errors.most_common(3):
        print(f"Collect more {truth}: predicted {pred} on {count} validation frames")
    said = decide(predict(model, test, hybrid), p, m)
    counts, latency = hold_results(test, said)
    print(f"First stable decision correct on {len(latency)}/{counts.total()} seal clips")
    if latency:
        print(f"Median time from first scored frame to correct decision: {np.median(latency):.0f} ms")
    score = Score()
    score.add(test, said)
    print("Held-out test: truth ↓ / prediction →", *CLASSES)
    for label in CLASSES:
        print(label, *(score.confusion[label, pred] for pred in CLASSES),
              "recall", score.recall(label), "precision", score.precision(label))
    print("False triggers/min:", score.triggers(), "over", round(score.none_ms / 1000, 1), "seconds")
    return p, m


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, nargs="?", default=ROOT / "data/recordings")
    parser.add_argument("--validation", required=True, help="session id")
    parser.add_argument("--test", required=True, help="session id")
    parser.add_argument("--hybrid", action="store_true", help="require MobileNet embeddings")
    args = parser.parse_args()
    try:
        fit, validation, test = partitions(load(args.directory), args.validation, args.test, args.hybrid)
    except ValueError as error:
        parser.error(str(error))
    model = fit_browser(fit, args.hybrid)
    p, m = evaluate(model, validation, test, args.hybrid)
    target = args.directory / ("hybrid.json" if args.hybrid else "geometry.json")
    target.write_text(json.dumps(weights(model, args.hybrid, p, m), allow_nan=False))
    print("Experimental weights:", target)


if __name__ == "__main__":
    main()
