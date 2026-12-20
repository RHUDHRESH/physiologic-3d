"""Matched PNG evaluation. Python 3.10+ and standard library only for local grading."""
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import random
import re
from zipfile import ZipFile

PUBLIC_SHA = "dbcae5b9c3c8ef5bcfe89308ddd13ecb47bef3d741dff87269fa3e222b4cc031"
PRIVATE_SHA = "ae03ab339fad4a7a0d04873729aeb3eb0fa6c322852b49fe24f5237fbb690d81"
MODES = ("blind", "visual", "shuffled")


def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def records(z, name):
    with z.open(name) as f:
        return [json.loads(line) for line in f if line.strip()]


def unique(rows):
    result = {row["id"]: row for row in rows}
    if len(result) != len(rows):
        raise ValueError("Repeated record ID")
    return result


def select(public, scope):
    """Choose entire prompt classes using public data only, preserving every matched pair."""
    with ZipFile(public) as z:
        rows = records(z, "questions.jsonl")
        images = {row["image"] for row in rows}
        names = z.namelist()
        if (not rows or len(images) != len(rows) or len(set(names)) != len(names)
                or set(names) - {"README.txt", "questions.jsonl"} != images
                or any(set(r) != {"question", "image", "id"} for r in rows)
                or any(not re.fullmatch(r"images/[a-f0-9]{16}\.png", x) for x in images)):
            raise ValueError("Expected only the blind matched PNG delivery")
    unique(rows)
    groups = defaultdict(list)
    for row in rows:
        groups[row["question"]].append(row)
    chosen = {}
    for text in sorted(groups, key=lambda t: (len(groups[t]), t)):
        kind = text.split(" ", 2)[:2]
        chosen.setdefault(" ".join(kind), text)
    if scope == "smoke":
        selected = [chosen[k] for k in ("Can one", "Can the")]
    elif scope == "pilot":
        selected = list(chosen.values())
    elif scope == "full":
        selected = list(groups)
    else:
        raise ValueError("Choose smoke, pilot or full")
    return [r for r in rows if r["question"] in selected]


def shuffle_map(rows, seed=42):
    """Cycle each exact question group after random ordering. No image stays in place."""
    groups = defaultdict(list)
    for row in rows:
        groups[row["question"]].append(row["id"])
    rng = random.Random(seed)
    mapping = {}
    for text in sorted(groups):
        ids = sorted(groups[text])
        if len(ids) < 2:
            raise ValueError("Cannot shuffle a singleton question")
        rng.shuffle(ids)
        mapping.update(zip(ids, ids[1:] + ids[:1]))
    return mapping


def infer(public, scope, predict, metadata, checkpoint=None):
    """predict(question, png_bytes_or_None) sees no ID, pair, label or private path."""
    rows = select(public, scope)
    mapping = shuffle_map(rows)
    header = dict(scope=scope, public_sha256=digest(public), metadata=metadata, seed=42)
    replies, blind = {}, {}
    if checkpoint and checkpoint.exists():
        saved = json.loads(checkpoint.read_text(encoding="utf-8"))
        if saved["header"] != header:
            raise ValueError("Checkpoint differs from current run. Choose a new file.")
        replies, blind = saved["visual"], saved["blind"]
    with ZipFile(public) as z:
        for i, row in enumerate(rows, 1):
            text, key = row["question"], row["id"]
            if text not in blind:
                blind[text] = predict(text, None)
            if key not in replies:
                replies[key] = predict(text, z.read(row["image"]))
            if checkpoint and (i % 10 == 0 or i == len(rows)):
                temp = checkpoint.with_suffix(".tmp")
                temp.write_text(json.dumps(dict(header=header, visual=replies, blind=blind)), encoding="utf-8")
                temp.replace(checkpoint)
                print(f"{i}/{len(rows)} images complete")
    # With deterministic decoding a shuffled call has exactly the same inputs as its donor.
    output = [{"id": r["id"], "visual": replies[r["id"]], "blind": blind[r["question"]],
               "donor": mapping[r["id"]], "shuffled": replies[mapping[r["id"]]]} for r in rows]
    return {**header, "predictions": output}


def normalize(raw):
    if not isinstance(raw, str):
        return None
    parsed = re.fullmatch(r"(yes|no)[.!]?", raw.strip().lower())
    return parsed[1] if parsed else None


def grade(public, private, run):
    if digest(public) != run["public_sha256"] or run["seed"] != 42:
        raise ValueError("Public delivery or shuffle seed mismatch")
    if run["public_sha256"] == PUBLIC_SHA and digest(private) != PRIVATE_SHA:
        raise ValueError("Wrong private archive for the supplied challenge")
    rows = select(public, run["scope"])
    selected = unique(rows)
    mapping = shuffle_map(rows)
    preds = unique(run["predictions"])
    if preds.keys() - selected.keys():
        raise ValueError("Unexpected prediction ID")
    prompt_answers = {}
    for key, row in preds.items():
        donor = mapping[key]
        if row["donor"] != donor or (donor in preds and "shuffled" in row and "visual" in preds[donor]
                                    and row["shuffled"] != preds[donor]["visual"]):
            raise ValueError("Invalid shuffled control")
        if "blind" in row and prompt_answers.setdefault(selected[key]["question"], row["blind"]) != row["blind"]:
            raise ValueError("Inconsistent blind replies for identical text")
    with ZipFile(private) as z:
        gold = unique(records(z, "answers.jsonl"))
        pairs = records(z, "pairs.jsonl")
    seen, buckets = set(), defaultdict(list)
    for pair in pairs:
        a, b = pair["first"]["id"], pair["second"]["id"]
        if a not in selected and b not in selected:
            continue
        if (a == b or a in seen or b in seen or a not in selected or b not in selected
                or selected[a]["question"] != selected[b]["question"]
                or {gold[k]["answer"] for k in (a, b)} != {"yes", "no"}
                or any(gold[k]["verified"] is not True or gold[k]["family"] != pair["family"]
                       or selected[k]["image"] != "images/" + gold[k]["world"] + ".png" for k in (a, b))):
            raise ValueError("Incomplete or mismatched answer pair")
        seen.update([a, b])
        for name in ("overall", "family/" + pair["family"], "preset/" + pair["preset"]):
            buckets[name].append((a, b))
    if seen != selected.keys():
        raise ValueError("Pair manifest does not cover the selected questions")
    scores = {}
    for label, members in buckets.items():
        by_mode = {}
        ids = [k for pair in members for k in pair]
        for mode in MODES:
            answers = {k: normalize(preds.get(k, {}).get(mode)) for k in ids}
            hits = {k for k in ids if answers[k] == gold[k]["answer"]}
            both = sum(a in hits and b in hits for a, b in members)
            by_mode[mode] = dict(correct=len(hits), total=len(ids), accuracy=len(hits)/len(ids),
                                 invalid_or_missing=sum(answers[k] is None for k in ids),
                                 pairs_correct=both, pairs=len(members), pair_accuracy=both/len(members))
        scores[label] = by_mode
    return dict(scope=run["scope"], metadata=run["metadata"], public_sha256=run["public_sha256"],
                private_sha256=digest(private), scores=scores)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description="Grade a downloaded prediction file on the local computer.")
    parser.add_argument("customer")
    parser.add_argument("private")
    parser.add_argument("predictions", type=Path)
    parser.add_argument("--out", type=Path, default=Path("factory-scores.json"))
    args = parser.parse_args()
    report = grade(args.customer, args.private, json.loads(args.predictions.read_text(encoding="utf-8")))
    report["predictions_sha256"] = digest(args.predictions)
    args.out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report["scores"]["overall"], indent=2))
