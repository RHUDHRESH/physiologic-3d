"""Validate proof packs; optical geometry, physical replay evidence and corpus checks have distinct scopes."""

import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path
import sys

import numpy as np

from .sensor_geometry import fit_sphere, local_asset, object_geometry, read_rgb, read_sensor, rigid_camera_pose

VIEWS = ("exo", "wrist")
VARIANTS = {"base", "critical_flip", "nuisance_keep"}
ABSTAIN = "unanswerable_occluded"
ROUTES = {"wrist_horizontal_order", "world_height_order"}
MIN_PIXELS = 250
MIN_FRACTION = 0.25
MIN_METRES = 0.025
MIN_PIXEL_MARGIN = 12


class Audit:
    def __init__(self):
        self.checks = []
        self.measures = {}

    def add(self, case, check, status, detail=""):
        self.checks.append({"case_id": case, "gate": check.split(".", 1)[0], "check": check,
                            "status": status, "detail": detail})
        return status == "pass"

    def check(self, case, check, condition, detail=""):
        return self.add(case, check, "pass" if condition else "reject", str(detail))

    def report(self, n_cases):
        summary = defaultdict(Counter)
        for row in self.checks:
            summary[row["gate"]][row["status"]] += 1
        return {"passed": bool(n_cases) and not any(r["status"] in ("reject", "unavailable") for r in self.checks),
                "n_cases": n_cases, "gates": dict(summary), "checks": self.checks, "measurements": self.measures}


def read_json(path):
    return json.loads(path.read_text())


def legal_index(task, index):
    return type(index) is int and 0 <= index < len(task["choices"])


def direction_sign(route, task, first_is_greater):
    """Translate either binary sphere-order predicate to the archived option order."""
    proof = task["proof"]
    mapping = proof.get("answer_indices")
    if mapping:
        return mapping["A" if first_is_greater else "B"]
    # Geometry task choices are explicitly named; order is never inferred from the answer label.
    matches = [i for i, text in enumerate(task["choices"]) if text.strip().casefold() in (
        {"a", "sphere a", "a is right", "a is higher", "sphere a is farther right", "sphere a is higher"}
        if first_is_greater else
        {"b", "sphere b", "b is right", "b is higher", "sphere b is farther right", "sphere b is higher"})]
    if len(matches) != 1:
        raise ValueError(f"ambiguous answer mapping for {route}")
    return matches[0]


class PhysicalMarginError(ValueError):
    """The independently replayed 3D order falls within the exclusion interval."""


def verify_stepped_state(task, parameters, stored_centers, stored_labels):
    import mujoco
    from proof.scenes import model_for

    route = task["proof"]["route"].removeprefix("occluded_")
    outcomes = {}
    for timestep in (0.002, 0.001):
        dt_key = str(timestep)
        model = model_for(parameters, timestep)
        model.opt.gravity[:] = np.asarray(task["proof"]["gravity_m_s2"], dtype=float)
        state = mujoco.MjData(model)
        mujoco.mj_forward(model, state)
        mujoco.mj_step(model, state, nstep=round(0.2 / timestep))
        mujoco.mj_forward(model, state)
        centers = {key: state.geom_xpos[model.geom(f"marker_{key}").id].copy() for key in ("A", "B")}
        difference = centers["A"] - centers["B"]
        if route == "wrist_horizontal_order":
            camera = model.camera("wrist").id
            difference = float(state.cam_xmat[camera].reshape(3, 3)[:, 0] @ difference)
        else:
            difference = float(difference[2])
        answer = direction_sign(route, task, difference > 0)
        if abs(difference) < MIN_METRES:
            raise PhysicalMarginError(f"replayed metric margin {abs(difference):.6f} m at dt={timestep}")
        if (state.ncon < 2 or np.max(np.abs(state.qvel)) > 0.003
                or not np.array_equal(model.opt.gravity, [0, 0, -9.81])
                or answer != stored_labels[dt_key]
                or any(not np.allclose(v, stored_centers[dt_key][k], atol=2e-6, rtol=0) for k, v in centers.items())):
            raise ValueError(f"replayed state, settled support, margin or answer disagrees at dt={timestep}")
        outcomes[dt_key] = answer
    return outcomes


def validate_physics_replay(audit, case, task):
    proof = task["proof"]
    try:
        run = proof["run"]
        if (run["coarse_dt_s"], run["fine_dt_s"], run["duration_s"], run["steps"]) != (0.002, 0.001, 0.2, {"0.002": 100, "0.001": 200}):
            raise ValueError("archived timestep schedule is not the proof configuration")
        outcomes = verify_stepped_state(task, proof["parameters"], proof["centers_by_dt_m"], proof["labels_by_dt"])
        if task["variant"] == ABSTAIN:
            alternate = proof["occlusion_equivalence"]
            alternate_outcomes = verify_stepped_state(task, alternate["alternate_params"],
                alternate["alternate_centers_by_dt_m"], alternate["alternate_labels_by_dt"])
            if not all(outcomes[k] != alternate_outcomes[k] for k in outcomes):
                raise ValueError("alternate hidden world did not reverse the latent order at both timesteps")
        audit.add(case, "G1.physics_replay", "pass", "settled at both timestep sizes; supported geometric answer")
        audit.add(case, "G4.replayed_metric_margin", "pass", "at least 25 mm in every replayed world")
    except PhysicalMarginError as exc:
        audit.add(case, "G4.replayed_metric_margin", "reject", str(exc))
        audit.add(case, "G1.physics_replay", "reject", "replayed comparison lacks sufficient margin")
    except ImportError as exc:
        audit.add(case, "G1.physics_replay", "unavailable", str(exc))
    except (ValueError, KeyError, TypeError, RuntimeError) as exc:
        audit.add(case, "G1.physics_replay", "reject", str(exc))


def validate_truth(audit, case, task):
    proof = task["proof"]
    by_dt = proof.get("labels_by_dt", {})
    if set(by_dt) != {"0.002", "0.001"}:
        audit.add(case, "G1.step_agreement", "unavailable", "both archived timestep outcomes required")
    else:
        coarse, fine = by_dt["0.002"], by_dt["0.001"]
        audit.check(case, "G1.step_agreement", legal_index(task, coarse) and legal_index(task, fine) and coarse == fine,
                    "archived settled-physics labels at 2 ms and 1 ms")
        if task["variant"] == ABSTAIN:
            audit.add(case, "G1.published_label", "not_applicable", "latent labels are separate from modality abstention")
        else:
            audit.check(case, "G1.published_label", task["answer_index"] == coarse == fine,
                        "published verdict equals both archived labels")
    gravity = proof.get("gravity_m_s2")
    audit.check(case, "G1.gravity", np.array_equal(np.asarray(gravity, dtype=float), [0, 0, -9.81]),
                "standard proof-scene gravity vector")
    validate_physics_replay(audit, case, task)


def native_view(case_dir, view, root="sensor"):
    prefix = f"{root}/{view}"
    camera = read_json(local_asset(case_dir, f"{prefix}/camera.json"))
    if (camera.get("depth_convention") != "positive_optical_z" or camera.get("depth_unit") != "m"
            or camera.get("pixel_center") != "index_plus_0.5"):
        raise ValueError("camera metadata must declare positive optical-axis meters and half-pixel centers")
    spec = {"K": camera["K"], "rgb": f"{prefix}/rgb.png", "seg_id": f"{prefix}/seg_id.npy",
            "depth": f"{prefix}/depth.npy", "depth_convention": "axial_z_m"}
    return read_sensor(case_dir, spec), camera["world_from_optical"]


def validate_presentation(audit, case, case_dir):
    for name, suffix, shape in (("paired_rgb", "view_3d_multiview.png", (512, 1024)),
                                ("blueprint", "view_2d_blueprint.png", None)):
        check = f"G2.presentation_{name}"
        try:
            pixels = read_rgb(local_asset(case_dir, suffix))
            nonblank = bool(np.any(np.ptp(pixels, axis=(0, 1)) >= 5))
            audit.check(case, check, nonblank and (shape is None or pixels.shape[:2] == shape),
                        f"{suffix}: {pixels.shape[1]}×{pixels.shape[0]}")
        except (OSError, ValueError, TypeError) as exc:
            audit.add(case, check, "reject", str(exc))


def validate_counterworld(audit, case, case_dir):
    try:
        for view in VIEWS:
            public, public_pose = native_view(case_dir, view)
            alternate, alternate_pose = native_view(case_dir, view, "verification/alternative_sensor")
            matches = (np.array_equal(public.rgb, alternate.rgb)
                       and np.array_equal(public.depth, alternate.depth)
                       and np.array_equal(public.segmentation, alternate.segmentation)
                       and np.array_equal(public.intrinsics, alternate.intrinsics)
                       and np.array_equal(public_pose, alternate_pose))
            audit.check(case, f"G2.counterworld_{view}", matches, "same RGB, IDs, depth and calibrated camera")
        original = read_rgb(case_dir / "view_2d_blueprint.png")
        counterfactual = read_rgb(case_dir / "verification" / "alternative_blueprint.png")
        audit.check(case, "G2.counterworld_blueprint", np.array_equal(original, counterfactual), "same delivered blueprint pixels")
    except (OSError, ValueError, KeyError, TypeError) as exc:
        audit.add(case, "G2.counterworld_assets", "reject", str(exc))


def validate_sensor(audit, case, case_dir, task):
    proof = task["proof"]
    targets = proof.get("target_ids", {})
    if not audit.check(case, "G3.target_ids", set(targets) == {"A", "B"} and targets["A"] != targets["B"]
                       and all(type(value) is int and value >= 0 for value in targets.values())):
        return
    geometries, fits, native_rgb, sensor_poses = {}, {}, {}, {}
    for view in VIEWS:
        try:
            sensor, transformation = native_view(case_dir, view)
            audit.add(case, f"G2.sensor_{view}", "pass", "RGB, ID segmentation, axial depth and intrinsics")
        except (OSError, ValueError, KeyError, TypeError, np.linalg.LinAlgError) as exc:
            audit.add(case, f"G2.sensor_{view}", "reject", str(exc))
            continue
        native_rgb[view] = sensor.rgb
        geometries[view] = {role: object_geometry(sensor, geom_id) for role, geom_id in targets.items()}
        try:
            sensor_poses[view] = rigid_camera_pose(transformation)
            audit.add(case, f"G2.camera_pose_{view}", "pass")
        except (ValueError, TypeError) as exc:
            audit.add(case, f"G2.camera_pose_{view}", "reject", str(exc))
            continue
        if task["variant"] == ABSTAIN:
            continue
        fits[view] = {}
        for role, geometry in geometries[view].items():
            if geometry["pixels"] < MIN_PIXELS:
                continue
            try:
                center, radius, error = fit_sphere(geometry["point_cloud_m"])
                record = {"optical": center, "world": (sensor_poses[view] @ np.r_[center, 1.0])[:3],
                          "radius_m": radius, "residual_p95_m": error}
                fits[view][role] = record
                audit.add(case, f"G2.sphere_{view}_{role}", "pass", f"p95 residual {error:.3g} m")
            except (ValueError, TypeError, np.linalg.LinAlgError) as exc:
                audit.add(case, f"G2.sphere_{view}_{role}", "reject", str(exc))
    if set(native_rgb) == set(VIEWS):
        try:
            composite = read_rgb(case_dir / "view_3d_multiview.png")
            expected = np.concatenate([native_rgb[view] for view in VIEWS], axis=1)
            mask = np.ones(expected.shape[:2], dtype=bool)
            for x in (0, native_rgb["exo"].shape[1]):
                mask[12:43, x + 12:x + 218] = False
            audit.check(case, "G2.rgb_pair_alignment", composite.shape == expected.shape
                        and np.array_equal(composite[mask], expected[mask]),
                        "paired RGB matches native exo/wrist order outside the two title rectangles")
        except (OSError, ValueError) as exc:
            audit.add(case, "G2.rgb_pair_alignment", "reject", str(exc))
    if not geometries:
        audit.add(case, "G3.visibility", "unavailable", "native segmentation unavailable")
        return
    visible_counts = {view: {role: geometry["pixels"] for role, geometry in objects.items()}
                      for view, objects in geometries.items()}
    measure = audit.measures[case] = {"visible_pixels": visible_counts}
    if task["variant"] == ABSTAIN:
        validate_counterworld(audit, case, case_dir)
        for view in VIEWS:
            observed = visible_counts.get(view, {}).get("B", 0)
            full = proof.get("reference_pixels", {}).get(view, {}).get("B", 0)
            audit.check(case, f"G3.visibility_{view}_B", type(full) is int and full >= observed >= MIN_PIXELS
                        and observed / full >= MIN_FRACTION, f"visible={observed}, reference={full}")
        audit.check(case, "G3.occluded_target", set(visible_counts) == set(VIEWS)
                    and all(counts["A"] == 0 for counts in visible_counts.values()), "A has zero visible pixels in both views")
        try:
            audit.check(case, "G2.abstention_label", task["choices"][task["answer_index"]].strip().upper().replace(" ", "_")
                        == "CANNOT_DETERMINE")
        except (ValueError, IndexError):
            audit.add(case, "G2.abstention_label", "reject")
        audit.add(case, "G4.margin", "not_applicable", "occluded case has no comparative visual margin")
        return
    reference = proof.get("reference_pixels", {})
    visible_fraction = {}
    for view, counts in visible_counts.items():
        for role, observed in counts.items():
            full = reference.get(view, {}).get(role)
            if type(full) is int and full >= observed and full > 0:
                visible_fraction[view, role] = observed / full
            else:
                audit.add(case, f"G3.reference_{view}_{role}", "reject", "missing or too-small unoccluded denominator")
    route = proof["route"]
    required_view = "wrist" if route == "wrist_horizontal_order" else "exo"
    for view in VIEWS:
        for role in targets:
            observed = visible_counts.get(view, {}).get(role, 0)
            fraction = visible_fraction.get((view, role), 0.0)
            audit.check(case, f"G3.visibility_{view}_{role}", observed >= MIN_PIXELS and fraction >= MIN_FRACTION,
                        f"visible={observed}, silhouette fraction={fraction:.4f}")
    fitted = fits.get(required_view, {})
    if set(fitted) != set(targets):
        audit.add(case, "G2.answer_agreement", "unavailable", "insufficient fitted target surfaces in required camera")
        return
    if route == "wrist_horizontal_order":
        metric_delta = fitted["A"]["optical"][0] - fitted["B"]["optical"][0]
        pixel_axis = 0
    else:
        metric_delta = fitted["A"]["world"][2] - fitted["B"]["world"][2]
        pixel_axis = 1
    possible_views = ("wrist",) if route == "wrist_horizontal_order" else VIEWS
    pixel_margins = [abs(geometries[view]["A"]["centroid_px"][pixel_axis] - geometries[view]["B"]["centroid_px"][pixel_axis])
                     for view in possible_views if view in geometries and all(
                         geometries[view][role]["centroid_px"] is not None for role in targets)]
    pixel_delta = max(pixel_margins, default=0.0)
    answer = direction_sign(route, task, metric_delta > 0)
    measure.update(optical_metric_margin_m=abs(float(metric_delta)), native_pixel_margin_px=abs(float(pixel_delta)),
                   independent_answer_index=int(answer))
    audit.check(case, "G2.answer_agreement", task["answer_index"] == answer == proof.get("pixel_answer_index"),
                f"independent sphere-fit index={answer}; archived index={task['answer_index']}")
    if all(set(fits.get(view, {})) == set(targets) for view in VIEWS):
        world_differences = [np.linalg.norm(fits["exo"][key]["world"] - fits["wrist"][key]["world"]) for key in targets]
        audit.check(case, "G2.cross_view_centers", max(world_differences) <= 0.003,
                    f"largest reconstructed center difference={max(world_differences):.6f} m")
        axis = 2 if route == "wrist_horizontal_order" else 0
        reconstructed = fits["exo"]["A"]["world"][axis] > fits["exo"]["B"]["world"][axis]
        process = "A" if reconstructed else "B"
        audit.check(case, "G2.process_state", task.get("process_state") == process)
        point_a = geometries["exo"]["A"]["centroid_px"]
        point_b = geometries["exo"]["B"]["centroid_px"]
        shortcut_delta = point_a[0] - point_b[0] if route == "wrist_horizontal_order" else point_b[1] - point_a[1]
        shortcut = direction_sign(route, task, shortcut_delta > 0) if shortcut_delta else None
        shortcut = shortcut if shortcut != answer else None
        mirror = direction_sign(route, task, metric_delta < 0) if route == "wrist_horizontal_order" else None
        audit.check(case, "G2.called_shot_indices", task.get("called_shot_2d_shortcut") == shortcut
                    and task.get("called_shot_chiral_mirror") == mirror)
    audit.check(case, "G4.metric_margin", abs(metric_delta) >= MIN_METRES and proof.get("margin_m", 0) >= MIN_METRES,
                f"native fitted margin={abs(metric_delta):.5f} m; archived margin={proof.get('margin_m')}")
    audit.check(case, "G4.image_margin", abs(pixel_delta) >= MIN_PIXEL_MARGIN and proof.get("margin_px", 0) >= MIN_PIXEL_MARGIN,
                f"segmentation centroid margin={abs(pixel_delta):.3f} px; archived margin={proof.get('margin_px')}")


def validate_case(audit, path, task):
    case = path.parent.name
    variant = task.get("variant")
    group_valid = (variant == ABSTAIN and task.get("triplet_id") is None) or (
        variant in VARIANTS and bool(task.get("triplet_id")))
    if not audit.check(case, "G6.case_identity", task.get("case_id") == case and group_valid):
        return
    proof = task.get("proof", {})
    fields_valid = (isinstance(task.get("choices"), list) and len(task["choices"]) >= 2
                    and all(isinstance(text, str) and text.strip() for text in task["choices"])
                    and len(set(task["choices"])) == len(task["choices"])
                    and legal_index(task, task.get("answer_index")) and bool(task.get("question")))
    if not audit.check(case, "G1.output_integrity", fields_valid):
        return
    if not audit.check(case, "G2.supported_route", isinstance(proof, dict)
                       and (proof.get("route") in ROUTES or task["variant"] == ABSTAIN), proof.get("route")):
        return
    validate_truth(audit, case, task)
    validate_presentation(audit, case, path.parent)
    validate_sensor(audit, case, path.parent, task)


def changed_fields(base, other, prefix=""):
    changed = set()
    for key in base.keys() | other.keys():
        path = f"{prefix}.{key}" if prefix else key
        a, b = base.get(key), other.get(key)
        if isinstance(a, dict) and isinstance(b, dict):
            changed.update(changed_fields(a, b, path))
        elif a != b or key not in base or key not in other:
            changed.add(path)
    return changed


def validate_triplets(audit, cases):
    triplets = defaultdict(list)
    for task in cases:
        if task.get("variant") in VARIANTS and task.get("triplet_id"):
            triplets[task["triplet_id"]].append(task)
    for group, entries in sorted(triplets.items()):
        by_variant = {item["variant"]: item for item in entries}
        if not audit.check(group, "G6.triplet_membership", len(entries) == 3 and set(by_variant) == VARIANTS):
            continue
        base, flip, nuisance = (by_variant[key] for key in ("base", "critical_flip", "nuisance_keep"))
        same_question = base.get("question") == flip.get("question") == nuisance.get("question")
        same_choices = base.get("choices") == flip.get("choices") == nuisance.get("choices")
        audit.check(group, "G6.same_prompt", same_question and same_choices)
        audit.check(group, "G6.answer_bifurcation", base.get("answer_index") != flip.get("answer_index")
                    and base.get("answer_index") == nuisance.get("answer_index"))
        shared_identity = all(base.get(k) == flip.get(k) == nuisance.get(k) for k in ("seed", "pillar_id", "difficulty_level"))
        audit.check(group, "G6.shared_scene_identity", shared_identity)
        proofs = [task.get("proof", {}) for task in (base, flip, nuisance)]
        route = proofs[0].get("route")
        param = [proof.get("parameters", {}) for proof in proofs]
        same_route = all(proof.get("route") == route for proof in proofs)
        required_flip = {"wrist_azimuth_deg"} if route == "wrist_horizontal_order" else {"height.A"}
        audit.check(group, "G6.single_parameter_flip", same_route and changed_fields(param[0], param[1]) == required_flip)
        audit.check(group, "G6.single_nuisance_edit", same_route and changed_fields(param[0], param[2]) == {"light_position"})
    audit.check("pack", "G6.nonempty_triplets", bool(triplets))


def validate_balance(audit, cases):
    by_slice = defaultdict(Counter)
    for task in cases:
        if task.get("variant") in VARIANTS and type(task.get("answer_index")) is int:
            # Do not mix known conditional priors introduced by the intervention roles.
            key = (task.get("proof", {}).get("route"), task["variant"])
            by_slice[key][task["answer_index"]] += 1
    for (route, variant), counts in sorted(by_slice.items(), key=lambda v: str(v[0])):
        n = sum(counts.values())
        fraction = np.asarray(list(counts.values())) / n
        audit.measures[f"balance:{route}:{variant}"] = {"n": n, "option_counts": dict(counts),
            "majority_fraction": float(fraction.max()), "entropy_bits": float(-sum(fraction * np.log2(fraction)))}
    audit.add("pack", "G5.blind_prior_certification", "not_applicable",
              "pilot slice counts and entropy are descriptive; blind solvability requires an independent blind evaluation")
    audit.add("pack", "G7.mutation_execution", "not_applicable", "run validator.mutation_audit separately")


def validate_manifest(audit, root, cases):
    path = root / "manifest.json"
    if not path.is_file():
        audit.add("pack", "G6.release_manifest", "not_applicable", "standalone triplet fixture")
        return
    try:
        manifest = read_json(path)
        # The generator tallies with a Counter, which drops zero entries: a pack built with no
        # hidden-ball puzzles (or, in principle, no triplets) has no key for that count at all.
        # A missing tally therefore means zero; every count is still cross-checked below.
        counts = {key: manifest["counts"].get(key, 0) for key in
                  ("accepted_triplets", "triplet_attempts", "accepted_occluded", "occluded_attempts")}
        if any(type(value) is not int or value < 0 for value in counts.values()):
            raise ValueError("manifest counts must be nonnegative integers")
        accepted = counts["accepted_triplets"] * 3 + counts["accepted_occluded"]
        by_variant = Counter(row["variant"] for row in cases)
        recorded = manifest["case_ids"]
        labels = Counter(task["choices"][task["answer_index"]] for task in cases)
        matches = accepted == len(cases) == len(recorded) == len(set(recorded))
        matches &= set(recorded) == {row["case_id"] for row in cases}
        matches &= counts["accepted_occluded"] == by_variant[ABSTAIN]
        matches &= all(by_variant[key] == counts["accepted_triplets"] for key in VARIANTS)
        matches &= labels == manifest["answer_counts"]
        matches &= counts["triplet_attempts"] >= counts["accepted_triplets"] and counts["occluded_attempts"] >= counts["accepted_occluded"]
        audit.check("pack", "G6.release_manifest", matches, "case IDs, variant and semantic counts match manifest")
        audit.measures["generation_funnel"] = {**manifest["counts"], "rejections": manifest.get("rejections", {})}
        audit.measures["semantic_answer_counts"] = dict(labels)
    except (OSError, ValueError, KeyError, TypeError, IndexError) as exc:
        audit.add("pack", "G6.release_manifest", "reject", str(exc))


def validate_pack(root):
    audit = Audit()
    cases = []
    for path in sorted(root.glob("*/task.json")):
        try:
            task = read_json(path)
            if not isinstance(task, dict):
                raise ValueError("task document must be a JSON object")
            cases.append(task)
            validate_case(audit, path, task)
        except (OSError, KeyError, IndexError, TypeError, ValueError, np.linalg.LinAlgError) as exc:
            audit.add(path.parent.name, "G1.artifact_integrity", "reject", str(exc))
    validate_triplets(audit, cases)
    validate_manifest(audit, root, cases)
    validate_balance(audit, cases)
    return audit.report(len(cases))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args(argv)
    report = validate_pack(args.input)
    rendered = json.dumps(report, indent=2, sort_keys=True)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(rendered + "\n")
    print(json.dumps({key: report[key] for key in ("passed", "n_cases", "gates")}, sort_keys=True), file=sys.stdout)
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
