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

Use the [judge quickstart](../JUDGES_START_HERE.md) for zero-Docker Colab, native Python CPU, and Docker reproduction commands. The root Dockerfile installs only the CPU proof dependencies, then runs generation, deterministic gates, and the 20-mutant audit. The proof paths are kept separate from the four-pillar Parquet splits and model outputs.

## 6. Reused components, model choices, and declared tools

- **Physics & rendering**: MuJoCo (`3.3.7` Docker CPU / `3.17.0` Colab CPU) with headless OSMesa (`libosmesa6`, `PyOpenGL`), Pillow, NumPy, and Matplotlib.
- **Evaluated models & training stack**: `Qwen/Qwen2.5-VL-3B-Instruct` (4-bit NF4 via `bitsandbytes`, `transformers`, `peft`, `accelerate`), `HuggingFaceTB/SmolVLM2-2.2B-Instruct` (BF16), and a `scikit-learn` TF-IDF + pixel-feature logistic diagnostic probe.
- **Verification & delivery interfaces**: Harbor `0.25.0` task packaging (`judges/harbor_sample/`), FastAPI + Uvicorn live Proof Lab (`demo/server.py`), Gradio 4-pillar explorer (`app_gradio.py`), and GitHub Actions CI (`.github/workflows/ci.yml`).
- **Development tools**: Standard Python 3.12/3.13 toolchain, `unittest`, `git`, Google Colab, and AI coding assistants used for drafting, refactoring, test hardening, and documentation review; all ground-truth task labels, optical reconstructions, and evaluation metrics are computed deterministically by code without LLM judging.

## 7. Failure cases and documented fixes

1. **Majority-class collapse after QLoRA tuning**: On the 500-scene four-pillar benchmark, 120-step NF4 QLoRA raised Qwen2.5-VL-3B pooled accuracy by +18.0 pp (`24.6%` to `42.6%` on Set-of-Mark). Auditing per-pillar predictions (`results/qwen3b_constrained/stack_shortcut_audit.json`) revealed that both tuned visual conditions predicted the `<= 20 mm` majority stack label on `125/125` stack scenes while non-stack accuracy stayed flat (`109` to `112` on SoM; `100` to `99` on Raw). **Fix**: Built the balanced Counterfactual Proof Edition (`proof/`) with locked-prompt `base`/`critical_flip`/`nuisance_keep` triplets and 4-way cyclic option rotations (`CircularEval`) so class-prior collapse cannot inflate scores.
2. **Markdown-fenced JSON output fragility**: In the structured proof pilot, Qwen2.5-VL-3B wrapped all `84/84` JSON responses in outer Markdown code fences, yielding `0/28` strict JSON validity. **Fix**: Separated strict schema scoring (`model_metrics.json`) from a post-hoc single outer-fence sensitivity audit (`evaluator/audit_proof_format.py`, `fence_sensitivity.json`) so formatting failures and geometric reasoning errors are reported independently.
3. **Candidate scene rejections during generation**: In the four-pillar benchmark, `113/613` eval attempts and `308/1,808` SFT attempts failed visibility, stability, or separation gates (`figures/validator_funnel.png`) and were rejected automatically before release.
4. **Docker network-namespace restriction**: On the original container test host, `--network=none` failed at container startup even on an unmodified Python image. **Fix**: Recorded `--network=host` transparently in `judges/container_verification.json` and `judges/harbor_verification.json` (zero runtime API calls) and added verified GitHub Actions CI + zero-Docker Google Colab replay (`47.96 s`).
