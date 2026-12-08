"""Scale and determinism study for the proof factory.

Measures whether the factory that produced the published seed-42 pack also works for
fresh seeds, and whether it is byte-deterministic. It only calls the public entry points
`proof.generate.generate`, `validator.gates.validate_pack` and
`validator.mutation_audit.run_mutations`; it never edits them.

Seed rule (fixed before any result was seen): the consecutive block 1000..1029, 4 triplets
each, so every seed yields 12 triplet cases plus ceil(4/3) = 2 occluded cases. The
20-mutant audit runs on every fifth seed of the block (1000, 1005, ..., 1025). Determinism
rebuilds the first three seeds of the block (1000, 1001, 1002) twice in fresh directories,
each in a fresh Python process, and also regenerates seed 42 with 12 triplets to compare
against the committed reference in results/proof_seed42_release.

Image near-duplicate rule (also fixed beforehand): two base images from different seeds are
near-duplicates if their 64-bit difference hashes differ in at most 5 bits, or if their
pixels are identical.

Subcommands
  run          generate + validate (+ audit) each seed in a child process; append one JSON
               line per seed to results/scale_study/runs.jsonl; skips seeds already recorded
  determinism  rebuild seeds twice and compare the sha256 of every file
  analyze      pool runs.jsonl and determinism.json into summary.json and
               site/evidence/scale.json

Usage (from the repository root):
  MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/scale_study.py run
  MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/scale_study.py determinism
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
SUMMARY = OUT / "summary.json"
SITE = ROOT / "site" / "evidence" / "scale.json"
REFERENCE_PACK = ROOT / "results" / "proof_seed42_release"
REFERENCE_GATES = ROOT / "results" / "proof_gate_report.json"

DEFAULT_SEEDS = list(range(1000, 1030))
DEFAULT_TRIPLETS = 4
AUDIT_EVERY = 5
DETERMINISM_SEEDS = [1000, 1001, 1002]
SPHERE_RADIUS_M = 0.032  # proof/scenes.py RADIUS
DHASH_NEAR_DUP_BITS = 5


# ---------------------------------------------------------------- environment

def cpu_model():
    try:
        for line in Path("/proc/cpuinfo").read_text().splitlines():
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
    return json.loads(Path(path).read_text())


def load_runs():
    if not RUNS.exists():
        return []
    latest = {}  # a re-run of a crashed seed appends a new line; keep the last record per (seed, triplets)
    for line in RUNS.read_text().splitlines():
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
        center_err, radius_err, median_res = [], [], []
        for view, roles in proof.get("optical_centers", {}).items():
            for role, fit in roles.items():
                if fit is None or "world_m" not in fit:
                    continue
                d = sum((a - b) ** 2 for a, b in zip(fit["world_m"], truth[role])) ** .5
                center_err.append(d * 1000)
                radius_err.append(abs(fit["radius_m"] - SPHERE_RADIUS_M) * 1000)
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


def cmd_run(args):
    OUT.mkdir(parents=True, exist_ok=True)
    done = {(row["seed"], row["triplets"]) for row in load_runs() if row["status"] != "crashed"}
    seeds = args.seeds or DEFAULT_SEEDS
    for i, seed in enumerate(seeds):
        if (seed, args.triplets) in done:
            print(f"seed {seed}: already recorded, skipping", flush=True)
            continue
        audit = (seed - seeds[0]) % args.audit_every == 0
        pack = WORK / "runs" / f"seed-{seed:05d}-t{args.triplets}"
        if pack.exists():  # left over from an interrupted run: generate() needs an empty directory
            shutil.rmtree(pack)
        command = [sys.executable, str(Path(__file__).resolve()), "one", "--seed", str(seed),
                   "--triplets", str(args.triplets), "--pack", str(pack)] + (["--audit"] if audit else [])
        t0 = time.perf_counter()
        proc = subprocess.run(command, cwd=ROOT, capture_output=True, text=True)
        lines = [l for l in proc.stdout.splitlines() if l.startswith("@@RECORD@@")]
        if lines:
            rec = json.loads(lines[-1][len("@@RECORD@@"):])
        else:
            rec = {"seed": seed, "triplets": args.triplets, "audit_requested": audit, "status": "crashed",
                   "error": (proc.stderr or proc.stdout)[-2000:], "returncode": proc.returncode}
        rec["process_wall_s"] = r(time.perf_counter() - t0)
        with RUNS.open("a") as handle:
            handle.write(json.dumps(rec, sort_keys=True) + "\n")
        t = rec.get("timing", {})
        print(f"seed {seed}: {rec['status']} cases={rec.get('n_cases')} "
              f"gen={t.get('generate', {}).get('wall_s')}s val={t.get('validate', {}).get('wall_s')}s "
              f"audit={t.get('audit', {}).get('wall_s')}s", flush=True)
        if not args.keep_packs and seed not in DETERMINISM_SEEDS:
            # keep base images for the diversity analysis, drop the bulky sensor arrays
            for npy in pack.rglob("*.npy"):
                npy.unlink()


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
    result = {"env": environment(), "rule": "seeds 1000, 1001, 1002 (first three of the study block); each built "
              "twice, every build in a fresh directory and a fresh Python process", "seeds": []}
    for seed in args.seeds:
        builds = [base / f"seed-{seed:05d}" / f"build-{i}" for i in (1, 2)]
        times = [generate_fresh(seed, args.triplets, d) for d in builds]
        entry = {"seed": seed, "triplets": args.triplets, "build_wall_s": [r(t) for t in times],
                 "build1_vs_build2": compare_builds(*builds)}
        main_run = WORK / "runs" / f"seed-{seed:05d}-t{args.triplets}"
        if main_run.exists() and any(main_run.rglob("*.npy")):
            entry["build1_vs_scale_run"] = compare_builds(builds[0], main_run)
        result["seeds"].append(entry)
        print(f"seed {seed}: {entry['build1_vs_build2']['identical']}/{entry['build1_vs_build2']['files_compared']} identical",
              flush=True)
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
    result["totals_build1_vs_build2"] = dict(totals)
    DETERMINISM.write_text(json.dumps(result, indent=2, sort_keys=True) + "\n")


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
    report = read_json(REFERENCE_GATES)
    return case_records(REFERENCE_PACK, report, 42)


def dhash(img):
    import numpy as np
    from PIL import Image
    small = np.asarray(Image.fromarray(img).convert("L").resize((9, 8), Image.BILINEAR), dtype=int)
    bits = (small[:, 1:] > small[:, :-1]).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


def image_diversity(runs):
    """Mean absolute pixel distance (0-255 levels, all channels) between paired RGB images."""
    import numpy as np
    from PIL import Image
    images, meta = {}, {}
    for run in runs:
        if run["status"] != "ok":
            continue
        pack = WORK / "runs" / f"seed-{run['seed']:05d}-t{run['triplets']}"
        for case in run["cases"]:
            path = pack / case["case_id"] / "view_3d_multiview.png"
            if path.exists():
                key = (run["seed"], case["case_id"])
                images[key] = np.asarray(Image.open(path).convert("RGB"), dtype=np.int16)
                meta[key] = case
    if not images:
        return {"available": False, "reason": "no generated packs under results/scale_study/work"}

    def mad(a, b):
        return float(np.abs(images[a] - images[b]).mean())

    bases = sorted(k for k in images if meta[k]["variant"] == "base")
    cross, same_slot = [], []
    hashes = {k: dhash(images[k].astype(np.uint8)) for k in bases}
    exact, near = 0, 0
    closest = None
    for i, a in enumerate(bases):
        for b in bases[i + 1:]:
            if a[0] == b[0]:
                continue
            d = mad(a, b)
            cross.append(d)
            if a[1] == b[1]:
                same_slot.append(d)
            if closest is None or d < closest[0]:
                closest = (d, a, b)
            if np.array_equal(images[a], images[b]):
                exact += 1
            if bin(hashes[a] ^ hashes[b]).count("1") <= DHASH_NEAR_DUP_BITS:
                near += 1
    within_base = []  # base vs other bases of the same seed
    flip, nuisance = [], []
    for a in bases:
        seed, cid = a
        stem = cid.rsplit("-", 1)[0]
        for variant, bucket in (("critical_flip", flip), ("nuisance_keep", nuisance)):
            other = (seed, f"{stem}-{variant}")
            if other in images:
                bucket.append(mad(a, other))
        for b in bases:
            if b[0] == seed and b[1] > cid:
                within_base.append(mad(a, b))
    return {
        "available": True, "image": "view_3d_multiview.png (1024x512 RGB, exo|wrist)",
        "metric": "mean absolute difference per pixel and channel, 0-255 levels",
        "n_base_images": len(bases), "n_seeds": len({k[0] for k in bases}),
        "cross_seed_base_pairs": quantiles(cross),
        "cross_seed_same_slot_base_pairs": {**quantiles(same_slot),
            "note": "same triplet index (same tier, side and route) in two different seeds"},
        "within_seed_base_pairs": quantiles(within_base),
        "within_triplet_base_vs_critical_flip": quantiles(flip),
        "within_triplet_base_vs_nuisance_keep": quantiles(nuisance),
        "near_duplicates": {"rule": f"dHash-64 Hamming distance <= {DHASH_NEAR_DUP_BITS}, base images from different seeds",
                            "pairs_checked": len(cross), "near_duplicate_pairs": near, "pixel_identical_pairs": exact,
                            "closest_pair": {"mad": r(closest[0]), "a": list(closest[1]), "b": list(closest[2])} if closest else None},
    }


def cmd_analyze(args):
    import numpy as np
    runs = [row for row in load_runs() if row["triplets"] == args.triplets]
    if not runs:
        raise SystemExit("no runs recorded; run `scale_study.py run` first")
    ok = [row for row in runs if row["status"] == "ok"]
    generated = [row for row in runs if row.get("n_cases")]
    cases = [c for row in generated for c in row["cases"]]
    env = runs[0]["env"]

    # ---- gates
    gate_names = sorted({g for row in generated for g in row.get("gates", {})})
    gates = {}
    for g in gate_names:
        statuses = Counter(row["gates"].get(g, "missing") for row in generated)
        checks = Counter()
        for row in generated:
            checks.update(row["gate_counts"].get(g, {}))
        gates[g] = {"seeds": dict(statuses), "checks": dict(checks)}
    audits = [row for row in generated if row.get("audit")]

    # ---- generation funnel
    rejections, attempts = Counter(), Counter()
    for row in generated:
        rejections.update(row["manifest"]["rejections"])
        for k in ("triplet_attempts", "occluded_attempts", "accepted_triplets", "accepted_occluded"):
            attempts[k] += row["manifest"]["counts"].get(k, 0)
    failures = [{"seed": row["seed"], "status": row["status"], "error": row.get("error"),
                 "failed_checks": row.get("failed_checks", [])[:10], "audit_survivors": row.get("audit", {}).get("survivors")}
                for row in runs if row["status"] != "ok"]

    # ---- answers
    pooled = Counter(c["answer"] for c in cases)
    per_seed_max = [max(Counter(c["answer"] for c in row["cases"]).values()) / len(row["cases"]) for row in generated]
    position = Counter(c["answer_index"] for c in cases)
    answers = {"pooled": dict(sorted(pooled.items())), "pooled_max_share": r(max(pooled.values()) / len(cases)),
               "pooled_answer_position": {str(k): position[k] for k in sorted(position)},
               "per_seed_max_share": quantiles(per_seed_max), "n_cases": len(cases), "n_seeds": len(generated),
               "per_route_variant": {}}
    by_slice = defaultdict(Counter)
    for c in cases:
        by_slice[f"{c['route']}:{c['variant']}"][c["answer"]] += 1
    for key, cnt in sorted(by_slice.items()):
        answers["per_route_variant"][key] = {"counts": dict(cnt), "max_share": r(max(cnt.values()) / sum(cnt.values()))}

    # ---- parameters
    base_like = [c for c in cases]
    xa = [c["xy_A"][0] * 1000 for c in base_like]
    xb = [c["xy_B"][0] * 1000 for c in base_like]
    ya = [c["xy_A"][1] * 1000 for c in base_like]
    yb = [c["xy_B"][1] * 1000 for c in base_like]
    parameters = {
        "n_cases": len(cases),
        "ball_x_mm": {"A": histogram(xa, np.linspace(-150, 150, 31)), "B": histogram(xb, np.linspace(-150, 150, 31))},
        "ball_y_mm": {"A": histogram(ya, np.linspace(-35, 35, 15)), "B": histogram(yb, np.linspace(-35, 35, 15))},
        "ball_x_unique_values": len({round(v, 3) for v in xa + xb}),
        "height_gap_mm": discrete([round(c["height_gap_mm"], 1) for c in cases]),
        "settled_z_gap_mm": quantiles([c["settled_z_gap_mm"] for c in cases]),
        "wrist_yaw_deg": discrete([round(c["wrist_yaw_deg"], 1) for c in cases]),
        "tier": discrete([c["tier"] for c in cases]),
        "route": discrete([c["route"] for c in cases]),
        "variant": discrete([c["variant"] for c in cases]),
        "light": discrete([c["light"] for c in cases]),
        "accepted_attempt": discrete([c["attempt"] for c in cases]),
    }

    # ---- margins and fit errors vs reference
    ref = reference_cases()

    def dist(rows, field, visible_only=False):
        return quantiles([c.get(field) for c in rows if not (visible_only and c["variant"] == "unanswerable_occluded")])

    fields = ["margin_mm", "validator_margin_mm", "margin_px", "fit_center_error_mm_max", "fit_radius_error_mm_max",
              "fit_median_residual_mm_max", "validator_p95_residual_mm_max", "cross_view_center_diff_mm", "min_visible_px"]
    quality = {f: {"scale_study": dist(cases, f), "reference_seed42": dist(ref, f)} for f in fields}
    quality["histograms"] = {
        "margin_mm": {"scale_study": histogram([c.get("margin_mm") for c in cases], np.arange(0, 240, 10)),
                      "reference_seed42": histogram([c.get("margin_mm") for c in ref], np.arange(0, 240, 10))},
        "fit_center_error_mm_max": {
            "scale_study": histogram([c.get("fit_center_error_mm_max") for c in cases], np.linspace(0.08, 0.13, 21)),
            "reference_seed42": histogram([c.get("fit_center_error_mm_max") for c in ref], np.linspace(0.08, 0.13, 21))},
    }

    # ---- throughput
    def total(rows, stage, key):
        return sum(row["timing"][stage][key] for row in rows if stage in row.get("timing", {}))

    gv = [row for row in generated]
    n_cases_gv = sum(row["n_cases"] for row in gv)
    n_verified = sum(row["n_cases"] for row in gv if row["validation_passed"])
    gen_wall, val_wall = total(gv, "generate", "wall_s"), total(gv, "validate", "wall_s")
    gen_cpu, val_cpu = total(gv, "generate", "cpu_s"), total(gv, "validate", "cpu_s")
    aud_wall, aud_cpu = total(audits, "audit", "wall_s"), total(audits, "audit", "cpu_s")
    per_case_cpu = (gen_cpu + val_cpu) / n_cases_gv
    throughput = {
        "machine": f"{env['cpu_model']}, {env['logical_cpus']} logical CPUs, {env['platform']}",
        "mode": "one seed at a time, one Python process per seed, OSMesa software rendering",
        "seeds_timed": len(gv), "cases_timed": n_cases_gv, "verified_cases": n_verified,
        "generate": {"wall_s": r(gen_wall), "cpu_s": r(gen_cpu), "per_case_wall_s": r(gen_wall / n_cases_gv)},
        "validate": {"wall_s": r(val_wall), "cpu_s": r(val_cpu), "per_case_wall_s": r(val_wall / n_cases_gv)},
        "audit": {"wall_s": r(aud_wall), "cpu_s": r(aud_cpu), "runs": len(audits),
                  "per_run_wall_s": r(aud_wall / len(audits)) if audits else None},
        "cases_per_minute_generate_and_validate": r(60 * n_cases_gv / (gen_wall + val_wall)),
        "cpu_to_wall_ratio": r((gen_cpu + val_cpu) / (gen_wall + val_wall)),
        "cpu_hours_per_1000_verified": r(per_case_cpu * 1000 / 3600 * n_cases_gv / max(n_verified, 1)),
        "wall_hours_per_1000_verified_single_process": r((gen_wall + val_wall) / max(n_verified, 1) * 1000 / 3600),
        "derivation": "measured generate+validate CPU seconds (user+system, all threads) divided by verified cases, "
                      "times 1000, over 3600; excludes the mutation audit, which is a fixed cost per pack",
    }

    determinism = read_json(DETERMINISM) if DETERMINISM.exists() else None
    summary = {
        "question": "Does the factory hold up beyond the published seed-42 example?",
        "rule": f"seeds {runs[0]['seed']}..{runs[-1]['seed']} consecutive, {args.triplets} triplets each; "
                f"mutation audit on every {AUDIT_EVERY}th seed",
        "env": env,
        "seeds": {"tried": len(runs), "passed": len(ok), "generated": len(generated),
                  "list": [row["seed"] for row in runs], "audited": [row["seed"] for row in audits]},
        "cases": {"total": len(cases), "verified": n_verified},
        "checks": {"total": sum(row["n_checks"] for row in generated),
                   "passed": sum(row["n_checks_passed"] for row in generated),
                   "failed": sum(len(row["failed_checks"]) for row in generated),
                   "not_applicable": sum(c.get("not_applicable", 0) for row in generated
                                         for c in row["gate_counts"].values())},
        "gates": gates,
        "mutation_audit": {"runs": len(audits), "passed": sum(bool(row["audit"]["passed"]) for row in audits),
                           "killed": sum(row["audit"]["killed"] or 0 for row in audits),
                           "total": sum(row["audit"]["total"] or 0 for row in audits)},
        "generation": {"attempts": dict(attempts), "rejections": dict(rejections.most_common())},
        "failures": failures,
        "answers": answers,
        "parameters": parameters,
        "quality": quality,
        "image_diversity": image_diversity(runs),
        "throughput": throughput,
        "determinism": determinism,
    }
    SUMMARY.write_text(json.dumps(summary, indent=2, sort_keys=True) + "\n")
    write_site(summary)
    print(json.dumps({"seeds": summary["seeds"], "checks": summary["checks"],
                      "mutation_audit": summary["mutation_audit"]}, indent=2))


def write_site(s):
    """Compact evidence file for site/modules/scale.js."""
    det = s["determinism"] or {}
    by_kind = Counter()
    det_kinds = defaultdict(lambda: [0, 0])
    for entry in det.get("seeds", []):
        for kind, row in entry["build1_vs_build2"]["by_kind"].items():
            group = Path(kind).suffix.lstrip(".") or kind
            det_kinds[group][0] += row["files"]
            det_kinds[group][1] += row["identical"]
    ref = det.get("reference_seed42")
    ref_kinds = defaultdict(lambda: [0, 0])
    ref_note = None
    if ref:
        for kind, row in ref["by_kind"].items():
            group = Path(kind).suffix.lstrip(".") or kind
            ref_kinds[group][0] += row["files"]
            ref_kinds[group][1] += row["identical"]
            if row.get("max_abs_numeric_diff") is not None:
                ref_note = max(ref_note or 0, row["max_abs_numeric_diff"])
    q = s["quality"]
    t = s["throughput"]
    site = {
        "schema_version": 1,
        "rule": s["rule"],
        "seeds": s["seeds"],
        "cases": s["cases"],
        "checks": s["checks"],
        "gates": {g: {"seeds_pass": v["seeds"].get("pass", 0), "seeds_fail": v["seeds"].get("fail", 0),
                      "seeds_na": v["seeds"].get("not_applicable", 0), "checks_pass": v["checks"].get("pass", 0),
                      "checks_fail": v["checks"].get("reject", 0) + v["checks"].get("unavailable", 0)}
                  for g, v in s["gates"].items()},
        "mutation_audit": s["mutation_audit"],
        "generation": s["generation"],
        "failures": s["failures"],
        "answers": {k: s["answers"][k] for k in ("pooled", "pooled_max_share", "per_seed_max_share", "n_cases", "n_seeds",
                                                 "pooled_answer_position")},
        "parameters": {k: s["parameters"][k] for k in ("ball_x_mm", "height_gap_mm", "wrist_yaw_deg", "tier", "route",
                                                       "variant", "light", "accepted_attempt", "ball_x_unique_values", "n_cases")},
        "quality": {k: q[k] for k in ("margin_mm", "fit_center_error_mm_max", "validator_p95_residual_mm_max",
                                      "cross_view_center_diff_mm")} | {"histograms": q["histograms"]},
        "image_diversity": s["image_diversity"],
        "throughput": t,
        "determinism": {
            "rule": det.get("rule"),
            "seeds": [e["seed"] for e in det.get("seeds", [])],
            "files": det.get("totals_build1_vs_build2", {}).get("files"),
            "identical": det.get("totals_build1_vs_build2", {}).get("identical"),
            "by_type": {k: {"files": v[0], "identical": v[1]} for k, v in sorted(det_kinds.items())},
            "reference_seed42": {"files": ref["files_compared"], "identical": ref["identical"],
                                 "by_type": {k: {"files": v[0], "identical": v[1]} for k, v in sorted(ref_kinds.items())},
                                 "max_abs_numeric_diff": ref_note, "note": ref["note"]} if ref else None,
        },
        "env": {k: s["env"][k] for k in ("cpu_model", "logical_cpus", "platform", "python", "mujoco", "numpy",
                                         "pillow", "mujoco_gl", "libosmesa6", "git_commit")},
        "commands": [
            "MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/scale_study.py run",
            "MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/scale_study.py determinism",
            "python scripts/scale_study.py analyze",
        ],
    }
    SITE.write_text(json.dumps(site, indent=1, sort_keys=True) + "\n")


# ---------------------------------------------------------------- cli

def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("run")
    p.add_argument("--seeds", type=int, nargs="*")
    p.add_argument("--triplets", type=int, default=DEFAULT_TRIPLETS)
    p.add_argument("--audit-every", type=int, default=AUDIT_EVERY)
    p.add_argument("--keep-packs", action="store_true", help="keep sensor .npy arrays for every seed")
    p.set_defaults(func=cmd_run)
    p = sub.add_parser("one")
    p.add_argument("--seed", type=int, required=True)
    p.add_argument("--triplets", type=int, required=True)
    p.add_argument("--pack", type=Path, required=True)
    p.add_argument("--audit", action="store_true")
    p.set_defaults(func=cmd_one)
    p = sub.add_parser("determinism")
    p.add_argument("--seeds", type=int, nargs="*", default=DETERMINISM_SEEDS)
    p.add_argument("--triplets", type=int, default=DEFAULT_TRIPLETS)
    p.add_argument("--no-reference", dest="reference", action="store_false")
    p.set_defaults(func=cmd_determinism)
    p = sub.add_parser("analyze")
    p.add_argument("--triplets", type=int, default=DEFAULT_TRIPLETS)
    p.set_defaults(func=cmd_analyze)
    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
