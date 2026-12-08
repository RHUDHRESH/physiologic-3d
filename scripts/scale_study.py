"""Scale and determinism study for the proof factory.

Measures whether the factory that produced the published seed-42 pack also works for
fresh seeds, and whether it is byte-deterministic. It only calls the public entry points
`proof.generate.generate`, `validator.gates.validate_pack` and
`validator.mutation_audit.run_mutations`; it never edits them.

Seed rule (fixed before any result was seen): consecutive blocks, never hand-picked.
  - 1000..1099 with 4 question sets (triplets) each: 12 triplet cases + ceil(4/3) = 2 occluded cases per seed.
    The first 30 (1000..1029) were run first, one process at a time; 1030..1099 were added later with 4 processes.
  - 2000..2019 with 12 triplets each (the size of the published seed-42 pack, the only size that reaches tier 5):
    36 triplet cases + 4 occluded cases per seed.
The 20-mutant audit runs on every fifth seed of each block (1000, 1005, ..., 2000, 2005, ...). Determinism
rebuilds seeds 1000, 1001, 1002 (4 triplets) and 2000 (12 triplets) twice in fresh directories, each in a
fresh Python process, and regenerates seed 42 with 12 triplets to compare against the committed reference in
results/proof_seed42_release. Throughput rebuilds seeds 1000..1019 with 1, 2 and 4 parallel processes,
twice each, interleaved, with nothing else running.

Image near-duplicate rule (also fixed beforehand): two base images from different seeds are
near-duplicates if their 64-bit difference hashes differ in at most 5 bits, or if their
pixels are identical.

Subcommands
  run          generate + validate (+ audit) each seed in a child process; append one JSON
               line per seed to results/scale_study/runs.jsonl; skips seeds already recorded
  determinism  rebuild seeds twice and compare the sha256 of every file
  throughput   time the same seeds with 1, 2 and 4 parallel processes
  analyze      pool runs.jsonl and determinism.json into summary.json and
               site/evidence/scale.json

Usage (from the repository root):
  export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa
  python scripts/scale_study.py run --seeds $(seq 1000 1099) --block-start 1000 --jobs 4
  python scripts/scale_study.py run --seeds $(seq 2000 2019) --triplets 12 --jobs 4
  python scripts/scale_study.py determinism
  python scripts/scale_study.py throughput
  python scripts/scale_study.py analyze
"""

import argparse
from collections import Counter, defaultdict
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import resource
import shutil
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

OUT = ROOT / "results" / "scale_study"
WORK = OUT / "work"  # generated packs; gitignored, large
RUNS = OUT / "runs.jsonl"
DETERMINISM = OUT / "determinism.json"
THROUGHPUT = OUT / "throughput.json"
SUMMARY = OUT / "summary.json"
SITE = ROOT / "site" / "evidence" / "scale.json"
REFERENCE_PACK = ROOT / "results" / "proof_seed42_release"
REFERENCE_GATES = ROOT / "results" / "proof_gate_report.json"

DEFAULT_SEEDS = list(range(1000, 1100))
DEFAULT_TRIPLETS = 4
AUDIT_EVERY = 5
DETERMINISM_SEEDS = [1000, 1001, 1002]
SPHERE_RADIUS_M = 0.032  # proof/scenes.py RADIUS: the classic look; packs with an objects look record their own
DHASH_NEAR_DUP_BITS = 5


# ---------------------------------------------------------------- environment

def cpu_model():
    try:
        for line in Path("/proc/cpuinfo").read_text(encoding="utf-8").splitlines():
            if line.startswith("model name"):
                return line.split(":", 1)[1].strip()
    except OSError:
        pass
    return platform.processor() or platform.machine()


def package_version(name):
    try:
        from importlib.metadata import version
        return version(name)
    except Exception:
        return None


def dpkg_version(name):
    try:
        out = subprocess.run(["dpkg-query", "-W", "-f=${Version}", name], capture_output=True, text=True, timeout=10)
        return out.stdout.strip() or None
    except Exception:
        return None


def git_commit():
    try:
        return subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    except Exception:
        return None


def environment():
    return {
        "cpu_model": cpu_model(),
        "logical_cpus": os.cpu_count(),
        "platform": platform.platform(),
        "python": platform.python_version(),
        "mujoco": package_version("mujoco"),
        "numpy": package_version("numpy"),
        "pillow": package_version("Pillow"),
        "pyopengl": package_version("PyOpenGL"),
        "mujoco_gl": os.environ.get("MUJOCO_GL"),
        "pyopengl_platform": os.environ.get("PYOPENGL_PLATFORM"),
        "libosmesa6": dpkg_version("libosmesa6"),
        "git_commit": git_commit(),
    }


# ---------------------------------------------------------------- helpers

def cpu_seconds():
    usage = resource.getrusage(resource.RUSAGE_SELF)  # includes all threads (llvmpipe renders threaded)
    return usage.ru_utime + usage.ru_stime


class Stage:
    def __enter__(self):
        self.wall0, self.cpu0 = time.perf_counter(), cpu_seconds()
        return self

    def __exit__(self, *exc):
        self.wall = time.perf_counter() - self.wall0
        self.cpu = cpu_seconds() - self.cpu0
        return False


def r(value, digits=6):
    return None if value is None else float(f"{float(value):.{digits}g}")


def gate_status(counts):
    if counts.get("reject", 0) or counts.get("unavailable", 0):
        return "fail"
    if counts.get("pass", 0):
        return "pass"
    return "not_applicable"


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def load_runs():
    if not RUNS.exists():
        return []
    latest = {}  # a re-run of a crashed seed appends a new line; keep the last record per (seed, triplets)
    for line in RUNS.read_text(encoding="utf-8").splitlines():
        if line.strip():
            row = json.loads(line)
            latest[(row["seed"], row["triplets"])] = row
    return list(latest.values())


# ---------------------------------------------------------------- per-case extraction

P95 = re.compile(r"p95 residual ([0-9.eE+-]+) m")
CROSS = re.compile(r"largest reconstructed center difference=([0-9.eE+-]+) m")


def case_records(pack, report, seed):
    """Per-case parameters, labels, margins and optical fit errors from a generated pack."""
    checks = defaultdict(dict)
    for row in report["checks"]:
        checks[row["case_id"]][row["check"]] = row
    measures = report.get("measurements", {})
    out = []
    for path in sorted(Path(pack).glob("*/task.json")):
        task = read_json(path)
        proof = task["proof"]
        params = proof["parameters"]
        cid = task["case_id"]
        hidden = task["variant"] == "unanswerable_occluded"
        group = int(cid.split("-")[1])
        base_offset = 400000 if hidden else 200000
        attempt = (task["seed"] - seed - group - base_offset) / 4001
        rec = {
            "case_id": cid, "variant": task["variant"], "route": proof["route"],
            "tier": task["difficulty_level"], "attempt": int(attempt) + 1 if attempt == int(attempt) else None,
            "answer": task["choices"][task["answer_index"]], "answer_index": task["answer_index"],
            "xy_A": [r(v) for v in params["xy"]["A"]], "xy_B": [r(v) for v in params["xy"]["B"]],
            "height_A_m": r(params["height"]["A"]), "height_B_m": r(params["height"]["B"]),
            "height_gap_mm": r((params["height"]["A"] - params["height"]["B"]) * 1000),
            "wrist_yaw_deg": r(params["wrist_azimuth_deg"]),
            "light": "alternate" if params["light_position"] != [-.33, -.28, .72] else "default",
            "settled_z_gap_mm": r((proof["centers_by_dt_m"]["0.002"]["A"][2] - proof["centers_by_dt_m"]["0.002"]["B"][2]) * 1000),
        }
        if not hidden:
            rec["margin_mm"] = r(proof["margin_m"] * 1000)
            rec["margin_px"] = r(proof["margin_px"])
            m = measures.get(cid, {})
            rec["validator_margin_mm"] = r(m["optical_metric_margin_m"] * 1000) if "optical_metric_margin_m" in m else None
            rec["validator_margin_px"] = r(m.get("native_pixel_margin_px"))
        # Optical fit errors: generator's independent back-projection versus simulator truth.
        truth = proof["centers_by_dt_m"]["0.002"]
        true_radius = params.get("objects", {}).get("ball_radius_m", SPHERE_RADIUS_M)
        center_err, radius_err, median_res = [], [], []
        for view, roles in proof.get("optical_centers", {}).items():
            for role, fit in roles.items():
                if fit is None or "world_m" not in fit:
                    continue
                d = sum((a - b) ** 2 for a, b in zip(fit["world_m"], truth[role])) ** .5
                center_err.append(d * 1000)
                radius_err.append(abs(fit["radius_m"] - true_radius) * 1000)
                median_res.append(fit["median_surface_residual_m"] * 1000)
        rec["fit_center_error_mm_max"] = r(max(center_err)) if center_err else None
        rec["fit_radius_error_mm_max"] = r(max(radius_err)) if radius_err else None
        rec["fit_median_residual_mm_max"] = r(max(median_res)) if median_res else None
        # Validator's own independent sphere fit (p95 surface residual) and cross-view agreement.
        p95 = [float(P95.search(row["detail"]).group(1)) * 1000 for name, row in checks[cid].items()
               if name.startswith("G2.sphere_") and P95.search(row.get("detail", ""))]
        rec["validator_p95_residual_mm_max"] = r(max(p95)) if p95 else None
        cross = checks[cid].get("G2.cross_view_centers", {}).get("detail", "")
        rec["cross_view_center_diff_mm"] = r(float(CROSS.search(cross).group(1)) * 1000) if CROSS.search(cross) else None
        vis = proof["visible_pixels"]
        visible = [vis[v][t] for v in vis for t in vis[v] if not (hidden and t == "A")]
        rec["min_visible_px"] = min(visible) if visible else None
        out.append(rec)
    return out


# ---------------------------------------------------------------- one seed (child process)

def run_one(seed, triplets, audit, pack):
    from proof.generate import generate
    from validator.gates import validate_pack
    from validator.mutation_audit import run_mutations

    rec = {"seed": seed, "triplets": triplets, "audit_requested": audit, "status": "ok",
           "started_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "env": environment(), "timing": {}}
    pack = Path(pack)
    try:
        with Stage() as st:
            generate(pack, seed, triplets)
        rec["timing"]["generate"] = {"wall_s": r(st.wall), "cpu_s": r(st.cpu)}
    except Exception as exc:  # a seed that cannot be accepted is a measured failure, not a crash
        rec["timing"]["generate"] = {"wall_s": r(st.wall), "cpu_s": r(st.cpu)}
        rec.update(status="generate_failed", error=f"{type(exc).__name__}: {exc}")
        return rec
    manifest = read_json(pack / "manifest.json")
    rec["manifest"] = {k: manifest[k] for k in ("counts", "routes", "rejections", "answer_counts")}
    with Stage() as st:
        report = validate_pack(pack)
    rec["timing"]["validate"] = {"wall_s": r(st.wall), "cpu_s": r(st.cpu)}
    rec["n_cases"] = report["n_cases"]
    rec["validation_passed"] = report["passed"]
    rec["gate_counts"] = {g: dict(c) for g, c in report["gates"].items()}
    rec["gates"] = {g: gate_status(c) for g, c in report["gates"].items()}
    rec["n_checks"] = len(report["checks"])
    rec["n_checks_passed"] = sum(row["status"] == "pass" for row in report["checks"])
    rec["failed_checks"] = [{k: row[k] for k in ("case_id", "check", "status", "detail")}
                            for row in report["checks"] if row["status"] in ("reject", "unavailable")]
    rec["balance"] = {k.split(":", 1)[1]: v for k, v in report["measurements"].items() if k.startswith("balance:")}
    rec["cases"] = case_records(pack, report, seed)
    if audit:
        with Stage() as st:
            mutations = run_mutations(pack)
        rec["timing"]["audit"] = {"wall_s": r(st.wall), "cpu_s": r(st.cpu)}
        rec["audit"] = {k: mutations.get(k) for k in ("passed", "killed", "executed", "total", "clean_passed")}
        rec["audit"]["survivors"] = [m["mutant"] for m in mutations.get("mutations", []) if not m.get("killed")]
        rec["gates"]["G7"] = "pass" if mutations.get("passed") else "fail"
    files = [p for p in pack.rglob("*") if p.is_file()]
    rec["pack_files"] = len(files)
    rec["pack_bytes"] = sum(p.stat().st_size for p in files)
    if not report["passed"]:
        rec["status"] = "validation_failed"
    elif audit and not rec["audit"]["passed"]:
        rec["status"] = "audit_failed"
    return rec


def cmd_one(args):
    rec = run_one(args.seed, args.triplets, args.audit, args.pack)
    print("@@RECORD@@" + json.dumps(rec, sort_keys=True), flush=True)


def run_seed_child(seed, triplets, audit, pack):
    """Run one seed in a fresh Python process; return its record (or a crash record)."""
    if pack.exists():  # left over from an interrupted run: generate() needs an empty directory
        shutil.rmtree(pack)
    command = [sys.executable, str(Path(__file__).resolve()), "one", "--seed", str(seed),
               "--triplets", str(triplets), "--pack", str(pack)] + (["--audit"] if audit else [])
    t0 = time.perf_counter()
    proc = subprocess.run(command, cwd=ROOT, capture_output=True, text=True)
    lines = [l for l in proc.stdout.splitlines() if l.startswith("@@RECORD@@")]
    if lines:
        rec = json.loads(lines[-1][len("@@RECORD@@"):])
    else:
        rec = {"seed": seed, "triplets": triplets, "audit_requested": audit, "status": "crashed",
               "error": (proc.stderr or proc.stdout)[-2000:], "returncode": proc.returncode}
    rec["process_wall_s"] = r(time.perf_counter() - t0)
    return rec


def cmd_run(args):
    from concurrent.futures import ThreadPoolExecutor
    import threading

    OUT.mkdir(parents=True, exist_ok=True)
    done = {(row["seed"], row["triplets"]) for row in load_runs() if row["status"] != "crashed"}
    seeds = args.seeds or DEFAULT_SEEDS
    block_start = args.block_start if args.block_start is not None else seeds[0]
    lock = threading.Lock()

    def work(seed):
        audit = (seed - block_start) % args.audit_every == 0
        pack = WORK / "runs" / f"seed-{seed:05d}-t{args.triplets}"
        rec = run_seed_child(seed, args.triplets, audit, pack)
        rec["jobs"] = args.jobs  # timings of runs with jobs > 1 were taken under contention
        with lock:
            with RUNS.open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(rec, sort_keys=True) + "\n")
        t = rec.get("timing", {})
        print(f"seed {seed}: {rec['status']} cases={rec.get('n_cases')} "
              f"gen={t.get('generate', {}).get('wall_s')}s val={t.get('validate', {}).get('wall_s')}s "
              f"audit={t.get('audit', {}).get('wall_s')}s", flush=True)
        if not args.keep_packs and seed not in DETERMINISM_SEEDS:
            # keep the PNGs for the image analysis, drop the bulky sensor arrays
            for npy in pack.rglob("*.npy"):
                npy.unlink()

    todo = [seed for seed in seeds if (seed, args.triplets) not in done]
    for seed in sorted(set(seeds) - set(todo)):
        print(f"seed {seed}: already recorded, skipping", flush=True)
    with ThreadPoolExecutor(max_workers=args.jobs) as pool:
        list(pool.map(work, todo))


# ---------------------------------------------------------------- determinism

def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def file_kind(rel):
    parts = Path(rel).parts
    if len(parts) == 1:
        return parts[0]
    return "/".join(parts[1:])  # strip the case id


def hash_tree(root):
    return {str(p.relative_to(root)): sha256(p) for p in sorted(Path(root).rglob("*")) if p.is_file()}


def numeric_leaves(obj, prefix=""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from numeric_leaves(v, f"{prefix}.{k}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            yield from numeric_leaves(v, f"{prefix}[{i}]")
    elif isinstance(obj, (int, float)) and not isinstance(obj, bool):
        yield prefix, float(obj)
    else:
        yield prefix, obj


def explain_difference(a, b):
    """Describe how two same-named files differ."""
    suffix = Path(a).suffix
    if suffix == ".json":
        la, lb = dict(numeric_leaves(read_json(a))), dict(numeric_leaves(read_json(b)))
        if la.keys() != lb.keys():
            return {"kind": "json_structure"}
        diffs = {k: (la[k], lb[k]) for k in la if la[k] != lb[k]}
        numeric = [abs(x - y) for x, y in diffs.values() if isinstance(x, float) and isinstance(y, float)]
        keys = sorted({re.sub(r"\[\d+\]", "[]", k).split(".")[-1] for k in diffs})
        return {"kind": "json", "changed_values": len(diffs), "non_numeric_changes": len(diffs) - len(numeric),
                "max_abs_diff": max(numeric) if numeric else None, "changed_fields": keys[:12]}
    if suffix == ".png":
        import numpy as np
        from PIL import Image
        x, y = np.asarray(Image.open(a)).astype(int), np.asarray(Image.open(b)).astype(int)
        if x.shape != y.shape:
            return {"kind": "png_shape"}
        d = np.abs(x - y)
        return {"kind": "png", "pixels_changed": int((d.max(axis=-1) > 0).sum()), "max_level_diff": int(d.max())}
    if suffix == ".npy":
        import numpy as np
        x, y = np.load(a), np.load(b)
        if x.shape != y.shape:
            return {"kind": "npy_shape"}
        return {"kind": "npy", "elements_changed": int((x != y).sum()),
                "max_abs_diff": float(np.abs(x.astype(float) - y.astype(float)).max())}
    return {"kind": "bytes"}


def compare_builds(a, b, only=None):
    ha, hb = hash_tree(a), hash_tree(b)
    names = sorted(set(ha) & set(hb)) if only is None else sorted(set(only) & set(ha) & set(hb))
    by_kind = defaultdict(lambda: {"files": 0, "identical": 0})
    differing = []
    for name in names:
        kind = file_kind(name)
        by_kind[kind]["files"] += 1
        if ha[name] == hb[name]:
            by_kind[kind]["identical"] += 1
        else:
            differing.append(name)
    explanations = defaultdict(list)
    for name in differing:
        explanations[file_kind(name)].append(explain_difference(Path(a) / name, Path(b) / name))
    for kind, rows in explanations.items():
        entry = by_kind[kind]
        if rows and rows[0].get("kind") == "json":
            entry["max_abs_numeric_diff"] = max((x["max_abs_diff"] or 0) for x in rows)
            entry["non_numeric_changes"] = sum(x["non_numeric_changes"] for x in rows)
            entry["changed_fields"] = sorted({f for x in rows for f in x["changed_fields"]})
        elif rows and rows[0].get("kind") == "png":
            entry["max_pixels_changed"] = max(x["pixels_changed"] for x in rows)
            entry["max_level_diff"] = max(x["max_level_diff"] for x in rows)
        elif rows and rows[0].get("kind") == "npy":
            entry["max_elements_changed"] = max(x["elements_changed"] for x in rows)
            entry["max_abs_diff"] = max(x["max_abs_diff"] for x in rows)
    only_a, only_b = sorted(set(ha) - set(hb)), sorted(set(hb) - set(ha))
    return {"files_compared": len(names), "identical": len(names) - len(differing),
            "only_in_first": len(only_a) if only is None else None, "only_in_second": len(only_b) if only is None else None,
            "by_kind": dict(sorted(by_kind.items()))}


def generate_fresh(seed, triplets, directory):
    if directory.exists():
        shutil.rmtree(directory)
    t0 = time.perf_counter()
    subprocess.run([sys.executable, "-m", "proof.generate", "--output", str(directory), "--seed", str(seed),
                    "--triplets", str(triplets)], cwd=ROOT, check=True, capture_output=True, text=True)
    return time.perf_counter() - t0


def cmd_determinism(args):
    OUT.mkdir(parents=True, exist_ok=True)
    base = WORK / "determinism"
    configs = [tuple(int(x) for x in c.split(":")) for c in args.configs]
    result = {"env": environment(),
              "rule": "seeds 1000, 1001, 1002 (first three of the 4-set block) and seed 2000 (first of the 12-set "
                      "block); each built twice, every build in a fresh directory and a fresh Python process",
              "seeds": []}
    for seed, triplets in configs:
        builds = [base / f"seed-{seed:05d}-t{triplets}" / f"build-{i}" for i in (1, 2)]
        times = [generate_fresh(seed, triplets, d) for d in builds]
        entry = {"seed": seed, "triplets": triplets, "build_wall_s": [r(t) for t in times],
                 "build1_vs_build2": compare_builds(*builds)}
        main_run = WORK / "runs" / f"seed-{seed:05d}-t{triplets}"
        if main_run.exists():  # the scale run is a third build; it may have dropped its .npy arrays
            kept = [str(p.relative_to(main_run)) for p in main_run.rglob("*") if p.is_file()]
            entry["build1_vs_scale_run"] = compare_builds(builds[0], main_run, only=kept)
        result["seeds"].append(entry)
        print(f"seed {seed} t{triplets}: {entry['build1_vs_build2']['identical']}/"
              f"{entry['build1_vs_build2']['files_compared']} identical", flush=True)
        for d in builds:
            shutil.rmtree(d)
    if args.reference:
        regenerated = base / "seed-00042-t12"
        generate_fresh(42, 12, regenerated)
        committed = sorted(str(p.relative_to(REFERENCE_PACK)) for p in REFERENCE_PACK.rglob("*") if p.is_file())
        result["reference_seed42"] = {
            "note": "committed release files (JSON and PNG; .npy arrays are gitignored) versus a regeneration on this machine",
            **compare_builds(REFERENCE_PACK, regenerated, only=committed)}
        ref = result["reference_seed42"]
        print(f"seed 42 vs committed release: {ref['identical']}/{ref['files_compared']} identical", flush=True)
    totals = Counter()
    for entry in result["seeds"]:
        totals["files"] += entry["build1_vs_build2"]["files_compared"]
        totals["identical"] += entry["build1_vs_build2"]["identical"]
        if "build1_vs_scale_run" in entry:
            totals["scale_run_files"] += entry["build1_vs_scale_run"]["files_compared"]
            totals["scale_run_identical"] += entry["build1_vs_scale_run"]["identical"]
    result["totals_build1_vs_build2"] = dict(totals)
    DETERMINISM.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")


# ---------------------------------------------------------------- throughput

def cmd_throughput(args):
    """Same seeds, 1 / 2 / 4 parallel processes, repeated; batch wall clock is the throughput."""
    from concurrent.futures import ThreadPoolExecutor

    seeds = args.seeds or list(range(1000, 1020))
    result = {"env": environment(), "seeds": [seeds[0], seeds[-1]], "n_seeds": len(seeds), "triplets": args.triplets,
              "audit": False, "repeats": args.repeats,
              "rule": f"seeds {seeds[0]}..{seeds[-1]} rebuilt and validated from scratch at each parallelism level; "
                      "levels interleaved (1, 2, 4, 1, 2, 4) so slow drift affects all of them; nothing else running",
              "runs": []}
    for rep in range(args.repeats):
        for jobs in args.jobs:
            base = WORK / "throughput" / f"jobs-{jobs}-rep-{rep}"
            if base.exists():
                shutil.rmtree(base)
            load0 = os.getloadavg()[0]
            t0 = time.perf_counter()
            with ThreadPoolExecutor(max_workers=jobs) as pool:
                recs = list(pool.map(lambda seed: run_seed_child(seed, args.triplets, False, base / f"seed-{seed:05d}"), seeds))
            wall = time.perf_counter() - t0
            shutil.rmtree(base)
            ok = [x for x in recs if x["status"] == "ok"]
            cases = sum(x["n_cases"] for x in ok)
            gen_cpu = sum(x["timing"]["generate"]["cpu_s"] for x in ok)
            val_cpu = sum(x["timing"]["validate"]["cpu_s"] for x in ok)
            gen_wall = sum(x["timing"]["generate"]["wall_s"] for x in ok)
            val_wall = sum(x["timing"]["validate"]["wall_s"] for x in ok)
            proc_wall = sum(x["process_wall_s"] for x in recs)
            row = {"jobs": jobs, "repeat": rep, "batch_wall_s": r(wall), "seeds_ok": len(ok), "cases": cases,
                   "cases_per_minute": r(60 * cases / wall), "load_avg_1m_before": r(load0),
                   "generate_wall_s": r(gen_wall), "validate_wall_s": r(val_wall), "process_wall_s": r(proc_wall),
                   "startup_and_io_wall_s": r(proc_wall - gen_wall - val_wall),
                   "generate_cpu_s": r(gen_cpu), "validate_cpu_s": r(val_cpu),
                   "cpu_s_per_case": r((gen_cpu + val_cpu) / max(cases, 1)),
                   "wall_s_per_case_in_process": r((gen_wall + val_wall) / max(cases, 1))}
            result["runs"].append(row)
            print(f"jobs={jobs} rep={rep}: {cases} cases in {wall:.1f} s = {row['cases_per_minute']:.1f}/min", flush=True)
    levels = {}
    for jobs in args.jobs:
        rows = [x for x in result["runs"] if x["jobs"] == jobs]
        rates = [x["cases_per_minute"] for x in rows]
        levels[str(jobs)] = {"cases_per_minute": rates, "mean_cases_per_minute": r(sum(rates) / len(rates)),
                             "cpu_s_per_case": r(sum(x["cpu_s_per_case"] for x in rows) / len(rows)),
                             "wall_s_per_case_in_process": r(sum(x["wall_s_per_case_in_process"] for x in rows) / len(rows)),
                             "batch_wall_s": [x["batch_wall_s"] for x in rows]}
    one = levels[str(args.jobs[0])]["mean_cases_per_minute"]
    for jobs, lv in levels.items():
        lv["speedup"] = r(lv["mean_cases_per_minute"] / one)
        lv["efficiency"] = r(lv["speedup"] / int(jobs))
        lv["cpu_hours_per_1000"] = r(lv["cpu_s_per_case"] * 1000 / 3600)
        lv["wall_hours_per_1000"] = r(1000 / lv["mean_cases_per_minute"] / 60)
    result["levels"] = levels
    THROUGHPUT.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")


# ---------------------------------------------------------------- analysis

def quantiles(values, qs=(0, .05, .25, .5, .75, .95, 1)):
    import numpy as np
    v = np.asarray([x for x in values if x is not None], dtype=float)
    if not len(v):
        return {"n": 0}
    out = {"n": int(len(v)), "mean": r(v.mean())}
    for q in qs:
        out[{0: "min", 1: "max"}.get(q, f"p{int(q * 100)}")] = r(np.quantile(v, q))
    return out


def histogram(values, edges):
    import numpy as np
    v = np.asarray([x for x in values if x is not None], dtype=float)
    counts, _ = np.histogram(v, bins=edges)
    return {"edges": [r(e) for e in edges], "counts": counts.tolist(), "n": int(len(v)),
            "below": int((v < edges[0]).sum()), "above": int((v > edges[-1]).sum())}


def discrete(values):
    c = Counter(values)
    return {"values": {str(k): c[k] for k in sorted(c, key=lambda x: (str(type(x)), x))}, "n": sum(c.values())}


def reference_cases():
    """Same per-case fields for the committed seed-42 release (12 triplets)."""
    return case_records(REFERENCE_PACK, read_json(REFERENCE_GATES), 42)


def dhash(img):
    import numpy as np
    from PIL import Image
    small = np.asarray(Image.fromarray(img).convert("L").resize((9, 8), Image.BILINEAR), dtype=int)
    bits = (small[:, 1:] > small[:, :-1]).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


_STACK = None


def _mad_row(i):
    import numpy as np
    a = _STACK[i].astype(np.int16)
    rest = _STACK[i + 1:]
    out = np.empty(len(rest))
    for c in range(0, len(rest), 16):
        out[c:c + 16] = np.abs(rest[c:c + 16].astype(np.int16) - a).mean(axis=(1, 2, 3))
    return out


def image_diversity(runs, triplets):
    """Mean absolute pixel distance (0-255 levels, all channels) between paired RGB images of one configuration."""
    global _STACK
    import numpy as np
    from multiprocessing import get_context
    from PIL import Image

    def pack_of(seed):
        return WORK / "runs" / f"seed-{seed:05d}-t{triplets}"

    def load(seed, cid):
        return np.asarray(Image.open(pack_of(seed) / cid / "view_3d_multiview.png").convert("RGB"), dtype=np.uint8)

    keys = []
    for run in runs:
        if run["status"] != "ok" or run["triplets"] != triplets:
            continue
        for case in run["cases"]:
            if case["variant"] == "base" and (pack_of(run["seed"]) / case["case_id"] / "view_3d_multiview.png").exists():
                keys.append((run["seed"], case["case_id"]))
    keys.sort()
    if not keys:
        return {"available": False, "reason": "no generated packs under results/scale_study/work"}
    cache = WORK / f"pairwise_mad_t{triplets}.npz"
    signature = hashlib.sha256(json.dumps(keys).encode()).hexdigest()
    if cache.exists() and str(np.load(cache)["signature"]) == signature:
        rows = list(np.load(cache, allow_pickle=True)["rows"])
    else:
        _STACK = np.stack([load(*k) for k in keys])
        with get_context("fork").Pool(os.cpu_count()) as pool:
            rows = pool.map(_mad_row, range(len(keys)), chunksize=4)
        _STACK = None
        np.savez(cache, signature=signature, rows=np.array(rows, dtype=object))
    cross, same_slot, within_seed = [], [], []
    closest = None
    for i, a in enumerate(keys):
        for j, d in zip(range(i + 1, len(keys)), rows[i]):
            b = keys[j]
            d = float(d)
            if a[0] == b[0]:
                within_seed.append(d)
                continue
            cross.append(d)
            if a[1] == b[1]:
                same_slot.append(d)
            if closest is None or d < closest[0]:
                closest = (d, a, b)
    hashes = {k: dhash(load(*k)) for k in keys}
    near = sum(1 for i, a in enumerate(keys) for b in keys[i + 1:]
               if a[0] != b[0] and bin(hashes[a] ^ hashes[b]).count("1") <= DHASH_NEAR_DUP_BITS)
    flip, nuisance = [], []
    for seed, cid in keys:
        base = load(seed, cid).astype(np.int16)
        stem = cid.rsplit("-", 1)[0]
        for variant, bucket in (("critical_flip", flip), ("nuisance_keep", nuisance)):
            path = pack_of(seed) / f"{stem}-{variant}" / "view_3d_multiview.png"
            if path.exists():
                bucket.append(float(np.abs(load(seed, f"{stem}-{variant}").astype(np.int16) - base).mean()))
    return {
        "available": True, "triplets": triplets, "image": "view_3d_multiview.png (1024x512 RGB, exo|wrist)",
        "metric": "mean absolute difference per pixel and channel, 0-255 levels",
        "n_base_images": len(keys), "n_seeds": len({k[0] for k in keys}),
        "cross_seed_base_pairs": quantiles(cross),
        "cross_seed_same_slot_base_pairs": {**quantiles(same_slot),
            "note": "same triplet index (same tier, side and route) in two different seeds"},
        "within_seed_base_pairs": quantiles(within_seed),
        "within_triplet_base_vs_critical_flip": quantiles(flip),
        "within_triplet_base_vs_nuisance_keep": quantiles(nuisance),
        "near_duplicates": {"rule": f"dHash-64 Hamming distance <= {DHASH_NEAR_DUP_BITS}, base images from different seeds",
                            "pairs_checked": len(cross), "near_duplicate_pairs": near,
                            "pixel_identical_pairs": sum(d == 0 for d in cross),
                            "closest_pair": {"mad": r(closest[0]), "a": list(closest[1]), "b": list(closest[2])} if closest else None},
    }


def view_summary(runs, ref):
    """Pooled gates, funnel, answers, parameters and quality for a set of seed runs."""
    import numpy as np
    generated = [row for row in runs if row.get("n_cases")]
    ok = [row for row in runs if row["status"] == "ok"]
    cases = [c for row in generated for c in row["cases"]]
    audits = [row for row in generated if row.get("audit")]

    gates = {}
    for g in sorted({g for row in generated for g in row.get("gates", {})}):
        statuses = Counter(row["gates"].get(g, "missing") for row in generated)
        checks = Counter()
        for row in generated:
            checks.update(row["gate_counts"].get(g, {}))
        gates[g] = {"seeds": dict(statuses), "checks": dict(checks)}

    rejections, attempts = Counter(), Counter()
    for row in generated:
        rejections.update(row["manifest"]["rejections"])
        for k in ("triplet_attempts", "occluded_attempts", "accepted_triplets", "accepted_occluded"):
            attempts[k] += row["manifest"]["counts"].get(k, 0)
    failures = [{"seed": row["seed"], "triplets": row["triplets"], "status": row["status"], "error": row.get("error"),
                 "failed_checks": row.get("failed_checks", [])[:10], "audit_survivors": row.get("audit", {}).get("survivors")}
                for row in runs if row["status"] != "ok"]

    pooled = Counter(c["answer"] for c in cases)
    per_seed_max = [max(Counter(c["answer"] for c in row["cases"]).values()) / len(row["cases"]) for row in generated]
    position = Counter(c["answer_index"] for c in cases)
    by_slice = defaultdict(Counter)
    for c in cases:
        by_slice[f"{c['route']}:{c['variant']}"][c["answer"]] += 1
    answers = {"pooled": dict(sorted(pooled.items())), "pooled_max_share": r(max(pooled.values()) / len(cases)),
               "pooled_answer_position": {str(k): position[k] for k in sorted(position)},
               "per_seed_max_share": quantiles(per_seed_max), "n_cases": len(cases), "n_seeds": len(generated),
               "per_route_variant": {k: {"counts": dict(v), "max_share": r(max(v.values()) / sum(v.values()))}
                                     for k, v in sorted(by_slice.items())}}

    xs = {t: [c[f"xy_{t}"][0] * 1000 for c in cases] for t in "AB"}
    ys = {t: [c[f"xy_{t}"][1] * 1000 for c in cases] for t in "AB"}
    parameters = {
        "n_cases": len(cases),
        "ball_x_mm": {t: histogram(xs[t], np.linspace(-150, 150, 31)) for t in "AB"},
        "ball_y_mm": {t: histogram(ys[t], np.linspace(-35, 35, 15)) for t in "AB"},
        "ball_x_unique_values": len({round(v, 3) for v in xs["A"] + xs["B"]}),
        "height_gap_mm": discrete([round(c["height_gap_mm"], 1) for c in cases]),
        "settled_z_gap_mm": quantiles([c["settled_z_gap_mm"] for c in cases]),
        "wrist_yaw_deg": discrete([round(c["wrist_yaw_deg"], 1) for c in cases]),
        "tier": discrete([c["tier"] for c in cases]),
        "route": discrete([c["route"] for c in cases]),
        "variant": discrete([c["variant"] for c in cases]),
        "light": discrete([c["light"] for c in cases]),
        "accepted_attempt": discrete([c["attempt"] for c in cases]),
    }

    def dist(rows, field):
        return quantiles([c.get(field) for c in rows])

    fields = ["margin_mm", "validator_margin_mm", "margin_px", "fit_center_error_mm_max", "fit_radius_error_mm_max",
              "fit_median_residual_mm_max", "validator_p95_residual_mm_max", "cross_view_center_diff_mm", "min_visible_px"]
    quality = {f: {"scale_study": dist(cases, f), "reference_seed42": dist(ref, f)} for f in fields}
    quality["histograms"] = {
        "margin_mm": {"scale_study": histogram([c.get("margin_mm") for c in cases], np.arange(0, 250, 10)),
                      "reference_seed42": histogram([c.get("margin_mm") for c in ref], np.arange(0, 250, 10))},
        "fit_center_error_mm_max": {
            "scale_study": histogram([c.get("fit_center_error_mm_max") for c in cases], np.linspace(0.08, 0.13, 21)),
            "reference_seed42": histogram([c.get("fit_center_error_mm_max") for c in ref], np.linspace(0.08, 0.13, 21))},
    }
    quality["margin_mm_by_tier"] = {str(t): {"scale_study": quantiles([c.get("margin_mm") for c in cases if c["tier"] == t]),
                                             "reference_seed42": quantiles([c.get("margin_mm") for c in ref if c["tier"] == t])}
                                    for t in sorted({c["tier"] for c in cases})}
    return {
        "seeds": {"tried": len(runs), "passed": len(ok), "generated": len(generated),
                  "first": min(row["seed"] for row in runs), "last": max(row["seed"] for row in runs),
                  "audited": [row["seed"] for row in audits]},
        "cases": {"total": len(cases), "verified": sum(row["n_cases"] for row in generated if row["validation_passed"])},
        "checks": {"total": sum(row["n_checks"] for row in generated),
                   "passed": sum(row["n_checks_passed"] for row in generated),
                   "failed": sum(len(row["failed_checks"]) for row in generated),
                   "not_applicable": sum(c.get("not_applicable", 0) for row in generated for c in row["gate_counts"].values())},
        "gates": gates,
        "mutation_audit": {"runs": len(audits), "passed": sum(bool(row["audit"]["passed"]) for row in audits),
                           "killed": sum(row["audit"]["killed"] or 0 for row in audits),
                           "total": sum(row["audit"]["total"] or 0 for row in audits)},
        "generation": {"attempts": dict(attempts), "rejections": dict(rejections.most_common())},
        "failures": failures,
        "answers": answers,
        "parameters": parameters,
        "quality": quality,
    }


def seed_rows(runs):
    rows = []
    for row in sorted(runs, key=lambda x: (x["triplets"], x["seed"])):
        cases = row.get("cases", [])
        margins = [c["margin_mm"] for c in cases if c.get("margin_mm") is not None]
        fits = [c["fit_center_error_mm_max"] for c in cases if c.get("fit_center_error_mm_max") is not None]
        t = row.get("timing", {})
        rows.append({
            "seed": row["seed"], "triplets": row["triplets"], "status": row["status"], "cases": row.get("n_cases"),
            "checks_pass": row.get("n_checks_passed"), "checks_fail": len(row.get("failed_checks", [])),
            "audit": f"{row['audit']['killed']}/{row['audit']['total']}" if row.get("audit") else None,
            "answers": row.get("manifest", {}).get("answer_counts"),
            "attempts": (row.get("manifest", {}).get("counts", {}).get("triplet_attempts", 0)
                         + row.get("manifest", {}).get("counts", {}).get("occluded_attempts", 0)) or None,
            "margin_min_mm": r(min(margins), 4) if margins else None,
            "fit_max_mm": r(max(fits), 3) if fits else None,
            "generate_s": r(t.get("generate", {}).get("wall_s"), 3), "validate_s": r(t.get("validate", {}).get("wall_s"), 3),
            "audit_s": r(t.get("audit", {}).get("wall_s"), 3), "jobs": row.get("jobs", 1), "error": row.get("error"),
        })
    return rows


def cmd_analyze(args):
    runs = load_runs()
    if not runs:
        raise SystemExit("no runs recorded; run `scale_study.py run` first")
    ref = reference_cases()
    configs = sorted({row["triplets"] for row in runs})
    views = {"all": view_summary(runs, ref)}
    for t in configs:
        views[f"t{t}"] = view_summary([row for row in runs if row["triplets"] == t], ref)
    serial = [row for row in runs if row.get("jobs", 1) == 1 and row.get("audit")]
    audit_cost = quantiles([row["timing"]["audit"]["wall_s"] for row in serial])
    summary = {
        "question": "Does the factory hold up beyond the published seed-42 example?",
        "rule": "consecutive seed blocks fixed in advance: 1000..1099 with 4 question sets each and 2000..2019 with 12 "
                f"question sets each; mutation audit on every {AUDIT_EVERY}th seed of each block",
        "env": runs[0]["env"],
        "configs": {f"t{t}": {"triplets": t, "n_seeds": len([x for x in runs if x["triplets"] == t]),
                               "first": min(x["seed"] for x in runs if x["triplets"] == t),
                               "last": max(x["seed"] for x in runs if x["triplets"] == t)} for t in configs},
        "views": views,
        "seed_rows": seed_rows(runs),
        "image_diversity": {f"t{t}": image_diversity(runs, t) for t in configs},
        "audit_cost_serial_wall_s": audit_cost,
        "throughput": read_json(THROUGHPUT) if THROUGHPUT.exists() else None,
        "determinism": read_json(DETERMINISM) if DETERMINISM.exists() else None,
    }
    SUMMARY.write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n")
    write_site(summary)
    print(json.dumps({k: {f: v[f] for f in ("seeds", "cases", "checks", "mutation_audit")} for k, v in views.items()}, indent=1))


def write_site(s):
    """Compact evidence file for site/modules/scale.js."""
    det = s["determinism"] or {}

    def by_type(entries):
        out = defaultdict(lambda: {"files": 0, "identical": 0})
        for kind, row in entries.items():
            group = Path(kind).suffix.lstrip(".") or kind
            out[group]["files"] += row["files"]
            out[group]["identical"] += row["identical"]
        return dict(sorted(out.items()))

    det_types = defaultdict(lambda: {"files": 0, "identical": 0})
    for entry in det.get("seeds", []):
        for k, v in by_type(entry["build1_vs_build2"]["by_kind"]).items():
            det_types[k]["files"] += v["files"]
            det_types[k]["identical"] += v["identical"]
    ref = det.get("reference_seed42")
    ref_diff = max((row.get("max_abs_numeric_diff") or 0 for row in ref["by_kind"].values()), default=0) if ref else None

    def slim_view(v):
        return {
            "seeds": v["seeds"], "cases": v["cases"], "checks": v["checks"], "mutation_audit": v["mutation_audit"],
            "generation": v["generation"], "failures": v["failures"],
            "gates": {g: {"seeds_pass": x["seeds"].get("pass", 0), "seeds_fail": x["seeds"].get("fail", 0),
                          "seeds_na": x["seeds"].get("not_applicable", 0), "checks_pass": x["checks"].get("pass", 0),
                          "checks_fail": x["checks"].get("reject", 0) + x["checks"].get("unavailable", 0),
                          "checks_na": x["checks"].get("not_applicable", 0)} for g, x in v["gates"].items()},
            "answers": {k: v["answers"][k] for k in ("pooled", "pooled_max_share", "per_seed_max_share", "n_cases",
                                                     "n_seeds", "pooled_answer_position")},
            "parameters": {k: v["parameters"][k] for k in ("ball_x_mm", "height_gap_mm", "wrist_yaw_deg", "tier", "route",
                                                           "variant", "light", "accepted_attempt", "ball_x_unique_values",
                                                           "n_cases")},
            "quality": {k: v["quality"][k] for k in ("margin_mm", "fit_center_error_mm_max", "validator_p95_residual_mm_max",
                                                     "cross_view_center_diff_mm", "histograms", "margin_mm_by_tier")},
        }

    tp = s["throughput"]
    site = {
        "schema_version": 2,
        "rule": s["rule"],
        "configs": s["configs"],
        "views": {k: slim_view(v) for k, v in s["views"].items()},
        "seeds": s["seed_rows"],
        "image_diversity": s["image_diversity"],
        "audit_cost_serial_wall_s": s["audit_cost_serial_wall_s"],
        "throughput": {k: tp[k] for k in ("seeds", "n_seeds", "triplets", "repeats", "rule", "levels", "runs")} if tp else None,
        "determinism": {
            "rule": det.get("rule"),
            "builds": [{"seed": e["seed"], "triplets": e["triplets"], "files": e["build1_vs_build2"]["files_compared"],
                        "identical": e["build1_vs_build2"]["identical"],
                        "scale_run_files": e.get("build1_vs_scale_run", {}).get("files_compared"),
                        "scale_run_identical": e.get("build1_vs_scale_run", {}).get("identical")} for e in det.get("seeds", [])],
            "files": det.get("totals_build1_vs_build2", {}).get("files"),
            "identical": det.get("totals_build1_vs_build2", {}).get("identical"),
            "by_type": dict(sorted(det_types.items())),
            "reference_seed42": {"files": ref["files_compared"], "identical": ref["identical"], "by_type": by_type(ref["by_kind"]),
                                 "max_abs_numeric_diff": ref_diff, "note": ref["note"]} if ref else None,
        },
        "env": {k: s["env"][k] for k in ("cpu_model", "logical_cpus", "platform", "python", "mujoco", "numpy",
                                         "pillow", "mujoco_gl", "libosmesa6")},
        "commands": [
            "MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/scale_study.py run --seeds $(seq 1000 1099) --block-start 1000 --jobs 4",
            "MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/scale_study.py run --seeds $(seq 2000 2019) --triplets 12 --jobs 4",
            "MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/scale_study.py determinism",
            "MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/scale_study.py throughput",
            "python scripts/scale_study.py analyze",
        ],
    }
    SITE.write_text(json.dumps(site, separators=(",", ":"), sort_keys=True) + "\n")


# ---------------------------------------------------------------- cli

def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("run")
    p.add_argument("--seeds", type=int, nargs="*")
    p.add_argument("--triplets", type=int, default=DEFAULT_TRIPLETS)
    p.add_argument("--audit-every", type=int, default=AUDIT_EVERY)
    p.add_argument("--keep-packs", action="store_true", help="keep sensor .npy arrays for every seed")
    p.add_argument("--jobs", type=int, default=1, help="seeds run in parallel, one process each")
    p.add_argument("--block-start", type=int, help="first seed of the block, for the every-fifth audit rule")
    p.set_defaults(func=cmd_run)
    p = sub.add_parser("one")
    p.add_argument("--seed", type=int, required=True)
    p.add_argument("--triplets", type=int, required=True)
    p.add_argument("--pack", type=Path, required=True)
    p.add_argument("--audit", action="store_true")
    p.set_defaults(func=cmd_one)
    p = sub.add_parser("determinism")
    p.add_argument("--configs", nargs="*", default=["1000:4", "1001:4", "1002:4", "2000:12"], help="seed:triplets")
    p.add_argument("--no-reference", dest="reference", action="store_false")
    p.set_defaults(func=cmd_determinism)
    p = sub.add_parser("throughput")
    p.add_argument("--seeds", type=int, nargs="*")
    p.add_argument("--triplets", type=int, default=DEFAULT_TRIPLETS)
    p.add_argument("--jobs", type=int, nargs="*", default=[1, 2, 4])
    p.add_argument("--repeats", type=int, default=2)
    p.set_defaults(func=cmd_throughput)
    p = sub.add_parser("analyze")
    p.set_defaults(func=cmd_analyze)
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
