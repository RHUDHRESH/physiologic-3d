# Validation evidence

The seed-42 proof pack certifies two settled sphere-order tasks: which marker has the larger wrist-camera horizontal coordinate, and which marker has the larger world height. It also tests whether a hidden marker makes the height comparison undecidable from the supplied views. The validator does not extend these proofs to the legacy stack, grasp, or rollout tasks.

## 1. Proof inputs and generation funnel

Each case contains a task JSON, the displayed paired RGB and blueprint images, and native per-camera RGB, integer segmentation IDs, axial depth in metres, and calibration. For an occluded case, a separate verification directory contains the alternative-world sensors and blueprint. A triplet consists of the same task and answer choices under a baseline scene, one answer-flipping geometric edit, and one answer-preserving lighting edit.

| Generation unit | Attempted | Accepted | Rejected |
| --- | ---: | ---: | ---: |
| Matched triplet | 12 | 12 | 0 |
| Occluded case | 4 | 4 | 0 |

Table: The release contains 36 triplet members and four occluded cases, with no rejected generation attempts. Counts are reconciled against the case IDs in the [release manifest](../results/proof_seed42_release/manifest.json).

## 2. Independent checks

| Gate | What was checked | Passed subchecks | Not applicable |
| --- | --- | ---: | ---: |
| G1: Physics | Fresh MuJoCo replay of the archived scene at 2 ms and 1 ms; settled sphere centers, answer, and gravity checked against the archive. | 196 | 4 |
| G2: Optical | Native buffers and calibration, independent sphere fits, cross-view consistency, answer and intermediate-state agreement, preregistered shortcut answers, and alternate-world visual equality. | 624 | 0 |
| G3: Visibility | At least 250 native visible pixels and 25% of the archived unoccluded silhouette in each required camera; the deliberately hidden marker must have zero pixels in both cameras. | 196 | 0 |
| G4: Separation | At least 25 mm in the replayed comparison and 12 px in the route-defined native centroid comparison. For occluded cases the visual comparison margin is unavailable by design. | 112 | 4 |
| G5: Blind priors | Descriptive option-position counts and entropy; a claim of blind non-solvability requires independent model evaluation. | 0 | 1 |
| G6: Matched intervention | Same question and choices, shared scene identifiers, correct answer change/preservation, and the intended single parameter change. | 114 | 0 |
| G7: Checker self-test | Executed separately on a clean triplet; see Section 4. | 0 | 1 |

Table: Counts are individual assertions in the [gate report](../results/proof_gate_report.json), not counts of independent scenes. No applicable assertion rejected or lacked required evidence on the 40-case pack.

The optical route uses each mask's labeled pixel centers and calibrated inverse projection. An axial depth value scales the corresponding camera ray. A separate sphere fit to those back-projected surface points estimates the geometric center of each known sphere. The center estimates are compared in the relevant coordinate frame; the optical route does not read MuJoCo positions. The silhouette denominator, by contrast, is the archived render count with occluders suppressed. The validator independently recounts the visible numerator and checks the recorded denominator before applying the threshold. The paired RGB is checked against the native panels outside the titles; the blueprint is checked for nonblank content and, when occluded, equality across worlds. These checks do not certify arbitrary blueprint geometry, estimate mass centers, or infer dynamics from ray depth.

## 3. Bias and occlusion limits

For an occluded case, the verifier replays both physical worlds. The hidden height ordering reverses, while the saved RGB, segmented IDs, axial depth, calibration and blueprint pixels remain identical. `CANNOT_DETERMINE` therefore describes the information in the supplied modalities, not an unknown physical state.

The pack has 18 semantic A responses, 18 B responses, and four abstentions. Option positions are not uniformly distributed within the small route-by-intervention slices: their majority fractions range from one-third to two-thirds, with six cases per slice. This is a diagnostic of the pilot, not evidence of chance-level blind performance.

## 4. Checker mutation results

Each mutation started from a fresh copy of the same accepted, real wrist-horizontal triplet. It changed one field or asset and was counted as killed only if the validator executed, rejected the edited fixture, and reported the preregistered failing check. Twenty mutations ran and all twenty were killed. The [mutation report](../results/proof_mutation_report.json) lists each corruption and its observed failures.

Examples include zero gravity applied during replay, a wrist pose that puts the two targets in a physical tie, replacement of the wrist depth buffer with the exocentric buffer, an erased target mask, a reflected camera basis, and a changed critical-case question. The result tests sensitivity to these specified corruptions on one real triplet. It is not a completeness guarantee for other invalid states.

## 5. Reproduce or inspect

**Zero-Docker Google Colab (Recommended):** Open [`notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb`](../notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb) on a free Colab CPU runtime and run Cells 1–2 to regenerate all 40 cases (including native `.npy` depth/segmentation buffers), execute all applicable gates (`G1–G6`), and run the 20/20 mutation audit.

**Native Python CPU replay (Linux with OSMesa):**

```sh
export MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python -m pip install -r judges/requirements-cpu.txt
python -m judges.run_offline_check --output judge-output
python -m unittest discover -s tests -p test_proof_validator.py -v
```

*(Note: To keep this GitHub repository lightweight, large raw `.npy` depth/segmentation buffers are excluded from version control and regenerated on the fly by `judges.run_offline_check` in ~30 seconds.)*

The gate CLI returns nonzero for a rejected or unevaluable required check. The mutation CLI returns nonzero if the clean control fails, any registered change cannot run, or any mutant survives its expected invariant. Neither command runs a vision–language model. The [technical explanation](TECHNICAL_EXPLANATION.md) distinguishes the proof pack from the legacy benchmark and the model-evaluation protocol.
