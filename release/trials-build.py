"""Build the standalone trial explorer from audited comparison outputs."""
import csv
import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
source = HERE / "reproduction/comparisons"
if not source.is_dir():
    source = HERE.parent / "orders-local/comparisons"
summary = json.loads((source / "comparisons.json").read_text(encoding="utf-8"))
raw = (source / "comparisons.csv").read_text(encoding="utf-8")
reader = csv.DictReader(raw.splitlines())
if reader.fieldnames != "family id layout policy speed status seconds peak_speed robot cell_m".split():
    raise ValueError("Unexpected trial columns")
ids, layouts, counts = set(), defaultdict(set), Counter()
for row in reader:
    if None in row or not all(re.fullmatch(r"[a-z0-9.-]+", v) for v in row.values()):
        raise ValueError("Invalid field")
    key = row["family"], row["policy"], int(row["speed"])
    group = (row["family"], row["layout"])
    if row["id"] in ids or key in layouts[group]:
        raise ValueError("Duplicate trial")
    if not all(math.isfinite(float(row[k])) and float(row[k]) >= 0 for k in ("seconds","peak_speed","cell_m","robot")):
        raise ValueError("Invalid measurement")
    layouts[group].add(key)
    ids.add(row["id"])
    counts[key, row["status"]] += 1
expected = Counter()
for item in summary["matrix"]:
    key = item["family"], item["policy"], item["speed"]
    for status in ("success", "collision", "timeout"):
        if item[status]:
            expected[key, status] = item[status]
if (len(ids) != summary["verified"] or len(layouts) != summary["layouts"] or
        any(len(group) != 9 for group in layouts.values()) or counts != expected):
    raise ValueError("Trial rows disagree with the audit")
page = (HERE / "trials-template.txt").read_text(encoding="utf-8")
page = page.replace("/* CSV */", raw.strip()).replace("/* AUDIT */", json.dumps(summary).replace("<", r"\u003c"))
(HERE / "Trials.html").write_bytes(page.encode("utf-8"))
print("Trials.html", len(ids), "trials on", len(layouts), "layouts")
