"""Turn one saved puzzle's raw sensors into pictures a person can read, plus the numbers behind them.

Every generated puzzle folder holds, per camera (exo = the room camera, wrist = the robot's wrist camera):
  sensor/<view>/rgb.png       the colour photo a model is shown
  sensor/<view>/depth.npy     metres from the camera to the surface under every pixel (float32, 512x512)
  sensor/<view>/seg_id.npy    which MuJoCo geom every pixel belongs to (int32, -1 = empty space)
  sensor/<view>/camera.json   intrinsics K and the 4x4 world_from_optical pose

The functions here only read those files and draw them; nothing here decides an answer. The checker
(proof/optical.py) is called once per case to get the measurements drawn on the overlay.
"""

from base64 import b64encode
from io import BytesIO
from pathlib import Path
import json

import numpy as np
from PIL import Image, ImageDraw

from . import optical

VIEWS = optical.VIEWS
VIEW_NAMES = {"exo": "room camera", "wrist": "wrist camera"}

# Viridis stops: perceptually even, readable in greyscale and for colour-blind readers. Near is bright.
_VIRIDIS = np.array([
    [68, 1, 84], [72, 40, 120], [62, 74, 137], [49, 104, 142], [38, 130, 142],
    [31, 158, 137], [53, 183, 121], [109, 205, 89], [253, 231, 37]], dtype=np.float64)
EMPTY = (24, 30, 36)
MARKER = {"A": (217, 115, 26), "B": (19, 138, 138)}  # the site's orange A and teal B


def _ramp(t):
    t = np.clip(t, 0.0, 1.0) * (len(_VIRIDIS) - 1)
    lo = np.floor(t).astype(int)
    hi = np.minimum(lo + 1, len(_VIRIDIS) - 1)
    frac = (t - lo)[..., None]
    return (_VIRIDIS[lo] * (1 - frac) + _VIRIDIS[hi] * frac).round().astype(np.uint8)


def read_view(folder, view):
    directory = Path(folder) / "sensor" / view
    with Image.open(directory / "rgb.png") as image:
        rgb = np.asarray(image.convert("RGB"))
    seg = np.load(directory / "seg_id.npy", allow_pickle=False)
    depth = np.load(directory / "depth.npy", allow_pickle=False)
    camera = json.loads((directory / "camera.json").read_text(encoding="utf-8"))
    return rgb, seg, depth, camera


def depth_image(depth, seg):
    """Colour every surface pixel by distance (near bright, far dark); empty space is near-black.

    Returns (image, {near_m, far_m}) where near/far are the 1st and 99th percentiles of surface depth,
    the range the colours span.
    """
    surface = (seg >= 0) & np.isfinite(depth) & (depth > 0)
    values = depth[surface]
    near, far = (float(np.percentile(values, 1)), float(np.percentile(values, 99))) if values.size else (0.0, 1.0)
    span = max(far - near, 1e-9)
    out = np.empty(depth.shape + (3,), dtype=np.uint8)
    out[:] = EMPTY
    out[surface] = _ramp(1.0 - (depth[surface] - near) / span)
    return Image.fromarray(out), {"near_m": round(near, 4), "far_m": round(far, 4)}


SEGMENT_COLOURS = {
    "table": (44, 52, 64), "grid line": (84, 94, 110), "pedestal_A": (176, 150, 214),
    "pedestal_B": (122, 176, 222), "sleeve (hides ball A)": (196, 182, 96),
    "marker_A (ball A)": MARKER["A"], "marker_B (ball B)": MARKER["B"],
}


def segmentation_image(seg, target_ids, names):
    """Paint every pixel by the object it belongs to. Returns (image, [{name, pixels, colour}]).

    names maps geom id -> readable name (see geom_names); geoms sharing a name (the 74 grid lines) are
    counted together.
    """
    out = np.empty(seg.shape + (3,), dtype=np.uint8)
    out[:] = EMPTY
    totals = {"empty space": 0}
    ids, counts = np.unique(seg, return_counts=True)
    for geom_id, count in zip(ids.tolist(), counts.tolist()):
        if geom_id < 0:
            totals["empty space"] += count
            continue
        name = names.get(geom_id, f"geom {geom_id}")
        out[seg == geom_id] = SEGMENT_COLOURS.get(name, (150, 150, 150))
        totals[name] = totals.get(name, 0) + count
    legend = [{"name": name, "pixels": count, "colour": "#%02x%02x%02x" % SEGMENT_COLOURS.get(name, EMPTY if name == "empty space" else (150, 150, 150))}
              for name, count in totals.items() if count]
    legend.sort(key=lambda row: -row["pixels"])
    return Image.fromarray(out), legend


def _edges(mask):
    inner = mask.copy()
    inner[1:, :] &= mask[:-1, :]
    inner[:-1, :] &= mask[1:, :]
    inner[:, 1:] &= mask[:, :-1]
    inner[:, :-1] &= mask[:, 1:]
    return mask & ~inner


def checker_overlay(rgb, seg, camera, target_ids, measured_view):
    """The photo, dimmed, with what the checker measured drawn on top.

    Solid outline: the pixels the segmentation says belong to each ball (their count is the visible-pixel
    number). Ring: the sphere the checker fitted to the depth pixels, projected back into the image.
    Cross: the centre of that fitted sphere.
    """
    base = (rgb.astype(np.float64) * 0.45 + 255 * 0.12).clip(0, 255).astype(np.uint8)
    for tag, gid in target_ids.items():
        base[_edges(seg == gid)] = MARKER[tag]
    image = Image.fromarray(base)
    draw = ImageDraw.Draw(image)
    K = np.asarray(camera["K"], dtype=float)
    for tag, fit in measured_view.items():
        x, y, z = fit["optical_m"]
        u, v = K[0, 0] * x / z + K[0, 2] - 0.5, K[1, 1] * y / z + K[1, 2] - 0.5
        r = K[0, 0] * fit["radius_m"] / z
        draw.ellipse((u - r, v - r, u + r, v + r), outline=(255, 255, 255), width=2)
        draw.line((u - 7, v, u + 7, v), fill=(255, 255, 255), width=2)
        draw.line((u, v - 7, u, v + 7), fill=(255, 255, 255), width=2)
    return image


def difference_image(a, b, background, graded=False):
    """Where two pictures differ: the first picture greyed out, changed pixels in magenta.

    a and b are arrays of the same shape (RGB, depth or segmentation). With graded=True (for photos, where a
    lighting change touches almost every pixel a little) the magenta gets stronger with the size of the
    change, full strength at 48 levels out of 255. Returns (image, changed_pixel_count) where a pixel counts
    as changed if any value differs at all.
    """
    changed = a != b
    if changed.ndim == 3:
        changed = changed.any(axis=2)
    grey = background.astype(np.float64).mean(axis=2)
    out = np.repeat((grey * 0.35 + 150).clip(0, 255)[..., None], 3, axis=2)
    if graded:
        size = np.abs(a.astype(np.int16) - b.astype(np.int16)).max(axis=2)
        weight = np.clip(size / 48.0, 0, 1)[..., None]
    else:
        weight = changed[..., None].astype(np.float64)
    out = out * (1 - weight) + np.array([200, 40, 140]) * weight
    return Image.fromarray(out.round().astype(np.uint8)), int(np.count_nonzero(changed))


READABLE = {"marker_A": "marker_A (ball A)", "marker_B": "marker_B (ball B)", "sleeve": "sleeve (hides ball A)"}


def geom_names(model):
    """Readable name per geom id. The grid is 74 unnamed thin boxes painted on the table."""
    names = {}
    for i in range(model.ngeom):
        name = model.geom(i).name
        names[i] = READABLE.get(name, name) if name else "grid line"
    return names


def case_views(folder, task, names):
    """All readable pictures and their numbers for one puzzle folder.

    Returns {view: {"images": {kind: PIL.Image}, "stats": {...}, "camera": camera.json}} with kinds
    rgb, depth, segmentation, checker.
    """
    target_ids = task["proof"]["target_ids"]
    measured = optical.reconstruct_case(folder)
    result = {}
    for view in VIEWS:
        rgb, seg, depth, camera = read_view(folder, view)
        depth_img, depth_range = depth_image(depth, seg)
        seg_img, legend = segmentation_image(seg, target_ids, names)
        overlay = checker_overlay(rgb, seg, camera, target_ids, measured["centers"].get(view, {}))
        fits = {tag: {"centre_world_mm": [round(v * 1000, 2) for v in fit["world_m"]],
                      "radius_mm": round(fit["radius_m"] * 1000, 2),
                      "surface_residual_mm": round(fit["median_surface_residual_m"] * 1000, 3)}
                for tag, fit in measured["centers"].get(view, {}).items()}
        result[view] = {
            "images": {"rgb": Image.fromarray(rgb), "depth": depth_img, "segmentation": seg_img, "checker": overlay},
            "stats": {"depth_range": depth_range, "segments": legend, "visible_pixels": measured["visible_pixels"][view],
                      "sphere_fits": fits, "size_px": [int(rgb.shape[1]), int(rgb.shape[0])]},
            "camera": camera,
        }
    return result


def triplet_changes(folders):
    """What each edit changed, per camera: {variant: {view: {kind: (image, changed_pixels)}}}.

    folders maps variant -> puzzle folder for base, critical_flip and nuisance_keep. The checker requires a
    lighting edit to leave depth and segmentation untouched and a flip edit to change the picture.
    """
    base = {view: read_view(folders["base"], view) for view in VIEWS}
    out = {}
    for variant in ("critical_flip", "nuisance_keep"):
        out[variant] = {}
        for view in VIEWS:
            rgb, seg, depth, _ = read_view(folders[variant], view)
            b_rgb, b_seg, b_depth, _ = base[view]
            out[variant][view] = {
                "rgb": difference_image(b_rgb, rgb, b_rgb, graded=True),
                "depth": difference_image(b_depth, depth, b_rgb),
                "segmentation": difference_image(b_seg, seg, b_rgb),
            }
    return out


def hidden_world_match(folder):
    """For a hidden-ball puzzle: compare the published sensors with the second world's sensors.

    Returns {view: {kind: differing_pixels}} for rgb, depth and segmentation; all zeros means the two
    worlds, which have opposite answers, look identical to every camera.
    """
    out = {}
    alt_root = Path(folder) / "verification" / "alternative_sensor"
    for view in VIEWS:
        rgb, seg, depth, _ = read_view(folder, view)
        directory = alt_root / view
        with Image.open(directory / "rgb.png") as image:
            alt_rgb = np.asarray(image.convert("RGB"))
        alt_seg = np.load(directory / "seg_id.npy", allow_pickle=False)
        alt_depth = np.load(directory / "depth.npy", allow_pickle=False)
        out[view] = {"rgb": int(np.count_nonzero((rgb != alt_rgb).any(axis=2))),
                     "depth": int(np.count_nonzero(depth != alt_depth)),
                     "segmentation": int(np.count_nonzero(seg != alt_seg))}
    return out


def triplet_change_counts(folders):
    """Pixel counts only: {variant: {view: {rgb, depth, segmentation}}} changed relative to the base scene."""
    base = {view: read_view(folders["base"], view) for view in VIEWS}
    out = {}
    for variant in ("critical_flip", "nuisance_keep"):
        out[variant] = {}
        for view in VIEWS:
            rgb, seg, depth, _ = read_view(folders[variant], view)
            b_rgb, b_seg, b_depth, _ = base[view]
            out[variant][view] = {"rgb": int(np.count_nonzero((rgb != b_rgb).any(axis=2))),
                                  "depth": int(np.count_nonzero(depth != b_depth)),
                                  "segmentation": int(np.count_nonzero(seg != b_seg))}
    return out


def data_uri(image, size=224, quality=60):
    """Small WebP data URI for a live response. Segmentation stays lossless so object colours stay exact."""
    small = image.resize((size, size), Image.NEAREST if quality is None else Image.BILINEAR)
    buffer = BytesIO()
    small.save(buffer, "WEBP", quality=quality or 80, lossless=quality is None, method=4)
    return "data:image/webp;base64," + b64encode(buffer.getvalue()).decode("ascii")


def preview(folder, task, names, size=224):
    """What the live factory sends per puzzle when asked for sensors: small depth, segmentation and checker
    pictures per camera, with the numbers and the camera calibration needed to use the raw arrays."""
    out = {}
    for view, data in case_views(folder, task, names).items():
        images = data["images"]
        out[view] = {"depth": data_uri(images["depth"], size),
                     "segmentation": data_uri(images["segmentation"], size, quality=None),
                     "checker": data_uri(images["checker"], size),
                     "stats": data["stats"], "camera": data["camera"]}
    return out
