"""Generate workspace-clipped 300-DPI depth telemetry panel and zero-click animated demo GIF on Colab CPU."""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

os.environ["MUJOCO_GL"] = "osmesa"
os.environ["PYOPENGL_PLATFORM"] = "osmesa"
os.environ["LIBGL_ALWAYS_SOFTWARE"] = "true"
os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"

REPO_URL = "https://github.com/RHUDHRESH/physiologic-3d.git"
REPO_DIR = Path("/content/physiologic-3d")
PROOF_TMP = Path("/content/tmp_proof_one")
OUT_DIR = Path("/content/polish_artifacts")
OUT_DIR.mkdir(parents=True, exist_ok=True)


def run_cmd(cmd, cwd=None):
    print(f"$ {' '.join(map(str, cmd))}", flush=True)
    subprocess.run(cmd, cwd=cwd, check=True)


if REPO_DIR.exists():
    shutil.rmtree(REPO_DIR)
run_cmd(["git", "clone", "--depth", "1", REPO_URL, str(REPO_DIR)])
run_cmd(["apt-get", "-qq", "update"])
run_cmd(["apt-get", "-qq", "install", "-y", "libosmesa6", "libgl1", "fonts-dejavu-core"])
run_cmd([sys.executable, "-m", "pip", "install", "-q", "mujoco>=3.2,<4", "PyOpenGL>=3.1", "Pillow>=10.0", "matplotlib>=3.7"])

os.chdir(REPO_DIR)
if str(REPO_DIR) not in sys.path:
    sys.path.insert(0, str(REPO_DIR))

if PROOF_TMP.exists():
    shutil.rmtree(PROOF_TMP)
run_cmd([sys.executable, "-m", "proof.generate", "--output", str(PROOF_TMP), "--seed", "42", "--triplets", "1"], cwd=REPO_DIR)

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.patches as patches
from matplotlib.colors import ListedColormap
import numpy as np
from PIL import Image, ImageDraw, ImageFont

plt.rcParams.update({
    "font.family": "DejaVu Sans",
    "axes.edgecolor": "#334155",
    "axes.linewidth": 0.9,
    "figure.facecolor": "#0B1120",
    "axes.facecolor": "#111827",
    "text.color": "#F8FAFC",
    "axes.labelcolor": "#CBD5E1",
    "xtick.color": "#CBD5E1",
    "ytick.color": "#CBD5E1",
})

# 1. Upgraded 6-Panel Sensor Telemetry with Foreground-Clipped Metric Depth Heatmap
case_dir = PROOF_TMP / "triplet-000-base"
task = json.loads((case_dir / "task.json").read_text())
wrist_cam = json.loads((case_dir / "sensor" / "wrist" / "camera.json").read_text())
exo_rgb = np.array(Image.open(case_dir / "sensor" / "exo" / "rgb.png"))
wrist_rgb = np.array(Image.open(case_dir / "sensor" / "wrist" / "rgb.png"))
wrist_depth = np.load(case_dir / "sensor" / "wrist" / "depth.npy")
wrist_seg = np.load(case_dir / "sensor" / "wrist" / "seg_id.npy")
blueprint_img = np.array(Image.open(case_dir / "view_2d_blueprint.png"))

K = np.asarray(wrist_cam["K"], dtype=float)
T_wo = np.asarray(wrist_cam["world_from_optical"], dtype=float)
R_wo, t_wo = T_wo[:3, :3], T_wo[:3, 3]
tid_A = task["proof"]["target_ids"]["A"]
tid_B = task["proof"]["target_ids"]["B"]


def backproject_world(depth, seg, geom_id, stride=3):
    ys, xs = np.nonzero(seg == geom_id)
    ys, xs = ys[::stride], xs[::stride]
    pix = np.column_stack((xs + 0.5, ys + 0.5, np.ones_like(xs)))
    rays = np.linalg.solve(K, pix.T).T
    pts_opt = rays * depth[ys, xs][:, None]
    return (pts_opt @ R_wo.T) + t_wo[None, :]


pts_A = backproject_world(wrist_depth, wrist_seg, tid_A)
pts_B = backproject_world(wrist_depth, wrist_seg, tid_B)
opt_A = np.array(task["proof"]["optical_centers"]["wrist"]["A"]["world_m"])
opt_B = np.array(task["proof"]["optical_centers"]["wrist"]["B"]["world_m"])
sim_A = np.array(task["proof"]["centers_by_dt_m"]["0.001"]["A"])
sim_B = np.array(task["proof"]["centers_by_dt_m"]["0.001"]["B"])
err_A_mm = float(np.linalg.norm(opt_A - sim_A) * 1000.0)
err_B_mm = float(np.linalg.norm(opt_B - sim_B) * 1000.0)
res_A_um = task["proof"]["optical_centers"]["wrist"]["A"]["median_surface_residual_m"] * 1e6
res_B_um = task["proof"]["optical_centers"]["wrist"]["B"]["median_surface_residual_m"] * 1e6

fig = plt.figure(figsize=(18, 10.5), dpi=300, facecolor="#0B1120")
gs = fig.add_gridspec(2, 3, hspace=0.28, wspace=0.18, left=0.04, right=0.97, top=0.87, bottom=0.06)

fig.text(0.04, 0.945, "PHYSIOLOGIC-3D  |  MULTIMODAL SENSOR & INDEPENDENT OPTICAL PROOF TELEMETRY",
         fontsize=15, fontweight="bold", color="#2DD4BF")
fig.text(0.04, 0.912,
         f"Live Colab OSMesa Capture (triplet-000-base, Seed 42)  •  Gate G2 Optical Fit Error vs. MuJoCo 1 ms Replay: "
         f"Marker A = {err_A_mm:.3f} mm ({res_A_um:.1f} µm surf. res.) | Marker B = {err_B_mm:.3f} mm ({res_B_um:.1f} µm surf. res.)",
         fontsize=10.5, color="#CBD5E1")

ax1 = fig.add_subplot(gs[0, 0])
ax1.imshow(exo_rgb)
ax1.set_title("1. Exocentric World RGB (512×512)", fontsize=11.5, fontweight="bold", color="#F8FAFC", pad=8)
ax1.axis("off")

ax2 = fig.add_subplot(gs[0, 1])
ax2.imshow(wrist_rgb)
ax2.set_title("2. Egocentric Wrist RGB (512×512)", fontsize=11.5, fontweight="bold", color="#F8FAFC", pad=8)
ax2.axis("off")

# Workspace-clipped depth heatmap (far sky > 2.0 m masked cleanly)
ax3 = fig.add_subplot(gs[0, 2])
fg_mask = wrist_depth < 2.0
fg_vals = wrist_depth[fg_mask]
vmin = float(np.percentile(fg_vals, 1)) if fg_vals.size else 0.45
vmax = float(np.percentile(fg_vals, 99)) if fg_vals.size else 1.40
masked_depth = np.ma.masked_where(~fg_mask, wrist_depth)
turbo_cmap = plt.cm.turbo.copy()
turbo_cmap.set_bad(color="#0F172A")
im_d = ax3.imshow(masked_depth, cmap=turbo_cmap, vmin=vmin, vmax=vmax)
cbar = fig.colorbar(im_d, ax=ax3, fraction=0.046, pad=0.03)
cbar.set_label("Workspace Axial Depth Z (m · far plane masked)", fontsize=8.8, color="#CBD5E1")
cbar.ax.tick_params(labelsize=8, colors="#CBD5E1")
ax3.set_title("3. Wrist Axial Metric Depth Heatmap (Workspace Clipped)", fontsize=11.2, fontweight="bold", color="#F8FAFC", pad=8)
ax3.axis("off")

ax4 = fig.add_subplot(gs[1, 0])
seg_vis = np.zeros_like(wrist_seg, dtype=int)
for uid in np.unique(wrist_seg):
    if uid == tid_A:
        seg_vis[wrist_seg == uid] = 1
    elif uid == tid_B:
        seg_vis[wrist_seg == uid] = 2
    elif uid > 0:
        seg_vis[wrist_seg == uid] = 3 if uid < 50 else 4
cmap_seg = ListedColormap(["#0F172A", "#F97316", "#14B8A6", "#334155", "#64748B"])
ax4.imshow(seg_vis, cmap=cmap_seg, vmin=0, vmax=4, interpolation="nearest")
legend_handles = [
    patches.Patch(color="#F97316", label=f"Marker A (ID {tid_A}, {task['proof']['visible_pixels']['wrist']['A']} px)"),
    patches.Patch(color="#14B8A6", label=f"Marker B (ID {tid_B}, {task['proof']['visible_pixels']['wrist']['B']} px)"),
    patches.Patch(color="#64748B", label="Pedestals / Support"),
    patches.Patch(color="#334155", label="Calibrated Tabletop"),
]
ax4.legend(handles=legend_handles, loc="lower left", fontsize=8, facecolor="#0B1120", edgecolor="#334155", labelcolor="#F8FAFC")
ax4.set_title("4. Integer Instance Segmentation (seg_id.npy)", fontsize=11.5, fontweight="bold", color="#F8FAFC", pad=8)
ax4.axis("off")

ax5 = fig.add_subplot(gs[1, 1])
ax5.imshow(blueprint_img)
ax5.set_title("5. Synchronized 2D Engineering Blueprint (Plan + Elev.)", fontsize=11.5, fontweight="bold", color="#F8FAFC", pad=8)
ax5.axis("off")

ax6 = fig.add_subplot(gs[1, 2], projection="3d")
ax6.set_facecolor("#111827")
ax6.scatter(pts_A[:, 0]*1000, pts_A[:, 1]*1000, pts_A[:, 2]*1000, c="#FB923C", s=4, alpha=0.45, label="A Depth Ray Cloud")
ax6.scatter(pts_B[:, 0]*1000, pts_B[:, 1]*1000, pts_B[:, 2]*1000, c="#2DD4BF", s=4, alpha=0.45, label="B Depth Ray Cloud")
ax6.scatter([opt_A[0]*1000], [opt_A[1]*1000], [opt_A[2]*1000], c="#FFFFFF", edgecolor="#EA580C", s=95, marker="o", linewidth=2, label=f"Optical Fit A (Δ={err_A_mm:.3f}mm)")
ax6.scatter([opt_B[0]*1000], [opt_B[1]*1000], [opt_B[2]*1000], c="#FFFFFF", edgecolor="#0D9488", s=95, marker="^", linewidth=2, label=f"Optical Fit B (Δ={err_B_mm:.3f}mm)")
ax6.set_xlabel("World X (mm)", fontsize=8.5, labelpad=4)
ax6.set_ylabel("World Y (mm)", fontsize=8.5, labelpad=4)
ax6.set_zlabel("World Z (mm)", fontsize=8.5, labelpad=4)
ax6.tick_params(labelsize=7.5)
ax6.xaxis.pane.fill = False
ax6.yaxis.pane.fill = False
ax6.zaxis.pane.fill = False
ax6.legend(loc="upper left", fontsize=7.5, facecolor="#0B1120", edgecolor="#334155", labelcolor="#F8FAFC")
ax6.set_title("6. Gate G2: 3D Ray Back-Projection Sphere Fit", fontsize=11.5, fontweight="bold", color="#2DD4BF", pad=8)

sensor_png = OUT_DIR / "industrial_sensor_telemetry_panel.png"
fig.savefig(sensor_png, dpi=300, facecolor="#0B1120")
plt.close(fig)

# 2. Zero-Click Auto-Playing 8-Frame Animated Walkthrough GIF
W, H = 960, 540
frames, durations = [], []

def make_banner_frame(img_path, title, subtitle, badge_text, badge_color=(15, 118, 110)):
    canvas = Image.new("RGB", (W, H), (11, 17, 32))
    draw = ImageDraw.Draw(canvas)
    try:
        font_title = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 21)
        font_sub = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
        font_badge = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 13)
    except Exception:
        font_title = font_sub = font_badge = ImageFont.load_default()

    draw.rectangle([(0, 0), (W, 66)], fill=(15, 23, 42))
    draw.line([(0, 66), (W, 66)], fill=(45, 212, 191), width=2)
    draw.text((20, 12), title, fill=(248, 250, 252), font=font_title)
    draw.text((20, 41), subtitle, fill=(148, 163, 184), font=font_sub)

    bw = int(draw.textlength(badge_text, font=font_badge)) + 24
    draw.rounded_rectangle([(W - bw - 16, 17), (W - 16, 47)], radius=8, fill=badge_color)
    draw.text((W - bw - 4, 24), badge_text, fill=(255, 255, 255), font=font_badge)

    im = Image.open(img_path).convert("RGB")
    box_w, box_h = W - 28, H - 82
    ratio = min(box_w / im.width, box_h / im.height)
    nw, nh = max(1, int(im.width * ratio)), max(1, int(im.height * ratio))
    im_r = im.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas.paste(im_r, ((W - nw) // 2, 74 + (box_h - nh) // 2))
    return canvas.quantize(colors=200, method=Image.Quantize.MEDIANCUT)

gif_specs = [
    (REPO_DIR / "figures/innodata_track2_architecture_scorecard.png", "PhysioLogic-3D: Counterfactual Physical AI Visual Task Factory", "3,540 audited rows | 0% LLM labels | 0% GenAI pixels | Live CI & Colab verified", "1,242 CHECKS · 20/20", (15, 118, 110), 2500),
    (REPO_DIR / "results/proof_seed42_release/triplet-000-base/view_3d_multiview.png", "Step 1: Base Scene (Seed 42)", "Locked prompt & options | Independent depth separation: 136.63 mm / 113.5 px", "VERIFIED: B", (2, 132, 199), 2000),
    (REPO_DIR / "results/proof_seed42_release/triplet-000-critical_flip/view_3d_multiview.png", "Step 2: Critical Flip (Physical Wrist-Frame Edit)", "Question unchanged | Wrist pose crosses decision boundary -> Model must revise", "FLIPS TO: A", (217, 119, 6), 2000),
    (REPO_DIR / "results/proof_seed42_release/triplet-000-nuisance_keep/view_3d_multiview.png", "Step 3: Nuisance Keep (Lighting-Only Edit)", "Question unchanged | 3D geometry locked -> Model must preserve original answer", "PRESERVES: B", (16, 185, 129), 2000),
    (REPO_DIR / "results/proof_seed42_release/occluded-000/view_3d_multiview.png", "Step 4: Dual-World Occlusion Proof", "0 visible px for Marker A | Opposite hidden world renders byte-identical views", "CANNOT_DETERMINE", (124, 58, 237), 2200),
    (sensor_png, "Step 5: Gate G2 Independent 3D Depth Back-Projection", "Exo+Wrist RGB | Workspace Metric Depth Heatmap | Segmentation | 3D Sphere Fit (0.062 mm)", "ZERO SIM POSES", (15, 118, 110), 2600),
    (REPO_DIR / "figures/mutation_kill_matrix_heatmap.png", "Step 6: Gate G7 Adversarial Mutation Kill Matrix", "20 preregistered corruptions (zero gravity, depth swap, chirality flip) -> 20/20 killed", "20 / 20 KILLED", (22, 163, 74), 2400),
    (REPO_DIR / "figures/vlm_pillar_tier_heatmap.png", "Step 7: Exposing QLoRA Stack Majority Collapse (125/125)", "Visual Grounding Gap (+37.2 pp) & CircularEval 0/7 option-rotation robustness audit", "ANTI-SHORTCUT AUDIT", (225, 29, 72), 2600),
]

for path, t, sub, badge, col, dur in gif_specs:
    if path.is_file():
        frames.append(make_banner_frame(path, t, sub, badge, col))
        durations.append(dur)

gif_path = OUT_DIR / "physiologic3d_demo_walkthrough.gif"
frames[0].save(gif_path, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True)
print(f"UPGRADED SENSOR PNG: {sensor_png.stat().st_size / 1e6:.2f} MB", flush=True)
print(f"DEMO WALKTHROUGH GIF: {gif_path.stat().st_size / 1e6:.2f} MB ({len(frames)} frames)", flush=True)
