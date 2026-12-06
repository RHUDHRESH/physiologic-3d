"""Headless RGB camera pairs and neutral Set-of-Mark overlays."""

import os

os.environ.setdefault("MUJOCO_GL", "egl")
os.environ.setdefault("LP_NUM_THREADS", "1")

import mujoco
import numpy as np
from PIL import Image, ImageDraw, ImageFont

SIZE = 384


def make_font(size):
    try:
        return ImageFont.truetype("DejaVuSans.ttf", size)
    except OSError:
        return ImageFont.load_default()


FONT = make_font(12)
SMALL = make_font(11)


def text_on(draw, xy, text, font=FONT):
    text_bounds = draw.textbbox(xy, text, font=font, anchor="lt")
    l, t, r, b = text_bounds
    draw.rounded_rectangle((l - 3, t - 2, r + 3, b + 3), radius=3, fill=(19, 26, 35))
    draw.text(xy, text, fill=(248, 251, 255), font=font, anchor="lt")
    return (l - 4, t - 3, r + 4, b + 4)


def add_marks(image, masks, marks, view, frame):
    marked = image.copy()
    draw = ImageDraw.Draw(marked)
    text_on(draw, (8, 8), f"{view.upper()}   |   FRAME {frame + 1}")
    occupied = [(0, 0, 160, 26)]
    placed = {}
    for name, tag in marks.items():
        mask = masks[name]
        ys, xs = np.where(mask)
        if len(xs) < 15:
            continue
        cx, cy = int(np.median(xs)), int(np.median(ys))
        label = f"{tag} ({cx},{cy})"
        width = int(draw.textlength(label, font=SMALL)) + 8
        for dx, dy in [(12,-21),(12,10),(-width-12,-21),(-width-12,10),
                       (-width//2,-39),(-width//2,22),(18,-46),(18,32)]:
            x, y = int(np.clip(cx+dx, 5, SIZE-width-5)), int(np.clip(cy+dy, 30, SIZE-18))
            bounds = (x-4, y-3, x+width, y+14)
            if any(bounds[0] < b[2] and bounds[2] > b[0] and bounds[1] < b[3] and bounds[3] > b[1] for b in occupied):
                continue
            draw.line((cx, cy, x + 2, y + 5), fill=(234, 240, 249), width=1)
            draw.ellipse((cx-2, cy-2, cx+2, cy+2), fill=(245, 245, 249))
            occupied.append(text_on(draw, (x, y), label, SMALL))
            placed[tag] = [cx, cy]
            break
    return marked, placed


def exposure(image, mask):
    n = np.count_nonzero(mask)
    if n == 0:
        return {"fraction": 0.0, "contrast_rgb": 0.0, "entropy_bits": 0.0}
    rgb = np.asarray(image, dtype=np.float32)
    border = np.zeros_like(mask)
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        border |= np.roll(mask, (dy, dx), axis=(0, 1))
    border &= ~mask
    gray = rgb @ np.array([.2126, .7152, .0722], dtype=np.float32)
    context = mask | border
    probs = np.bincount(np.clip(gray[context].astype(int)//8, 0, 31)) / np.count_nonzero(context)
    nonzero = probs[probs > 0]
    contrast = np.linalg.norm(rgb[mask].mean(axis=0) - rgb[border].mean(axis=0)) if border.any() else 0.0
    return {"fraction": float(n / mask.size), "contrast_rgb": float(contrast),
            "entropy_bits": float(-np.sum(nonzero * np.log2(nonzero)))}


def join_pair(views):
    canvas = Image.new("RGB", (SIZE * 2, SIZE))
    for i, view in enumerate(views):
        canvas.paste(view, (i * SIZE, 0))
    return canvas


def render_pairs(model, frames, marks, targets, occluders=()):
    """Render RGB and instance masks from identical poses; marks use pixel coordinates."""
    names = set(marks) | set(targets)
    geom_ids = {name: model.geom(name).id for name in names}
    raw, som, metrics, visible = [], [], [], []
    renderer = mujoco.Renderer(model, height=SIZE, width=SIZE)
    try:
        for t, data in enumerate(frames):
            raw_views, som_views, stats, locations = [], [], {}, {}
            for view in ("exo", "wrist"):
                renderer.update_scene(data, camera=view)
                rgb = Image.fromarray(renderer.render().copy())
                renderer.enable_segmentation_rendering()
                seg = renderer.render()
                renderer.disable_segmentation_rendering()
                is_geom = seg[:, :, 1] == int(mujoco.mjtObj.mjOBJ_GEOM)
                masks = {name: (seg[:, :, 0] == gid) & is_geom for name, gid in geom_ids.items()}
                stats[view] = {name: exposure(rgb, masks[name]) for name in targets}
                if occluders:
                    # Hide only the designated foreground objects in the visual scene, not the physics state.
                    hidden = {model.geom(n).id for n in occluders}
                    for i in range(renderer.scene.ngeom):
                        geom = renderer.scene.geoms[i]
                        if geom.objtype == int(mujoco.mjtObj.mjOBJ_GEOM) and geom.objid in hidden:
                            geom.size[:] = 0
                    renderer.enable_segmentation_rendering()
                    free = renderer.render()
                    renderer.disable_segmentation_rendering()
                    for name in targets:
                        reference = np.count_nonzero((free[:, :, 0] == geom_ids[name]) & (free[:, :, 1] == int(mujoco.mjtObj.mjOBJ_GEOM)))
                        stats[view][name]["occlusion_pct"] = float(100 * max(0, 1 - int(masks[name].sum()) / max(1, reference)))
                marked, locations[view] = add_marks(rgb, masks, marks, view, t)
                raw_views.append(rgb)
                som_views.append(marked)
            raw.append(join_pair(raw_views))
            som.append(join_pair(som_views))
            metrics.append(stats)
            visible.append(locations)
    finally:
        renderer.close()
    return raw, som, metrics, visible
