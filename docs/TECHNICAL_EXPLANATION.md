# PhysioLogic-3D proof: technical explanation

## 1. Scope and task families

The proof mini-batch tests whether an answer changes when the queried geometry changes. It has two settled-scene queries: egocentric ordering along the wrist camera’s horizontal axis, and vertical ordering in the world frame. These are recoverable geometric relations. The proof does not certify general 6-DoF grasp planning, dynamic stack stability, or rollout recovery. The four-pillar legacy benchmark remains an independent artifact with separate datasets and results.

## 2. Scene state, counterfactuals, and paired views

The generator settles MuJoCo scenes under gravity and derives camera images and an orthographic engineering blueprint from the settled state. A triplet shares question text and options across three cases. A critical edit changes one task-relevant physical parameter and must flip the verified answer. An appearance-only change must preserve the original answer without changing the queried geometry. Random seeds fix construction and accepted cases; portability of exact 3D raster bytes can depend on the rendering backend.

Occlusion cases ask whether the visual evidence is sufficient. The generator seeks pairs with different underlying correct physical relations but the same disclosed view. On this slice, the answer concerns evidence sufficiency. An opaque occluder does not make the underlying simulation state undefined.

## 3. What the gates can establish

Two labels that share a metadata field are not independent checks. The physics route computes the designated relation from settled geometry and tests timestep stability. The sensor route reads saved depth and segmentation, projects sensor evidence into the required frame, and reconstructs the supported ordering. It does not infer arbitrary object centers or dynamics from visible pixels. For occluded cases, a zero visible target and the alternate hidden state test evidence insufficiency rather than reconstruction of a target that the model cannot see.

The gate and mutation reports are the source of truth for which invariants were exercised, which were inapplicable, and which perturbations were detected. The mutation audit first requires an accepted clean baseline. Each corruption is applied and checked against its named invariant. A perfect score on this known suite cannot establish sensitivity to untested corruptions. See [validation evidence](VALIDATION_EVIDENCE.md) for actual denominators, methods, and caveats.

## 4. Evaluation and calibration

An evaluated model should get exactly one input condition: camera render, paired blueprint, or question and options alone. None receives task metadata, labels, sensor arrays or checker traces. Use the same accepted cases in all three conditions. For option-order controls, apply an explicit permutation and invert it before scoring. Retain failed parses and abstentions rather than silently dropping them.

Accuracy measures correct answers per item. Strict triplet consistency requires all three answers to be correct. Change and preservation rates should contain their eligibility denominators. Shortcut capture counts errors matching pre-registered heuristic answers, when such an answer exists. A process-state mismatch despite a correct final answer is reported only where the task has a verifiable state and the model supplied a usable state. Expected calibration error uses confidence bins over eligible responses; confident mistakes are a separate diagnostic. Uncertainty resampling must keep triplets together. A camera-minus-blind difference quantifies a change of input; it cannot identify an internal captioning mechanism or cleanly separate camera difficulty from everything changed by the blueprint.

Harbor 0.25.0 sample tasks test packaging and binary verifier behavior. A no-op writes no answer file. The oracle writes the committed answer. These tests do not exercise visual perception and do not substitute for measurements from a model.

## 5. Artifacts, limits, and reproduction

Use the [judge quickstart](../JUDGES_START_HERE.md) for build commands and retained outputs. The root Dockerfile installs only the CPU proof dependencies, then runs a generation step, deterministic gates and the mutation suite. The proof paths are separate from the legacy Parquet splits, the legacy model outputs and adapter checkpoints. The [deck outline](JUDGE_DECK_OUTLINE.md) uses this same five-part organization; official participant-guide section names and slide templates are not assumed.
