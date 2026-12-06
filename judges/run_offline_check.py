"""Generate and verify the proof pack without model calls or runtime networking."""

import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from time import perf_counter


def run_check(output, seed, triplets):
    if output.exists() and any(output.iterdir()):
        raise ValueError(f"Use an empty output directory: {output}")
    output.mkdir(parents=True, exist_ok=True)
    cases = output / "cases"
    gates_path = output / "gate_report.json"
    mutations_path = output / "mutation_report.json"
    methods = (
        ("proof.generate", "--output", str(cases), "--seed", str(seed), "--triplets", str(triplets)),
        ("validator.gates", "--input", str(cases), "--output", str(gates_path)),
        ("validator.mutation_audit", "--input", str(cases), "--output", str(mutations_path)),
    )
    start = perf_counter()
    for module, *args in methods:
        print(f"Running {module}", flush=True)
        subprocess.run([sys.executable, "-m", module, *args], check=True)
    gates = json.loads(gates_path.read_text(encoding="utf-8"))
    mutations = json.loads(mutations_path.read_text(encoding="utf-8"))
    if gates.get("passed") is not True:
        raise ValueError("Required proof gates did not pass")
    mutation_counts = tuple(mutations.get(key) for key in ("killed", "total", "executed"))
    if mutations.get("passed") is not True or mutation_counts != (20, 20, 20):
        raise ValueError("Mutation audit did not pass all 20 registered corruptions")
    uncertified = [f"G{i}" for i in range(1, 7) if not gates["gates"].get(f"G{i}", {}).get("pass")]
    elapsed = perf_counter() - start
    (output / "offline_summary.json").write_text(json.dumps({
        "passed": True, "seconds": elapsed, "under_90_seconds": elapsed < 90,
        "seed": seed, "triplets_requested": triplets, "cases": gates["n_cases"],
        "mutants_killed": 20, "mutants_total": 20, "uncertified_gates": uncertified,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"Proof gates and mutation audit ran in {elapsed:.2f} s ({'under' if elapsed < 90 else 'over'} the 90 s target).")
    if uncertified:
        print(f"Uncertified gate families: {', '.join(uncertified)}. See gate_report.json for the scope.")
        print("ALL APPLICABLE GATES & 20/20 MUTANTS PASSED")
    else:
        print("ALL GATES & 20/20 MUTANTS PASSED")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, help="Empty directory for retaining cases and reports")
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--triplets", type=int, default=12)
    args = parser.parse_args()
    if args.output is not None:
        run_check(args.output.resolve(), args.seed, args.triplets)
    else:
        with TemporaryDirectory(prefix="physiologic-proof-") as directory:
            run_check(Path(directory), args.seed, args.triplets)


if __name__ == "__main__":
    main()
