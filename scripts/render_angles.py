"""Render extra angles, depth, object masks and fit overlays for the 40 seed-42 example cases.

For each case in site/evidence/workspace.json this script:

1. rebuilds the exact settled MuJoCo scene from the case's seed, ordinal, route and variant,
   using proof.generate / proof.scenes read-only;
2. proves the rebuild by re-rendering the two original cameras and comparing the pixels with
   site/evidence/pack40/<case>/camera.png (sha256 of the decoded RGB array). A case that does
   not match exactly gets no files;
3. renders an orbit of 12 extra views plus a top-down view, a colour-mapped depth image and the
   segmentation mask for both original cameras, and a fit overlay per camera that puts the
   sphere fitted by proof.optical (depth + segmentation only) next to the physics centre
   projected into the image.

Output: site/evidence/angles/<case_id>/*.webp (384 px), site/evidence/angles/index.json (every number per picture,
plus how each edited version differs from its original) and site/evidence/angles/measurements.csv (one row per
case, camera and ball).

Reproduce:
    MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/render_angles.py
Check an existing output without writing (exit code 1 on any hash difference):
    MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/render_angles.py --check
"""

import argparse
import hashlib
import io
import json
import os
import shutil
import sys
from pathlib import Path

os.environ.setdefault("MUJOCO_GL", "osmesa")
os.environ.setdefault("PYOPENGL_PLATFORM", os.environ["MUJOCO_GL"])

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import mujoco  # noqa: E402
import numpy as np  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

from proof import generate, optical, scenes  # noqa: E402  (read-only use)

EVIDENCE = ROOT / "site" / "evidence"
OUT = EVIDENCE / "angles"
REPRODUCE = "MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python scripts/render_angles.py"
OUT_PX = 384
WEBP_QUALITY = 80
PACK_SEED = 42

# Orbit: 12 views every 30 degrees around the table, starting on the room-camera side (-Y looking +Y).
LOOKAT = (0.0, 0.0, 0.12)
ORBIT = [{"id": f"orbit_{i:02d}", "label": f"{i * 30}° around the table",
          "turn_deg": i * 30, "azimuth_deg": 90.0 + i * 30, "elevation_deg": -40.0, "distance_m": 0.92}
         for i in range(12)]
TOP = {"id": "top", "label": "Straight down from above", "turn_deg": None,
       "azimuth_deg": 90.0, "elevation_deg": -89.9, "distance_m": 1.0}

# Cividis-style ramp (dark blue far, pale yellow near); avoids the ball colours.
RAMP = np.array([[0, 32, 77], [49, 68, 107], [102, 105, 112], [149, 143, 120], [203, 186, 105], [253, 234, 69]], float)
SEG_COLOURS = {"A": (217, 115, 26), "B": (19, 138, 138), "pedestal": (150, 160, 170),
               "sleeve": (82, 107, 134), "table": (36, 44, 54), "background": (12, 16, 20)}
INK = (24, 34, 45)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def case_recipe(case):
    """Find (route, ordinal, attempt seed, choices, params) that generate.generate() used for this case."""
    cid, seed = case["case_id"], case["seed"]
    for group in range(64):
        for attempt in range(24):
            ordinal = group + attempt * 10
            if cid.startswith("triplet-"):
                route = generate.ROUTES[group % 2]
                attempt_seed = PACK_SEED + group + 200000 + 4001 * attempt
                if f"triplet-{group:03d}" != case["triplet_id"] or attempt_seed != seed:
                    continue
                choices = np.random.default_rng([attempt_seed, ordinal, 1231]).permutation(generate.CHOICES).tolist()
                params = generate.nuisance_or_critical(route, generate.make_parameters(attempt_seed, ordinal, route), case["variant"])
            else:
                route = generate.ROUTES[1]
                attempt_seed = PACK_SEED + group + 400000 + 4001 * attempt
                if f"occluded-{ordinal:03d}" != cid or attempt_seed != seed:
                    continue
                choices = np.random.default_rng([attempt_seed, ordinal, 3021]).permutation(generate.CHOICES).tolist()
                params = generate.make_parameters(attempt_seed, ordinal, route)
                params["occluded"] = True
            return {"route": route, "ordinal": ordinal, "attempt_seed": attempt_seed, "choices": choices, "params": params}
    raise ValueError(f"no generation recipe reproduces {cid}")


def encode(image, lossless=False):
    buf = io.BytesIO()
    image.save(buf, "WEBP", lossless=lossless, quality=100 if lossless else WEBP_QUALITY, method=6, exact=lossless)
    return buf.getvalue()


def shrink(image):
    return image.resize((OUT_PX, OUT_PX), Image.LANCZOS)


def depth_image(depth, seg):
    valid = (seg >= 0) & np.isfinite(depth) & (depth > 0)
    near, far = np.percentile(depth[valid], [0.5, 99.5])
    t = np.clip((far - depth) / (far - near), 0, 1)  # 1 = closest = brightest
    t[~valid] = 0
    pos = t * (len(RAMP) - 1)
    lo = np.floor(pos).astype(int).clip(0, len(RAMP) - 2)
    frac = (pos - lo)[..., None]
    rgb = RAMP[lo] * (1 - frac) + RAMP[lo + 1] * frac
    rgb[~valid] = SEG_COLOURS["background"]
    return Image.fromarray(rgb.round().astype(np.uint8)), {"near_m": float(near), "far_m": float(far)}


def classify(model, seg):
    """Map every segmentation pixel to one object class: A, B, pedestal, sleeve, table or background."""
    labels = np.full(seg.shape, "background", dtype=object)
    names = {gid: (mujoco.mj_id2name(model, mujoco.mjtObj.mjOBJ_GEOM, gid) or "") for gid in np.unique(seg) if gid >= 0}
    for gid, name in names.items():
        if name == "marker_A":
            key = "A"
        elif name == "marker_B":
            key = "B"
        elif name.startswith("pedestal"):
            key = "pedestal"
        elif name == "sleeve":
            key = "sleeve"
        else:
            key = "table"  # table plane and painted grid strokes
        labels[seg == gid] = key
    return labels


def seg_image(model, seg):
    labels = classify(model, seg)
    rgb = np.empty(seg.shape + (3,), np.uint8)
    for key, colour in SEG_COLOURS.items():
        rgb[labels == key] = colour
    image = Image.fromarray(rgb)
    # Thin white outline around each ball so the shape reads at small size.
    for tag in ("A", "B"):
        gid = model.geom("marker_" + tag).id
        mask = seg == gid
        edge = mask & ~(np.roll(mask, 1, 0) & np.roll(mask, -1, 0) & np.roll(mask, 1, 1) & np.roll(mask, -1, 1))
        arr = np.asarray(image).copy()
        arr[edge] = (255, 255, 255)
        image = Image.fromarray(arr)
    return image


def project(camera, world):
    """Project a world point into continuous pixel coordinates (pixel i spans [i, i+1])."""
    T = np.asarray(camera["world_from_optical"], float)
    K = np.asarray(camera["K"], float)
    p = T[:3, :3].T @ (np.asarray(world, float) - T[:3, 3])
    uvw = K @ p
    return uvw[:2] / uvw[2], float(p[2])


def fit_overlay(rgb, camera, fits, physics, hidden):
    scale = 2  # draw on a 1024 canvas, then shrink, for smooth lines
    base = Image.fromarray(rgb).convert("L").convert("RGB")
    base = Image.blend(base, Image.new("RGB", base.size, (255, 255, 255)), 0.35).resize((scenes.SIZE * scale,) * 2, Image.LANCZOS)
    draw = ImageDraw.Draw(base)
    K = np.asarray(camera["K"], float)
    font = scenes.font(30)
    marks, taken = [], []
    for tag, colour in (("A", SEG_COLOURS["A"]), ("B", SEG_COLOURS["B"])):
        if tag in hidden:
            continue
        fit = fits[tag]
        centre = np.asarray(fit["optical_m"], float)
        dist = float(np.linalg.norm(centre))
        r_px = K[0, 0] * np.tan(np.arcsin(fit["radius_m"] / dist))
        (u, v), _ = project(camera, fit["world_m"])
        (pu, pv), _ = project(camera, physics[tag])
        u, v, pu, pv, r = u * scale, v * scale, pu * scale, pv * scale, r_px * scale
        marks.append((tag, colour, fit, u, v, pu, pv, r))
        taken.append((u - r - 6, v - r - 6, u + r + 6, v + r + 6))
    for tag, colour, fit, u, v, pu, pv, r in marks:
        draw.ellipse((u - r, v - r, u + r, v + r), outline=(255, 255, 255), width=9)
        draw.ellipse((u - r, v - r, u + r, v + r), outline=colour, width=5)
        draw.ellipse((u - 6, v - 6, u + 6, v + 6), fill=colour, outline=(255, 255, 255), width=2)
        arm = 22
        for dx, dy in ((arm, 0), (0, arm)):
            draw.line((pu - dx, pv - dy, pu + dx, pv + dy), fill=INK, width=4)
    for tag, colour, fit, u, v, pu, pv, r in marks:
        label = f"{tag}  {fit['error_mm']:.3f} mm"
        x1, y1, x2, y2 = draw.textbbox((0, 0), label, font=font)
        w, h = x2 - x1 + 16, y2 - y1 + 12
        candidates = [(u + r + 12, v - h / 2), (u - r - 12 - w, v - h / 2), (u - w / 2, v - r - 14 - h), (u - w / 2, v + r + 14)]
        def clash(box):
            off = box[0] < 4 or box[1] < 4 or box[2] > base.width - 4 or box[3] > base.height - 4
            return off + sum(not (box[2] < t[0] or box[0] > t[2] or box[3] < t[1] or box[1] > t[3]) for t in taken)
        boxes = [(x, y, x + w, y + h) for x, y in candidates]
        box = min(boxes, key=clash)  # first candidate with the fewest overlaps
        taken.append(box)
        draw.rectangle(box, fill=(255, 255, 255), outline=colour, width=3)
        draw.text((box[0] + 8 - x1, box[1] + 6 - y1), label, fill=INK, font=font)
    return base.resize((OUT_PX, OUT_PX), Image.LANCZOS)


def view_stats(model, rgb, seg, depth, camera, depth_range, observed):
    """Numbers that describe one original camera picture, all read from the rendered sensors."""
    labels = classify(model, seg)
    total = seg.size
    pixels = {key: int(np.count_nonzero(labels == key)) for key in SEG_COLOURS}
    luma = rgb.astype(np.float64) @ np.array([.2126, .7152, .0722])
    ball_depth = {}
    for tag in ("A", "B"):
        mask = labels == tag
        ball_depth[tag] = round(float(np.median(depth[mask])), 5) if mask.any() else None
    T = np.asarray(camera["world_from_optical"], float)
    return {"resolution_px": [int(rgb.shape[1]), int(rgb.shape[0])],
            "pixels_by_object": pixels, "share_by_object_pct": {k: round(100 * v / total, 3) for k, v in pixels.items()},
            "mean_rgb": [round(float(x), 2) for x in rgb.reshape(-1, 3).mean(axis=0)],
            "mean_luminance": round(float(luma.mean()), 2),
            "ball_mean_luminance": {tag: (round(float(luma[labels == tag].mean()), 2) if pixels[tag] else None) for tag in ("A", "B")},
            "depth_colour_range_m": {k: round(v, 5) for k, v in depth_range.items()},
            "ball_surface_depth_median_m": ball_depth,
            "ball_centroid_px": {tag: [round(x, 3) for x in xy] for tag, xy in observed.items()},
            "camera_position_m": [round(float(x), 5) for x in T[:3, 3]],
            "focal_px": round(float(camera["K"][0][0]), 4)}


def compare_captures(base, other):
    """How many pixels differ between two versions of a scene, per camera and per sensor."""
    result = {}
    for view in optical.VIEWS:
        (rgb_a, seg_a, depth_a, _), (rgb_b, seg_b, depth_b, _) = base[view], other[view]
        total = seg_a.size
        rgb_changed = int(np.count_nonzero(np.any(rgb_a != rgb_b, axis=2)))
        # Sky pixels hold the far-clip value, so compare depth only where both versions see geometry;
        # a pixel that gains or loses geometry counts as changed.
        solid_a, solid_b = seg_a >= 0, seg_b >= 0
        both = solid_a & solid_b
        depth_delta = np.where(both, np.abs(depth_a.astype(np.float64) - depth_b.astype(np.float64)), 0.)
        depth_changed = int(np.count_nonzero((depth_delta > 0) | (solid_a != solid_b)))
        seg_changed = int(np.count_nonzero(seg_a != seg_b))
        result[view] = {"rgb_changed_px": rgb_changed, "rgb_changed_pct": round(100 * rgb_changed / total, 3),
                        "rgb_mean_abs_diff": round(float(np.abs(rgb_a.astype(np.int16) - rgb_b.astype(np.int16)).mean()), 4),
                        "depth_changed_px": depth_changed, "depth_changed_pct": round(100 * depth_changed / total, 3),
                        "depth_max_change_mm": round(float(depth_delta.max()) * 1000, 3),
                        "outline_changed_px": seg_changed, "outline_changed_pct": round(100 * seg_changed / total, 3)}
    return result


def flatten(params, prefix=""):
    out = {}
    for key, value in params.items():
        name = f"{prefix}{key}"
        if isinstance(value, dict):
            out.update(flatten(value, name + "."))
        else:
            out[name] = [round(float(x), 6) for x in value] if isinstance(value, list) else (round(float(value), 6) if isinstance(value, float) else value)
    return out


def free_camera(spec):
    cam = mujoco.MjvCamera()
    cam.type = mujoco.mjtCamera.mjCAMERA_FREE
    cam.lookat[:] = LOOKAT
    cam.azimuth, cam.elevation, cam.distance = spec["azimuth_deg"], spec["elevation_deg"], spec["distance_m"]
    return cam


def gl_pose(renderer):
    c = renderer.scene.camera[0]
    return {"pos": [round(float(x), 6) for x in c.pos], "forward": [round(float(x), 6) for x in c.forward],
            "up": [round(float(x), 6) for x in c.up]}


def render_case(case):
    recipe = case_recipe(case)
    params = recipe["params"]
    model = scenes.model_for(params, .002)
    data = scenes.settle(model)
    target_ids = {tag: int(model.geom("marker_" + tag).id) for tag in optical.COLORS}
    capture, _ = scenes.capture(model, data, target_ids, reference=False)

    pair = np.asarray(scenes.rgb_pair(capture).convert("RGB"))
    with Image.open(EVIDENCE / case["images"]["camera"]) as im:
        pack = np.asarray(im.convert("RGB"))
    same_shape = pair.shape == pack.shape
    differing = int(np.count_nonzero(np.any(pair != pack, axis=2))) if same_shape else None
    match = {"rebuilt_pixels_sha256": sha256(pair.tobytes()), "pack_pixels_sha256": sha256(pack.tobytes()),
             "differing_pixels": differing, "exact": bool(same_shape and differing == 0),
             "choices_match": recipe["choices"] == case["choices"]}
    entry = {"seed": case["seed"], "ordinal": recipe["ordinal"], "route": recipe["route"], "variant": case["variant"],
             "triplet_id": case.get("triplet_id"), "match": match, "files": {}}
    if not (match["exact"] and match["choices_match"]):
        return entry, {}, None

    optical_route = "occluded_world_height_order" if params.get("occluded") else recipe["route"]
    pixel = optical.reconstruct(capture, optical_route, target_ids, recipe["choices"], params.get("objects"))
    true_radius_m = scenes.look(params)[0]  # 32 mm in the classic look
    physics = scenes.center_measurements(model, data)
    fine_model = scenes.model_for(params, .001)
    fine = scenes.center_measurements(fine_model, scenes.settle(fine_model))  # the 1 ms replay the pack telemetry uses
    match["answer_matches_pack"] = recipe["choices"][pixel["answer_index"]] == case["answer_text"]

    files, fit, cams, stats = {}, {}, {}, {}
    for view in optical.VIEWS:
        rgb, seg, depth, camera = capture[view]
        hidden = [t for t in ("A", "B") if t not in pixel["centers"][view]]
        fit[view] = {}
        for tag in ("A", "B"):
            if tag in hidden:
                fit[view][tag] = {"visible": False, "visible_pixels": pixel["visible_pixels"][view][tag]}
                continue
            c = pixel["centers"][view][tag]
            err = float(np.linalg.norm(np.subtract(c["world_m"], physics[tag]))) * 1000
            (u, v), _ = project(camera, c["world_m"])
            (pu, pv), _ = project(camera, physics[tag])
            c["error_mm"] = err
            fit[view][tag] = {"visible": True, "visible_pixels": pixel["visible_pixels"][view][tag],
                              "surface_residual_mm": round(c["median_surface_residual_m"] * 1000, 4),
                              "fitted_distance_from_camera_m": round(float(np.linalg.norm(c["optical_m"])), 5),
                              "fitted_world_m": [round(x, 7) for x in c["world_m"]],
                              "physics_world_m": [round(float(x), 7) for x in physics[tag]],
                              "fitted_radius_mm": round(c["radius_m"] * 1000, 4), "true_radius_mm": true_radius_m * 1000,
                              "error_mm": round(err, 4),
                              "error_vs_1ms_replay_mm": round(float(np.linalg.norm(np.subtract(c["world_m"], fine[tag]))) * 1000, 4),
                              "gap_px": round(float(np.hypot(u - pu, v - pv)), 4),
                              "fitted_px": [round(float(u), 3), round(float(v), 3)], "physics_px": [round(float(pu), 3), round(float(pv), 3)]}
        depth_img, depth_range = depth_image(depth, seg)
        files[f"{view}_rgb"] = (encode(shrink(Image.fromarray(rgb))), False)
        files[f"{view}_depth"] = (encode(shrink(depth_img)), False)
        files[f"{view}_seg"] = (encode(seg_image(model, seg).resize((OUT_PX, OUT_PX), Image.NEAREST), lossless=True), True)
        files[f"{view}_fit"] = (encode(fit_overlay(rgb, camera, pixel["centers"][view], physics, hidden)), False)
        cams[view] = {"K": camera["K"], "world_from_optical": [[round(x, 7) for x in row] for row in camera["world_from_optical"]],
                      "depth_colour_range_m": {k: round(v, 5) for k, v in depth_range.items()}}
        stats[view] = view_stats(model, rgb, seg, depth, camera, depth_range, pixel["observed_xy_px"][view])

    renderer = mujoco.Renderer(model, height=scenes.SIZE, width=scenes.SIZE)
    poses = {}
    try:
        for spec in ORBIT + [TOP]:
            renderer.update_scene(data, camera=free_camera(spec))
            poses[spec["id"]] = gl_pose(renderer)
            files[spec["id"]] = (encode(shrink(Image.fromarray(renderer.render().copy()))), False)
    finally:
        renderer.close()

    entry.update({"fit": fit, "cameras": cams, "orbit_gl_poses": poses, "picture_stats": stats,
                  "margin_mm": None if pixel["margin_m"] is None else round(pixel["margin_m"] * 1000, 3),
                  "scene": {"parameters": flatten(params), "answer": case["answer_text"], "choices": recipe["choices"],
                            "physics_centres_m": {tag: [round(float(x), 7) for x in physics[tag]] for tag in ("A", "B")},
                            "contacts": int(data.ncon), "settle_steps": int(round(.2 / model.opt.timestep))}})
    return entry, files, capture


CSV_COLUMNS = ["case_id", "triplet_id", "variant", "route", "answer", "camera", "ball", "visible", "visible_pixels",
               "fitted_x_m", "fitted_y_m", "fitted_z_m", "physics_x_m", "physics_y_m", "physics_z_m", "error_mm",
               "error_vs_1ms_replay_mm", "gap_px", "fitted_radius_mm", "surface_residual_mm", "surface_depth_median_m",
               "ball_mean_luminance", "picture_mean_luminance", "rgb_changed_vs_original_pct",
               "depth_changed_vs_original_pct", "outline_changed_vs_original_pct"]


def measurements_csv(index):
    """One row per case, camera and ball: every number the inspector shows, ready for a dataframe."""
    rows = [",".join(CSV_COLUMNS)]
    for cid, e in index["cases"].items():
        if "fit" not in e:
            continue
        for view in optical.VIEWS:
            st = e["picture_stats"][view]
            diff = e.get("vs_original", {}).get("pictures", {}).get(view)
            for tag in ("A", "B"):
                f = e["fit"][view][tag]
                fitted = f.get("fitted_world_m", [None] * 3)
                phys = e["scene"]["physics_centres_m"][tag]
                values = [cid, e["triplet_id"], e["variant"], e["route"], e["scene"]["answer"], view, tag, f["visible"],
                          f["visible_pixels"], *fitted, *phys, f.get("error_mm"), f.get("error_vs_1ms_replay_mm"), f.get("gap_px"),
                          f.get("fitted_radius_mm"), f.get("surface_residual_mm"), st["ball_surface_depth_median_m"][tag],
                          st["ball_mean_luminance"][tag], st["mean_luminance"],
                          diff["rgb_changed_pct"] if diff else (0 if e["variant"] == "base" else None),
                          diff["depth_changed_pct"] if diff else (0 if e["variant"] == "base" else None),
                          diff["outline_changed_pct"] if diff else (0 if e["variant"] == "base" else None)]
                rows.append(",".join("" if v is None else str(v).lower() if isinstance(v, bool) else str(v) for v in values))
    return "\n".join(rows) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--check", action="store_true", help="re-render and compare against the existing index.json; write nothing")
    parser.add_argument("--only", nargs="*", help="limit to these case ids (debugging; never used for the shipped index)")
    args = parser.parse_args()

    workspace = json.loads((EVIDENCE / "workspace.json").read_text(encoding="utf-8"))
    cases = [c for c in workspace["cases"] if not args.only or c["case_id"] in args.only]
    index = {"schema_version": 1, "generator": "scripts/render_angles.py", "reproduce": REPRODUCE,
             "check": REPRODUCE + " --check", "mujoco_version": mujoco.__version__, "pack_seed": PACK_SEED,
             "image": {"format": "webp", "size_px": OUT_PX, "lossy_quality": WEBP_QUALITY, "masks": "lossless"},
             "orbit": {"lookat_m": list(LOOKAT), "fovy_deg": float(np.round(mujoco.MjModel.from_xml_string("<mujoco/>").vis.global_.fovy, 4)),
                       "views": ORBIT + [TOP],
                       "note": "Free MuJoCo cameras (azimuth/elevation/distance around lookat). turn_deg 0 is the room camera's side of the table."},
             "match_method": "sha256 of the decoded RGB array of proof.scenes.rgb_pair(re-rendered capture) vs site/evidence/pack40/<case>/camera.png; a case ships files only if every pixel matches and the regenerated answer choices equal the pack's",
             "fit_method": "error_mm = distance between the sphere centre proof.optical fits from depth + segmentation and the settled physics centre (MuJoCo geom_xpos) of the 2 ms scene that was rendered. error_vs_1ms_replay_mm uses the 1 ms replay instead, which is what workspace.json telemetry.optical_fit_error_mm reports. gap_px = the same gap after projecting both into the camera image.",
             "cases": {}}
    if not args.check:
        shutil.rmtree(OUT, ignore_errors=True)
        OUT.mkdir(parents=True)
    total, matched = 0, 0
    errors = []
    bases = {}
    for case in cases:
        entry, files, capture = render_case(case)
        cid = case["case_id"]
        if capture is not None and entry["triplet_id"]:
            if entry["variant"] == "base":
                bases[entry["triplet_id"]] = (capture, entry)
            elif entry["triplet_id"] in bases:
                base_capture, base_entry = bases[entry["triplet_id"]]
                before, after = base_entry["scene"]["parameters"], entry["scene"]["parameters"]
                entry["vs_original"] = {
                    "case_id": f"{entry['triplet_id']}-base",
                    "changed_parameters": [{"name": k, "original": before.get(k), "this": after.get(k)}
                                           for k in sorted(set(before) | set(after)) if before.get(k) != after.get(k)],
                    "answer_original": base_entry["scene"]["answer"], "answer_this": entry["scene"]["answer"],
                    "pictures": compare_captures(base_capture, capture)}
        matched += entry["match"]["exact"] and entry["match"]["choices_match"]
        for name, (blob, lossless) in sorted(files.items()):
            rel = f"{cid}/{name}.webp"
            entry["files"][name] = {"path": rel, "sha256": sha256(blob), "bytes": len(blob)}
            total += len(blob)
            if not args.check:
                (OUT / cid).mkdir(exist_ok=True)
                (OUT / rel).write_bytes(blob)
        for view in entry.get("fit", {}).values():
            errors += [b["error_mm"] for b in view.values() if b.get("visible")]
        poses = entry.pop("orbit_gl_poses", None)
        if poses is not None:
            # Free cameras do not depend on the scene, so every case must give the same GL pose; store it once.
            if index["orbit"].setdefault("gl_poses", poses) != poses:
                raise RuntimeError(f"orbit camera pose differs for {cid}")
        index["cases"][cid] = entry
        print(f"{cid}: match={entry['match']['exact']} differing_pixels={entry['match']['differing_pixels']} files={len(files)}", flush=True)
    index["summary"] = {"cases": len(cases), "matched": matched, "files": sum(len(e["files"]) for e in index["cases"].values()),
                        "bytes": total, "fit_error_mm": {"min": min(errors), "max": max(errors)} if errors else None}
    text = json.dumps(index, indent=1, sort_keys=True, ensure_ascii=False, allow_nan=False) + "\n"
    table = measurements_csv(index)
    print(json.dumps(index["summary"]))
    if args.check:
        same_index = (OUT / "index.json").read_text(encoding="utf-8") == text
        same_csv = (OUT / "measurements.csv").read_text(encoding="utf-8") == table
        print("index.json", "identical" if same_index else "differs", "/ measurements.csv", "identical" if same_csv else "differs")
        old = json.loads((OUT / "index.json").read_text(encoding="utf-8"))
        bad = [cid for cid, e in index["cases"].items()
               if {k: f["sha256"] for k, f in e["files"].items()} != {k: f["sha256"] for k, f in old["cases"].get(cid, {}).get("files", {}).items()}]
        on_disk = [f"{cid}/{k}" for cid, e in old["cases"].items() for k, f in e["files"].items()
                   if not (OUT / f["path"]).exists() or sha256((OUT / f["path"]).read_bytes()) != f["sha256"]]
        print("check:", "identical" if not bad and not on_disk else f"differs in {bad} / on disk {on_disk}")
        sys.exit(1 if bad or on_disk or not same_index or not same_csv else 0)
    (OUT / "index.json").write_text(text)
    (OUT / "measurements.csv").write_text(table)


if __name__ == "__main__":
    main()
