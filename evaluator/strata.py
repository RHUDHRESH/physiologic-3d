"""Exploratory fixed physical strata; no cross-pillar parameter joins."""
from collections import defaultdict
import math
from numbers import Real

# Edges are prespecified analysis bins, not discovered breakpoints.
BINS = {
    1: {"yaw_deg": (15, 60, 120, 180)},
    2: {"overhang_ratio": (0.15, 0.28, 0.42, 0.55), "overhang_ratio_realized": (0.15, 0.28, 0.42, 0.55)},
    3: {"clutter_count": (3, 6, 9, 12), "occlusion_pct": (0, 20, 40, 65),
        "occlusion_pct_realized": (0, 20, 40, 65, 100), "yaw_deg": (15, 60, 120, 180),
        "clearance_mm": (-8, 0, 12, 25)},
    4: {"slip_mm": (8, 17, 26, 35)},
}


def select_bin(value, edges):
    if not isinstance(value, Real) or isinstance(value, bool) or not math.isfinite(value):
        return None
    if value < edges[0] or value > edges[-1]:
        return "outside_declared_range"
    for i, (lower, upper) in enumerate(zip(edges, edges[1:])):
        closed = i == len(edges) - 2
        if lower <= value and (value < upper or (closed and value == upper)):
            return f"[{lower},{upper}{']' if closed else ')'}"
    return None


def bootstrap_free_interval(successes, n):
    """Wilson interval for a bin, kept separate from the paired contrasts."""
    z = 1.959963984540054
    p = successes / n
    denominator = 1 + z * z / n
    center = (p + z * z / (2 * n)) / denominator
    radius = z * math.sqrt((p * (1 - p) + z * z / (4 * n)) / n) / denominator
    return max(0.0, center - radius), min(1.0, center + radius)


def physical_strata(rows):
    groups = defaultdict(list)
    for row in rows:
        pillar = row["pillar_id"]
        for name, edges in BINS.get(pillar, {}).items():
            source = "realized_parameters" if name.endswith("_realized") else "parameters"
            value = row.get(source, {}).get(name)
            interval = select_bin(value, edges) or "missing"
            groups[row["model"], row["condition"], pillar, name, interval].append(row)
    records = []
    for (model, condition, pillar, name, interval), group in sorted(groups.items()):
        n = len(group)
        successes = sum(r["correct"] for r in group)
        lo, hi = bootstrap_free_interval(successes, n)
        records.append({"model": model, "condition": condition, "pillar_id": pillar,
                        "parameter": name, "bin": interval, "n": n, "accuracy": successes / n,
                        "ci_low": lo, "ci_high": hi, "low_support": n < 10,
                        "parameter_source": "realized" if name.endswith("_realized") else "nominal",
                        "interpretation": "descriptive parameter strata; not threshold or causal estimates"})
    return records
