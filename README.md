<div align="center">

# PhysioLogic-3D

### Counterfactual Physical AI Visual Task Factory, Dual-Route Independent Geometry Verifier & Anti-Shortcut VLM/VLA Evaluation Harness

**Innodata AI Hackathon 2026 · Track 2: Visual Task Factory (*Beyond the Caption* for Physical AI)**

[![Open In Colab](https://img.shields.io/badge/Open_in_Colab-Zero--Docker_Live_Demo-F9AB00?style=for-the-badge&logo=googlecolab&logoColor=white)](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb)
[![Live Showcase](https://img.shields.io/badge/Live_Web_Demo-5--Chapter_Judge_Showcase-0284C7?style=for-the-badge)](https://rhudhresh.github.io/physiologic-3d/)
[![Interactive Pitch Deck](https://img.shields.io/badge/Live_Pitch_Deck-10_Interactive_Slides-0EA5E9?style=for-the-badge)](https://rhudhresh.github.io/physiologic-3d/deck.html)
[![CI Verification](https://img.shields.io/github/actions/workflow/status/RHUDHRESH/physiologic-3d/ci.yml?style=for-the-badge&label=CI%20Proof%20%26%20Tests)](https://github.com/RHUDHRESH/physiologic-3d/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-15803D?style=for-the-badge)](LICENSE)

[1-Click Colab Live Demo](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb) · [Live 5-Chapter Showcase](https://rhudhresh.github.io/physiologic-3d/) · [Live 10-Slide Pitch Deck](https://rhudhresh.github.io/physiologic-3d/deck.html) · [Industrial Telemetry & Heatmaps](#industrial-sensor-telemetry--adversarial-mutation-kill-matrix) · [Rubric Alignment](#innodata-judging-rubric-alignment-100-mapped) · [Enterprise Use Cases](#multi-domain-enterprise-physical-ai-use-cases) · [VLM & Shortcut Audit](#empirical-evaluation-visual-grounding-gap--shortcut-audit)

</div>

<p align="center">
  <img src="figures/innodata_track2_architecture_scorecard.png" alt="PhysioLogic-3D Innodata Track 2 Executive Proof Scorecard showing 1,242 G1-G6 checks passed, 20/20 adversarial mutants killed, Harbor 0.25.0 Oracle 1.0/No-Op 0.0, +37.2 pp visual grounding gap, and 48.0s live zero-Docker Colab replay" width="98%">
</p>

> **Verified on Google Colab (`results/colab_live_verification.json`)**: A fresh headless OSMesa run (no Docker) regenerated all **40 proof cases**, passed **1,242 / 1,242** applicable checks (`G1–G6`), caught **20 / 20** adversarial corruptions (`G7`) in **47.96 s**, passed **30 automated unit tests**, and matched optical 3D sphere fits to MuJoCo 1 ms replay within **0.062 mm / 0.064 mm**.

---

## Why PhysioLogic-3D? Breaking the Text-Shortcut Fallacy in Physical AI

**0% LLM-written answers · 0% generative-AI images · Zero benchmark contamination.**

Standard Vision-Language Model (VLM) benchmarks are easy to game. Models fall into the **text-shortcut fallacy** and produce **silent failures**, sounding confident while leaning on language priors, option **placement bias**, or majority-class guesses instead of 3D physics. On the synthetic side, many visual task generators suffer from **circular verification** (grading outputs from their own simulator metadata) and **2D monocular pixel-grid approximation errors**.

**PhysioLogic-3D** is a deterministic, **seed-driven Physical AI Visual Task Factory** built on **MuJoCo** with **integrity by construction**. Given any integer seed, it renders paired **Exocentric + Egocentric/Wrist 3D camera views**, **2D world-frame engineering blueprints**, **Set-of-Mark (SoM) overlays**, **axial metric depth**, and **pixel-level segmentation**. Each case tests whether **VLMs**, **Vision-Language-Action (VLA) policies**, and **World Models** handle three physical grounding behaviors:

1. **Revise** when a **minimal-pair physical geometry edit** (including **3D frame chirality / handedness** flips) crosses the decision boundary (`base` → `critical_flip`).
2. **Preserve** when only a **visual nuisance** (lighting or appearance) changes (`base` → `nuisance_keep`).
3. **Abstain (`CANNOT_DETERMINE`)** when **occlusion** forces two opposite hidden physical worlds to render **byte-identical public camera views and blueprints** (`unanswerable_occluded`).

### How PhysioLogic-3D Compares Against Existing Visual Task Factories

| Capability | Typical 2D Chart / Schematic Factories | Metadata-Graded 3D Scene Factories | **PhysioLogic-3D** |
| :--- | :---: | :---: | :---: |
| **3D Rigid-Body Physics + Paired Exo/Wrist + 2D Blueprint** | 2D flat only | 3D RGB only | **MuJoCo Dual-Timestep Physics + Exo/Wrist 3D + 2D Blueprint + SoM** |
| **Non-Circular Independent Verification** | Same renderer/script grades itself | Reads simulator JSON poses | **Independent Optical 3D Depth Back-Projection (Zero Sim Poses, `G2`)** |
| **Executable Adversarial Self-Test** | Static gate checklist | Static gate checklist | **Live `20/20` Mutation Audit (`G7`: gravity off, depth swap, reflected basis)** |
| **Certified Epistemic Abstention** | None or heuristic blur/cloud | Heuristic occlusion ratio | **Dual-World Counterworld Replay (`0` px + Identical Public Views)** |
| **Anti-Shortcut VLM Harness + Post-Training Loop** | Single-pass accuracy | Dataset only | **4-Rotation `CircularEval` + QLoRA Shortcut Audit + RLVR Recovery Vectors** |
| **Packaging & Reproducible Live Demo** | CLI or static repo | HF dataset only | **Harbor 0.25.0 (`1.0`/`0.0`) + Zero-Docker Colab HTTPS Lab + Static Showcase** |

> **Scope and Suite Separation (`3,540` Audited Physical AI Rows)**: PhysioLogic-3D keeps three seed-isolated suites separate so verification claims stay clear.
> 1. **40-Case Geometric Proof Kernel** (`proof/`, `validator/`): certifies two settled sphere-order routes via dual-timestep physics replay (`G1`), independent depth ray back-projection (`G2`, `0.062 mm` error), dual-world byte-identical occlusion proof, and `20/20` mutation auditing.
> 2. **2,000-Scene Four-Pillar Physical AI Benchmark** (`generator/`): `500` held-out evaluation scenes and `1,500` SFT scenes (`46/46` gates passed), extending MuJoCo physics verification to exo-to-ego frames, stack contact dynamics, grasp clearance, and rollout failures.
> 3. **1,500-Row Seed-Isolated RLVR Recovery Corpus** (`export_recovery.py`): adaptation split (`30/30` gates passed) with `375` mm-precision signed recovery vectors.
> Everything runs in Google Colab with no Docker and no local GPU.

---

## Industrial Sensor Telemetry & Adversarial Mutation Kill Matrix

### 6-Panel Multimodal Sensor & Gate `G2` 3D Ray Back-Projection Telemetry
Captured from a live Google Colab OSMesa run (`triplet-000-base`, Seed `42`). Panels show **Exocentric RGB**, **Egocentric Wrist RGB**, **Axial Metric Depth (`depth.npy`)**, **Integer Instance Segmentation (`seg_id.npy`)**, the **2D Orthographic Blueprint**, and the **Gate `G2` Independent 3D Depth Ray Back-Projection Sphere Fit** (`0.062 mm` / `0.064 mm` error against MuJoCo 1 ms replay, reading zero simulator poses):

<p align="center">
  <img src="figures/industrial_sensor_telemetry_panel.png" alt="6-panel industrial sensor telemetry showing Exocentric RGB, Wrist RGB, Axial Metric Depth Heatmap, Integer Instance Segmentation, 2D Engineering Blueprint, and 3D Ray Back-Projection Sphere Fit with 0.062mm optical alignment" width="98%">
</p>

### Gate `G7` Adversarial Mutation Kill Matrix (`20 / 20` Corruptions Killed · Defense-in-Depth)
All **20 preregistered adversarial corruptions** (zero gravity, physical and pixel near-ties, blank RGB or blueprint, zero focal length, reflected camera chirality, swapped depth buffer, negative depth, erased target masks, detached IDs, altered critical question) are injected into a passing triplet and caught at their target invariant gate. Secondary defense-in-depth triggers appear in blue:

<p align="center">
  <img src="figures/mutation_kill_matrix_heatmap.png" alt="20x6 Adversarial Mutation Kill Matrix Heatmap showing 20 of 20 preregistered corruptions killed across verification gates G1 through G6" width="94%">
</p>

---

## Live Demo Showcase (Auto-Playing Walkthrough & Screenshots)

### Zero-Click Animated Walkthrough (Counterfactual Triplet, Occlusion Proof, Optical Depth & 20/20 Audit)
<p align="center">
  <img src="figures/physiologic3d_demo_walkthrough.gif" alt="Auto-playing 8-frame walkthrough of PhysioLogic-3D showing Seed 42 Base, Critical Flip, Nuisance Keep, Occluded CANNOT_DETERMINE, Gate G2 Optical Depth Back-Projection, 20/20 Mutation Kill Matrix, and QLoRA Stack Collapse Heatmap" width="92%">
</p>

### 1. Interactive Geometry Proof Lab (`demo/server.py` → `/`)
Enter **any seed** to synthesize a fresh minimal-pair counterfactual triplet + occluded case on the fly, toggle **Exocentric/Wrist 3D views** vs. **2D Plan/Elevation Blueprints**, inspect the **independent optical depth/segmentation measurements**, and click **Run corruption audit** to execute the live 20-mutant verifier self-test.

<p align="center">
  <img src="demo-review/proof-demo-desktop.png" alt="PhysioLogic-3D Geometry Proof Lab live desktop interface showing paired Exocentric and Wrist camera views, Plan and Elevation blueprint, independent optical measurements, and G1-G7 gate verification" width="92%">
</p>

### 2. Side-by-Side Counterfactual & Occlusion Comparator
Inspect all four cases (`Base`, `Critical flip`, `Nuisance keep`, `Occluded`) side by side. The **question and choices stay 100% locked** while geometry flips the answer, lighting preserves it, and occlusion forces `CANNOT_DETERMINE`.

<p align="center">
  <img src="demo-review/live-comparison.png" alt="Side-by-side comparison of Base, Critical Flip, Nuisance Keep, and Occluded blueprint views showing answer transitions" width="92%">
</p>

### 3. Five-Chapter Judge Showcase (`demo/server.py` → `/showcase` & [Live GitHub Pages](https://rhudhresh.github.io/physiologic-3d/))
A rubric-mapped briefing paired with the **[Live 10-Slide Interactive HTML Pitch Deck](https://rhudhresh.github.io/physiologic-3d/deck.html)**. It keeps **live verification runs**, **saved model experiments**, **anti-shortcut diagnostics**, and **open experimental bounds** clearly separated.

<p align="center">
  <img src="demo-review/showcase-desktop.png" alt="PhysioLogic-3D 5-Chapter Judge Showcase mapped directly to the Innodata Track 2 evaluation rubric" width="92%">
</p>

---

## Innodata Judging Rubric Alignment (100% Mapped)

| Official Rubric Criterion | Weight | PhysioLogic-3D Verified Implementation | Machine-Readable Evidence |
| :--- | :---: | :--- | :--- |
| **1. Implementation and Repeatability** | **25%** | Seed-deterministic MuJoCo task factory + headless OSMesa pipeline regenerates **40 proof cases + 7-gate verification + 20/20 mutation audit** in **47.96 s live on Google Colab Free CPU** (**29.76 s** in Docker CPU) with **zero benchmark contamination**; **Harbor 0.25.0** packaging (`task.toml`, `instruction.md`, `tests/`, `solution/`) verified (**Oracle `1.0` / No-op `0.0`** on 12 tasks); 1-click **Zero-Docker Google Colab** live demo & **FastAPI + Gradio** UIs. | [`results/colab_live_verification.json`](results/colab_live_verification.json) · [`judges/harbor_verification.json`](judges/harbor_verification.json) · [`notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb`](notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb) |
| **2. Validity and Validation Evidence** | **25%** | **Integrity by construction via dual-route independent verification**: fresh MuJoCo replay at **2 ms & 1 ms** (`G1`, 196 subchecks) cross-checked against **independent 3D optical sphere back-projection from native metric depth + segmentation + camera intrinsics** (`G2`, 624 subchecks, zero simulator pose access), visibility (`G3`, 196), separation margins (`G4`, 112), triplet integrity (`G6`, 114), and **20/20 adversarial corruptions killed** (`G7`). Legacy 2,000-scene corpus passes **46/46** checks; recovery corpus passes **30/30** checks. | [`results/proof_gate_report.json`](results/proof_gate_report.json) · [`results/proof_mutation_report.json`](results/proof_mutation_report.json) · [`data/dataset_audit.json`](data/dataset_audit.json) · [`docs/VALIDATION_EVIDENCE.md`](docs/VALIDATION_EVIDENCE.md) |
| **3. Meaningful Variation** | **20%** | **Two complementary Physical AI suites**: (a) **Geometric Proof Pack** with **minimal-pair** `base` / `critical_flip` / `nuisance_keep` counterfactual triplets (testing **3D frame chirality/handedness** & height ordering) + dual-world identical-observation **epistemic occlusion** across **3D Camera** and **2D Blueprint** modalities; (b) **2,000-scene 4-Pillar Physical AI Benchmark** spanning *Exo-to-Ego Wrist Frame*, *Counterfactual Stack Contact Dynamics*, *Grasp Affordance & Clearance*, and *Rollout Failure & Signed Recovery Vectors* across **5 difficulty tiers** (TF-IDF prompt diversity `p99 = 0.7027 < 0.72`). | [`results/proof_seed42_release/manifest.json`](results/proof_seed42_release/manifest.json) · [`figures/render_verification_grid.png`](figures/render_verification_grid.png) · [`figures/validator_funnel.png`](figures/validator_funnel.png) |
| **4. Original Approach and Engineering Judgement** | **15%** | **Independent 3D optical auditing** breaks circular self-grading and eliminates **2D pixel-grid approximation errors**; **counterworld occlusion verification** mathematically certifies `CANNOT_DETERMINE`; **4-rotation `CircularEval`** eliminates **placement bias**; **strict JSON vs. fence-stripped sensitivity** and **Stack Majority-Shortcut Auditing** expose hidden VLM silent failures rather than inflating headline accuracy. | [`validator/sensor_geometry.py`](validator/sensor_geometry.py) · [`validator/mutation_audit.py`](validator/mutation_audit.py) · [`results/qwen3b_constrained/stack_shortcut_audit.json`](results/qwen3b_constrained/stack_shortcut_audit.json) |
| **5. Practical Impact and Communication** | **15%** | Closes the full **enterprise Physical AI post-training lifecycle** (*eval → failure-mode analysis → targeted data mitigation → SFT/RLVR post-training → re-evaluation*) with a **seed-isolated 1,500-row adaptation & 375-row rollout recovery corpus** (mm-precision signed world-frame recovery vectors + deterministic `recovery_reward.py` RLVR scorer), plus a live 5-Chapter Judge Showcase and 10-Slide Web Pitch Deck. | [`PROOF_EDITION_REPORT.md`](PROOF_EDITION_REPORT.md) · [`SUBMISSION_REPORT.md`](SUBMISSION_REPORT.md) · [`docs/RECOVERY_CORPUS.md`](docs/RECOVERY_CORPUS.md) · [Live Pitch Deck](https://rhudhresh.github.io/physiologic-3d/deck.html) |

---

## System Architecture: Dual-Route Independent Verification

```mermaid
flowchart LR
    A["Seed-Driven Procedural Generator<br/>(Zero Contamination · Minimal-Pair Triplets & Occlusion)"] --> B["MuJoCo 3D Rigid-Body Physics<br/>(Settled State, Dual Timestep 2ms & 1ms · Contact Dynamics)"]
    B --> C["Multimodal Sensor & View Synthesis<br/>Exo+Wrist RGB · Axial Metric Depth · Seg IDs · Intrinsics · 2D Blueprint · SoM"]

    C --> D1["Route 1: Physics Verifier (G1)<br/>Fresh Dual-Timestep Replay & Gravity Check"]
    C --> D2["Route 2: Independent Optical Verifier (G2–G4)<br/>Depth Ray Back-Projection → 3D Sphere Fit (Zero Sim Poses)"]
    C --> D3["Route 3: Counterfactual & Counterworld Gate (G6)<br/>Locked Prompt/Choices · Alternate Hidden World Equality"]

    D1 --> E["Adversarial Mutation Self-Test (G7)<br/>20 Preregistered Corruptions → 20/20 Killed"]
    D2 --> E
    D3 --> E

    E --> F["Certified Visual Task Factory & Closed-Loop Outputs<br/>Harbor 0.25.0 Pack · Live Proof Lab · RLVR Recovery Corpus (375 Vectors)"]
    F --> G["Anti-Shortcut VLM / VLA / World Model Harness<br/>CircularEval (Placement Bias) · Grounding Gap (A-B) · Majority Audit · ECE"]
```

---

## Visual Proof: Minimal-Pair Counterfactual Triplets & Epistemic Abstention

Within each matched triplet, the **question and answer choices remain 100% locked**. Only a single controlled physical or appearance parameter changes:

| Variant | Exocentric + Wrist 3D Views | Controlled Edit & Verified Reference Answer |
| :--- | :---: | :--- |
| **1. Base (`triplet-000-base`)** | <img src="results/proof_seed42_release/triplet-000-base/view_3d_multiview.png" alt="Base triplet scene with exocentric and wrist views" width="420"> | **Reference geometry** before intervention.<br/>Independent optical depth sphere-fit separation: **`136.63 mm`** / **`113.5 px`**.<br/>Verified Answer: **`B`** (Teal marker is farther right along wrist `+X`). |
| **2. Critical Flip (`triplet-000-critical_flip`)** | <img src="results/proof_seed42_release/triplet-000-critical_flip/view_3d_multiview.png" alt="Critical flip triplet scene with rotated wrist frame reversing the physical answer" width="420"> | **Minimal-pair physical edit** (wrist camera chirality/orientation crosses boundary).<br/>Question & options unchanged → model **must revise**.<br/>Verified Answer: **`A`** (Orange marker is now farther right along wrist `+X`). |
| **3. Nuisance Keep (`triplet-000-nuisance_keep`)** | <img src="results/proof_seed42_release/triplet-000-nuisance_keep/view_3d_multiview.png" alt="Nuisance keep triplet scene with altered lighting preserving the physical answer" width="420"> | **Appearance-only nuisance edit** (lighting shifted; 3D geometry locked).<br/>Question & options unchanged → model **must preserve**.<br/>Verified Answer: **`B`** (Identical physical relation). |
| **4. Occluded (`occluded-000`)** | <img src="results/proof_seed42_release/occluded-000/view_3d_multiview.png" alt="Occluded scene hiding marker A behind an opaque block in both camera views" width="420"><br/><img src="results/proof_seed42_release/occluded-000/view_2d_blueprint.png" alt="Occluded engineering blueprint showing opaque volume hiding marker A" width="420"> | **Dual-world identical-observation proof**: an opaque barrier yields **0 visible pixels** for Marker A across both cameras. The verifier replays a second physical world with the **opposite hidden height order** and confirms **byte-identical public RGB, depth, segmentation, and blueprint**.<br/>Verified Answer: **`CANNOT_DETERMINE`** (Certified epistemic abstention). |

---

## Four-Pillar Physical AI Benchmark (2,000 Seed-Isolated Scenes)

Alongside the Geometric Proof Edition, the repository includes a **2,000-scene Four-Pillar Physical AI corpus** (`500` held-out evaluation + `1,500` adaptation SFT, strictly seed-isolated, `46/46` integrity checks passed) across **5 difficulty tiers**, with paired **Raw RGB** and **Set-of-Mark (SoM)** overlays:

| Pillar | Physical AI / VLA / World Model Capability | Controlled Variation Axis | Scope of Physics Verification |
| :--- | :--- | :--- | :--- |
| **P1 · Exo-to-Ego Wrist Frame** | Cross-view 3D coordinate & chirality alignment | Wrist camera yaw rotation | 3D relative center vector projected into wrist camera basis; tie & visual-inconsistency rejection |
| **P2 · Counterfactual Stack Dynamics** | Predictive **World Model** stability & contact dynamics | Cantilever overhang ratio | 1-second MuJoCo prop-removal counterfactual branch vs. retained-prop control |
| **P3 · Grasp Affordance & Clearance** | Manipulation affordance & collision-free approach counting | Clutter density, jaw clearance, occlusion, wrist yaw | Sampled parallel-jaw finger contacts & conservative obstacle clearance checks |
| **P4 · Rollout Failure & RLVR Recovery** | Multi-checkpoint contact diagnosis & closed-loop recovery | Authored kinematic slip, hover, graze & drawer perturbations | 4-checkpoint geometry/contact/drawer verification + **375 mm-precision signed world-frame recovery vectors** (`recovery_reward.py`) |

<p align="center">
  <img src="figures/render_verification_grid.png" alt="4x4 Render verification grid across all four Physical AI pillars at Tier 1 and Tier 5 comparing raw RGB and Set-of-Mark annotated views" width="92%">
</p>
<p align="center">
  <img src="figures/validator_funnel.png" alt="Scene validation acceptance funnel: 500 of 613 evaluation attempts accepted and 1,500 of 1,808 adaptation SFT attempts accepted" width="68%">
</p>

---

## Empirical Evaluation: Visual Grounding Gap & Shortcut Audit

Every model evaluation is reported separately across diagnostic probes, constrained-logit GPU benchmarks, and strict structured-JSON CircularEval pilots so silent failures stay visible rather than averaged away.

### A. Visual Grounding Gap (`A - B`) & Qwen2.5-VL-3B Derivation QLoRA (500 Held-Out Scenes)

| Input Condition | Seeded Chance | CPU Diagnostic Probe | Qwen2.5-VL-3B (Base, L4) | Qwen2.5-VL-3B (120-step NF4 QLoRA) |
| :--- | :---: | :---: | :---: | :---: |
| **A · Raw Camera Views** | 25.2% | **80.0%** | 27.4% | **40.0%** *(+12.6 pp, 95% CI [+8.2, +17.0])* |
| **B · Caption-Only Control** | 25.2% | 42.8% | 30.4% | — |
| **C0 / C1 · Set-of-Mark Overlays** | 25.2% | 76.4% | 24.6% | **42.6%** *(+18.0 pp, 95% CI [+13.2, +22.8])* |
| **Visual Grounding Gap (`A - B`)** | 0.0 pp | **+37.2 pp** *([+32.8, +41.4])* | −3.0 pp *([−6.4, +0.4])* | — |

> **Key Finding: Catching Majority-Label Silent Failure (`stack_shortcut_audit.json`)**
> 4-bit QLoRA raised pooled Qwen2.5-VL-3B accuracy by **+18.0 pp**, but our automated shortcut audit showed where that gain came from: **both tuned visual conditions predicted the majority `≤ 20 mm` stack label on 125/125 stack scenes** (matching 101/125 ground-truth labels), while accuracy across the remaining 375 non-stack scenes barely moved (`109 → 112` on SoM; `100 → 99` on Raw). Seeing a headline accuracy jump hide a class-prior shortcut is what motivated the Counterfactual Proof Edition, with locked minimal pairs, nuisance controls, and CircularEval option rotations.

<p align="center">
  <img src="figures/vlm_pillar_tier_heatmap.png" alt="Four-Pillar by Five-Tier Physical AI Performance Heatmap comparing CPU Probe Raw, CPU Probe Caption-Only, Qwen2.5-VL-3B Base SoM, and Qwen2.5-VL-3B 4-Bit QLoRA SoM exposing 125/125 Stack Majority-Class Collapse" width="98%">
</p>

<details>
<summary>View 95% Paired Bootstrap Confidence Interval &amp; Per-Tier Line Plots</summary>
<p align="center">
  <img src="figures/sft_overlay_contrast.png" alt="Qwen2.5-VL-3B Base vs Derivation QLoRA accuracy contrast on raw and marked views with 95% paired bootstrap intervals" width="48%">
  <img src="figures/qwen_accuracy_by_tier.png" alt="Qwen2.5-VL-3B held-out accuracy across all four pillars and five nominal difficulty tiers revealing the stack majority-class shortcut" width="48%">
</p>
</details>

### B. Two-Model Counterfactual Proof Pilot (`CircularEval` · `n=7` Scenes · 4 Cyclic Option Shifts · 84 Requests Each)

<p align="center">
  <img src="figures/circulareval_diagnostic_dashboard.png" alt="Two-Model Counterfactual Proof Pilot CircularEval Diagnostic Dashboard comparing Qwen2.5-VL-3B-Instruct and SmolVLM2-2.2B across Strict JSON Validity, Post-Fence Validity, Post-Fence Accuracy, and 0/7 All-4-Rotations Robustness" width="94%">
</p>

| Model (Precision) | Modality | Strict JSON Valid | Post-Fence Valid | Post-Fence Accuracy | All 4 Option Rotations Correct |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Qwen2.5-VL-3B-Instruct** *(4-bit NF4)* | Camera Views | 0 / 28 | 28 / 28 | 12 / 28 *(42.9%)* | **0 / 7** |
| **Qwen2.5-VL-3B-Instruct** *(4-bit NF4)* | 2D Blueprint | 0 / 28 | 28 / 28 | 13 / 28 *(46.4%)* | **0 / 7** |
| **Qwen2.5-VL-3B-Instruct** *(4-bit NF4)* | Question-Only | 0 / 28 | 28 / 28 | 11 / 28 *(39.3%)* | **0 / 7** |
| **SmolVLM2-2.2B** *(BF16)* | Camera Views | 0 / 28 | 0 / 28 | 0 / 28 *(0.0%)* | **0 / 7** |
| **SmolVLM2-2.2B** *(BF16)* | 2D Blueprint | 1 / 28 | 1 / 28 | 0 / 28 *(0.0%)* | **0 / 7** |
| **SmolVLM2-2.2B** *(BF16)* | Question-Only | 0 / 28 | 0 / 28 | 0 / 28 *(0.0%)* | **0 / 7** |

*Neither open-weight VLM solved a single proof scene consistently across all four option rotations. Without placement-bias checks (`CircularEval`), strict schema scoring, and counterfactual geometry, single-pass accuracy hides that failure.*

---

## Multi-Domain Enterprise Physical AI Use Cases

The same verification and generation modules apply to **five enterprise Physical AI workflows**. Each row separates what runs and passes today from what a production rollout would swap in:

| Enterprise Use Case | Core PhysioLogic-3D Modules | Verified Deliverable Today | Production Extension Path |
| :--- | :--- | :--- | :--- |
| **1. Humanoid & Vicon MoCap Calibration Auditing** | `validator/sensor_geometry.py`, `validator/gates.py` (`G1–G4`), `validator/mutation_audit.py` (`G7`) | Independent 3D optical depth back-projection checking simulator poses (`1,242` checks + `20/20` fault canaries: reflected basis, swapped depth, erased masks) | Ingest live RGB-D + ROS2 TF / Vicon rigid-body clusters for automated teleoperation capture QA |
| **2. Robotic Manipulation Affordance & Grasp QA** | `generator/scene_composer.py`, `generator/physics_verifier.py`, `generator/som_renderer.py`, `audit_dataset.py` | `2,000` audited 4-pillar tabletop scenes (`46/46` gates) with jaw clearance, 1 s stack counterfactuals & SoM overlays | Swap sphere/box primitives for 6-DoF mesh/ICP verifiers & Isaac Sim industrial SKUs |
| **3. World Model & VLA Pre-Deployment Safety Gating** | `proof/generate.py`, `evaluator/proof_eval.py`, `evaluator/audit_qwen_stack.py` | Tri-modality counterfactual & occlusion abstention gate (`CANNOT_DETERMINE`), 4-shift `CircularEval`, ECE & majority-collapse auditing | Scale to `500+` private clusters in CI/CD to gate frontier VLA / World Model checkpoint merges |
| **4. Closed-Loop RLVR Post-Training Recovery Factory** | `export_recovery.py`, `audit_recovery.py`, `recovery_reward.py` | Seed-isolated `1,500`-row SFT/RLVR corpus (`30/30` checks) with `375` mm-precision signed recovery vectors & deterministic bounded Euclidean reward | Plug `recovery_reward.py` into GRPO/RLVR loops and re-execute predicted corrections inside MuJoCo |
| **5. Zero-Contamination Private Benchmark-as-a-Service** | `proof/generate.py`, `judges/run_offline_check.py`, `judges/harbor_sample/` | Fresh seed-rotated private packs regenerated in `47.96 s` on Colab CPU (`29.76 s` Docker CPU) + **Harbor 0.25.0** verified task bundles (`Oracle 1.0 / No-Op 0.0`) | Scheduled quarterly private seed rotation with cryptographic manifests & automated Harbor VLM runners |

---

## Zero-Docker Google Colab Live Demo (No Local GPU Needed)

You do **not** need Docker, a local GPU, or Linux OpenGL drivers to reproduce or demo PhysioLogic-3D.

### Option 1: Live Proof Generation, 20/20 Mutation Audit & Interactive Web Demo (FREE Colab CPU)
1. Click **[Open in Google Colab: Live Proof Lab & Demo](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb)** (`REPO_URL` is pre-configured to `https://github.com/RHUDHRESH/physiologic-3d.git`).
2. Press **Runtime → Run all** (or run Cells 1–4 sequentially):
   - **Cell 1** (~15 s): Clones the repo and installs headless `libosmesa6` + Python deps.
   - **Cell 2** (~48 s on Colab Free CPU): Regenerates the **40-case seed-42 Proof Pack**, runs all **7 independent verification gates (`1,242` checks)**, and kills **20/20 adversarial corruptions** live.
   - **Cell 3**: Renders `Base` / `Critical Flip` / `Nuisance Keep` / `Occluded` 3D views + 2D blueprints inline.
   - **Cell 4**: Launches the **FastAPI Geometry Proof Lab + 5-Chapter Judge Showcase** with a live public HTTPS link (`https://<random>.trycloudflare.com/showcase` and `/`).
3. *(Optional)* Toggle `LAUNCH_GRADIO_EXPLORER = True` in **Cell 5** to open the **Gradio 4-Pillar Explorer** (`share=True`).

### Option 2: Live GPU VLM Inference & 4-Bit NF4 QLoRA Fine-Tuning (Colab T4 / L4 GPU)
1. Click **[Open in Google Colab: GPU VLM Eval & QLoRA](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_GPU_VLM_Eval_and_QLoRA.ipynb)** and switch to **Runtime → T4 GPU**.
2. Set `RUN_VLM = True` (and optionally `RUN_QLORA = True`) to run live Qwen2.5-VL-3B evaluation, derivation QLoRA adaptation, and stack shortcut auditing directly on Colab GPU.

### Option 3: One-Command Native Python CPU Replay (Linux / CI with OSMesa)
```bash
python -m pip install -r requirements-colab-demo.txt
MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python -m judges.run_offline_check --output judge-output
# Expected output (~30–48 s): ALL APPLICABLE GATES & 20/20 MUTANTS PASSED
```

> **Artifact Availability & Deterministic Regeneration**: To keep this repository lightweight (< 45 MB, fast to clone on Colab), large binary artifacts (`*.parquet` 4-pillar splits and raw `*.npy` depth/segmentation arrays) are excluded from git. Running `judges.run_offline_check` regenerates all 40 proof cases + `.npy` sensor arrays in **47.96 s on Colab CPU** (`29.76 s` in Docker CPU), and `generate_benchmark.py --seed 42 --num-tasks 500 --split both` / `export_recovery.py` deterministically regenerate the full 2,000-scene Parquet splits. Verified environments: Docker CPU (`Python 3.12`, `mujoco 3.3.7`) and Google Colab Free CPU (`Python 3.13`, `mujoco 3.17.0`).

### Option 4: Static Interactive Showcase & 10-Slide Web Pitch Deck (Live on GitHub Pages)
- **[Live 5-Chapter Interactive Judge Showcase](https://rhudhresh.github.io/physiologic-3d/)** (`site/index.html`)
- **[Live 10-Slide Interactive HTML Pitch Deck](https://rhudhresh.github.io/physiologic-3d/deck.html)** (`site/deck.html`, with keyboard navigation & speaker notes toggle `N`)

---

## 90-Second Live Hackathon Demo Script (Step-by-Step)

1. **`0:00–0:20` · Seeded Dual-Modality Synthesis**: Open the **Geometry Proof Lab** (`/`), enter **Seed `42`**, and click **Generate & verify**. Point to the paired **Exocentric + Wrist 3D camera views** next to the **2D Plan/Elevation Blueprint**.
2. **`0:20–0:45` · Minimal-Pair Flip & Nuisance Invariance**: Click **Base**, then **Reveal reference answer** (`B`). Switch to **Critical flip** (`A`): one wrist-pose chirality edit flips the answer while the question and choices stay locked. Switch to **Nuisance keep** (`B`): lighting shifts, geometry stays fixed, and the answer stays `B`. Expand **Compare all four cases side by side**.
3. **`0:45–1:00` · Certified Epistemic Abstention**: Click **Occluded**. Point out **0 visible pixels** for Marker A in both cameras inside the measurement panel. The verifier replays a counterworld with the opposite hidden height order, confirms byte-identical public views, and locks the answer to **`CANNOT_DETERMINE`**.
4. **`1:00–1:30` · Independent Optical Verifier + Live 20/20 Corruption Audit**: Click **Run corruption audit** to inject 20 faults live (zero gravity, depth buffer swap, reflected camera basis, erased segmentation mask, altered prompt) and watch the validator catch **20/20**. End on **`/showcase`** Chapter 2 with the **Qwen2.5-VL-3B Stack Shortcut Audit** and **Harbor 0.25.0 Oracle `1.0` / No-Op `0.0`** report.

---

## Physical AI & Innodata Data Engineering Alignment

PhysioLogic-3D is built around Innodata's **Physical AI** and **Robotics Data Engineering** premise (*"Physical AI starts with data, not models"*):

- **Optical 3D ground truth instead of 2D pixel heuristics**: Similar to auditing robot kinematics with an external optical tracker (such as Vicon), Gate `G2` back-projects calibrated **axial metric depth**, **integer instance segmentation**, and **camera intrinsics** to cross-check internal physics state (`G1`).
- **Embodied perception and manipulation affordances**: Scenes pair **exocentric and egocentric wrist-camera RGB** with **3D frame chirality/handedness**, **contact dynamics**, **grasp affordance and clearance**, and **multi-checkpoint manipulation trajectories**.
- **Integrity by construction and reproducible packaging**: Deterministic **seed-driven procedural generation** (**zero benchmark contamination**), **dual-timestep MuJoCo replay**, **20/20 adversarial mutation testing**, and **Harbor 0.25.0** task bundles (`task.toml`, `instruction.md`, `tests/`, `solution/`, `Oracle = 1.0` / `No-Op = 0.0`).
- **Closed-loop evaluation and RLVR post-training**: **Beyond-the-Caption visual grounding gap (`A - B`)**, **minimal-pair counterfactuals**, **Set-of-Mark (SoM)** overlays, **CircularEval placement-bias checks**, **epistemic abstention (`CANNOT_DETERMINE`)**, **majority-shortcut auditing**, **Expected Calibration Error (ECE)**, and **seed-isolated mm-precision signed recovery vectors** for **4-bit NF4 QLoRA / RLVR** post-training.

---

## Repository Structure

```text
.
├── notebooks/
│   ├── Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb   # Zero-Docker Colab CPU live demo, 7-gate proof & 20/20 audit
│   └── Colab_GPU_VLM_Eval_and_QLoRA.ipynb              # Colab T4/L4 GPU VLM evaluation, CircularEval & 4-bit NF4 QLoRA
├── site/
│   ├── index.html                                      # Static GitHub Pages 5-Chapter Interactive Judge Showcase
│   └── deck.html                                       # Static GitHub Pages 10-Slide Interactive HTML Pitch Deck
├── proof/                      # Minimal-pair counterfactual triplet & dual-world occlusion MuJoCo generator + optical renderer
├── validator/                  # 7-gate independent verifier (G1-G7), depth sphere-fit back-projection & 20-mutant audit
├── generator/                  # 4-pillar Physical AI scene composer, MuJoCo physics verifier & Set-of-Mark renderer
├── evaluator/                  # Paired ablation harness, CircularEval proof protocol, Qwen/SmolVLM & QLoRA scripts
├── demo/                       # FastAPI Geometry Proof Lab + 5-Chapter Rubric Judge Showcase
├── judges/                     # Offline judge verifier CLI + Harbor 0.25.0 verified sample tasks & reports
├── results/                    # Machine-readable gate, mutation, Harbor, CPU probe, Qwen3B & SmolVLM2 audit reports
├── figures/                    # Verification grids, funnels & VLM diagnostic plots
├── demo-review/                # Verified desktop & mobile screenshots of the live interactive demos
├── docs/                       # Technical explanation, validation evidence, recovery corpus, literature & deck outline
├── tests/                      # Automated unit tests for factory, proof validator, protocol, reward & demo API
├── app_gradio.py               # Interactive Gradio 4-Pillar Physical AI scene & prediction explorer
├── JUDGES_START_HERE.md        # Concise judge quickstart & verification checklist
├── PROOF_EDITION_REPORT.md     # Geometric Proof Edition technical report & open bounds
├── SUBMISSION_REPORT.md        # Four-Pillar benchmark & Qwen2.5-VL-3B QLoRA technical report
├── LICENSE                     # MIT open-source license
└── CITATION.cff                # Structured academic citation metadata
```

---

## Additional Documentation & Reproducibility

- **[Judge Quickstart (`JUDGES_START_HERE.md`)](JUDGES_START_HERE.md)**: Zero-Docker Colab and native CPU replay, Harbor 0.25.0 oracle/no-op verification, and evidence index.
- **[Validation Evidence (`docs/VALIDATION_EVIDENCE.md`)](docs/VALIDATION_EVIDENCE.md)**: Exact assertion counts (`1,242` passed subchecks across `G1–G6`), depth sphere-fit formulation, and `20/20` mutation table.
- **[Technical Explanation (`docs/TECHNICAL_EXPLANATION.md`)](docs/TECHNICAL_EXPLANATION.md)**: Dual-route verification architecture and scope boundaries.
- **[Proof Edition Report (`PROOF_EDITION_REPORT.md`)](PROOF_EDITION_REPORT.md)** & **[Four-Pillar Report (`SUBMISSION_REPORT.md`)](SUBMISSION_REPORT.md)**: Full experimental findings, bootstrap confidence intervals, and scientific limits.
- **[10-Slide Pitch Deck Outline (`docs/JUDGE_DECK_OUTLINE.md`)](docs/JUDGE_DECK_OUTLINE.md)** & **[Live Interactive Deck](https://rhudhresh.github.io/physiologic-3d/deck.html)**: Presentation walkthrough and live interactive slides.
