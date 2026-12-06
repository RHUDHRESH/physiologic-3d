"""Reproducible, non-VLM chance and shared text/vision classifier probes."""
from __future__ import annotations

import argparse
from hashlib import sha256
from pathlib import Path
import json

import numpy as np
from PIL import Image
from scipy.sparse import csr_matrix, hstack
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from tqdm.auto import tqdm

from .protocol import iter_rows, load_png, make_input, paired_contrasts, prediction_row, summarize, validate_population
from .strata import physical_strata

CONDITIONS = ("A", "B", "C0")
CHANCE = "uniform_chance_seed42"
PROBE = "cpu_joint_logistic_probe"
FEATURE_WIDTH = 2 * (8 * 8 * 3 + 16 * 3 + 4 * 4 * 2)


def image_features(payload):
    """Per-view color layout, histograms and unsigned local edges."""
    image = load_png(payload)
    width, height = image.size
    halves = (image.crop((0, 0, width // 2, height)), image.crop((width // 2, 0, width, height)))
    features = []
    for half in halves:
        low = np.asarray(half.resize((8, 8), Image.Resampling.BOX), dtype=np.float32) / 255
        mid = np.asarray(half.resize((32, 32), Image.Resampling.BOX), dtype=np.float32) / 255
        gray = mid.mean(axis=2)
        dx = np.abs(np.diff(gray, axis=1, prepend=gray[:, :1])).reshape(4, 8, 4, 8).mean(axis=(1, 3))
        dy = np.abs(np.diff(gray, axis=0, prepend=gray[:1])).reshape(4, 8, 4, 8).mean(axis=(1, 3))
        hist = np.concatenate([np.histogram(channel, bins=16, range=(0, 1))[0] / 1024
                               for channel in np.moveaxis(mid, -1, 0)])
        features.append(np.concatenate((low.ravel(), hist, dx.ravel(), dy.ravel())))
    return np.concatenate(features).astype(np.float32, copy=False)


def vision_vector(payloads):
    if not payloads:
        return np.zeros(FEATURE_WIDTH * 3 + 1, dtype=np.float32)
    frames = np.stack([image_features(payload) for payload in payloads])
    return np.concatenate((frames[0], frames.mean(axis=0), frames[-1] - frames[0], [1])).astype(np.float32)


class JointProbe:
    def __init__(self):
        self.text = TfidfVectorizer(ngram_range=(1, 2), min_df=2, sublinear_tf=True, dtype=np.float64)
        self.vision = StandardScaler()
        self.classifier = LogisticRegression(C=1.0, max_iter=600, solver="lbfgs", random_state=42)

    def design(self, prompts, vectors, *, fit=False):
        text = self.text.fit_transform(prompts) if fit else self.text.transform(prompts)
        vision = self.vision.fit_transform(vectors) if fit else self.vision.transform(vectors)
        # Scale this block to comparable vector length to unit-norm TF-IDF.
        return hstack((text, csr_matrix(vision / np.sqrt(vision.shape[1]))), format="csr")

    def fit(self, prompts, vectors, labels):
        if set(labels) != set(range(4)):
            raise ValueError("Adaptation split did not cover all four labels")
        self.classifier.fit(self.design(prompts, vectors, fit=True), labels)

    def predict(self, prompts, vectors):
        return self.classifier.predict(self.design(prompts, vectors))


def load_features(path, *, expected_cells=None):
    rows, prompts, vectors, image_hashes = [], [], [], set()
    for row in tqdm(iter_rows(path), desc=f"Featurizing {path.stem}", unit="task"):
        option_order = sorted(range(len(row["choices"])), key=row["choices"].__getitem__)
        canonical = {**row, "choices": [row["choices"][i] for i in option_order]}
        for condition in CONDITIONS:
            model_input = make_input(canonical, condition)
            prompts.append(model_input.prompt)
            vectors.append(vision_vector(model_input.images))
            image_hashes.update(sha256(payload).digest() for payload in model_input.images)
        metadata = {k: row[k] for k in ("task_id", "seed", "pillar_id", "difficulty_level", "choices",
                                         "answer_index", "parameters_json", "diagnostics_json")}
        rows.append({**metadata, "probe_option_order": option_order})
    ids, seeds = validate_population(rows, expected_cells)
    return rows, prompts, np.stack(vectors), ids, seeds, image_hashes


def write_artifacts(output, predictions, *, settings):
    output.mkdir(parents=True, exist_ok=True)
    summary = {"protocol": settings, "metrics": summarize(predictions), "contrasts": paired_contrasts(predictions),
               "physical_strata": physical_strata(predictions)}
    with (output / "predictions.jsonl").open("w") as stream:
        for row in predictions:
            stream.write(json.dumps(row, sort_keys=True) + "\n")
    (output / "results_summary.json").write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n")
    return summary


def main():
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("--eval", type=Path, default=Path("data/physiologic_eval_500.parquet"))
    arg.add_argument("--sft", type=Path, default=Path("data/physiologic_adaption_sft_1500.parquet"))
    arg.add_argument("--output", type=Path, default=Path("results"))
    arg.add_argument("--smoke", action="store_true", help="Accept incomplete strata for integration checks")
    args = arg.parse_args()
    train, train_prompts, train_vectors, train_ids, train_seeds, train_hashes = load_features(
        args.sft, expected_cells=None if args.smoke else 75)
    test, test_prompts, test_vectors, test_ids, test_seeds, test_hashes = load_features(
        args.eval, expected_cells=None if args.smoke else 25)
    if train_ids & test_ids or train_seeds & test_seeds or train_hashes & test_hashes:
        raise ValueError("Adaptation and evaluation overlap in task IDs, seeds or encoded PNG bytes")
    if any(seed >= 10000 for seed in train_seeds) or any(seed < 10000 for seed in test_seeds):
        raise ValueError("Scene seeds do not follow the declared split ranges")
    repeated_prompts = {}
    for col, condition in enumerate(CONDITIONS):
        fit_text = set(train_prompts[col::len(CONDITIONS)])
        repeated_prompts[condition] = sum(prompt in fit_text for prompt in test_prompts[col::len(CONDITIONS)])
    label_histogram = np.bincount([row["answer_index"] for row in test], minlength=4).tolist()
    model = JointProbe()
    model.fit(train_prompts, train_vectors, [row["probe_option_order"].index(row["answer_index"])
                                            for row in train for _ in CONDITIONS])
    probe_ranks = model.predict(test_prompts, test_vectors).reshape(len(test), len(CONDITIONS))
    probe_answers = np.take_along_axis(np.asarray([r["probe_option_order"] for r in test]), probe_ranks, axis=1)
    random_answers = np.random.default_rng(42).integers(0, 4, len(test))
    predictions = [prediction_row(row, model_name, condition, int(guesses[i, j]))
                   for model_name, guesses in ((CHANCE, np.repeat(random_answers[:, None], len(CONDITIONS), axis=1)),
                                               (PROBE, probe_answers))
                   for i, row in enumerate(test) for j, condition in enumerate(CONDITIONS)]
    summary = write_artifacts(args.output, predictions, settings={
        "eval_split": args.eval.name, "train_split": args.sft.name, "smoke": args.smoke,
        "population": "all supplied evaluation tasks; abstention counts as incorrect",
        "eval_answer_index_counts": label_histogram,
        "same_condition_canonical_eval_prompt_exact_reuse_counts": repeated_prompts,
        "prompt_reuse_note": "the CPU probe sorts options lexicographically and predicts their rank, then maps to the "
                             "original option index; identical canonical texts can occur on distinct scenes",
        "chance": "seeded uniform option index, reused across modalities of a task (expected accuracy 0.25)",
        "probe": "one logistic classifier trained jointly on three allowlisted views per adaptation task; "
                 "shared word TF-IDF and handcrafted image-layout, histogram, and edge features; no VLM",
        "contrasts": "95% percentile intervals, bootstrap paired tasks within pillar × tier, 5000 draws, seed 42; "
                     "conditional on fitted weights and fixed benchmark scene mix",
        "vlm": "not run locally; evaluate separately using Colab notebook", "qlora": "not run locally"})
    print([r for r in summary["metrics"] if r["pillar_id"] == r["difficulty_level"] == 0], flush=True)


if __name__ == "__main__":
    main()
