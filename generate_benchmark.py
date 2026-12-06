"""Compile deterministic evaluation and image-supervision splits from the scene factory."""

import argparse
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from contextlib import nullcontext
from hashlib import sha256
from io import BytesIO
import json
from math import isfinite
import multiprocessing as mp
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
from tqdm import tqdm

from dataset_schema import (
    CELLS, FILENAMES, FRAME_SIZE, PER_CELL, SCHEMAS, SEED_BOUNDS, task_id,
)
from sft_supervision import compile_unique_sft


def encode_frame(image):
    if image.size != FRAME_SIZE or image.mode != "RGB":
        raise ValueError(f"Expected an RGB {FRAME_SIZE} frame, got {image.mode} {image.size}")
    buffer = BytesIO()
    image.save(buffer, format="PNG", compress_level=3)
    return buffer.getvalue(), sha256(image.tobytes()).digest()


def canonical_json(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def render_candidate(request):
    from generator.scene_composer import RejectedScene, generate_task

    split, seed, pillar, tier = request
    try:
        task = generate_task(seed, pillar, tier)
    except RejectedScene as exc:
        reason = str(getattr(exc, "reason", exc)).strip()
        return None, None, reason or "rejected_scene"
    if (task["seed"], task["pillar_id"], task["difficulty_level"]) != (seed, pillar, tier):
        raise ValueError(f"Generator returned incorrect identifiers for {request}")
    if len(task["raw_frames"]) != len(task["som_frames"]) or not task["raw_frames"]:
        raise ValueError(f"Generator returned unpaired frames for {request}")
    if len(task["choices"]) != 4 or len(set(task["choices"])) != 4:
        raise ValueError(f"Generator returned invalid choices for {request}")
    if not (0 <= task["answer_index"] < 4) or not isfinite(task["measurement"]):
        raise ValueError(f"Generator returned invalid label or measurement for {request}")
    raw, raw_hashes = zip(*(encode_frame(img) for img in task["raw_frames"]))
    som, som_hashes = zip(*(encode_frame(img) for img in task["som_frames"]))
    diagnostics = dict(task["diagnostics"])
    if split == "sft":
        diagnostics["supervision"] = {
            "verdict_explanation": task["verdict_explanation"],
            "measurement_name": task.get("measurement_name", "reported measurement"),
            "prompt_context": task.get("prompt_context", {}),
        }
    row = {
        "task_id": task_id(split, seed), "seed": seed, "pillar_id": pillar,
        "difficulty_level": tier, "question": task["question"], "caption": task["caption"],
        "choices": list(task["choices"]), "answer_index": int(task["answer_index"]),
        "measurement": float(task["measurement"]), "unit": task["unit"],
        "parameters_json": canonical_json(task["parameters"]),
        "diagnostics_json": canonical_json(diagnostics),
        "raw_images": list(raw), "som_images": list(som),
    }
    return row, set(raw_hashes) | set(som_hashes), None


def candidate_streams(split, master_seed):
    lower, upper = SEED_BOUNDS[split]
    # A fixed eval pool bounds startup memory while leaving 5,000 attempts per cell.
    upper = min(upper, lower + 100_000)
    rng = np.random.default_rng(np.random.SeedSequence([master_seed, {"eval": 0, "sft": 1}[split]]))
    permutation = rng.permutation(np.arange(lower, upper, dtype=np.int64)).tolist()
    return {cell: iter(permutation[i::len(CELLS)]) for i, cell in enumerate(CELLS)}


def load_other_hashes(path):
    from PIL import Image

    hashes = set()
    if path.is_file():
        parquet = pq.ParquetFile(path)
        for batch in tqdm(parquet.iter_batches(batch_size=16, columns=["raw_images", "som_images"]),
                          desc="Hashing retained split"):
            for row in batch.to_pylist():
                for png in row["raw_images"] + row["som_images"]:
                    with Image.open(BytesIO(png)) as image:
                        hashes.add(sha256(image.tobytes()).digest())
    return hashes


def compile_split(output_dir, split, per_cell, master_seed, max_attempts, seen_hashes, executor, stats):
    schema = SCHEMAS[split]
    streams = candidate_streams(split, master_seed)
    attempt_counts = Counter()
    accepted_counts = Counter()
    reason_counts = defaultdict(Counter)
    seen_prompts = set()
    for pillar, tier in CELLS:
        stats[f"{pillar}:{tier}"] = {"attempts": 0, "accepted": 0, "rejections": {}, "rejected_samples": []}
    output = output_dir / FILENAMES[split]
    staging = output.with_suffix(".parquet.part")
    try:
        with pq.ParquetWriter(staging, schema, compression="zstd", compression_level=3,
                              use_dictionary=False) as writer, tqdm(
            total=per_cell * len(CELLS), desc=f"Compiling {split}", unit="scene",
        ) as progress:
            for _ in range(per_cell):
                pending = list(CELLS)
                round_rows = {}
                retry_counts = Counter()
                while pending:
                    for cell in pending:
                        if retry_counts[cell] >= max_attempts:
                            raise RuntimeError(f"Attempt limit for {split} {cell}: {dict(reason_counts[cell])}")
                    requests = []
                    for pillar, tier in pending:
                        key = f"{pillar}:{tier}"
                        seed = next(streams[pillar, tier], None)
                        if seed is None:
                            raise RuntimeError(f"Exhausted seed pool for {split} {key}")
                        requests.append((split, seed, pillar, tier))
                        retry_counts[pillar, tier] += 1
                        attempt_counts[pillar, tier] += 1
                        stats[key]["attempts"] = attempt_counts[pillar, tier]
                    results = executor.map(render_candidate, requests) if executor else map(render_candidate, requests)
                    for candidate, (row, frame_hashes, reason) in zip(requests, results):
                        cell = candidate[2:]
                        key = f"{cell[0]}:{cell[1]}"
                        if reason is None and frame_hashes & seen_hashes:
                            reason = "duplicate-rendered-frame"
                        if reason is not None:
                            reason_counts[cell][reason] += 1
                            stats[key]["rejections"] = dict(sorted(reason_counts[cell].items()))
                            if len(stats[key]["rejected_samples"]) < 12:
                                stats[key]["rejected_samples"].append({"seed": candidate[1], "reason": reason})
                        else:
                            seen_hashes.update(frame_hashes)
                            round_rows[cell] = row
                            accepted_counts[cell] += 1
                            stats[key]["accepted"] = accepted_counts[cell]
                            progress.update()
                    pending = [cell for cell in CELLS if cell not in round_rows]
                rows = [round_rows[cell] for cell in CELLS]
                if split == "sft":
                    for row in rows:
                        row.update(compile_unique_sft(row, seen_prompts))
                writer.write_table(pa.Table.from_pylist(rows, schema=schema))
        staging.replace(output)
    finally:
        staging.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output-dir", type=Path, default=Path("data"))
    parser.add_argument("--split", choices=("both", "eval", "sft"), default="both")
    parser.add_argument("--seed", type=int, default=42, help="Master candidate-order seed.")
    parser.add_argument("--num-tasks", type=int, choices=(500,), default=500,
                        help="Canonical evaluation split size; use --per-cell for smoke runs.")
    parser.add_argument("--per-cell", type=int, help="Override counts for a smoke run in a separate directory.")
    parser.add_argument("--max-attempts", type=int, default=16, help="Maximum attempts per requested row.")
    parser.add_argument("--workers", type=int, default=1, help="Independent spawned scene workers.")
    args = parser.parse_args()
    if args.seed < 0 or min(args.workers, args.max_attempts) < 1 or (args.per_cell is not None and args.per_cell < 1):
        parser.error("Use a nonnegative seed and positive counts.")
    if args.per_cell is not None and args.output_dir.resolve() == Path("data").resolve():
        parser.error("Use a separate --output-dir with --per-cell.")
    args.output_dir.mkdir(parents=True, exist_ok=True)
    report_path = args.output_dir / "generation_audit.json"
    selected = ("eval", "sft") if args.split == "both" else (args.split,)
    source_dir = Path(__file__).resolve().parent
    paths = ("generate_benchmark.py", "dataset_schema.py", "sft_supervision.py", "sft_templates.py",
             "generator/scene_composer.py", "generator/som_renderer.py", "generator/physics_verifier.py",
             "validator/sanity_checks.py")
    source_hashes = {name: sha256((source_dir / name).read_bytes()).hexdigest() for name in paths}
    report = {"master_seed": args.seed, "max_attempts_per_row": args.max_attempts, "splits": {}}
    if args.split != "both" and report_path.exists():
        previous = json.loads(report_path.read_text())
        for split, stats in previous["splits"].items():
            if split not in selected and (args.output_dir / FILENAMES[split]).is_file():
                report["splits"][split] = stats
    seen_hashes = set()
    if args.split != "both":
        other = "sft" if args.split == "eval" else "eval"
        seen_hashes = load_other_hashes(args.output_dir / FILENAMES[other])
    pool = (ProcessPoolExecutor(max_workers=args.workers, mp_context=mp.get_context("spawn"))
            if args.workers > 1 else nullcontext())
    try:
        with pool as executor:
            for split in selected:
                per_cell = args.per_cell if args.per_cell is not None else PER_CELL[split]
                split_log = {"requested_per_cell": per_cell, "master_seed": args.seed, "completed": False,
                             "source_sha256": source_hashes, "cells": {}}
                report["splits"][split] = split_log
                compile_split(args.output_dir, split, per_cell, args.seed, args.max_attempts,
                              seen_hashes, executor, split_log["cells"])
                split_log["completed"] = True
                print(f"{split}: wrote {len(CELLS) * per_cell} examples to {args.output_dir / FILENAMES[split]}", flush=True)
    finally:
        report_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")


if __name__ == "__main__":
    main()
