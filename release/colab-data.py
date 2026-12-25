"""Pack audited Scale100 layouts and accepted outcomes for Colab using only Python."""
import argparse
import base64
import csv
import hashlib
import io
import json
import zlib
from collections import Counter
from pathlib import Path


FAMILIES = ("warehouse", "assembly", "inspection", "sorting")
CASES = [(p, s) for p in ("direct", "planned", "turn-aware") for s in ("2", "6", "12")]
LABEL = {"collision": "1", "success": "0"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def checked(path, digest):
    data = path.read_bytes()
    require(hashlib.sha256(data).hexdigest() == digest, f"SHA-256 mismatch for {path}")
    return data


def layout_row(layout, family):
    world = layout["world"]
    width, height = world["width"], world["height"]
    key = layout["id"]
    require(0 < width <= 16 and 0 < height <= 12, f"Invalid dimensions for {key}")
    mask = bytearray(24)
    cells = []
    for x, y in world["walls"]:
        require(0 <= x < width and 0 <= y < height, f"Invalid wall for {key}")
        mask[2 * y + x // 8] |= 128 >> (x % 8)
        cells.append(y * width + x)
    # Match scale100.mjs, which identifies a layout by its unpadded wall geometry.
    geometry = f"{width}x{height}|" + ",".join(map(str, sorted(cells)))
    require(len(set(cells)) == len(cells) and
            hashlib.sha256(geometry.encode()).hexdigest()[:16] == key, f"Invalid layout {key}")
    return [key, FAMILIES.index(family), width, height, world["robot"], world["cell"],
            *world["start"], *world["goal"], base64.b64encode(mask).decode(), [None] * len(CASES)]


def pack(root):
    audit = json.loads((root / "audit.json").read_bytes())
    plan = json.loads(checked(root / "plan.json", audit["inputs"]["plan.json"]))
    require(plan["engine"] == audit["engine"], "Engine mismatch")
    require(plan["parts"] == len(plan["hashes"]) == len(list((root / "plans").glob("*.json"))),
            "Plan shard count mismatch")
    rows = {}
    for i, digest in enumerate(plan["hashes"]):
        part = json.loads(checked(root / "plans" / f"{i:03d}.json", digest))
        spec = part["spec"]
        require(spec["index"] == i and spec["count"] == len(part["layouts"]) and
                spec["speeds"] == [2, 6, 12], f"Invalid plan shard {i}")
        for layout in part["layouts"]:
            key = layout["id"]
            require(key not in rows, f"Duplicate layout {key}")
            rows[key] = layout_row(layout, spec["family"])
    require(len(rows) == plan["layouts"] == audit["layouts"], "Layout count mismatch")
    require(len(rows) * len(CASES) == plan["episodes"] == audit["trials"], "Trial count mismatch")

    for group in ("accepted", "quarantine"):
        name = group + ".csv"
        data = checked(root / name, audit["outputs"][name])
        count = 0
        with io.TextIOWrapper(io.BytesIO(data), encoding="utf8", newline="") as stream:
            for trial in csv.DictReader(stream):
                key = trial["layout"]
                row = rows[key]
                case = trial["policy"], trial["speed"]
                index = CASES.index(case)
                uid = hashlib.sha256("/".join((key, *case)).encode()).hexdigest()[:16]
                require(uid == trial["id"] and trial["family"] == FAMILIES[row[1]] and
                        int(trial["robot"]) == row[4] and float(trial["cell_m"]) == row[5],
                        f"Trial mismatch for {uid}")
                require(row[-1][index] is None, f"Duplicate trial {uid}")
                require(bool(trial["hold_reasons"]) == (group == "quarantine"), f"Partition error {uid}")
                # Verify held slots explicitly without copying their outcomes.
                row[-1][index] = "?" if group == "quarantine" else LABEL[trial["status"]]
                count += 1
        require(count == audit["counts"][group], f"Count mismatch for {name}")

    outcomes = Counter()
    planned = Counter()
    ordered = sorted(rows.values(), key=lambda row: row[0])
    for row in ordered:
        require(None not in row[-1], f"Missing trial for {row[0]}")
        row[-1] = "".join(row[-1])
        outcomes.update(row[-1])
        planned[row[-1][CASES.index(("planned", "6"))]] += 1
    require(outcomes["?"] == audit["counts"]["quarantine"] and
            outcomes["0"] + outcomes["1"] == audit["counts"]["accepted"], "Label count mismatch")
    payload = zlib.compress(json.dumps(ordered, separators=(",", ":"), allow_nan=False).encode(), 9)
    target = root / "colab.zlib"
    target.write_bytes(payload)
    print(json.dumps({"file": str(target), "sha256": hashlib.sha256(payload).hexdigest(),
                      "bytes": len(payload), "layouts": len(ordered), "labels": outcomes,
                      "planned@6": {"accepted": planned["0"] + planned["1"], "success": planned["0"],
                                    "collision": planned["1"], "quarantine": planned["?"]}}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    pack(parser.parse_args().root)
