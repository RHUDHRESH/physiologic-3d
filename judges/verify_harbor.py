"""Check exported task structure or summarize actual Harbor trial rewards."""

import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import tomllib


def export_names(root):
    return sorted(path.parent.name for path in root.glob("*/task.toml"))


def smoke_tasks(root, names):
    for name in names:
        path = root / name
        config = tomllib.loads((path / "task.toml").read_text(encoding="utf-8"))
        if config["schema_version"] != "1.4":
            raise ValueError(f"Unexpected Harbor task schema: {name}")
        required = ("instruction.md", "environment/Dockerfile", "environment/assets/view_3d_multiview.png",
                    "environment/assets/view_2d_blueprint.png", "tests/check_answer.py", "tests/expected_answer.json",
                    "tests/test.sh", "solution/solve.sh")
        if not all((path / entry).is_file() for entry in required):
            raise ValueError(f"Incomplete Harbor task: {name}")
        if any(p.name not in ("Dockerfile", "assets") for p in (path / "environment").iterdir()):
            raise ValueError(f"Unexpected environment artifact in {name}")
        subprocess.run(["sh", "-n", str(path / "tests/test.sh")], check=True)
        subprocess.run(["sh", "-n", str(path / "solution/solve.sh")], check=True)
        expected_path = path / "tests/expected_answer.json"
        expected = json.loads(expected_path.read_text(encoding="utf-8"))
        wrong = {"final_answer": "B" if expected["final_answer"] == "A" else "A"}
        with TemporaryDirectory() as directory:
            out = Path(directory)
            answer, reward = out / "answer.json", out / "reward.txt"
            for response, want in ((None, "0"), (wrong, "0"), (expected, "1")):
                if response is not None:
                    answer.write_text(json.dumps(response), encoding="utf-8")
                subprocess.run([sys.executable, str(path / "tests/check_answer.py"), str(answer),
                                str(expected_path), str(reward)], check=True)
                if reward.read_text(encoding="utf-8").strip() != want:
                    raise ValueError(f"Host verifier mismatch for {name}")
    return {"kind": "host verifier smoke; not a Harbor run", "tasks": len(names), "passed": True}


def harbor_rewards(directory, names, wanted):
    records = {}
    trial_paths = sorted(directory.glob("*/result.json"))
    for path in trial_paths:
        result = json.loads(path.read_text(encoding="utf-8"))
        name = result["task_name"]
        reward = (result.get("verifier_result") or {}).get("rewards", {}).get("reward")
        if name in records or result.get("exception_info") is not None or reward != wanted:
            raise ValueError(f"Missing or wrong verifier reward for {name}: {reward}")
        records[name] = float(reward)
    if set(names) != set(records):
        raise ValueError(f"Harbor trial task set did not match the sample: {len(records)}/{len(names)}")
    return {"mean_reward": sum(records.values()) / len(records), "tasks": len(records), "rewards": records}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--sample", type=Path, required=True)
    parser.add_argument("--oracle-job", type=Path)
    parser.add_argument("--nop-job", type=Path)
    parser.add_argument("--runtime-note", help="Record how the actual Harbor job was run, if supplied")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if (args.oracle_job is None) != (args.nop_job is None):
        parser.error("Provide both actual Harbor job folders or neither")
    names = export_names(args.sample)
    if len(names) != 12:
        parser.error("Expected the 12-task sample")
    summary = {"host_verifier_smoke": smoke_tasks(args.sample, names)}
    if args.oracle_job is not None:
        summary["harbor"] = {
            "oracle": harbor_rewards(args.oracle_job, names, 1),
            "nop": harbor_rewards(args.nop_job, names, 0),
            "runtime_note": args.runtime_note,
        }
    text = json.dumps(summary, indent=2) + "\n"
    print(text, end="")
    if args.output is not None:
        args.output.write_text(text, encoding="utf-8")


if __name__ == "__main__":
    main()
