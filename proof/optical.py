"""Independent proof route, using serialized camera intrinsics and native sensors only."""

import json
from pathlib import Path

import numpy as np
from PIL import Image

VIEWS = ("exo", "wrist")
COLORS = {"A": (1.0, .30, .07), "B": (.07, .78, .65)}


def read_json(path):
    return json.loads(Path(path).read_text())


def sphere_center(seg, depth, geom_id, K):
    """Recover a sphere center by linear least squares on unprojected visible surface."""
    mask = (seg == geom_id) & np.isfinite(depth) & (depth > 0)
    y, x = np.where(mask)
    if len(x) < 80:
        raise ValueError("too_few_surface_pixels")
    z = depth[mask].astype(np.float64)
    rays = np.linalg.inv(K) @ np.vstack([x+.5, y+.5, np.ones_like(x)])
    xyz = (rays * z).T
    mean = xyz.mean(axis=0)
    centered = xyz - mean
    sol, _, rank, _ = np.linalg.lstsq(np.c_[2*centered, np.ones(len(xyz))], np.sum(centered**2, axis=1), rcond=None)
    if rank != 4:
        raise ValueError("degenerate_surface_fit")
    center = mean + sol[:3]
    radii = np.linalg.norm(xyz-center, axis=1)
    radius = float(np.median(radii))
    residual = float(np.median(abs(radii-radius)))
    if not .027 <= radius <= .038 or residual > .0018:
        raise ValueError("inadmissible_sphere_geometry")
    return center, radius, residual


def answer_from_difference(difference, choices):
    return choices.index("A" if difference > 0 else "B")


def reconstruct(sensor_data, route, target_ids, choices):
    """Return verdict and route evidence without accessing the MuJoCo state."""
    centers, counts, margins, observed = {}, {}, {}, {}
    for view in VIEWS:
        rgb, seg, depth, camera = sensor_data[view]
        if rgb.shape != (512, 512, 3) or seg.shape != (512, 512) or depth.shape != (512, 512):
            raise ValueError("invalid_sensor_size")
        if np.ptp(rgb.astype(np.int16)) < 30:
            raise ValueError("blank_or_low_contrast_rgb")
        counts[view] = {tag: int(np.count_nonzero(seg == gid)) for tag, gid in target_ids.items()}
        K = np.asarray(camera["K"], dtype=float)
        transform = np.asarray(camera["world_from_optical"], dtype=float)
        if K.shape != (3,3) or transform.shape != (4,4) or not np.isfinite(K).all() or not np.isfinite(transform).all():
            raise ValueError("bad_camera_calibration")
        if K[0,0] <= 0 or K[1,1] <= 0 or not np.allclose(transform[:3,:3].T@transform[:3,:3],np.eye(3),atol=1e-6):
            raise ValueError("nonphysical_camera_calibration")
        centers[view], observed[view] = {}, {}
        for tag, gid in target_ids.items():
            if counts[view][tag] < 80:
                continue
            mask = seg == gid
            # Native color/ID sanity; primary RGB channels preserve expected color under illumination.
            channels = rgb[mask].mean(axis=0)
            if (tag == "A" and channels[0] < channels[1] + 15) or (tag == "B" and channels[1] < channels[0] + 15):
                raise ValueError("rgb_segmentation_mismatch")
            center, radius, residual = sphere_center(seg, depth, gid, K)
            world = (transform @ np.r_[center,1.])[:3]
            y, x = np.where(mask)
            observed[view][tag] = [float(x.mean()), float(y.mean())]
            centers[view][tag] = {"optical_m": center.tolist(), "world_m": world.tolist(), "radius_m": radius, "median_surface_residual_m": residual}
        if len(centers[view]) == 2:
            margins[view] = np.abs(np.subtract(observed[view]["A"], observed[view]["B"])).tolist()
    if route == "occluded_world_height_order":
        if any(c["A"] != 0 or c["B"] < 250 for c in counts.values()):
            raise ValueError("occlusion_sensor_condition_failed")
        return {"answer_index": choices.index("CANNOT_DETERMINE"), "margin_m": None, "margin_px": None,
                "visible_pixels": counts, "centers": centers, "observed_xy_px": observed}
    if any(len(centers[v]) != 2 for v in VIEWS):
        raise ValueError("objects_missing_from_native_route")
    for tag in target_ids:
        discrepancy = np.linalg.norm(np.subtract(centers["exo"][tag]["world_m"], centers["wrist"][tag]["world_m"]))
        if discrepancy > .004:
            raise ValueError("inconsistent_cross_camera_3d")
    if route == "wrist_horizontal_order":
        difference = centers["wrist"]["A"]["optical_m"][0] - centers["wrist"]["B"]["optical_m"][0]
        margin_px = margins["wrist"][0]
    elif route == "world_height_order":
        difference = centers["exo"]["A"]["world_m"][2] - centers["exo"]["B"]["world_m"][2]
        margin_px = max(margins[v][1] for v in VIEWS)
    else:
        raise ValueError("unknown_optical_route")
    return {"answer_index": answer_from_difference(difference, choices), "margin_m": abs(float(difference)),
            "margin_px": float(margin_px), "visible_pixels": counts, "centers": centers, "observed_xy_px": observed}


def reconstruct_case(case_dir):
    case = Path(case_dir)
    task = read_json(case / "task.json")
    data = {}
    for view in VIEWS:
        directory = case / "sensor" / view
        with Image.open(directory / "rgb.png") as image:
            rgb = np.asarray(image.convert("RGB"))
        data[view] = (rgb, np.load(directory / "seg_id.npy", allow_pickle=False),
                      np.load(directory / "depth.npy", allow_pickle=False), read_json(directory / "camera.json"))
    return reconstruct(data, task["proof"]["route"], task["proof"]["target_ids"], task["choices"])
