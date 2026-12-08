"""Build the Data Lab files for the example batch (seed 42, 12 question sets) shown on the factory page.

    MUJOCO_GL=egl python -m scripts.build_data_lab            # Linux
    MUJOCO_GL=glfw python -m scripts.build_data_lab           # Windows / macOS with a display

It rebuilds the example batch from its seed in a temporary folder, checks the rebuild against the published
pack in results/proof_seed42_release (same puzzle IDs, choices, answers, scene parameters and physics
margins, or it stops), then writes to site/evidence/datalab/:

  table.json / table.csv   one row per puzzle, every number, plus the data dictionary (columns)
  dictionary.csv           the data dictionary on its own
  generation.json          how the seed became each scene: scene seeds, attempts, rejected tries
  cases/<id>/              every picture of the puzzle (photo, depth, segmentation, checker overlay, per
                           camera) and sheet.json with the numbers behind them
  triplets/<id>/           what each edit changed, per camera, and changes.json with pixel counts
  index.json               provenance: renderer, MuJoCo version, comparison with the published pack, sha256

Rows in the table come from the published task.json files, so the numbers match the released pack exactly.
Pictures come from the rebuild; index.json records how far its photos differ from the published ones.
"""

import argparse
import csv
import hashlib
import io
import json
import os
import platform
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

import mujoco
import numpy as np
from PIL import Image

from proof import generate, scenes, sensor_views

ROOT = Path(__file__).resolve().parents[1]
PUBLISHED = ROOT / "results" / "proof_seed42_release"
OUT = ROOT / "site" / "evidence" / "datalab"
SEED, TRIPLETS = 42, 12

# The data dictionary. key, label, unit, group, model_sees, meaning. The site reads this list.
COLUMNS = [
    ("case_id", "Puzzle ID", "", "Puzzle", False, "Name of the puzzle folder. triplet-NNN-<variant> or occluded-NNN."),
    ("triplet_id", "Question set", "", "Puzzle", False, "The three versions of one scene share this ID. Empty for hidden-ball puzzles."),
    ("variant", "Version", "", "Puzzle", False, "base = original scene; critical_flip = one physical change that reverses the answer; nuisance_keep = lighting-only change that must not change it; unanswerable_occluded = ball A hidden, right answer CANNOT_DETERMINE."),
    ("skill", "Skill tested", "", "Puzzle", False, "wrist_horizontal_order: which ball is farther right in the wrist camera's frame. world_height_order: which ball is higher. Hidden-ball puzzles ask the height question."),
    ("tier", "Difficulty", "1-5", "Puzzle", False, "1 easiest, 5 hardest. Sets the height gap (105 mm down to 49 mm) and the wrist camera turn (43 down to 27 degrees)."),
    ("question", "Question", "", "Shown to the model", True, "The exact text the model receives. Identical across the three versions of a set."),
    ("choices", "Choice order", "", "Shown to the model", True, "The four options in the order shown, separated by |. Shuffled per set by the scene seed."),
    ("answer", "Verified answer", "", "Answer", False, "The answer the physics engine and the independent camera check agree on. Never shown to the model."),
    ("answer_index", "Answer position", "0-3", "Answer", False, "Position of the verified answer in the choice order."),
    ("scene_seed", "Scene seed", "", "Recipe", False, "The number that drew this scene's random values: batch seed + set number + 200000 (hidden-ball: 400000) + 4001 x (try - 1)."),
    ("attempt", "Accepted try", "", "Recipe", False, "Which try the factory kept. Earlier tries were rejected by a check; see generation.json for the reasons."),
    ("ordinal", "Slot", "", "Recipe", False, "Set number + 10 x (try - 1). Feeds the random streams and the difficulty cycle."),
    ("ball_a_x_mm", "Stand A x", "mm", "Scene", False, "Where stand A sits on the table, world x."),
    ("ball_a_y_mm", "Stand A y", "mm", "Scene", False, "Where stand A sits on the table, world y."),
    ("ball_b_x_mm", "Stand B x", "mm", "Scene", False, "Where stand B sits on the table, world x."),
    ("ball_b_y_mm", "Stand B y", "mm", "Scene", False, "Where stand B sits on the table, world y."),
    ("stand_a_height_mm", "Stand A height", "mm", "Scene", False, "Height of the stand under ball A."),
    ("stand_b_height_mm", "Stand B height", "mm", "Scene", False, "Height of the stand under ball B (always 120 mm)."),
    ("height_gap_mm", "Height gap", "mm", "Scene", False, "Difference between the two stand heights, set by the difficulty."),
    ("wrist_turn_deg", "Wrist camera turn", "deg", "Scene", False, "Azimuth of the wrist camera. The left-right flip edit reverses its sign; the height questions use -56."),
    ("light_x_m", "Light x", "m", "Scene", False, "Light position. The lighting edit moves it from (-0.33, -0.28, 0.72) to (0.31, 0.25, 0.67)."),
    ("light_y_m", "Light y", "m", "Scene", False, "Light position, y."),
    ("light_z_m", "Light z", "m", "Scene", False, "Light position, z."),
    ("ball_radius_mm", "Ball size", "mm", "Objects", True, "Radius of both balls. Classic batches use 32 mm; varied and custom batches use 26 to 36 mm."),
    ("ball_a_colour", "Ball A colour", "", "Objects", True, "Named colour of ball A. The question names it, so the model is told which ball is A."),
    ("ball_b_colour", "Ball B colour", "", "Objects", True, "Named colour of ball B, also named in the question."),
    ("stand_shape", "Stand shape", "", "Objects", True, "round (cylinder) or square (box). Both stands in a scene share it."),
    ("stand_colour", "Stand colour", "", "Objects", True, "Named colour of both stands."),
    ("margin_mm", "Distance from a tie", "mm", "Check", False, "How far the two balls are apart along the axis the question asks about, from the physics engine. Under 25 mm the scene is thrown out."),
    ("margin_px", "Distance from a tie", "px", "Check", False, "The same separation measured in the picture."),
    ("camera_margin_mm", "Distance from a tie, from the cameras", "mm", "Check", False, "The separation recomputed from depth and segmentation pixels only, without reading the physics engine."),
    ("fit_error_mm", "Camera vs physics, worst ball", "mm", "Check", False, "Largest distance between a ball centre measured from the cameras and the physics engine's centre."),
    ("visible_a_room_px", "Ball A pixels, room camera", "px", "Check", False, "Pixels of ball A the room camera sees. Each visible ball needs at least 250 and a quarter of its unblocked size."),
    ("visible_b_room_px", "Ball B pixels, room camera", "px", "Check", False, "Pixels of ball B the room camera sees."),
    ("visible_a_wrist_px", "Ball A pixels, wrist camera", "px", "Check", False, "Pixels of ball A the wrist camera sees. 0 on hidden-ball puzzles."),
    ("visible_b_wrist_px", "Ball B pixels, wrist camera", "px", "Check", False, "Pixels of ball B the wrist camera sees."),
    ("same_at_two_timesteps", "Same answer at 2 ms and 1 ms", "", "Check", False, "The physics was run twice with different time steps; both must give the same answer."),
    ("shortcut_gives_wrong_answer", "2D shortcut is wrong here", "", "Traps", False, "True when reading the room photo naively (ball further right / higher on screen) gives the wrong answer, so a model that guesses that way fails."),
    ("mirror_answer", "Mirror-image answer", "", "Traps", False, "For left-right questions, the answer a model would give if it mixed up the camera's left and right."),
]
COLUMN_KEYS = [c[0] for c in COLUMNS]


def mm(value):
    return None if value is None else round(float(value) * 1000, 2)


def object_columns(objects):
    """Balls and stands of one scene. Classic scenes record no objects block and use the classic look."""
    o = objects or {}
    colours = o.get("ball_colors") or {}
    radius_m = o.get("ball_radius_m", 0.032)
    return {"ball_radius_mm": round(radius_m * 1000, 2), "ball_a_colour": colours.get("A", "orange"),
            "ball_b_colour": colours.get("B", "teal"), "stand_shape": o.get("pillar_shape", "round"),
            "stand_colour": o.get("pillar_color", "slate")}


def row_for(task, params):
    proof = task["proof"]
    p = proof["parameters"]
    vis = proof["visible_pixels"]
    hidden = task["variant"] == "unanswerable_occluded"
    fit = None
    if not hidden:
        physics = proof["centers_by_dt_m"]["0.002"]
        fit = max(np.linalg.norm(np.subtract(c["world_m"], physics[tag]))
                  for view in proof["optical_centers"].values() for tag, c in view.items())
    mirror = task.get("called_shot_chiral_mirror")
    return {
        "case_id": task["case_id"], "triplet_id": task["triplet_id"], "variant": task["variant"],
        "skill": "world_height_order" if hidden else proof["route"], "tier": task["difficulty_level"],
        "question": task["question"], "choices": " | ".join(task["choices"]),
        "answer": task["choices"][task["answer_index"]], "answer_index": task["answer_index"],
        "scene_seed": task["seed"], "attempt": params["attempt"], "ordinal": params["ordinal"],
        "ball_a_x_mm": mm(p["xy"]["A"][0]), "ball_a_y_mm": mm(p["xy"]["A"][1]),
        "ball_b_x_mm": mm(p["xy"]["B"][0]), "ball_b_y_mm": mm(p["xy"]["B"][1]),
        "stand_a_height_mm": mm(p["height"]["A"]), "stand_b_height_mm": mm(p["height"]["B"]),
        "height_gap_mm": mm(abs(p["height"]["A"] - p["height"]["B"])),
        "wrist_turn_deg": p["wrist_azimuth_deg"],
        "light_x_m": p["light_position"][0], "light_y_m": p["light_position"][1], "light_z_m": p["light_position"][2],
        **object_columns(p.get("objects")),
        "margin_mm": mm(proof["margin_m"]), "margin_px": None if proof.get("margin_px") is None else round(proof["margin_px"], 1),
        "camera_margin_mm": mm(proof.get("pixel_margin_m")), "fit_error_mm": None if fit is None else round(fit * 1000, 3),
        "visible_a_room_px": vis["exo"]["A"], "visible_b_room_px": vis["exo"]["B"],
        "visible_a_wrist_px": vis["wrist"]["A"], "visible_b_wrist_px": vis["wrist"]["B"],
        "same_at_two_timesteps": len(set(proof["labels_by_dt"].values())) == 1,
        "shortcut_gives_wrong_answer": None if hidden else task.get("called_shot_2d_shortcut") is not None,
        "mirror_answer": None if mirror is None else task["choices"][mirror],
    }


def save(image, path, lossless=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "WEBP", lossless=lossless, quality=80, method=6)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8", newline="\n")


def compare_with_published(rebuilt, case_ids):
    """Stop unless the rebuild is the published pack; return photo pixel differences for the record."""
    published_ids = json.loads((PUBLISHED / "manifest.json").read_text(encoding="utf-8"))["case_ids"]
    if published_ids != case_ids:
        sys.exit(f"rebuild produced different puzzle IDs than {PUBLISHED}")
    photo = []
    for case_id in case_ids:
        mine = json.loads((rebuilt / case_id / "task.json").read_text(encoding="utf-8"))
        theirs = json.loads((PUBLISHED / case_id / "task.json").read_text(encoding="utf-8"))
        for key in ("choices", "answer_index", "variant", "seed", "difficulty_level"):
            if mine[key] != theirs[key]:
                sys.exit(f"{case_id}: {key} differs from the published pack")
        if mine["proof"]["parameters"] != theirs["proof"]["parameters"] or mine["proof"]["margin_m"] != theirs["proof"]["margin_m"]:
            sys.exit(f"{case_id}: scene parameters or physics margin differ from the published pack")
        for view in sensor_views.VIEWS:
            with Image.open(rebuilt / case_id / "sensor" / view / "rgb.png") as a, \
                 Image.open(PUBLISHED / case_id / "sensor" / view / "rgb.png") as b:
                diff = np.asarray(a.convert("RGB"), dtype=np.int16) - np.asarray(b.convert("RGB"), dtype=np.int16)
            photo.append((float(np.mean(np.abs(diff).max(axis=2) > 0)), float(np.abs(diff).mean())))
    return {"puzzles_compared": len(case_ids), "ids_choices_answers_parameters_margins": "identical",
            "photo_pixels_differing_max_fraction": round(max(p[0] for p in photo), 5),
            "photo_mean_abs_difference_max": round(max(p[1] for p in photo), 4)}


def build(out):
    with TemporaryDirectory(prefix="datalab-") as work:
        pack = Path(work) / "pack"
        case_ids, generation = generate.build_pack(pack, SEED, TRIPLETS)
        comparison = compare_with_published(pack, case_ids)
        if out.exists():
            shutil.rmtree(out)
        out.mkdir(parents=True)

        rows = []
        for case_id in case_ids:
            task = json.loads((PUBLISHED / case_id / "task.json").read_text(encoding="utf-8"))
            rows.append(row_for(task, generation["parameters"][case_id]))
            built_task = json.loads((pack / case_id / "task.json").read_text(encoding="utf-8"))
            names = sensor_views.geom_names(scenes.model_for(built_task["proof"]["parameters"], .002))
            views = sensor_views.case_views(pack / case_id, built_task, names)
            sheet = {"case_id": case_id, "views": {}}
            for view, data in views.items():
                for kind, image in data["images"].items():
                    save(image, out / "cases" / case_id / f"{view}-{kind}.webp", lossless=kind == "segmentation")
                sheet["views"][view] = {"stats": data["stats"], "camera": data["camera"]}
            with Image.open(pack / case_id / "view_2d_blueprint.png") as blueprint:
                save(blueprint.convert("RGB"), out / "cases" / case_id / "blueprint.webp")
            if task["variant"] == "unanswerable_occluded":
                eq = task["proof"]["occlusion_equivalence"]
                sheet["hidden_world"] = {
                    "differing_pixels": sensor_views.hidden_world_match(pack / case_id),
                    "this_world": {"stand_a_height_mm": mm(task["proof"]["parameters"]["height"]["A"]),
                                   "answer_if_visible": task["choices"][task["proof"]["labels_by_dt"]["0.002"]]},
                    "other_world": {"stand_a_height_mm": mm(eq["alternate_params"]["height"]["A"]),
                                    "answer_if_visible": task["choices"][eq["alternate_labels_by_dt"]["0.002"]]},
                }
            write_json(out / "cases" / case_id / "sheet.json", sheet)

        for group in range(TRIPLETS):
            tid = f"triplet-{group:03d}"
            changes = sensor_views.triplet_changes({v: pack / f"{tid}-{v}" for v in generate.VARIANTS})
            counts = {}
            for variant, per_view in changes.items():
                counts[variant] = {}
                for view, kinds in per_view.items():
                    counts[variant][view] = {}
                    for kind, (image, changed) in kinds.items():
                        save(image, out / "triplets" / tid / f"{variant}-{view}-{kind}.webp", lossless=kind != "rgb")
                        counts[variant][view][kind] = changed
            write_json(out / "triplets" / tid / "changes.json", {"triplet_id": tid, "pixels_per_picture": 512 * 512,
                                                                  "changed_pixels": counts})

    write_json(out / "table.json", {"columns": [dict(zip(("key", "label", "unit", "group", "model_sees", "meaning"), c)) for c in COLUMNS],
                                    "rows": rows})
    with open(out / "table.csv", "w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMN_KEYS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    with open(out / "dictionary.csv", "w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(["column", "label", "unit", "group", "shown_to_model", "meaning"])
        writer.writerows(COLUMNS)
    write_json(out / "generation.json", {
        "recipe": generation["recipe"], "default_recipe": generation["default_recipe"],
        "rejections": generation["rejections"], "attempts": generation["attempts"],
        "parameters": {cid: generation["parameters"][cid] for cid in case_ids}})

    files = sorted(p for p in out.rglob("*") if p.is_file() and p.name != "index.json")
    write_json(out / "index.json", {
        "what": "Data Lab files for the example batch: seed 42, 12 question sets, 40 puzzles.",
        "command": "python -m scripts.build_data_lab",
        "rebuilt_with": {"mujoco": mujoco.__version__, "numpy": np.__version__, "platform": platform.platform(),
                         "MUJOCO_GL": os.environ.get("MUJOCO_GL")},
        "published_pack": "results/proof_seed42_release",
        "comparison_with_published": comparison,
        "note": ("Table numbers are copied from the published task.json files. Pictures come from the rebuild. "
                 "Physics, answers and checks do not depend on the renderer; photo pixels can differ slightly "
                 "between OpenGL back ends, as recorded above."),
        "files": {str(p.relative_to(out)).replace("\\", "/"): {"bytes": p.stat().st_size, "sha256": sha(p)} for p in files},
    })
    total = sum(p.stat().st_size for p in files)
    print(f"wrote {len(files)} files, {total / 1e6:.1f} MB, to {out}")
    print(json.dumps(comparison, indent=1))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, default=OUT)
    build(parser.parse_args(argv).out)


if __name__ == "__main__":
    main()
