# Proof-pack evaluation protocol

This evaluator tests changes in visual input and option order on the PhysioLogic-3D proof pack. It is separate from the original 500-task benchmark evaluator and its GPU run. The input is a directory of proof cases. Real model evaluation is opt-in; the default runner exercises the scoring protocol without calling a model.

## Inputs and response contract

The three conditions share the same rendered prompt, choice set, and neutral intermediate-state query. The visual condition adds only `view_3d_multiview.png`, the blueprint condition adds only `view_2d_blueprint.png`, and the blind condition adds zero image bytes. The final answer, called shots, process-state truth, case IDs, interaction variant and native depth/segmentation evidence stay outside model inputs. Every occluded case must share its canonical blind prompt and candidate vocabulary with at least one non-occluded case. This check rules out a direct occlusion marker in the prompt design; it does not show that every visual task is solvable or free of statistical priors.

Options are canonically sorted with `CANNOT_DETERMINE` last, then cyclically rotated. Each option occupies every displayed slot across a full cycle. A response letter is inverse-mapped to its original semantic choice before scoring. In a pilot, `--identity-only` uses only the zero shift of that canonical order. Intermediate marker IDs remain fixed under rotation. The response must be exactly one JSON object with these fields:

```json
{"ego_quadrant_or_contact_check":"A","final_answer":"B","confidence_0_to_100":80}
```

The intermediate check answers the separately stated scene question. It is an external, scorable report, not a measure of a model's private reasoning. `final_answer` accepts the displayed uppercase option letter or the literal `CANNOT_DETERMINE`; the latter receives credit only when the labeled abstention option is correct. Invalid structure, duplicate fields, non-finite confidence and ambiguous options do not receive accuracy credit. A null, malformed, or answerable-but-reported-unobservable intermediate state is missing for process comparison, even if the final answer is correct.

## Metrics and denominators

| Metric | Population and rule |
| --- | --- |
| Accuracy and coverage | All scheduled completed requests, including invalid JSON and abstentions; separate parsed, substantive-answer, and explicit-abstention rates. Tier strata follow supplied difficulty IDs. |
| Paired multimodal gain | Accuracy difference between the selected image condition and blind condition for identical cases and shifts. This is an input comparison, not a causal decomposition of a model's internal processing. |
| Called-shot capture | Fraction of answered incorrect requests that match the preregistered wrong shortcut or mirror option, among cases with an applicable called shot. The answered fraction among all eligible errors is reported separately. |
| Correct verdict, mismatched report (CVMR) | Wrong reported process state among correct final answers with both verified and comparable process states. A separate rate reports missing process outputs among correct final answers with verified state truth. |
| Occluded hallucination | Substantive answer among all occluded requests. Explicit abstention and invalid output are reported separately and their rates sum with hallucination to one. |
| Expected calibration error (ECE) | Absolute confidence–accuracy differences across ten fixed probability bins, weighted by population in each bin. The main ECE uses all valid confidences. The optional ≥80% cohort includes confident correct and incorrect answers. High-confidence error rates use explicitly labeled conditional and all-attempt denominators. |
| Permutation invariance | Same semantic outcome across all scheduled shifts among cases with valid JSON at every shift. Reports valid coverage and accuracy requiring every shift to be correct. |
| Triplet consistency | All base, critical edit and nuisance edit answers are correct, for a shared shift. |
| Flip reliability | Critical edit is correctly answered and produces the required change among triplets with a correct base answer. Invalid or abstaining critical answers count as failures. Unconditional critical-answer change is reported separately among two substantive answers. |
| False flip and nuisance invariance | Change and no-change rates between base and nuisance edit among pairs with two substantive answers. Comparable-pair coverage is reported separately. |
| Collapse | Identical predicted semantic option on all three scenes among triplets with three substantive answers. |

Use the triplet-cluster 95% bootstrap interval as the primary interval. It retains all sibling variants and cyclic shifts when resampling a triplet; standalone occluded cases are independent clusters. Intervals are unavailable if fewer than two eligible clusters contribute. Row-wise Wilson intervals are also exported for bounded proportions, labeled `wilson_naive_*` because they ignore within-triplet dependence. Small pilots have weak interval resolution and do not establish a general benchmark ranking.

## Reproduce

From the project root:

```sh
python -m unittest discover -s tests -p 'test_proof_eval.py' -v
python -m evaluator.proof_eval --cases results/proof_seed42_release --output results/proof_evaluation
python -m evaluator.proof_eval --check-backends
```

The oracle uses verified answer and process fields to exercise rotation, parsing and metric code. The no-response control passes an empty response through the same parser. Both run on the actual proof pack but their results are protocol controls, not inferred model performance. The full release controls are in `results/proof_evaluation/protocol_controls.json`.

A separately authorized CUDA runtime can run a genuinely measured, bounded pilot:

```sh
python -m evaluator.proof_eval --cases results/proof_seed42_release \
  --output results/proof_qwen_pilot --backend local-qwen \
  --model Qwen/Qwen2.5-VL-3B-Instruct --limit-clusters 2 --limit-occluded 1 \
  --identity-only --max-calls 21
```

Omit `--identity-only` and deliberately raise the cap to `84` for the complete four-shift version of that pilot. To use SmolVLM2 on the same cases and four shifts, install `num2words==0.5.14`, cache the public checkpoint from Hugging Face, and run:

```sh
python -m evaluator.proof_eval --cases results/proof_seed42_release \
  --output results/proof_smolvlm_pilot --backend local-smolvlm \
  --model HuggingFaceTB/SmolVLM2-2.2B-Instruct \
  --revision be92141c8d0ceb98596a923c308ac2bbb4a7c466 \
  --limit-clusters 2 --limit-occluded 1 --max-calls 84
```

Both local backends use greedy generation capped at 160 new tokens. Run `python -m evaluator.audit_proof_format --cases results/proof_seed42_release --run results/proof_smolvlm_pilot` to rescore the same raw responses after removing at most one outer Markdown JSON fence. This is a format-sensitivity analysis, not a replacement for strict scoring. The `openai` backend requires an explicit compatible vision model and `OPENAI_API_KEY`. Checking credential presence does not call any provider. Only real inference writes raw responses to `predictions.jsonl` in the selected proof output directory; legacy results files are unchanged. Reusing that exact output and configuration verifies saved scores against their raw responses before resuming missing requests. The completed run writes `model_metrics.json`; an interrupted run retains its raw predictions and manifest without reporting partial scores as if complete.
