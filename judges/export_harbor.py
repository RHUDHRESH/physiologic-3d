"""Export 12 model-free Harbor task-verifier examples from a passed proof pack."""

import argparse
from collections import defaultdict
from dataclasses import dataclass
import json
from pathlib import Path
import re
import shutil

VARIANTS = ("base", "critical_flip", "nuisance_keep")
IMAGES = ("view_3d_multiview.png", "view_2d_blueprint.png")

TASK_TOML = '''schema_version = "1.4"

[metadata]
category = "visual-reasoning"
tags = ["physics", "visual", "multiple-choice"]
source_case_id = {case_id}
source_variant = {variant}

[verifier]
timeout_sec = 30.0
environment_mode = "shared"

[agent]
timeout_sec = 120.0

[environment]
build_timeout_sec = 120.0
cpus = 1
memory_mb = 512
storage_mb = 1024
'''

DOCKERFILE = '''FROM python:3.12-slim-bookworm
WORKDIR /app
COPY assets/ /app/assets/
'''

TEST_SH = '''#!/bin/sh
set -eu
mkdir -p /logs/verifier
python /tests/check_answer.py /app/answer.json /tests/expected_answer.json /logs/verifier/reward.txt
'''

CHECK_ANSWER = '''"""Read the submitted option and write Harbor's scalar verifier reward."""
import json
from pathlib import Path
import sys

answer_path, expected_path, reward_path = map(Path, sys.argv[1:])
expected = json.loads(expected_path.read_text(encoding="utf-8"))["final_answer"]
answer = None
try:
    if answer_path.is_file() and answer_path.stat().st_size <= 4096:
        payload = json.loads(answer_path.read_text(encoding="utf-8"))
        if isinstance(payload, dict) and set(payload) == {"final_answer"}:
            answer = payload["final_answer"]
except (OSError, UnicodeDecodeError, json.JSONDecodeError):
    pass
reward_path.write_text("1\\n" if isinstance(answer, str) and answer == expected else "0\\n", encoding="utf-8")
'''


@dataclass(frozen=True)
class Case:
    path: Path
    metadata: dict


def read_cases(source):
    cases = []
    for path in sorted(source.glob("*/task.json")):
        meta = json.loads(path.read_text(encoding="utf-8"))
        case_id = meta["case_id"]
        if not isinstance(case_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", case_id):
            raise ValueError(f"Invalid case ID in {path}")
        if path.parent.name != case_id:
            raise ValueError(f"Case ID does not match directory: {path}")
        choices, answer = meta["choices"], meta["answer_index"]
        if not isinstance(choices, list) or len(choices) < 2 or len(choices) > 26:
            raise ValueError(f"Invalid choices count for {case_id}")
        if type(answer) is not int or not 0 <= answer < len(choices):
            raise ValueError(f"Invalid answer index for {case_id}")
        if not all((path.parent / image).is_file() for image in IMAGES):
            raise ValueError(f"Missing visual assets for {case_id}")
        cases.append(Case(path.parent, meta))
    return cases


def sample_cases(cases):
    groups = defaultdict(dict)
    occluded = []
    for case in cases:
        variant = case.metadata["variant"]
        if variant in VARIANTS:
            group = groups[case.metadata["triplet_id"]]
            if variant in group:
                raise ValueError(f"Duplicate triplet variant: {case.metadata['case_id']}")
            group[variant] = case
        elif variant == "unanswerable_occluded":
            occluded.append(case)
    complete = [group for group in groups.values() if set(group) == set(VARIANTS)]
    if len(complete) < 4:
        raise ValueError("The Harbor export needs at least four complete verified triplets")
    by_family = defaultdict(list)
    for group in complete:
        meta = group["base"].metadata
        family = meta.get("proof", {}).get("route", str(meta["pillar_id"]))
        by_family[family].append(group)
    ranked = []
    while len(ranked) < 4:
        for family in sorted(by_family):
            if by_family[family]:
                ranked.append(by_family[family].pop(0))
    include_occluded = len(occluded) >= 3
    result = [group[variant] for group in ranked[:3 if include_occluded else 4] for variant in VARIANTS]
    return result + (occluded[:3] if include_occluded else [])


def write(path, text, executable=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    if executable:
        path.chmod(0o755)


def export_case(case, output):
    meta = case.metadata
    task = output / ("physiologic-" + meta["case_id"].lower().replace("_", "-"))
    task.mkdir()
    question = meta["question"].strip()
    letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    options = "\n".join(f"- {letters[i]}. {choice}" for i, choice in enumerate(meta["choices"]))
    write(task / "instruction.md", f'''# Visual physical reasoning

{question}

{options}

Inspect `/app/assets/view_3d_multiview.png` or `/app/assets/view_2d_blueprint.png`.
Both depict the same case. Use the supplied image evidence to choose one option.

Write a JSON object with exactly one key, `final_answer`, to `/app/answer.json`.
The value must be the uppercase multiple-choice option letter, not the marker's own name.
For example, `{{"final_answer": "C"}}` selects the third option regardless of its text.
''')
    write(task / "task.toml", TASK_TOML.format(case_id=json.dumps(meta["case_id"]), variant=json.dumps(meta["variant"])))
    write(task / "environment" / "Dockerfile", DOCKERFILE)
    assets = task / "environment" / "assets"
    assets.mkdir()
    for name in IMAGES:
        shutil.copyfile(case.path / name, assets / name)
    expected = json.dumps({"final_answer": letters[meta["answer_index"]]})
    write(task / "tests" / "test.sh", TEST_SH, executable=True)
    write(task / "tests" / "check_answer.py", CHECK_ANSWER)
    write(task / "tests" / "expected_answer.json", expected + "\n")
    write(task / "solution" / "solve.sh", f"#!/bin/sh\nset -eu\nprintf '%s\\n' '{expected}' > /app/answer.json\n", executable=True)
    return task.name


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--gate-report", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    report = json.loads(args.gate_report.read_text(encoding="utf-8"))
    if report.get("passed") is not True:
        parser.error("A passing gate report for the same source directory is required")
    if args.output.exists() and any(args.output.iterdir()):
        parser.error("Use an empty output directory")
    source_cases = read_cases(args.input)
    if report.get("n_cases") != len(source_cases):
        parser.error("The gate report case count does not match the source pack")
    reported_ids = {row["case_id"] for row in report.get("checks", [])}
    if any(case.metadata["case_id"] not in reported_ids for case in source_cases):
        parser.error("The gate report omits source case IDs")
    cases = sample_cases(source_cases)
    args.output.mkdir(parents=True, exist_ok=True)
    for case in cases:
        print(export_case(case, args.output))
    print(f"Exported {len(cases)} Harbor tasks")


if __name__ == "__main__":
    main()
