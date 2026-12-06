# PhysioLogic-3D proof edition

The proof edition adds a separate benchmark where a checker can reconstruct the tested geometry from rendered depth and segmentation. It covers two tasks: ordering object centers along the wrist-camera right axis and ordering them by world height. The original four-pillar benchmark remains available alongside it. The proof does not extend to arbitrary 6-DoF grasping, continuous manipulation or independently reconstructing stack dynamics from pixels.

## What the package verifies

The released proof sample contains 12 matched triplets and four occluded cases. Each triplet holds the question and options fixed. A camera or pedestal edit changes the reference answer; a lighting change preserves it. In each occlusion case a second physical state reverses the latent answer while rendering the same public camera and blueprint evidence. This makes abstention the answer for those inputs. All applicable checks passed on release read-back.

The geometry check compares settled coordinates from two MuJoCo integration step sizes with sphere centers fitted by back-projecting native depth pixels through camera intrinsics. The checker uses RGB, segmentation, metric depth and calibration for the independent observation route; it does not read MuJoCo object positions on that route. The blueprint is generated from the same physical scene and exposes more geometry directly, so its comparison with RGB measures representation utility. It does not uniquely separate perception from reasoning.

The mutation suite applies one pre-registered corruption at a time to a clean passing fixture. All 20 corruptions were detected at the expected invariant. This assesses those registered fault classes; it is not a proof of checker completeness. The balance check is descriptive. Semantic class imbalance and a distractor that is excluded by the near-tie gate mean question-only accuracy need not equal uniform four-choice chance.

## Judge replay

The built OSMesa container regenerated the proof sample and ran the validator and mutation audit in 29.76 seconds of application time. That timing excludes image build and download. It used host networking because the workspace container runtime rejects `--network=none` before starting the application. The proof does not need API credentials; strict network-disabled launch was not verified here. In actual Harbor 0.25.0 jobs, each of the 12 exported tasks rewarded the oracle and none rewarded the no-op agent. This validates the submitted task verifier controls, not model competence.

## Seed-isolated recovery corpus

The new corpus contains 1,500 adaptation rows, including 375 rollout examples with full-precision signed world-frame recovery vectors in millimeters. All 30 checks passed on read-back; the corpus shares no scene seeds with either evaluation pack. Thirteen sampled scenes reproduced exactly on the pinned CPU renderer. The export preserves the factual completion and includes a deterministic local reward helper. No model was trained on this corpus for the release.

## What the evaluation distinguishes

The structured protocol scores exact answers, recorded intermediate-state checks and confidence separately. It measures result changes on critical edits and on nuisance edits, bootstrap-resamples whole scene clusters, and reverses every evaluated cyclic option permutation before scoring. Process error among correct answers is reported only where the task and the response provide a comparable process state. Expected calibration error is computed over submitted confidence values; high-confidence error is a separate measurement. The protocol's deterministic oracle and no-answer controls measure wiring and cannot substitute for model results.

Base Qwen2.5-VL-3B generated 84 responses for a seven-scene pilot, crossing camera, blueprint and question-only inputs with four cyclic option shifts. All responses wrapped the requested JSON in a Markdown fence, so strict JSON coverage was zero. In a separate post-hoc sensitivity check, removing only the outer fence made all responses parseable. Accuracy was then 12/28 for camera, 13/28 for blueprint and 11/28 for question-only. No scene was correct under all four option shifts in any modality. The one occluded scene elicited explicit abstention in one of four shifts for each image condition. These repeated responses are not independent scenes, and the pilot cannot establish a representation advantage or an occlusion error rate for the full release.

SmolVLM2-2.2B ran the identical 84 requests. Only one response met the strict JSON contract, and its answer was wrong. Removing an outer Markdown fence did not change this model's results. Neither model solved a scene under every rotation in any modality. Since the models also differ in checkpoint size and precision (SmolVLM2 BF16, Qwen NF4), this is a matched workflow diagnostic rather than an architecture ranking.

The separate 500-scene legacy Qwen run used constrained answer logits rather than structured generation. Its pooled adaptation gain was largely explained by the majority stack verdict, motivating the proof edition's paired changes and option audits. It did not train on the new proof or recovery data.

| Research question | Tested in this release | What would change the conclusion |
| --- | --- | --- |
| Do rendered observations support a reproducible spatial label? | Tested on two geometric routes with independent reconstruction and registered mutations. | Extend to asymmetric primitives and independent pose estimation before claiming coverage of the legacy dynamical tasks. |
| Does a model preserve answers on nuisance changes while responding to physical changes? | Proof triplets make the comparison possible; the protocol controls reconcile. | Evaluate additional independent triplet clusters with the same model, options and images; compare strict triplet accuracy with per-item accuracy and paired change rates. |
| Is the evidence genuinely insufficient under occlusion? | Each archived occlusion pair includes two latent answers with equal saved public observations. | Confirm under additional renderer and prompt families, then report valid abstention and hallucination separately. |
| Does video or contact reasoning improve with recovery supervision? | A separate solver-exported recovery corpus enables training. | Train on that corpus and evaluate signed corrections and first-failure localization on untouched seeds; don't transfer a legacy adapter score to this new split. |

Table: Scope of the proof and remaining experiments.

Start with [the judge entrypoint](JUDGES_START_HERE.md), [the validation evidence](docs/VALIDATION_EVIDENCE.md), [the technical explanation](docs/TECHNICAL_EXPLANATION.md), and [the native proof contract](proof/README.md). Live zero-Docker Google Colab verification receipts are recorded in [results/colab_live_verification.json](results/colab_live_verification.json).
