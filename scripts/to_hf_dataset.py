"""Convert PhysioLogic-3D puzzles into a Hugging Face dataset (Parquet) with leakage-safe splits.

Input, one of:
  --pack DIR         a pack folder from `python -m proof.generate` (task.json + two PNGs per case)
  --workspace FILE   site/evidence/workspace.json (images resolved relative to its folder)
  --jsonl FILE       the "Full training file" downloaded from the factory page
                     (images as data: URIs, local paths or http(s) URLs; URLs are fetched only with --fetch-images)

Output folder:
  data/train.parquet, data/validation.parquet, data/test.parquet
  answer_key_test.jsonl   answers for the test split only, kept apart so an eval harness can hide them
  DATASET_CARD.md         README-style card with distributions computed from the written rows
  split_report.json       which triplets/seeds went where, plus the leakage check

Splits are assigned per group, never per case. A group is the union of every case
that shares a triplet_id or a scene seed, so the three versions of one scene (and
anything else built from the same seed) always land in the same split. Groups are
stratified by route and ordered by a salted SHA-256 hash, so the split is
deterministic and independent of file order.

The Parquet files carry Hugging Face feature metadata, so

    from datasets import load_dataset
    ds = load_dataset("parquet", data_dir="OUT/data")

decodes camera_image and blueprint_image as PIL images.
"""

import argparse
import base64
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import statistics
import sys
import urllib.request

import pyarrow as pa
import pyarrow.parquet as pq

SPLITS = ("train", "validation", "test")
HIDDEN = "unanswerable_occluded"
ANSWER_FIELDS = ("answer", "answer_index")


# ---------- Readers: each returns a list of normalised row dicts ----------

def _route(task):
    if task.get("route"):
        return task["route"]
    if task.get("variant") == HIDDEN:
        return "occluded_world_height_order"
    return (task.get("proof") or {}).get("route")


def _row(case_id, *, triplet_id, seed, route, variant, tier, question, choices, answer_index,
         camera, blueprint, parameters, measurements, extra=None):
    return {
        "case_id": case_id, "triplet_id": triplet_id, "seed": seed, "route": route, "variant": variant,
        "tier": tier, "question": question, "choices": list(choices),
        "answer_index": answer_index, "answer": choices[answer_index],
        "camera": camera, "blueprint": blueprint,
        "parameters": parameters or {}, "measurements": measurements or {}, **(extra or {}),
    }


def read_pack(folder):
    rows = []
    for task_path in sorted(Path(folder).glob("*/task.json")):
        t = json.loads(task_path.read_text(encoding="utf-8"))
        proof = t.get("proof") or {}
        measurements = {k: proof[k] for k in ("margin_m", "margin_px", "visible_pixels", "reference_pixels",
                                               "labels_by_dt", "margins_by_dt_m", "settled_contact_count") if k in proof}
        if "margin_m" in measurements:
            measurements["margin_mm"] = round(measurements["margin_m"] * 1000, 2)
        rows.append(_row(
            t["case_id"], triplet_id=t.get("triplet_id"), seed=t.get("seed"), route=_route(t), variant=t["variant"],
            tier=t.get("difficulty_level"), question=t["question"], choices=t["choices"], answer_index=t["answer_index"],
            camera=("path", task_path.parent / "view_3d_multiview.png"),
            blueprint=("path", task_path.parent / "view_2d_blueprint.png"),
            parameters=proof.get("parameters"), measurements=measurements,
            extra={"process_state": t.get("process_state"), "process_state_query": t.get("process_state_query"),
                   "called_shot_2d_shortcut": t.get("called_shot_2d_shortcut"),
                   "called_shot_chiral_mirror": t.get("called_shot_chiral_mirror")}))
    return rows


def read_workspace(path):
    path = Path(path)
    w = json.loads(path.read_text(encoding="utf-8"))
    rows = []
    for c in w["cases"]:
        rows.append(_row(
            c["case_id"], triplet_id=c.get("triplet_id"), seed=c.get("seed"), route=_route(c), variant=c["variant"],
            tier=c.get("tier"), question=c["question"], choices=c["choices"], answer_index=c["answer_index"],
            camera=("path", path.parent / c["images"]["camera"]), blueprint=("path", path.parent / c["images"]["blueprint"]),
            parameters=c.get("parameters"), measurements=c.get("telemetry"),
            extra={"process_state": c.get("process_state"), "process_state_query": c.get("process_state_query"),
                   "called_shot_2d_shortcut": c.get("called_shot_2d_shortcut"),
                   "called_shot_chiral_mirror": c.get("called_shot_chiral_mirror")}))
    return rows


def read_jsonl(path):
    path = Path(path)
    rows = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        r = json.loads(line)
        choices = r.get("choices")
        index = r.get("answer_index")
        if type(index) is not int:
            if r.get("answer") not in (choices or []):
                raise SystemExit(f"{path}:{number}: row has no answer; use the full training file, not the test file")
            index = choices.index(r["answer"])
        images = r.get("images") or {}

        def ref(src):
            if not src:
                return None
            if src.startswith("data:"):
                return ("data", src)
            if src.startswith(("http://", "https://")):
                return ("url", src)
            return ("path", path.parent / src)

        rows.append(_row(
            r["case_id"], triplet_id=r.get("triplet_id"), seed=r.get("seed"), route=_route(r), variant=r.get("variant"),
            tier=r.get("tier"), question=r["question"], choices=choices, answer_index=index,
            camera=ref(images.get("camera")), blueprint=ref(images.get("blueprint")),
            parameters=r.get("parameters"), measurements=r.get("measurements")))
    return rows


# ---------- Images ----------

def load_image(ref, fetch):
    """Return {"bytes": ..., "path": ...} for a HF Image struct, or None when the image is unavailable."""
    if ref is None:
        return None
    kind, value = ref
    if kind == "path":
        p = Path(value)
        return {"bytes": p.read_bytes(), "path": p.name} if p.is_file() else None
    if kind == "data":
        header, _, payload = value.partition(",")
        data = base64.b64decode(payload) if ";base64" in header else payload.encode()
        return {"bytes": data, "path": None}
    if kind == "url":
        if not fetch:
            return {"bytes": None, "path": value}
        with urllib.request.urlopen(value, timeout=30) as response:  # noqa: S310 (user-supplied export URLs)
            return {"bytes": response.read(), "path": value.rsplit("/", 1)[-1]}
    return None


# ---------- Splits ----------

def groups_of(rows):
    """Union cases that share a triplet_id or a seed; return {case_id: group_id}."""
    parent = {r["case_id"]: r["case_id"] for r in rows}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    first_by = {}
    for r in rows:
        for label in (("triplet", r["triplet_id"]), ("seed", r["seed"])):
            if label[1] is None:
                continue
            if label in first_by:
                a, b = find(first_by[label]), find(r["case_id"])
                if a != b:
                    parent[max(a, b)] = min(a, b)
            else:
                first_by[label] = r["case_id"]
    members = defaultdict(list)
    for r in rows:
        members[find(r["case_id"])].append(r["case_id"])
    # Name a group by its triplet if it has one, else by its first case.
    names = {}
    for root, ids in members.items():
        triplets = sorted({r["triplet_id"] for r in rows if r["case_id"] in ids and r["triplet_id"]})
        names[root] = "+".join(triplets) if triplets else sorted(ids)[0]
    return {cid: names[find(cid)] for cid in parent}


def allocate(n, fractions):
    """Largest-remainder allocation of n groups; every split gets one when n >= number of splits."""
    raw = [n * f for f in fractions]
    counts = [int(x) for x in raw]
    for i in sorted(range(len(raw)), key=lambda i: raw[i] - counts[i], reverse=True)[: n - sum(counts)]:
        counts[i] += 1
    if n >= len(fractions):
        for i in range(len(counts)):
            if counts[i] == 0:
                donor = max(range(len(counts)), key=lambda j: counts[j])
                counts[donor] -= 1
                counts[i] += 1
    return counts


def assign_splits(rows, fractions, salt):
    group_of = groups_of(rows)
    route_of_group = {}
    for r in rows:
        route_of_group.setdefault(group_of[r["case_id"]], r["route"] or "unknown")
    strata = defaultdict(list)
    for g, route in route_of_group.items():
        strata[route].append(g)
    split_of_group = {}
    for route, gs in sorted(strata.items()):
        gs.sort(key=lambda g: hashlib.sha256(f"{salt}:{g}".encode()).hexdigest())
        counts = allocate(len(gs), fractions)
        i = 0
        for split, k in zip(SPLITS, counts):
            for g in gs[i:i + k]:
                split_of_group[g] = split
            i += k
    for r in rows:
        r["group_id"] = group_of[r["case_id"]]
        r["split"] = split_of_group[r["group_id"]]
    return rows


def leakage_check(rows):
    problems = []
    for field in ("triplet_id", "seed", "group_id"):
        seen = defaultdict(set)
        for r in rows:
            if r[field] is not None:
                seen[r[field]].add(r["split"])
        problems += [f"{field}={value} appears in {sorted(s)}" for value, s in seen.items() if len(s) > 1]
    return problems


# ---------- Writing ----------

IMAGE_STRUCT = pa.struct([("bytes", pa.binary()), ("path", pa.string())])
SCHEMA = pa.schema([
    ("case_id", pa.string()), ("group_id", pa.string()), ("triplet_id", pa.string()), ("seed", pa.int64()),
    ("route", pa.string()), ("variant", pa.string()), ("tier", pa.int64()),
    ("question", pa.string()), ("choices", pa.list_(pa.string())),
    ("answer", pa.string()), ("answer_index", pa.int64()),
    ("camera_image", IMAGE_STRUCT), ("blueprint_image", IMAGE_STRUCT),
    ("margin_mm", pa.float64()), ("wrist_azimuth_deg", pa.float64()),
    ("height_a_m", pa.float64()), ("height_b_m", pa.float64()), ("occluded", pa.bool_()),
    ("parameters_json", pa.string()), ("measurements_json", pa.string()),
    ("process_state", pa.string()), ("process_state_query", pa.string()),
])
HF_FEATURES = {
    "case_id": {"dtype": "string", "_type": "Value"}, "group_id": {"dtype": "string", "_type": "Value"},
    "triplet_id": {"dtype": "string", "_type": "Value"}, "seed": {"dtype": "int64", "_type": "Value"},
    "route": {"dtype": "string", "_type": "Value"}, "variant": {"dtype": "string", "_type": "Value"},
    "tier": {"dtype": "int64", "_type": "Value"}, "question": {"dtype": "string", "_type": "Value"},
    "choices": {"feature": {"dtype": "string", "_type": "Value"}, "_type": "List"},
    "answer": {"dtype": "string", "_type": "Value"}, "answer_index": {"dtype": "int64", "_type": "Value"},
    "camera_image": {"_type": "Image"}, "blueprint_image": {"_type": "Image"},
    "margin_mm": {"dtype": "float64", "_type": "Value"}, "wrist_azimuth_deg": {"dtype": "float64", "_type": "Value"},
    "height_a_m": {"dtype": "float64", "_type": "Value"}, "height_b_m": {"dtype": "float64", "_type": "Value"},
    "occluded": {"dtype": "bool", "_type": "Value"},
    "parameters_json": {"dtype": "string", "_type": "Value"}, "measurements_json": {"dtype": "string", "_type": "Value"},
    "process_state": {"dtype": "string", "_type": "Value"}, "process_state_query": {"dtype": "string", "_type": "Value"},
}


def flat(r, fetch):
    p, m = r["parameters"], r["measurements"]
    height = p.get("height") or {}
    margin = m.get("margin_mm")
    if margin is None and m.get("margin_m") is not None:
        margin = m["margin_m"] * 1000
    num = lambda v: float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
    return {
        "case_id": r["case_id"], "group_id": r["group_id"], "triplet_id": r["triplet_id"], "seed": r["seed"],
        "route": r["route"], "variant": r["variant"], "tier": r["tier"],
        "question": r["question"], "choices": r["choices"], "answer": r["answer"], "answer_index": r["answer_index"],
        "camera_image": load_image(r["camera"], fetch), "blueprint_image": load_image(r["blueprint"], fetch),
        "margin_mm": num(margin), "wrist_azimuth_deg": num(p.get("wrist_azimuth_deg")),
        "height_a_m": num(height.get("A")), "height_b_m": num(height.get("B")),
        "occluded": p.get("occluded") if isinstance(p.get("occluded"), bool) else (r["variant"] == HIDDEN),
        "parameters_json": json.dumps(p, sort_keys=True), "measurements_json": json.dumps(m, sort_keys=True),
        "process_state": r.get("process_state"), "process_state_query": r.get("process_state_query"),
    }


def write_parquet(records, path):
    table = pa.Table.from_pylist(records, schema=SCHEMA)
    meta = {b"huggingface": json.dumps({"info": {"features": HF_FEATURES}}).encode()}
    pq.write_table(table.replace_schema_metadata(meta), path)


# ---------- Dataset card ----------

def describe(values):
    values = [v for v in values if v is not None]
    if not values:
        return "n/a"
    return f"min {min(values):g}, median {statistics.median(values):g}, max {max(values):g} (n={len(values)})"


def table(header, rows):
    lines = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    lines += ["| " + " | ".join(str(c) for c in row) + " |" for row in rows]
    return "\n".join(lines)


def crosstab(records, field):
    values = sorted({str(r[field]) for r in records})
    rows = []
    for v in values:
        counts = [sum(1 for r in records if r["split"] == s and str(r[field]) == v) for s in SPLITS]
        rows.append([v, *counts, sum(counts)])
    return table([field, *SPLITS, "total"], rows)


def card(records, source, fractions, salt, problems):
    n = len(records)
    images = sum(1 for r in records for k in ("camera_image", "blueprint_image") if r[k] and r[k]["bytes"])
    triplet_rows = [r for r in records if r["variant"] != HIDDEN]
    by_variant_margin = defaultdict(list)
    for r in triplet_rows:
        by_variant_margin[r["variant"]].append(r["margin_mm"])
    light = Counter(json.dumps(json.loads(r["parameters_json"]).get("light_position")) for r in records)
    positions = Counter(r["answer_index"] for r in records)
    groups = Counter(r["split"] for r in {r["group_id"]: r for r in records}.values())
    parts = [
        "---",
        "license: other",
        "task_categories:\n- visual-question-answering",
        "pretty_name: PhysioLogic-3D verified visual puzzles",
        "configs:\n- config_name: default\n  data_files:\n" + "\n".join(
            f"  - split: {s}\n    path: data/{s}.parquet" for s in SPLITS),
        "---",
        "",
        "# PhysioLogic-3D verified visual puzzles",
        "",
        f"Generated by `scripts/to_hf_dataset.py` from `{source}`. Every number below is computed from the {n} rows written to `data/`.",
        "",
        "Each row is one multiple-choice question about two balls on a tabletop, marker A and marker B. "
        "Each question names both balls' colours: A is orange and B is teal in the classic look, and packs "
        "built with another objects style name the colours they drew. "
        "The answer was computed from the MuJoCo physics state, replayed at 1 ms and 2 ms steps, and re-measured "
        "from the rendered depth and segmentation images before the puzzle was accepted.",
        "",
        "## Splits",
        "",
        f"Target fractions {fractions[0]:g} / {fractions[1]:g} / {fractions[2]:g} of groups per route; hash salt `{salt}`. "
        "A group is every case sharing a triplet_id or a scene seed, so the three versions of one scene never cross splits.",
        "",
        table(["split", "groups", "cases"], [[s, groups.get(s, 0), sum(r["split"] == s for r in records)] for s in SPLITS]),
        "",
        "Leakage check (no triplet_id, seed or group in more than one split): "
        + ("passed." if not problems else "FAILED: " + "; ".join(problems)),
        "",
        "## Distributions",
        "",
        "### Variant",
        "",
        crosstab(records, "variant"),
        "",
        "### Route (question family)",
        "",
        crosstab(records, "route"),
        "",
        "### Answer",
        "",
        crosstab(records, "answer"),
        "",
        "### Position of the correct choice (answer_index)",
        "",
        table(["answer_index", "cases"], [[k, positions[k]] for k in sorted(positions)]),
        "",
        "### Difficulty tier",
        "",
        crosstab(records, "tier"),
        "",
        "## Parameters",
        "",
        table(["parameter", "distribution"], [
            ["margin_mm, all answerable cases", describe([r["margin_mm"] for r in triplet_rows])],
            *[[f"margin_mm, {v}", describe(vals)] for v, vals in sorted(by_variant_margin.items())],
            ["wrist_azimuth_deg, wrist_horizontal_order", describe([r["wrist_azimuth_deg"] for r in records if r["route"] == "wrist_horizontal_order"])],
            ["wrist_azimuth_deg, other routes", describe([r["wrist_azimuth_deg"] for r in records if r["route"] != "wrist_horizontal_order"])],
            ["height_a_m", describe([r["height_a_m"] for r in records])],
            ["height_b_m", describe([r["height_b_m"] for r in records])],
            ["occluded = true", sum(1 for r in records if r["occluded"])],
            ["distinct light positions", "; ".join(f"{k} x{v}" for k, v in light.most_common())],
        ]),
        "",
        f"Images present: {images} of {2 * n} (camera sheet and blueprint per case).",
        "",
        "## Fields",
        "",
        "- `case_id`, `triplet_id`, `group_id`, `seed`: identity. `group_id` is the split unit.",
        "- `route`: question family. `variant`: base, critical_flip (one physical change flips the answer), "
        "nuisance_keep (only lighting changes; the answer holds), unanswerable_occluded (ball A hidden; answer CANNOT_DETERMINE).",
        "- `question`, `choices`, `camera_image`, `blueprint_image`: the only fields a model under test should see.",
        "- `answer`, `answer_index`: the verified answer. Drop both before inference.",
        "- `margin_mm`: physical separation along the asked axis. `parameters_json`, `measurements_json`: full scene "
        "parameters and checker measurements. `process_state*`: an intermediate check question and its answer.",
        "",
        "## Use",
        "",
        "```python",
        "from datasets import load_dataset",
        'ds = load_dataset("parquet", data_dir="data")',
        'test = ds["test"].remove_columns(["answer", "answer_index", "process_state", "measurements_json", "parameters_json", "margin_mm"])',
        "```",
        "",
        "Score predictions with `python scripts/score_answers.py --key answer_key_test.jsonl --predictions preds.jsonl`.",
        "",
        "## Limits",
        "",
        "Synthetic scenes from one simulator and renderer; two balls; three question families. "
        "Small packs give wide confidence intervals: report Wilson or cluster intervals, not point accuracy alone.",
        "",
    ]
    return "\n".join(parts)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--pack", type=Path)
    source.add_argument("--workspace", type=Path)
    source.add_argument("--jsonl", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--fractions", default="0.7,0.15,0.15", help="train,validation,test fractions of groups")
    parser.add_argument("--salt", default="physiologic-3d-v1", help="change to draw a different split")
    parser.add_argument("--fetch-images", action="store_true", help="download http(s) image URLs from a JSONL export")
    args = parser.parse_args(argv)

    fractions = [float(x) for x in args.fractions.split(",")]
    if len(fractions) != 3 or abs(sum(fractions) - 1) > 1e-6 or min(fractions) < 0:
        parser.error("--fractions needs three non-negative numbers that sum to 1")
    if args.pack:
        rows, src = read_pack(args.pack), args.pack
    elif args.workspace:
        rows, src = read_workspace(args.workspace), args.workspace
    else:
        rows, src = read_jsonl(args.jsonl), args.jsonl
    if not rows:
        parser.error("no cases found")
    ids = [r["case_id"] for r in rows]
    if len(ids) != len(set(ids)):
        parser.error("duplicate case_id in input")

    assign_splits(rows, fractions, args.salt)
    problems = leakage_check(rows)
    if problems:
        print("Leakage check FAILED:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 1

    records = []
    for r in rows:
        rec = flat(r, args.fetch_images)
        rec["split"] = r["split"]
        records.append(rec)

    data = args.output / "data"
    data.mkdir(parents=True, exist_ok=True)
    for split in SPLITS:
        part = [{k: v for k, v in rec.items() if k != "split"} for rec in records if rec["split"] == split]
        write_parquet(part, data / f"{split}.parquet")
    with open(args.output / "answer_key_test.jsonl", "w", encoding="utf-8") as handle:
        for rec in records:
            if rec["split"] == "test":
                handle.write(json.dumps({"case_id": rec["case_id"], "answer": rec["answer"], "answer_index": rec["answer_index"],
                                         "variant": rec["variant"], "triplet_id": rec["triplet_id"], "route": rec["route"]}) + "\n")
    report = {
        "source": str(src), "fractions": fractions, "salt": args.salt, "leakage_problems": problems,
        "splits": {s: {"cases": sum(rec["split"] == s for rec in records),
                       "groups": sorted({rec["group_id"] for rec in records if rec["split"] == s})} for s in SPLITS},
    }
    (args.output / "split_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    (args.output / "DATASET_CARD.md").write_text(card(records, src, fractions, args.salt, problems), encoding="utf-8")
    for s in SPLITS:
        print(f"{s:10s} {report['splits'][s]['cases']:4d} cases  {len(report['splits'][s]['groups'])} groups")
    print(f"Leakage check passed. Wrote {args.output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
