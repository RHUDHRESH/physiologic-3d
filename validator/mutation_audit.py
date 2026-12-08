"""Run twenty independent one-edit mutations on a clean real proof triplet.

The fixture is a wrist left-right triplet when the pack has one (as every default pack does),
otherwise a world-height triplet, so packs built for a single skill are audited too. Only the
near-tie mutation depends on the route: it collapses the parameter that decides that route.
"""

import argparse
from dataclasses import dataclass
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from typing import Callable

import numpy as np
from PIL import Image

from .gates import read_json, validate_pack


@dataclass(frozen=True)
class Mutant:
    name: str
    expected_check: str
    change: Callable
    variant: str = "base"


def alternate_label(task):
    return (task["answer_index"] + 1) % len(task["choices"])


def set_field(file, keys, value):
    def edit(case):
        path = case / file
        data = read_json(path)
        target = data
        for key in keys[:-1]:
            target = target[key]
        if keys[-1] not in target:
            raise ValueError(f"mutation precondition missing: {keys}")
        new = value(data) if callable(value) else value
        if target[keys[-1]] == new:
            raise ValueError(f"mutation does not change input: {keys}")
        target[keys[-1]] = new
        path.write_text(json.dumps(data, indent=2) + "\n")
    return edit


def blank_image(file):
    def edit(case):
        path = case / file
        with Image.open(path) as im:
            if not any(low != high for low, high in im.getextrema()):
                raise ValueError(f"mutation precondition: image already blank: {file}")
            canvas = Image.new("RGB", im.size)
        canvas.save(path)
    return edit


def mutate_array(file, function):
    def edit(case):
        path = case / file
        values = np.load(path, allow_pickle=False)
        modified = function(case, values)
        if modified.dtype == values.dtype and np.array_equal(values, modified):
            raise ValueError(f"mutation does not change input: {file}")
        np.save(path, modified, allow_pickle=False)
    return edit


def replace_depth(case, values):
    return np.load(case / "sensor/exo/depth.npy", allow_pickle=False).astype(values.dtype)


def delete_target(case, values):
    target = read_json(case / "task.json")["proof"]["target_ids"]["A"]
    return np.where(values == target, -1, values).astype(values.dtype)


def focal_zero(camera):
    k = camera["K"]
    return [[0, k[0][1], k[0][2]], *k[1:]]


def offscreen(camera):
    k = camera["K"]
    return [[k[0][0], k[0][1], -10], *k[1:]]


def mirror_pose(camera):
    pose = np.asarray(camera["world_from_optical"], dtype=float)
    pose[:3, 0] *= -1
    return pose.tolist()


def near_tie_wrist(task):
    positions = task["proof"]["parameters"]["xy"]
    delta = np.asarray(positions["A"]) - np.asarray(positions["B"])
    return float(np.rad2deg(np.arctan2(delta[1], delta[0])))


def near_tie_height(task):
    """Raise or lower pedestal A to 10 mm from pedestal B: inside the 25 mm exclusion band."""
    heights = task["proof"]["parameters"]["height"]
    return float(heights["B"] + 0.010)


ROUTE_NEAR_TIE = {
    "wrist_horizontal_order": (("proof", "parameters", "wrist_azimuth_deg"), near_tie_wrist),
    "world_height_order": (("proof", "parameters", "height", "A"), near_tie_height),
}


def shift_paired_pixels(case):
    path = case / "view_3d_multiview.png"
    with Image.open(path) as im:
        values = np.array(im)
    values[0, 0, 0] ^= 1
    Image.fromarray(values).save(path)


def plan(route="wrist_horizontal_order"):
    t, camera = "task.json", "sensor/wrist/camera.json"
    tie_field, tie_value = ROUTE_NEAR_TIE[route]
    depth, seg = "sensor/wrist/depth.npy", "sensor/wrist/seg_id.npy"
    return (
        Mutant("wrong_published_answer", "G1.published_label", set_field(t, ("answer_index",), alternate_label)),
        Mutant("wrong_fine_step_answer", "G1.step_agreement", set_field(t, ("proof", "labels_by_dt", "0.001"), alternate_label)),
        Mutant("wrong_coarse_step_answer", "G1.step_agreement", set_field(t, ("proof", "labels_by_dt", "0.002"), alternate_label)),
        Mutant("zero_gravity", "G1.gravity", set_field(t, ("proof", "gravity_m_s2"), [0, 0, 0])),
        Mutant("physical_near_tie", "G4.replayed_metric_margin", set_field(t, tie_field, tie_value)),
        Mutant("pixel_near_tie", "G4.image_margin", set_field(t, ("proof", "margin_px"), 11.0)),
        Mutant("blank_native_rgb", "G2.sensor_wrist", blank_image("sensor/wrist/rgb.png")),
        Mutant("blank_blueprint", "G2.presentation_blueprint", blank_image("view_2d_blueprint.png")),
        Mutant("mismatched_paired_rgb", "G2.rgb_pair_alignment", shift_paired_pixels),
        Mutant("zero_camera_focal_length", "G2.sensor_wrist", set_field(camera, ("K",), focal_zero)),
        Mutant("offscreen_principal_point", "G2.sensor_wrist", set_field(camera, ("K",), offscreen)),
        Mutant("reflected_camera_chirality", "G2.camera_pose_wrist", set_field(camera, ("world_from_optical",), mirror_pose)),
        Mutant("swapped_native_depth", "G2.sphere_wrist_A", mutate_array(depth, replace_depth)),
        Mutant("invalid_negative_depth", "G2.sensor_wrist", mutate_array(depth, lambda _, x: -x)),
        Mutant("erased_target_mask", "G3.visibility_wrist_A", mutate_array(seg, delete_target)),
        Mutant("noninteger_segmentation", "G2.sensor_wrist", mutate_array(seg, lambda _, x: x.astype(np.float32))),
        Mutant("inflated_silhouette_denominator", "G3.visibility_wrist_A",
               set_field(t, ("proof", "reference_pixels", "wrist", "A"), 100_000_000)),
        Mutant("detached_case_identifier", "G6.case_identity", set_field(t, ("case_id",), "detached")),
        Mutant("changed_critical_question", "G6.same_prompt",
               set_field(t, ("question",), lambda d: d["question"] + " Confirm the destination."), "critical_flip"),
        Mutant("misassigned_nuisance_role", "G6.triplet_membership", set_field(t, ("variant",), "base"), "nuisance_keep"),
    )


def find_triplet(root, with_route=False):
    """Return the first complete triplet, preferring the wrist route; optionally with its route."""
    groups = {route: {} for route in ROUTE_NEAR_TIE}
    for task_path in sorted(root.glob("*/task.json")):
        task = read_json(task_path)
        route = task.get("proof", {}).get("route")
        if route in groups and task.get("variant") in {"base", "critical_flip", "nuisance_keep"}:
            groups[route].setdefault(task["triplet_id"], {})[task["variant"]] = task_path.parent
    for route, by_triplet in groups.items():
        for group in by_triplet.values():
            if set(group) == {"base", "critical_flip", "nuisance_keep"}:
                return (group, route) if with_route else group
    raise ValueError("no complete proof triplet for registered mutations")


def copy_fixture(triplet, destination):
    out = {}
    for variant, directory in triplet.items():
        target = destination / directory.name
        shutil.copytree(directory, target)
        out[variant] = target
    return out


def run_mutations(root):
    try:
        triplet, route = find_triplet(root, with_route=True)
    except (ValueError, OSError, KeyError) as exc:
        return {"passed": False, "killed": 0, "executed": 0, "total": len(plan()), "reason": str(exc), "mutations": []}
    mutations = plan(route)
    with TemporaryDirectory(prefix="proof-mutations-") as scratch:
        scratch_path = Path(scratch)
        clean_dir = scratch_path / "clean"
        copy_fixture(triplet, clean_dir)
        clean = validate_pack(clean_dir)
        report = {"passed": False, "killed": 0, "executed": 0, "total": len(mutations),
                  "fixture": {variant: path.name for variant, path in triplet.items()}, "fixture_route": route,
                  "clean_passed": clean["passed"], "clean_failures": [r for r in clean["checks"]
                    if r["status"] in ("reject", "unavailable")], "mutations": []}
        if not clean["passed"]:
            return report
        for mutation in mutations:
            destination = scratch_path / "mutant"
            locations = copy_fixture(triplet, destination)
            try:
                mutation.change(locations[mutation.variant])
                audit = validate_pack(destination)
                failed = sorted({r["check"] for r in audit["checks"] if r["status"] == "reject"})
                row = {"mutant": mutation.name, "expected_gate": mutation.expected_check,
                       "rejected": not audit["passed"], "observed_gate": ";".join(failed),
                       "killed": not audit["passed"] and mutation.expected_check in failed, "executed": True}
            except (OSError, KeyError, ValueError, TypeError, np.linalg.LinAlgError) as exc:
                row = {"mutant": mutation.name, "expected_gate": mutation.expected_check,
                       "rejected": False, "observed_gate": "", "killed": False, "executed": False, "error": str(exc)}
            finally:
                shutil.rmtree(destination)
            report["mutations"].append(row)
        report["killed"] = sum(row["killed"] for row in report["mutations"])
        report["executed"] = sum(row["executed"] for row in report["mutations"])
        report["passed"] = report["killed"] == report["total"] == report["executed"] == 20
        return report


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args(argv)
    report = run_mutations(args.input)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    print(json.dumps({field: report[field] for field in ("passed", "total", "executed", "killed")}))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
