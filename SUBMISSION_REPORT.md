# PhysioLogic-3D: What do paired camera views add to physical reasoning?

A camera view can preserve physical cues that a description leaves out. PhysioLogic-3D tests the contribution of those cues by holding the question, answer choices and scene fixed while changing the model input. On the 500 held-out tasks, a lightweight classifier scored 80.0% with raw views and 42.8% with an object-inventory caption. Marked views scored 76.4%, below raw views for the same classifier. The pixels helped this probe. In a separate Qwen2.5-VL-3B experiment, derivation fine-tuning increased pooled accuracy but both tuned visual conditions predicted the same majority verdict on every stack item. The improvement therefore does not establish better visual grounding.

## Benchmark design

[VisuLogic](https://visulogic-benchmark.github.io/VisuLogic/) motivates image-dependent reasoning tasks, while [Innodata's *Beyond the Caption*](https://innodata.com/visual-reasoning-vlm-benchmark/) describes a separate procedural design for testing theories of visual failure. Their datasets and chance baselines differ. The present study extends the input comparison to rendered physical scenes. Similar vision and caption-only accuracy can indicate little measured advantage from the images under this protocol; it cannot reveal whether a model internally converts its vision input to a caption.

A seed and difficulty tier determine the camera pose, object placement or physical perturbation. The factory checks the answer using MuJoCo geometry or state, then applies visibility and stability checks before accepting a task. The renderer saves paired exocentric and wrist-camera views and a marked version of the same views. The annotation follows the idea of [Set-of-Mark prompting](https://arxiv.org/abs/2310.11441), with visible-object IDs and projected pixel coordinates computed from rendered masks. The marks do not include hidden 3D state or the answer. Implementation and gate definitions are in [the factory documentation](generator/FACTORY.md).

| Task family | Label and difficulty | Scope of the physical check |
|---|---|---|
| Wrist frame | Dominant signed displacement axis in the wrist camera; vary camera rotation | Transform the relative center vector into camera coordinates; reject tied or visually inconsistent axes |
| Counterfactual stack | Beam displacement bin after prop removal; vary the cantilever overhang | Compare a one-second removal branch with a retained-prop control; reject near category boundaries |
| Grasp clearance | Count viable approaches; vary clutter, jaw clearance, requested occlusion and wrist yaw | Check sampled finger contacts and conservative obstacle clearance on fixed-height, table-aligned approaches; no arbitrary 6-DoF planner |
| Rollout failure | Earliest failed checkpoint; vary slip and other authored perturbations | Check geometry, contacts and drawer state at four checkpoints; no continuous contact or control claim |

![Paired RGB and Set-of-Mark render verification grid](figures/render_verification_grid.png)

Figure: Paired RGB and marked examples from the evaluation split. The bundle also includes a [portable grid](figures/render_verification_grid.png).

## Data acceptance and split checks

The benchmark contains 500 held-out scenes and 1,500 adaptation scenes, with 25 and 75 scenes per pillar-by-tier cell, respectively. The released dataset passes all 46 encoded checks, including schema, physical label consistency, exact packed-frame deduplication and adaptation-prompt uniqueness. Across the full adaptation prompts the 99th percentile of pairwise TF-IDF cosine similarity was 0.7027, below the 0.72 gate. Removing transcribed coordinates raised it to 0.7441, so the gate measures diversity of the full prompts rather than of the language with the scene references removed.

![Scene validation funnel by split](figures/validator_funnel.png)

Figure: Accepted scenes and rejected attempts by split. The evaluation kept 500 of 613 attempts; adaptation kept 1,500 of 1,808. Acceptance describes the stated gates and does not certify that people can solve every item from the pixels.

The adaptation targets are deterministic, first-person factual derivations. They can include exact reference measurements that are not recoverable from the pixels alone. The targets may be used for supervision but are excluded from the evaluation prompt. Exact RGB pairs and overlay pairs are disjoint by split; some isolated exocentric rollout panels recur, so single-camera independence is not established. Stack verdicts are uneven even with equal tier counts: 101 of 125 held-out stack scenes are in the at-most-20-mm bin. Interpret stack accuracy against semantic majority and per-verdict performance as well as uniform guessing.

## What the input ablation measured

Each condition uses the same question and choices. A uses raw camera views. B uses an inventory caption and no pixels; this is a narrow substitute and deliberately omits the geometric relations needed for many items. C0 uses the marked views with the base model. The Colab protocol adds raw and marked conditions after adaptation, A1 and C1, to estimate training effects at fixed input. An A-minus-B difference, termed the visual grounding gap, measures the relative advantage of the inputs for a given model on the paired tasks. An annotation comparison at fixed weights is C0 minus A; a training comparison at fixed marked input is C1 minus C0.

For the local probe, one logistic classifier was fitted jointly across input conditions on the adaptation split. It uses word TF-IDF and pooled color, layout and edge features from the available pixels. It predicts lexicographically sorted option ranks and maps them back to the original slots. This classifier is a diagnostic for signal and shortcut availability, not a proxy for Qwen's absolute accuracy. The control is a seeded uniform option draw.

| Input | CPU probe accuracy | Seeded random accuracy |
|---|---:|---:|
| Raw camera views (A) | 80.0% | 25.2% |
| Caption only (B) | 42.8% | 25.2% |
| Marked camera views (C0) | 76.4% | 25.2% |

Table: Accuracy on all 500 held-out scenes, pooled across pillars and tiers. Each condition scored the same items with full prediction coverage.

Raw views improved accuracy over captions by 37.2 percentage points (95% paired interval: 32.8 to 41.4). Marked views reduced accuracy relative to raw views by 3.6 points (95% paired interval: −5.6 to −1.6). Intervals resample paired tasks within pillar and tier and condition on the trained probe and benchmark design. The contrast does not identify why marking hurt this classifier; the overlay changes the pixel features it uses.

![CPU probe accuracy by condition, pillar and tier](figures/accuracy_by_tier.png)

Figure: Held-out accuracy of the CPU probe by condition, pillar and nominal difficulty tier. Tiers are design strata, not a common physical unit across pillars.

![CPU probe grasp accuracy by yaw and occlusion](figures/yaw_occlusion_accuracy.png)

Figure: Within the grasp pillar, wrist yaw and requested occlusion vary together on the same scenes. The grid shows descriptive CPU accuracy for raw views, captions and marked views on accepted scenes. It labels the sample size in each cell and suppresses cells with fewer than five tasks. It does not estimate a causal effect or a sharp threshold. Realized target occlusion is retained separately in scene diagnostics.

## Qwen training improved accuracy, mostly on the majority stack verdict

The L4 experiment used Qwen2.5-VL-3B-Instruct with 4-bit NF4 and 120 optimizer steps, supervising the answer letter followed by the factual derivation on marked adaptation views. The five evaluation conditions used the same questions and answer order, scoring the highest first-response logit among the four answer-letter tokens. This constrained rule produces no abstentions and differs from the notebook’s optional free-generation parser. The run took about 34 minutes on this L4, including base and tuned scoring, with about 12 minutes inside adapter training. This is not a Colab timing claim.

| Input | Base Qwen | Derivation QLoRA |
|---|---:|---:|
| Raw camera views | 27.4% | 40.0% |
| Caption only | 30.4% | Not run |
| Marked camera views | 24.6% | 42.6% |

Table: Constrained-answer accuracy on the same 500 held-out legacy scenes.

Base raw views did not show a clear advantage over the caption control (−3.0 percentage points, 95% paired interval −6.4 to +0.4). Training increased marked-view accuracy by 18.0 points (13.2 to 22.8) and raw-view accuracy by 12.6 points (8.2 to 17.0). The paired difference in gains was +5.4 points (1.0 to 9.8). These intervals quantify differences in task accuracy for this run, rather than variation across adaptation seeds.

![Qwen2.5-VL-3B Base vs Derivation QLoRA contrast](figures/sft_overlay_contrast.png)

Figure: Accuracy before and after the same derivation adapter, separated by visual input.

After tuning, both visual conditions predicted the at-most-20-mm stack verdict on all 125 stack items. This was correct for 101 cases, exactly the result of always choosing the semantic majority on that pillar. Marked-view accuracy on the other 375 items moved from 109 correct to 112; raw-view accuracy moved from 100 to 99. The pooled improvement therefore does not demonstrate better visual grounding or recovery on rare stack outcomes.

![Qwen2.5-VL-3B accuracy by tier and pillar](figures/qwen_accuracy_by_tier.png)

Figure: Qwen accuracy by condition across nominal tiers. The pronounced stack pattern motivates evaluating semantic balance and answer flips instead of selecting a failure threshold from these curves.

![Base Qwen2.5-VL-3B grasp accuracy by yaw and occlusion](figures/qwen_yaw_occlusion_accuracy.png)

Figure: Base Qwen accuracy across accepted grasp scenes, conditioned on the jointly varied yaw and requested occlusion settings.

## What remains untested

This run does not establish a frontier-model failure threshold, a causal advantage of derivation supervision over answer-only tuning, or an external Adaption score. The next decisive comparison balances semantic stack outcomes, holds option and prompt templates fixed across matched geometry edits, and crosses answer-only and derivation supervision with the same data and compute budget. A stronger geometry-aware caption and a human solvability check would further distinguish missing evidence from model error.

See [the README](README.md) for data verification, reproduction and Colab instructions, and [the figure manifest](figures/figure_manifest.json) for portable figure files and skipped analyses.
