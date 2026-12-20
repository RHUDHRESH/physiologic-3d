"""Rotate the wrist camera around the fixed triplet-000 scene.

    python scripts/wrist_sweep.py --check
    MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/wrist_sweep.py

The check uses only the standard library and previously recorded coordinates.
The second command requires MuJoCo, NumPy, Pillow and OSMesa on headless Linux.
It saves fresh RGB, depth, segmentation, calibration and results under tmp/.
"""
import argparse
import csv
import json
import math
import os
from pathlib import Path
import sys
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT / "site" / "evidence"
ANGLES = (-43, -30, -15, 0, 15, 30, 43)


def project(points, deg):
    """Signed camera-right separation, A minus B in mm, using scenes.camera_xml."""
    az = math.radians(deg)
    dx, dy = (a - b for a, b in zip(points["A"], points["B"]))
    return 1000 * (-dx * math.sin(az) + dy * math.cos(az))


def recorded():
    cases = {c["case_id"]: c for c in json.loads((EVIDENCE / "workspace.json").read_text("utf8"))["cases"]}
    with (EVIDENCE / "angles" / "measurements.csv").open(encoding="utf8", newline="") as f:
        wrist = [row for row in csv.DictReader(f) if row["camera"] == "wrist"]
    points = {}
    for cid, angle in (("triplet-000-base", 43), ("triplet-000-critical_flip", -43)):
        case = cases[cid]
        rows = [r for r in wrist if r["case_id"] == cid]
        physics, fitted = [
            {r["ball"]: [float(r[f"{key}_{axis}_m"]) for axis in "xy"] for r in rows}
            for key in ("physics", "fitted")
        ]
        if (case["parameters"]["wrist_azimuth_deg"] != angle or
                case["route"] != "wrist_horizontal_order" or (points and physics != points)):
            raise ValueError(f"{cid} is not the expected fixed-scene camera edit")
        points = physics
        signed = project(points, angle)
        sensor = project(fitted, angle)
        if (case["answer_text"] != ("A" if signed > 0 else "B") or
                abs(abs(signed) - case["telemetry"]["margin_mm"]) > .05 or abs(signed - sensor) > .25):
            raise ValueError(f"Recorded measurement mismatch for {cid}")
        print(f"{angle:+d} deg recorded physics {signed:+.3f} mm, depth fit {sensor:+.3f} mm")
    return cases["triplet-000-base"], points


def render(base, points):
    if sys.platform.startswith("linux"):
        os.environ.setdefault("MUJOCO_GL", "osmesa")
        os.environ.setdefault("PYOPENGL_PLATFORM", os.environ["MUJOCO_GL"])
    else:
        os.environ.setdefault("MUJOCO_GL", "glfw")
    sys.path.insert(0, str(ROOT))
    from proof import generate

    route, seed, choices = base["route"], base["seed"], base["choices"]
    params = generate.make_parameters(seed, 0, route)
    if any(params[k] != v for k, v in base["parameters"].items()):
        raise ValueError("Base parameters have changed")
    out = ROOT / "tmp" / f"wrist-sweep-{uuid4().hex[:10]}"
    out.mkdir(parents=True)
    print(out)
    rows = []
    for angle in ANGLES:
        scene = generate.make_case(seed, 0, route, choices, dict(params, wrist_azimuth_deg=angle),
                                   "base", f"azimuth{angle:+03d}")
        proof = scene.task["proof"]
        optical = proof["optical_centers"]["wrist"]
        sensor = 1000 * (optical["A"]["optical_m"][0] - optical["B"]["optical_m"][0])
        centers = proof["centers_by_dt_m"]["0.002"]
        physics = project({k: v[:2] for k, v in centers.items()}, angle)
        if abs(physics - project(points, angle)) > .05 or abs(physics - sensor) > .25:
            raise ValueError(f"Measurement mismatch at {angle} deg")
        # save_case also re-reads the saved arrays and checks the optical answer.
        cid = generate.save_case(out, scene)
        rows.append(dict(case_id=cid, azimuth_deg=angle, physics_mm=physics, sensor_mm=sensor,
                         answer=choices[scene.task["answer_index"]], visible_px=proof["visible_pixels"]["wrist"]))
        print(f"{angle:+d} deg fresh physics {physics:+.3f} mm, depth fit {sensor:+.3f} mm")
    generate.write_json(out / "sweep.json", rows)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Validate and project recorded coordinates only")
    args = parser.parse_args()
    base, points = recorded()
    if args.check:
        for deg in ANGLES:
            gap = project(points, deg)
            if abs(gap) < 25:
                raise ValueError(f"Angle {deg} falls inside the 25 mm exclusion band")
            print(f"{deg:+d} deg projected A minus B {gap:+.3f} mm")
    else:
        render(base, points)
