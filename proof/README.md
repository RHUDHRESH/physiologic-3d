# Native proof pack

From the project root, with NumPy, Pillow, MuJoCo and a headless graphics backend available:

```sh
MUJOCO_GL=egl python -m proof.generate --output results/proof_demo --seed 42 --triplets 12
```

The alternative backend is `MUJOCO_GL=osmesa`. The target directory must be empty. Byte reproducibility assumes the same MuJoCo, Mesa and font stack. The default release uses proof-only scene seeds starting above 200000; it does not read, modify, or train on the legacy dataset or model.

### Recipe controls

All are optional; leaving them out reproduces the original packs byte for byte (`scripts/check_default_identity.py`, report in `scripts/default_identity_seed42_t12.json`).

| CLI flag / `generate()` keyword | Values | Default | What it changes physically |
|---|---|---|---|
| `--routes` / `routes` | one or both of `wrist_horizontal_order`, `world_height_order`, no repeats; triplet *i* uses `routes[i % len(routes)]` | both, wrist first | Which comparison each triplet asks and which parameter its critical edit flips (wrist azimuth sign, or pedestal A height mirrored about B). |
| `--tier` / `tier` | 1 (easiest) to 5 (hardest) | cycle 1-5 by scene ordinal | Pedestal height gap 105, 91, 77, 63, 49 mm (equal to the settled ball-center gap) and wrist camera azimuth ±43°, 39°, 35°, 31°, 27°. Smaller turns shrink the left-right gap seen by the wrist camera; `scripts/tier_gaps.json` has the measured ranges. Also sets `difficulty_level` and applies to hidden-ball puzzles. |
| `--occluded` / `occluded` | integer ≥ 0 (the web API allows 0-4) | ceil(triplets / 3) | Number of hidden-ball puzzles. They always ask the height question: the counter-world proof moves the hidden pedestal, which no camera sees, whereas flipping the wrist camera would change the pictures. |
| `--generation-log PATH` / `generation_log` | file path | none | Writes the recipe, rejection log (reason counts and every rejected attempt per triplet or hidden puzzle) and per-case parameters (ball xy, pedestal heights, wrist azimuth, light position, tier, attempt and attempt seed). `build_pack()` returns the same dict. |

A non-default pack's `manifest.json` also records `recipe`; default packs do not, which keeps their bytes unchanged. With `occluded=0` the manifest's counts carry explicit zeros.

## Scope

Both task families ask spatial comparisons of orange and teal calibrated spheres resting on pedestals. The meshes are analytical primitives. The legacy grasp, manipulation and stack families are unchanged and are outside the independent optical proof. Gravity is enabled and both sphere centers come from supported, stationary MuJoCo states after 0.2 s, repeated at 2 ms and 1 ms integration steps. This checks label stability, not simulation-to-reality validity.

- `wrist_horizontal_order`: compare the center components along the wrist-camera right axis. The physical critical edit changes wrist azimuth and keeps the objects fixed.
- `world_height_order`: compare world Z components of the centers. The critical edit changes one pedestal height and lets the corresponding supported sphere settle again. The external shape and displacement are observable in both modalities.
- The nuisance branch changes one light position. Both camera depth/segmentation arrays and the blueprint must remain identical to the base; RGB must change. All branches share one question and one ordered option list, and disagree or agree on the answer as specified by their variant.
- `occluded_world_height_order`: a registered opaque cover hides A completely from the two RGB/depth views. The blueprint depicts the same cover and withholds the same internal geometry. A second MuJoCo configuration changes the hidden pedestal height enough to reverse the latent answer. The paired public observations are equal to those of this alternative, so the correct public answer is `CANNOT_DETERMINE`. Visible height items use the same textual question, choice vocabulary and process prompt. Alternative worlds are archived only as verification inputs, not model inputs.

## Reading the pack

`manifest.json` enumerates accepted cases and the route-level rejection reasons. Each case has `task.json`, a 1024×512 paired `view_3d_multiview.png`, and a 1024×512 `view_2d_blueprint.png`. RGB carries a physical 20 mm grid. The blueprint shows world XY and XZ projections of the same settled geometry, spheres marked at the center of mass, support footprints, and a plan-view wrist-right vector. Height and wrist process queries ask a different visible coordinate comparison from the final answer. The occluded process label is null and should not be scored.

Each `sensor/{exo,wrist}` directory stores one native `rgb.png`, `seg_id.npy` (integer MuJoCo geom IDs, background −1), `depth.npy` (meters along the positive optical Z axis) and `camera.json` (3×3 `K`, 4×4 `world_from_optical`). The optical convention is right/down/forward and pixel rays use centers at index + 0.5. For hidden cases, `verification/alternative_sensor` mirrors the native paths and `verification/alternative_blueprint.png` stores the independently generated alternate drawing. Solver fields under `proof` and all verification assets are privileged. Model calls should read only the question and options plus the assigned public image, if any; never the entire JSON document or filesystem.

`proof.optical.reconstruct_case(path)` reads only the task route/calibration metadata and recorded images to back-project segmented surface pixels with `K⁻¹`, then fits a sphere independently per camera. The same color-coded objects are tracked in both views without reading MuJoCo positions. The unoccluded reference silhouette is rendered with other geoms suppressed in the visual scene only. Both visible views must have at least 250 target pixels and 25% of the sphere-only reference. The physics margin is at least 25 mm. The twelve-pixel ambiguity gate uses wrist X mask-centroid separation for the wrist route, and the larger absolute vertical mask-centroid separation of the two views for the height route; the latter is a visibility/separation proxy, not itself a calibrated height measurement. Each saved native route is reconstructed again from disk before acceptance.

The preregistered flat-image shortcut uses the exocentric centroid ordering (rightward in wrist tasks, upward in height tasks). It is stored only when that heuristic yields a different answer. The chirality prediction reverses camera-right for wrist items; it is null on height and occlusion items. These fields are predictions about specified error heuristics, not observed model errors. The `SAME_WITHIN_25_MM` option is present for all cases but the physical gates reject near ties, so uniform four-choice guessing is not a certified semantic blind baseline. Report empirical blind results separately.
