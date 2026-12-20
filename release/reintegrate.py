"""Independent planar cart integration and timestep comparison, Python 3.8+."""
import argparse
from collections import Counter
import csv
import gzip
import hashlib
from itertools import product
import json
from math import hypot, isfinite, sqrt
from pathlib import Path


FAMILIES = ("warehouse", "assembly", "inspection", "sorting")
POLICIES = ("direct", "planned", "turn-aware")
SPEEDS = (2, 6, 12)
RATES = (100, 200, 400)
MASS = 10.0
ACCEL = 4.0
INSET = 0.05
NEAR_M = 0.001


def require(value, reason):
    if not value:
        raise ValueError(reason)


def integrate(world, route, policy, speed, hz):
    """Run the controller using only the current state of this integration."""
    require(len(route) >= 2 and route[0] == world["start"] and route[-1] == world["goal"],
            "missing or inconsistent route endpoints")
    dt = 1.0 / hz
    stride = hz // 100
    cell = world["cell"]
    offset = world["robot"] / 2
    half = offset - INSET
    width, height = world["width"], world["height"]
    # Distance from the cart centre to each wall's expanded rectangle.
    reach = half + 0.5
    walls = [(a + 0.5, b + 0.5, "wall(%d,%d)" % (a, b)) for a, b in world["walls"]]
    cx, cy = ((coord + offset) * cell for coord in world["start"])
    vx = vy = peak = 0.0
    target = 1
    sample = []
    contacts = []
    closest = float("inf")
    status = "timeout"
    stop = 300 * hz
    for step in range(stop + 1):
        # Position is integrated as the cart centre in metres. The stored route
        # uses top-left anchors in cells.
        u, v = cx / cell, cy / cell
        x, y = u - offset, v - offset
        if step % stride == 0:
            sample.append((x, y))
        current_speed = hypot(vx, vy) / cell
        peak = max(peak, current_speed)

        # Signed L-infinity separation. A zero gap is a touch with no overlap.
        gap = min(u, v, width - u, height - v) - half
        nearest = "boundary"
        for a, b, name in walls:
            gx = abs(u - a) - reach
            if gx < gap:
                gy = abs(v - b) - reach
                if gy < gap:
                    gap = max(gx, gy)
                    nearest = name
        if gap < closest:
            closest = gap
        if gap < 0:
            if min(u, v, width - u, height - v) < half:
                contacts.append("boundary")
            contacts.extend(name for a, b, name in walls
                            if abs(u - a) < reach and abs(v - b) < reach)
            status = "collision"
            break

        tx, ty = route[target]
        dx, dy = tx - x, ty - y
        distance = hypot(dx, dy)
        if target == len(route) - 1 and distance <= 0.02 and current_speed <= 0.1:
            status = "success"
            break
        if step == stop:
            break

        metres = distance * cell
        requested = min(speed * cell, 5 * metres)
        if policy == "turn-aware":
            requested = min(requested, sqrt(2 * 0.6 * ACCEL * metres))
        gain = requested / distance if distance else 0.0
        ax, ay = (dx * gain - vx) / 0.04, (dy * gain - vy) / 0.04
        norm = hypot(ax, ay)
        force_scale = MASS * (ACCEL / norm if norm > ACCEL else 1.0)
        fx, fy = ax * force_scale, ay * force_scale
        # The current command still aims at this waypoint on its crossing step.
        px, py = route[target - 1]
        if target < len(route) - 1 and (distance <= 0.02 or dx * (tx - px) + dy * (ty - py) <= 0):
            target += 1
        vx += (fx / MASS) * dt
        vy += (fy / MASS) * dt
        cx += vx * dt
        cy += vy * dt
    return dict(status=status, seconds=step / hz, peak_cells_s=peak,
                first_contact=nearest if status == "collision" else "",
                contacts_at_stop="|".join(contacts),
                min_gap_m=closest * cell, final_x=x, final_y=y), sample


def compare(world, episode):
    row = {k: episode[k] for k in ("id", "layout", "policy", "speed")}
    row.update(cell_m=world["cell"], robot=world["robot"], reference=episode["status"],
               reference_seconds=episode["seconds"], reference_peak_cells_s=episode["peakSpeed"])
    trace = episode["trace"]
    require(episode["stepSeconds"] == 0.01 and episode["seconds"] == (len(trace) - 1) / 100,
            "invalid reference time grid")
    require(all(isfinite(x) and isfinite(y) for x, y in trace) and isfinite(episode["peakSpeed"]),
            "non-finite reference data")
    for hz in RATES:
        result, poses = integrate(world, episode["route"], row["policy"], row["speed"], hz)
        # The reference plays no part in the state or the stopping rule.
        key = str(hz) + "_"
        row.update({key + k: v for k, v in result.items()})
        row[key + "matched"] = min(len(trace), len(poses))
        row[key + "max_error_cells"] = max(hypot(x - a, y - b)
                                            for (x, y), (a, b) in zip(poses, trace))
        row[key + "max_error_m"] = row[key + "max_error_cells"] * world["cell"]
    # Compare the separate geometric replay after finishing the integrations.
    replay = episode["replay"]
    obstacle = replay.get("obstacle", "")
    row["replay_obstacle"] = "wall(%d,%d)" % tuple(obstacle) if isinstance(obstacle, list) else obstacle
    row["contact_agrees"] = (row["replay_obstacle"] in row["100_contacts_at_stop"].split("|")
                             and (replay["status"] != "collision" or replay["index"] / 100 == row["100_seconds"]))
    return row


def summarize(rows, hz):
    key = str(hz) + "_"
    changes = [r for r in rows if r[key + "status"] != r["reference"]]
    return dict(
        dt_ms=1000 / hz,
        outcomes=dict(Counter(r[key + "status"] for r in rows)),
        by_policy={p: dict(Counter(r[key + "status"] for r in rows if r["policy"] == p))
                   for p in POLICIES},
        verdict_changes=len(changes),
        transitions=dict(Counter(r["reference"] + " to " + r[key + "status"] for r in changes)),
        changed_ids=[r["id"] for r in changes],
        matched_poses=sum(r[key + "matched"] for r in rows),
        max_error_cells=max(r[key + "max_error_cells"] for r in rows),
        max_error_m=max(r[key + "max_error_m"] for r in rows),
        max_abs_time_difference_s=max(abs(r[key + "seconds"] - r["reference_seconds"]) for r in rows),
        max_abs_peak_difference_cells_s=max(abs(r[key + "peak_cells_s"] - r["reference_peak_cells_s"]) for r in rows),
        changed_stop_times=sum(r[key + "seconds"] != r["reference_seconds"] for r in rows),
        multiple_contacts=sum("|" in r[key + "contacts_at_stop"] for r in rows),
        near_margin_by_outcome=dict(Counter(r[key + "status"] for r in rows
                                            if abs(r[key + "min_gap_m"]) <= NEAR_M)),
    )


def run(source, output):
    require(source.resolve() != output.resolve() and source.resolve() not in output.resolve().parents,
            "choose an output directory outside the reference directory")
    rows, files, ids = [], {}, set()
    for family in FAMILIES:
        path = source / (family + ".json.gz")
        payload = path.read_bytes()
        files[path.name] = hashlib.sha256(payload).hexdigest()
        batch = json.loads(gzip.decompress(payload))
        worlds = {item["id"]: item["world"] for item in batch["layouts"]}
        require(batch["spec"]["family"] == family and len(worlds) == len(batch["layouts"]) == 100,
                "unexpected family or layout count")
        remaining = set(product(worlds, POLICIES, SPEEDS))
        for ep in batch["episodes"]:
            trial = ep["layout"], ep["policy"], ep["speed"]
            require(trial in remaining and ep["id"] not in ids, "duplicate or unexpected trial")
            remaining.remove(trial)
            ids.add(ep["id"])
            rows.append(dict(family=family, **compare(worlds[ep["layout"]], ep)))
        require(not remaining, "missing trials")
        print(family, len(rows), "episodes completed", flush=True)
    summary = dict(episodes=len(rows), files=files, near_margin_m=NEAR_M,
                   replay_contact_disagreements=sum(not r["contact_agrees"] for r in rows),
                   reference_outcomes=dict(Counter(r["reference"] for r in rows)),
                   results=[summarize(rows, hz) for hz in RATES],
                   turn_aware_reference_failures=[r for r in rows if r["policy"] == "turn-aware"
                                                  and r["reference"] != "success"])
    summary["changes_200_to_400_hz"] = sum(r["200_status"] != r["400_status"] for r in rows)
    output.mkdir(parents=True, exist_ok=True)
    with (output / "reintegration.csv").open("w", encoding="utf8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    with (output / "reintegration.json").open("w", encoding="utf8", newline="\n") as f:
        json.dump(summary, f, indent=2, allow_nan=False)
        f.write("\n")
    for result in summary["results"]:
        print(result["dt_ms"], "ms:", result["outcomes"], result["verdict_changes"], "verdict changes")
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="directory containing the four comparison .json.gz files")
    parser.add_argument("output", type=Path, help="separate directory for reintegration.csv and reintegration.json")
    args = parser.parse_args()
    report = run(args.input, args.output)
    baseline = report["results"][0]
    if (baseline["verdict_changes"] or baseline["changed_stop_times"] or report["replay_contact_disagreements"]
            or baseline["max_error_cells"] > 1e-7 or baseline["max_abs_peak_difference_cells_s"] > 1e-7):
        raise SystemExit("10 ms reference disagreement. Inspect reintegration.csv.")
