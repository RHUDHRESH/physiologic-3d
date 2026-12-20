<div align="center">

# PhysioLogic-3D

**[Model findings and controlled retests](release/MODEL-FINDINGS.md)** · [Heatmap and calibration](release/camera-proof/reference-heatmap.png) · [End-of-run report](release/camera-proof/model-findings.png)

**[Open the visual editor](https://physiologic-3d.vercel.app/camera#design)** · [Interactive benchmark](https://physiologic-3d.vercel.app/camera#benchmark) · [72 decisions with raw replies, images and scoring](site/study-v2/README.md) · [Camera lab walkthrough](release/CAMERA-LAB.md)

**Design a test.** Choose **Relative height**, enter 4 triplets and select **Cube** as the marker shape. Adjust the pillars and cameras in the preview. Open **Review test**, select one scoring goal and check the models to evaluate. You can set an optional percentage target before confirming.

**Compare flip consistency.** Every triplet contains an original, a change that flips the answer and a lighting change that keeps it. Select a model’s gap to inspect the contributing triplets. [Per-model gap report](release/CAMERA-LAB.md#flip-consistency-gap-by-model) · [CSV](release/camera-proof/flip-consistency.csv)

**Inspect a score.** Open the [benchmark](https://physiologic-3d.vercel.app/camera#benchmark), expand the heatmap and select a square for its images and individual answers. In the 18-scene camera study, Sonnet 4.6 answered 2/6 wrist-order scenes correctly. Astra used a different direct-session protocol. [Full-screen comparison](release/camera-proof/reference-heatmap.png) · [Underlying scenes](release/camera-proof/reference-tile.png).

Each batch tests one goal with 1–3 cameras and 1–100 triplets. Visible height tests support two or three markers of one shape, all balls, cubes or cylinders. Wrist order, occlusion and experimental pillar width use two balls. The recorded study below covers the original two-ball scenes.

**All three API models picked a side on the same 16.748 mm wrist comparison under both lighting conditions.** The specified tie band is 25 mm. A separate [PNG audit](site/study-v2/pixel-audit.json) recovered 18/18 reference answers using the saved camera calibration. This small study contains six matched triplets.

**[Extend successes](https://physiologic-3d.vercel.app/camera#benchmark)** generates a separate challenge from each model’s fully correct triplets. See the [Haiku 5.5 report](site/extensions/haiku/README.md), [Sonnet 4.6 report](site/extensions/sonnet/README.md) and [Gemini 3 Flash report](site/extensions/gemini/README.md). The 27 follow-up replies cover 12 distinct images. The models qualified for different sets.

**[Browse the evidence on GitHub](site/findings/README.md)** · [Download the 58-file evidence ZIP](https://github.com/RHUDHRESH/physiologic-3d/raw/refs/heads/main/site/PhysioLogic-Evidence.zip) · [Build and verify locally](release/BUILD.md)

[12 model profiles and capability heatmaps](https://physiologic-3d.vercel.app/report#models) · [Inference experiments](https://physiologic-3d.vercel.app/report#inference) · [Download profile data](site/findings/profiles.csv)

Replaying four answer orders per scene raised Haiku 4.5 from 23/40 to 26/40 and left Sonnet 4.6 at 33/40. The vote needs four replies. [Inspect the 80 scene and model comparisons](site/findings/inference.csv).

**[Three measured vision failures and the next experiments](https://physiologic-3d.vercel.app/report)** · [Download the public evidence pack](https://physiologic-3d.vercel.app/PhysioLogic-Evidence.zip)

[Live factory](https://physiologic-3d.vercel.app/) · [Where the models missed](https://physiologic-3d.vercel.app/#results) · [GPT vision tests](https://physiologic-3d.vercel.app/#limits) · [Direct-agent recordings and verification](research/vision-limits/README.md)

**The factory can make a new test when the first one stops separating models.** Three direct agents each passed all nine pilot diagrams. On 15 harder images GPT‑6.3 Astra scored 13/15, then 12/15 with a fresh agent in reverse order. All five errors involved cable tracing. GPT‑6.2 Astra scored 15/15 twice and GPT‑6.1 Terra scored 9/15 and 12/15. These small, related diagrams form a separate experiment from the simulated camera runs.

**Across 12 simulated robot-camera sets, Gemini 3 Flash preview answered all three scenes correctly in 12 sets, Claude Sonnet 4.6 in 5 and Claude Haiku 4.5 in 3.**

[Open the judge report](https://physiologic-3d.vercel.app/#audit) · [Inspect the scores and raw replies](release/vision-audit.json) · [Reproduce the comparison](release/BUILD.md#reproduce-the-judge-report)

Each set asks the same question about the original scene, a physical change that flips the answer and a lighting change that keeps it. Across the sets with a correct original, Sonnet got 11/12 relights and 6/12 flips right, a **41.7 percentage point gap**. Gemini got 12/12 on each, and Haiku got 5/7 on each. The zero gaps hide very different performance.

The shared comparison uses one fixed option order, 36 visible and four occluded scenes, fresh Gemini replies and archived Claude replies. The scorer reads the raw answers and allows one Markdown fence. Strict JSON scores are reported separately. A simple pixel rule scored 39/40. These small, simulated tests leave general 3D reasoning and physical robot performance unresolved.

[Create a test](https://physiologic-3d.vercel.app/) · [Challenge the arena](https://physiologic-3d.vercel.app/#arena) · [Order robot camera tests](https://physiologic-3d.vercel.app/#order) · [Build locally](release/BUILD.md) · [Connect an MCP client](mcp/README.md)

Choose equipment, choose a question, then set the dimensions and limits. The factory builds test images, separate answers and labeled training data. The arm example checks geometry at sampled poses. It does not operate hardware.

![Arm setup and test controls](screenshots/factory/arm-studio.png)

The robot camera order desk builds a fresh batch of simulated room and wrist camera scenes to a buyer's settings: seed, sets of three scenes, hidden-marker scenes, difficulty and acceptance bars. Every reference answer is checked before the desk issues a certificate, a blind kit for the model team and a private answer key. A model can then be tested live or from a returned predictions file, and the verdict compares its revise, preserve and abstain rates with the bars. Open **Cameras**, then **Tests**, and see [the order guide](release/CAMERA-ORDER.md).

### Counterfactual Physical AI Visual Task Factory, Independent 3D Geometry Verifier & Anti-Shortcut VLM/VLA Evaluation Harness

**Innodata AI Hackathon 2026 | Track 2: Visual Task Factory | *Beyond the Caption* for Physical AI**

[![Live Production App](https://img.shields.io/badge/Live_App-Vercel_%2B_Cloud_Run_MuJoCo-0284C7?style=for-the-badge&logo=vercel&logoColor=white)](https://physiologic-3d.vercel.app)
[![Interactive Pitch Deck](https://img.shields.io/badge/Live_Pitch_Deck-10_Interactive_Slides-0EA5E9?style=for-the-badge)](https://physiologic-3d.vercel.app/deck)
[![Live Export API](https://img.shields.io/badge/Live_Export_API-JSONL_%7C_Harbor_%7C_Summary-0F766E?style=for-the-badge)](https://physiologic-3d.vercel.app/api/export?format=summary)
[![Open In Colab](https://img.shields.io/badge/Open_in_Colab-Zero--Docker_Proof_Lab-F9AB00?style=for-the-badge&logo=googlecolab&logoColor=white)](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb)
[![CI Verification](https://img.shields.io/github/actions/workflow/status/RHUDHRESH/physiologic-3d/ci.yml?style=for-the-badge&label=CI%20Proof%20%26%20Tests)](https://github.com/RHUDHRESH/physiologic-3d/actions/workflows/ci.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-15803D?style=for-the-badge)](LICENSE)

> **3,540 audited Physical AI rows · 120 verified seeds · 68,640/68,640 checks passed · 480/480 planted mistakes killed · Live 4-Model Frontier Arena & 4-Rotation CircularEval · Live 20/20 Cloud Run Verifier Attack · 4-Pillar Robotics & Interactive RLVR**

[Live App](https://physiologic-3d.vercel.app) · [The Factory in Pictures](#the-factory-in-pictures) · [Data Lab](#the-data-lab-every-picture-every-number-and-the-seed-behind-them) · [How It Works](#the-core-test-revise-preserve-or-abstain) · [Zero-Randomness Proof](#deterministic-engineering-and-testing-0-ai-generated) · [Frontier & Open-Model Evals](#our-evaluations-what-we-tested-and-what-we-caught) · [Innodata Rubric](#innodata-judging-rubric-alignment-100-mapped) · [Run in Colab](#run-it-yourself-zero-docker-google-colab) · [Files](#repository-structure-and-documentation)

</div>

## How this answers the brief

Challenge 02, Visual Task Factory: generate visual tasks, verify the answers independently, and use them to show where multimodal models succeed or struggle.

| The brief asks for | Where it is | Live feature |
|---|---|---|
| 1. A pipeline that generates synthetic images and visual questions | [`proof/generate.py`](proof/generate.py) builds MuJoCo scenes, renders two camera views and a blueprint, and writes the question and shuffled choices | Factory page ([`site/index.html`](site/index.html)): pick a seed, build a batch through [`api/mujoco.js`](api/mujoco.js) |
| 2. Verified answers to evaluate model responses | [`validator/gates.py`](validator/gates.py) re-checks every answer by physics replay at 2 ms and 1 ms and by an independent re-measurement from depth and segmentation ([`validator/sensor_geometry.py`](validator/sensor_geometry.py)); [`validator/mutation_audit.py`](validator/mutation_audit.py) plants mistakes to test the checker. Seed 42: 1,242 checks passed, 0 failed ([`results/proof_gate_report.json`](results/proof_gate_report.json)); 20 of 20 planted mistakes caught ([`results/proof_mutation_report.json`](results/proof_mutation_report.json)) | Check report and planted-mistake audit under every batch; "Recipe and rebuild" lists the fixed thresholds |
| 3. A testing framework that shows where models succeed or struggle | [`scripts/score_answers.py`](scripts/score_answers.py) scores any model's answers by variant, question family and triplet, with abstention on unanswerable puzzles; recorded runs in [`results/frontier_claude_sonnet46_40case/`](results/frontier_claude_sonnet46_40case/) and [`results/frontier_claude_haiku45_40case/`](results/frontier_claude_haiku45_40case/). Example: Claude Sonnet 4.6 with camera images scores 40/48 on base scenes but 25/48 when one thing changes so the answer flips ([`samples/seed42/scores/`](samples/seed42/scores/)) | "How real AI models score" on the example batch; "Ask model" on any puzzle |

| Scoring criterion | Evidence |
|---|---|
| Working implementation (25%) | Factory page and engine; local rebuild `MUJOCO_GL=egl python -m proof.generate --output out --seed 42 --triplets 12`; five downloads (test file without answers, answer key, full training file, Harbor bundle, summary) from [`site/modules/exports.js`](site/modules/exports.js) |
| Accuracy and validation (25%) | Gate and mutation reports above; [`docs/VALIDATION_EVIDENCE.md`](docs/VALIDATION_EVIDENCE.md); the scorer reproduces the stored accuracy of all four recorded model runs exactly ([`tests/test_score_and_hf.py`](tests/test_score_and_hf.py)) |
| Meaningful variation (20%) | Each scene comes as a triplet (original, one physical change that flips the answer, lighting-only change that keeps it) plus hidden-ball puzzles whose only right answer is CANNOT_DETERMINE; parameter spec in [`docs/DATA_SCIENTIST_GUIDE.md`](docs/DATA_SCIENTIST_GUIDE.md#3-parameter-spec); measured distributions in [`samples/seed42/hf/DATASET_CARD.md`](samples/seed42/hf/DATASET_CARD.md) |
| Originality and engineering (15%) | Answers checked by a second, independent method instead of the generator's own metadata; the checker is itself tested with planted mistakes; unanswerable puzzles are proved unanswerable by building a second scene with the opposite answer and identical pictures |
| Practical impact and clarity (15%) | Leak-checked test file and separate answer key, Hugging Face export with triplet-safe splits ([`scripts/to_hf_dataset.py`](scripts/to_hf_dataset.py)), Harbor tasks, and a [data scientist guide](docs/DATA_SCIENTIST_GUIDE.md) |

Submission checklist

- [x] Source code: this repository ([`proof/`](proof/), [`validator/`](validator/), [`evaluator/`](evaluator/), [`scripts/`](scripts/), [`site/`](site/))
- [x] Setup instructions: [Run it yourself](#run-it-yourself-zero-docker-google-colab), [`proof/README.md`](proof/README.md), [`JUDGES_START_HERE.md`](JUDGES_START_HERE.md)
- [x] Sample outputs: [`samples/seed42/`](samples/seed42/), the 40-puzzle pack [`results/proof_seed42_release/`](results/proof_seed42_release/), Harbor tasks [`judges/harbor_sample/`](judges/harbor_sample/)
- [x] Validation evidence: [`docs/VALIDATION_EVIDENCE.md`](docs/VALIDATION_EVIDENCE.md), [`results/proof_gate_report.json`](results/proof_gate_report.json), [`results/proof_mutation_report.json`](results/proof_mutation_report.json), [`tests/`](tests/)
- [x] Technical explanation: [`docs/TECHNICAL_EXPLANATION.md`](docs/TECHNICAL_EXPLANATION.md)

## The factory, in pictures

The live production app (**[physiologic-3d.vercel.app](https://physiologic-3d.vercel.app)**, source in [`site/`](site/)) connects directly to a private **Google Cloud Run MuJoCo physics engine** ([`demo/server.py`](demo/server.py)) via keyless **Vercel OIDC** and **7 live frontier VLMs** (Anthropic Claude 4.5/4.6/5.5 + Vertex AI Gemini 3). It opens straight onto the **Factory Floor** with real churned-out visual products, a live **Quick-Churn Production Line**, a **Hyper-Engineering Recipe Studio** (presets, live 25 mm margin gauge, live RGB contrast telemetry), **24 structured live data points & delta pills on every card**, a **Live 4-Model Head-to-Head Arena**, a **1-Click Live 20/20 Verifier Attack**, and an interactive **4-Pillar Tabletop Robotics & RLVR** station. Every number on these screens is read from verified repo files or computed live while you watch.

| | |
|---|---|
| <img src="docs/screenshots/factory-floor-datapoints.png" alt="Factory Floor product cards with live Counterfactual Delta Pills, per-card RGB/Blueprint/Depth/Seg/3D-Fit switcher, and 24 live telemetry data points with Copy JSON" width="100%"> | <img src="docs/screenshots/live-4model-arena.png" alt="Live 4-Model Head-to-Head Frontier Arena running Claude Sonnet 4.6, Claude Haiku 4.5, Claude Sonnet 5.5, and Vertex AI Gemini 3 Flash in parallel on a verified 3D scene" width="100%"> |
| **Product-First Factory Floor (24 Live Data Points per Card).** Every card shows live Counterfactual Delta Pills (`Δ PHYSICAL FLIP` / `Δ LIGHTING ONLY`), an inline `RGB · Blueprint · Depth · Seg · 3D Fit` switcher, all 24 structured telemetry points, and one-click `Copy JSON`. | **Live 4-Model Frontier Arena & 4-Rotation CircularEval.** Race Claude Sonnet 4.6, Haiku 4.5, Sonnet 5.5, and Vertex AI Gemini 3 Flash in parallel on any Seed-42 or freshly churned scene — here **2 of 4 frontier models fail live**. |
| <img src="docs/screenshots/live-20of20-attack.png" alt="1-Click Live 20/20 Adversarial Verifier Attack running on private Cloud Run MuJoCo showing all 20 injected corruptions killed with 0 escapes" width="100%"> | <img src="docs/screenshots/robotics-4pillar.png" alt="4-Pillar Tabletop Robotics station showing Exo-to-Ego Wrist, 1s Stack Contact Dynamics, Cluttered Grasp Clearance, and 4-Frame Rollout Failure with Raw RGB and Set-of-Mark toggles" width="100%"> |
| **1-Click Live 20/20 Verifier Attack on Cloud Run.** Click **Attack Verifier Live** on Verification to inject 20 real physics, depth, chirality, mask, and label corruptions on Cloud Run and watch **20/20 get killed live** (0 escaped). | **4-Pillar Tabletop Robotics, QLoRA Forensics & RLVR.** Browse all 20 representative scenes across 4 robotics pillars with `Raw RGB / Set-of-Mark` toggles, 4-frame rollout scrubbers, QLoRA shortcut forensics, and an interactive `recovery_reward.py` RLVR sandbox. |

<p align="center">
  <img src="docs/screenshots/tour.gif" alt="Short tour of the factory app: the welcome screen, the example batch overview, the Puzzles, Data, Models, Scale and Export pages, and the New batch panel with custom balls and stands" width="96%">
</p>

| | |
|---|---|
| <img src="docs/screenshots/explainer.png" alt="Opening screen: one question asked about three versions of a scene, plus a puzzle where the right answer is cannot tell" width="100%"> | <img src="docs/screenshots/example-batch.png" alt="Overview page of the example batch from seed 42: the four build steps, 40 puzzles, 1,242 checks passed, 20 of 20 planted mistakes caught, and the proof charts" width="100%"> |
| **Start here.** The same question is asked about three versions of a scene. One physical change flips the answer and a lighting change must not. A fourth puzzle hides a ball, so the only right answer is "cannot tell". | **Example batch, seed 42.** 40 puzzles, 1,242 checks passed, 0 failed, and 20 of 20 planted mistakes caught. The Export page has a test file with no answers, the answer key, a full training file, Harbor tasks and a summary with sha256 hashes, each with a line saying what it holds. |
| <img src="docs/screenshots/proof-charts.png" alt="Proof charts: closest call 49.0 mm against a 25 mm floor, picture-versus-physics gap 0.075 mm typical, checks per gate, planted mistakes caught per gate, answer balance" width="100%"> | <img src="docs/screenshots/puzzle-dialog.png" alt="One puzzle: two camera views, the question, the verified answer B, and the measurements that prove it" width="100%"> |
| **Proof the puzzles are fair.** The closest call is 49.0 mm against a 25 mm rejection floor. Pictures and physics agree to 0.075 mm typically and 0.103 mm at worst. Always giving the same answer scores at most 45%. | **One puzzle, opened.** It shows both cameras and the verified answer, plus the numbers behind it: pixels of each ball seen, distance from a tie, and the picture-vs-physics gap. You can walk around the scene, or send the puzzle to a model with "Ask model". |
| <img src="docs/screenshots/model-insights.png" alt="Model insights overview for Claude Sonnet 4.6 and Claude Haiku 4.5 by puzzle type, consistency and difficulty" width="100%"> | <img src="docs/screenshots/scale-study.png" alt="Scale study: 120 of 120 seeds passed, 0 of 68,640 checks failed, 480 of 480 planted mistakes caught" width="100%"> |
| **Where models get it wrong.** Each puzzle was asked 4 times, with the choices in a new order each time. Claude Sonnet 4.6 is right on 124/160 with camera pictures and 72/160 with no picture. It gets all three versions of a question set right only 16 of 48 times. Rebuild with `scripts/build_model_insights.py`. | **Beyond one seed.** 120 pre-chosen seeds produced 2,200 puzzles. 0 of 68,640 checks failed, and 480 of 480 planted mistakes were caught on 24 audited seeds. Raw records are in [`results/scale_study/`](results/scale_study/); rebuild with `scripts/scale_study.py`. |
| <img src="docs/screenshots/live-build.png" alt="A live build of seed 777 at difficulty 5 testing which ball is higher, with one hidden-ball puzzle: 13 puzzles, 408 checks passed, 20 of 20 planted mistakes caught, built in 27.6 seconds" width="100%"> | <img src="docs/screenshots/model-scores.png" alt="Model score grid for Claude Sonnet 4.6, Claude Haiku 4.5, Qwen2.5-VL 3B and SmolVLM2 2.2B, with a readable-replies count per model" width="100%"> |
| **Build your own.** Choose the seed, the skill, the difficulty and the number of hidden-ball puzzles. Here seed 777 at difficulty 5 (balls 49 mm apart) built 13 puzzles, passed 408 checks and caught 20 of 20 planted mistakes in 27.6 s on a laptop CPU. The generation log lists any scene the factory rejected. | **Four models, scored the same way.** A model whose replies could not be read (SmolVLM2: 0 of 28) shows "no readable replies" instead of a misleading 0%. |
| <img src="docs/screenshots/new-batch.png" alt="New batch panel with Custom balls and stands: 34 mm yellow ball A, blue ball B, square clay stands, and a drawing of the result" width="100%"> | <img src="docs/screenshots/objects-varied.png" alt="A varied batch from seed 4242: each question set has its own ball colours, ball size and stand shape and colour" width="100%"> |
| **New batch in one panel.** Seed, question sets, skill and difficulty up front; hidden balls, balls and stands, the checker test and the JSON recipe under More options. Pick colours that are too alike (orange and red) and the panel says so before you build. | **Balls and stands vary.** Here every question set of seed 4242 drew its own ball size (26 to 36 mm), colour pair and stand shape and colour. All three versions of a set share one look, and the badge dot shows each answer's real ball colour. |

### Balls and stands

Every recipe takes an `objects` option. Leave it out, or send `"classic"`, for today's look: 32 mm orange A and teal B balls on round slate stands. Classic packs are byte-identical to the factory before this option existed (checked file by file at 2, 4 and the published 12 question sets). `"varied"` gives every question set its own look from a separate random stream, so the layout and the answer shuffle stay the same. A custom look names every part:

```json
{"seed": 2028, "triplets": 1, "objects": {"style": "custom", "ball_radius_mm": 36, "ball_a": "yellow", "ball_b": "blue",
 "pillar_shape": "square", "pillar_color": "clay"}}
```

Colours are names, not codes, because each question tells the model which colour is ball A ("Marker A is the yellow sphere and marker B is the blue sphere"). There are 8 ball colours and 4 stand colours. The two balls must be at least 0.45 apart in RGB and each ball at least 0.30 from the stand colour. Anything closer is refused with a plain reason, such as `ball_a and ball_b are too alike to tell apart: orange and red (colour distance 0.25; at least 0.45 needed)`. The box that hides ball A grows with the ball, so hidden-ball puzzles stay hidden, and the checker reads each scene's own radius and colours. The palette lives in [`proof/objects.py`](proof/objects.py), `GET /api/objects` on the engine lists it, and [`tests/test_site_palette.py`](tests/test_site_palette.py) keeps the web form's copy identical.

### The Data Lab: every picture, every number, and the seed behind them

Under every batch, the site has a **Data Lab** with four tabs. It works on the example batch and on any batch you build live.

| | |
|---|---|
| <img src="docs/screenshots/data-lab-pictures.png" alt="Data Lab pictures tab: the photo, depth map, object map, checker overlay and blueprint of one puzzle, each labelled with whether the model sees it, then pixel-difference maps for each edit" width="100%"> | <img src="docs/screenshots/data-lab-hidden-ball.png" alt="Hidden-ball puzzle: a box hides ball A; the second world with the opposite stand height differs from this one in 0 pixels of photo, depth and objects in both cameras" width="100%"> |
| **Pictures.** Each puzzle has 5 pictures per camera: the photo and the blueprint (the only things a model gets), plus the depth map, the object map and the checker's sphere fit, which only the checker uses. Magenta maps show what each edit changed. The lighting edit changes 0 depth and 0 object pixels, as the rules require. | **Two worlds, one set of pictures.** For a hidden-ball puzzle the factory builds a second scene in which the hidden stand has the opposite height (15 mm vs 225 mm), so the answer is reversed. It differs from the first in **0 pixels** of photo, depth and objects for both cameras, which is why "cannot tell" is the only honest answer. |
| <img src="docs/screenshots/data-lab-table.png" alt="Data Lab table: 40 puzzles with filters, column groups, sortable columns, thumbnails, and CSV, JSON, data dictionary and pandas buttons" width="100%"> | <img src="docs/screenshots/data-lab-seed.png" alt="What the seed means: a seven-step trace from batch seed 42 to the scene seed, the answer shuffle, the stand positions, the difficulty, the edited versions and the accept-or-retry step" width="100%"> |
| **Table.** The table has 40 rows and 39 columns: question, answer, recipe, scene geometry, balls and stands, checker measurements and shortcut traps. You can filter, sort, and download it as CSV or JSON. A data dictionary explains every column, and a button copies pandas code to load it. | **What the seed means.** This tab traces one seed number to every random draw. Scene seed = batch seed + set + 200000 + 4001 × (try − 1). It then shows which random stream shuffles the answers and places the stands, and which choices are deliberately *not* random so the answers stay balanced. |

<p align="center"><img src="docs/screenshots/data-lab-code.png" alt="Use it in code tab: links to the raw files, a pandas snippet, a curl call to the live engine with include_sensors, a numpy sphere-fit re-measurement, and Hugging Face export and scoring commands" width="80%"></p>

**Use it in code.** Each snippet on this tab was run as printed before it went into the page:

```python
import pandas as pd
df = pd.read_csv("https://physiologic-3d.vercel.app/evidence/datalab/table.csv")   # 40 rows x 39 columns
df.groupby("variant")["margin_mm"].describe()
```

```bash
# Live Cloud Run MuJoCo engine via keyless Vercel OIDC: add include_sensors for depth, seg, checker overlays & pixel diffs
curl -s https://physiologic-3d.vercel.app/api/mujoco -H 'content-type: application/json' \
  -d '{"action":"factory","seed":42,"triplets":2,"audit":false,"include_images":true,"include_sensors":true,"objects":"varied"}' -o batch.json

# Enterprise Export API: download verified JSONL, Harbor task bundles, or SHA-256 summary directly
curl -s "https://physiologic-3d.vercel.app/api/export?format=jsonl&triplets=2" | head -n 1
```

The page also includes a numpy snippet that re-measures a ball from the raw `depth.npy` and `seg_id.npy`. It finds 2,499 pixels and a centre at (115.7, 15.0, 256.8) mm with a radius of 31.8 mm. The checker gives the same centre, and physics gives (115.7, 14.9, 256.7) mm.

The static files are in [`site/evidence/datalab/`](site/evidence/datalab/): 561 files, 7.5 MB, each with a sha256 hash in `index.json`. [`scripts/build_data_lab.py`](scripts/build_data_lab.py) rebuilds seed 42 from scratch and stops unless every ID, answer, choice order, parameter and margin equals the published pack. Rebuilt photos differ from the published ones in at most 0.31% of pixels (renderer), and the table numbers are copied from the published files. The drawing helpers are in [`proof/sensor_views.py`](proof/sensor_views.py) and are tested in [`tests/test_sensor_views.py`](tests/test_sensor_views.py).


<p align="center">
  <img src="figures/physiologic3d_demo_walkthrough.gif" alt="Auto-playing 8-frame walkthrough of PhysioLogic-3D showing Seed 42 Base, Critical Flip, Nuisance Keep, Occluded CANNOT_DETERMINE, Gate G2 Optical Depth Back-Projection, 20/20 Mutation Kill Matrix, and QLoRA Stack Collapse Heatmap" width="96%">
</p>

## The Gist: What We Built and Why It Matters

**0% LLM-written answers. 0% AI-generated images. 100% deterministic MuJoCo physics and independent 3D optical verification across 3,540 audited Physical AI rows.**

Vision-Language Models (VLMs), Vision-Language-Action (VLA) policies, and World Models often look strong on static benchmarks while failing basic 3D physics. They fall into the **text-shortcut fallacy** and **silent failures**, guessing from captions, option **placement bias**, or majority class priors instead of reading the scene. Worse, most synthetic visual task generators grade themselves from the same simulator metadata they used to draw the image, letting camera chirality bugs and render glitches slip through unnoticed.

**PhysioLogic-3D** fixes both problems with **integrity by construction**. Given any integer seed, MuJoCo settles a 3D physical scene and renders synchronized **Exocentric + Egocentric/Wrist 3D cameras**, a **2D orthographic engineering blueprint**, **axial metric depth**, **integer segmentation**, and **Set-of-Mark (SoM) overlays**. Then an independent optical verifier reconstructs the 3D scene directly from raw depth and segmentation pixels without reading simulator poses, and tests whether a model can do three things physical intelligence requires:

1. **Revise** when a minimal-pair geometric edit (including a **3D frame chirality** flip) crosses the decision boundary (`base` → `critical_flip`).
2. **Preserve** when only lighting changes (`base` → `nuisance_keep`).
3. **Abstain (`CANNOT_DETERMINE`)** when occlusion makes two opposite hidden physical worlds produce byte-identical public camera views and blueprints (`unanswerable_occluded`).

---

## See the Live Demo

Try the full production stack right now with zero installs:
- **[Live Production Visual Task Factory (`physiologic-3d.vercel.app`)](https://physiologic-3d.vercel.app)**: 8-station workspace (**Factory Floor · Recipe Studio · Verification · Data Lab · Models · Scale · 4-Pillar Robotics · Export**) backed by a private **Google Cloud Run MuJoCo physics engine** authenticated via keyless **Vercel OIDC**, featuring **24 live data points & delta pills per product card**, a **Hyper-Engineering Recipe Studio** (presets + live margin/contrast gauges), **Live 4-Model Head-to-Head Arena**, **Live 4-Rotation CircularEval**, **1-Click Live 20/20 Verifier Attack**, and **7 live frontier models** across Anthropic Claude (`claude-sonnet-4-6`, `claude-haiku-4-5`, `claude-opus-4-6`, `claude-sonnet-5-5`, `claude-haiku-5-5`) and Google Vertex AI Gemini 3 (`gemini-3-flash-preview`, `gemini-3.1-pro-preview`).
- **[Live 10-Slide Interactive Pitch Deck](https://physiologic-3d.vercel.app/deck)** & **[Live Enterprise Export API](https://physiologic-3d.vercel.app/api/export?format=summary)** (`?format=jsonl|harbor|summary`).
- **[Static GitHub Pages Mirror](https://rhudhresh.github.io/physiologic-3d/)** & **[1-Click Google Colab Live Proof Lab](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb)** (local FastAPI `demo/server.py` also serves the 5-Chapter Judge Showcase at `/showcase`).

### Interactive Geometry Proof Lab (`demo/server.py` → `/`)
Type any seed to synthesize a fresh counterfactual triplet and occluded case on the fly, toggle **Exocentric/Wrist 3D views** against **2D Plan/Elevation Blueprints**, inspect the **independent depth and segmentation measurements**, and click **Run corruption audit** to watch all 20 verifier self-tests execute live.

<p align="center">
  <img src="demo-review/proof-demo-desktop.png" alt="PhysioLogic-3D Geometry Proof Lab live desktop interface showing paired Exocentric and Wrist camera views, Plan and Elevation blueprint, independent optical measurements, and G1-G7 gate verification" width="94%">
</p>

### Side-by-Side Counterfactual & Occlusion Comparator + 5-Chapter Judge Showcase
<p align="center">
  <img src="demo-review/live-comparison.png" alt="Side-by-side comparison of Base, Critical Flip, Nuisance Keep, and Occluded blueprint views showing answer transitions" width="49%">
  <img src="demo-review/showcase-desktop.png" alt="PhysioLogic-3D 5-Chapter Judge Showcase mapped directly to the Innodata Track 2 evaluation rubric" width="49%">
</p>

---

## The Core Test: Revise, Preserve, or Abstain

Across each matched triplet, the **question and answer choices stay 100% locked**. Only a single controlled physical or lighting parameter moves:

| Variant | Exocentric + Wrist 3D Views | Controlled Edit & Verified Ground Truth |
| :--- | :---: | :--- |
| **1. Base (`triplet-000-base`)** | <img src="results/proof_seed42_release/triplet-000-base/view_3d_multiview.png" alt="Base triplet scene with exocentric and wrist views" width="410"> | **Reference geometry** before intervention.<br/>Independent optical sphere-fit separation: **`136.63 mm`** / **`113.5 px`**.<br/>Verified Answer: **`B`** (Teal marker is farther right along wrist `+X`). |
| **2. Critical Flip (`triplet-000-critical_flip`)** | <img src="results/proof_seed42_release/triplet-000-critical_flip/view_3d_multiview.png" alt="Critical flip triplet scene with rotated wrist frame reversing the physical answer" width="410"> | **Minimal-pair physical edit**: wrist camera orientation crosses the boundary.<br/>Question and options stay identical, so the model **must revise**.<br/>Verified Answer: **`A`** (Orange marker is now farther right along wrist `+X`). |
| **3. Nuisance Keep (`triplet-000-nuisance_keep`)** | <img src="results/proof_seed42_release/triplet-000-nuisance_keep/view_3d_multiview.png" alt="Nuisance keep triplet scene with altered lighting preserving the physical answer" width="410"> | **Lighting-only nuisance edit**: 3D geometry stays locked.<br/>Question and options stay identical, so the model **must preserve**.<br/>Verified Answer: **`B`** (Unchanged physical relation). |
| **4. Occluded (`occluded-000`)** | <img src="results/proof_seed42_release/occluded-000/view_3d_multiview.png" alt="Occluded scene hiding marker A behind an opaque block in both camera views" width="410"><br/><img src="results/proof_seed42_release/occluded-000/view_2d_blueprint.png" alt="Occluded engineering blueprint showing opaque volume hiding marker A" width="410"> | **Dual-world identical-observation proof**: an opaque block yields **0 visible pixels** for Marker A in both cameras. The checker replays a second physical world with the **opposite hidden height order** and confirms **byte-identical public RGB, depth, segmentation, and blueprint**.<br/>Verified Answer: **`CANNOT_DETERMINE`** (Certified epistemic abstention). |

---

## Deterministic Engineering and Testing (0% AI-Generated)

Every label in PhysioLogic-3D is mathematically derived and independently cross-checked. Nothing is hand-labeled, LLM-judged, or generated by diffusion models.

### 1. Six-Panel Multimodal Sensor & Gate `G2` Independent Optical Back-Projection
Captured live on Google Colab headless OSMesa (`triplet-000-base`, Seed `42`). Gate `G2` reads **zero simulator poses**: it takes only saved native axial metric depth (`depth.npy`), integer instance segmentation (`seg_id.npy`), and camera intrinsics to back-project surface rays into 3D space and fit sphere centers directly (`0.062 mm` / `0.064 mm` discrepancy against MuJoCo 1 ms replay):

<p align="center">
  <img src="figures/industrial_sensor_telemetry_panel.png" alt="6-panel industrial sensor telemetry showing Exocentric RGB, Wrist RGB, Workspace-Clipped Axial Metric Depth Heatmap, Integer Instance Segmentation, 2D Engineering Blueprint, and 3D Ray Back-Projection Sphere Fit with 0.062mm optical alignment" width="98%">
</p>

### 2. Full-Pack Determinism, Zero-Ambiguity Margins & Automated Testing Proof
Across **all 144 independent sphere fits** (36 visible cases × 2 cameras × 2 markers) in the Seed-42 Proof Pack:
- **Optical-vs-Physics 3D precision**: median error **`0.074 mm`**, worst-case max **`0.103 mm`**.
- **Dual-timestep MuJoCo convergence (`2 ms` vs `1 ms`)**: max position delta **`6.8 µm`**.
- **Gate `G4` zero-ambiguity separation**: smallest margin in the pack is **`49.0 mm`** (nearly double the `25.0 mm` hard floor; zero near-ties).
- **Automated testing & verification receipts**: **`1,242 / 1,242`** gate assertions passed (`0` failed), the unit tests in `tests/` (run by GitHub Actions CI on every push), **`47.96 s`** live Colab Free CPU replay (`29.76 s` Docker CPU), and **Harbor 0.25.0** verified at **Oracle `1.0` / No-Op `0.0`** across 12 tasks.

<p align="center">
  <img src="figures/determinism_and_ci_verification_board.png" alt="4-panel deterministic engineering proof board showing 144-fit optical error histogram (0.074mm median, 0.103mm max), Gate G4 separation margins (49.0mm min vs 25mm floor), 1,242 passed gate assertions, and CI/Colab/Docker/Harbor verification receipts" width="98%">
</p>

### 3. Testing the Verifier Itself: Gate `G7` Adversarial Mutation Kill Matrix (`20 / 20` Killed)
Passing a static checklist is easy if the checker is buggy. We attack our own validator with **20 preregistered adversarial corruptions** (zero gravity, physical/pixel near-ties, blank RGB or blueprint, zero focal length, reflected camera chirality, swapped depth buffer, negative depth, erased target masks, detached IDs, altered critical question) on a real passing triplet. Every single mutant is caught at its target invariant gate (with blue defense-in-depth co-triggers):

<p align="center">
  <img src="figures/mutation_kill_matrix_heatmap.png" alt="20x6 Adversarial Mutation Kill Matrix Heatmap showing 20 of 20 preregistered corruptions killed across verification gates G1 through G6" width="94%">
</p>

---

## Our Evaluations: What We Tested and What We Caught

We built three strictly seed-isolated suites (**3,540 audited rows total**) so training, evaluation, and verification claims never leak into one another:
1. **40-Case Geometric Proof Kernel**: 12 matched counterfactual triplets + 4 dual-world occluded cases (triplet seeds from `200k`, occluded seeds from `400k`), certified by gates `G1–G4` and `G6` (`1,242` checks) and `20/20` mutation kills (`G7`).
2. **2,000-Scene Four-Pillar Physical AI Benchmark**: `500` held-out evaluation scenes (seeds `10k–110k`) + `1,500` SFT scenes (seeds `0–10k`), `46/46` dataset audit checks passed, TF-IDF prompt diversity `p99 = 0.7027 < 0.72`.
3. **1,500-Row Seed-Isolated RLVR Recovery Corpus**: `30/30` audit checks passed (`110k–130k`, `0` seed/frame collisions), including `375` Pillar-4 rollout rows with mm-precision signed world-frame recovery vectors and a deterministic bounded Euclidean RLVR reward scorer (`recovery_reward.py`).

### A. Paired Bootstrap Forest Plot, Shortcut Decomposition & Zero-Contamination Architecture
This 3-panel summary shows **how** we evaluate models and **why** pooled accuracy alone is misleading. On the 500 held-out scenes, 4-bit NF4 QLoRA lifted **Qwen2.5-VL-3B** by **`+18.0 pp`** (`[+13.2, +22.8]`). Instead of celebrating, our automated `stack_shortcut_audit.json` decomposed the gain and caught the silent failure: **`+69.6 pp`** (`[+60.0, +79.2]`) came from predicting the majority `≤ 20 mm` stack label on **125 out of 125** stack scenes, while accuracy across the remaining **375 non-stack scenes** moved by only **`+0.8 pp`** (`109 → 112` on SoM; `100 → 99` on Raw):

<p align="center">
  <img src="figures/eval_story_bootstrap_and_calibration.png" alt="3-panel evaluation storytelling visualization: Paired 95% Bootstrap CI Forest Plot decomposing +18.0 pp QLoRA into +69.6 pp Stack Majority Shortcut vs +0.8 pp Non-Stack grounding, Zero-Contamination Disjoint Seed Bands across 3,540 rows, and Deterministic RLVR Linear Reward Curve" width="98%">
</p>

### B. Four-Pillar × Five-Tier Performance Heatmap & Full Quantitative Breakdown

| Input Condition | Seeded Chance | CPU Diagnostic Probe | Qwen2.5-VL-3B (Base, L4) | Qwen2.5-VL-3B (120-step NF4 QLoRA) |
| :--- | :---: | :---: | :---: | :---: |
| **A · Raw Camera Views** | 25.2% | **80.0%** | 27.4% | **40.0%** *(+12.6 pp, 95% CI [+8.2, +17.0])* |
| **B · Caption-Only Control** | 25.2% | 42.8% | 30.4% | — |
| **C0 / C1 · Set-of-Mark Overlays** | 25.2% | 76.4% | 24.6% | **42.6%** *(+18.0 pp, 95% CI [+13.2, +22.8])* |
| **Visual Grounding Gap (`A - B`)** | 0.0 pp | **+37.2 pp** *([+32.8, +41.4])* | −3.0 pp *([−6.4, +0.4])* | — |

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

### C. Four-Model Frontier-to-Edge Counterfactual Evaluation (`CircularEval` · 1,128 Live Requests)
Catching that majority collapse drove us to evaluate **four real VLMs spanning frontier cloud models to edge open weights** under strict JSON contracts, post-fence normalization, and **4-way cyclic option rotations (`CircularEval`)** across **3D Camera**, **2D Blueprint**, and **Question-Only (Blind)** inputs — **480 live calls each** on the full 40-case Seed-42 pack for **Claude Sonnet 4.6** and **Claude Haiku 4.5**, alongside **84-call** edge pilots for **Qwen2.5-VL-3B-Instruct** (NF4) and **SmolVLM2-2.2B-Instruct** (BF16).

The headline finding is stark: **even frontier Claude Sonnet 4.6** achieves `100%` strict JSON compliance (`160/160`), `77.5%` visual accuracy (`124/160`, `+32.5 pp` above its blind baseline), and `100%` occluded abstention (`16/16`), yet **only `62.5%` (`25/40`) survive all 4 option rotations**, **only `47.5%` (`19/40`) revise when physics flips**, and **only `33.3%` (`16/48`) solve all three versions of a counterfactual triplet consistently**. **Claude Haiku 4.5** drops to `15.0%` 4-rotation visual consistency (`6/40`) and hallucinates on `14/16` occluded puzzles (`12.5%` abstention), while the edge models score `0/7` on 4-rotation consistency. Full interactive breakdowns across 25+ charts live in the **[Models tab](https://physiologic-3d.vercel.app)** and [`results/frontier_claude_sonnet46_40case/`](results/frontier_claude_sonnet46_40case/).

| Model | Scope (Calls) | Modality | Strict JSON | Post-Fence Accuracy | All 4 Rotations | Full Triplet | Flip on Flip | Occluded Abstain |
| :--- | :---: | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Claude Sonnet 4.6** | 40 cases (480) | Camera Views | 160 / 160 | **124 / 160 (77.5%)** | **25 / 40 (62.5%)** | **16 / 48 (33.3%)** | 19 / 40 (47.5%) | **16 / 16 (100%)** |
| **Claude Sonnet 4.6** | 40 cases (480) | 2D Blueprint | 160 / 160 | 116 / 160 (72.5%) | 28 / 40 (70.0%) | 22 / 48 (45.8%) | 22 / 30 (73.3%) | 16 / 16 (100%) |
| **Claude Sonnet 4.6** | 40 cases (480) | Question-Only | 160 / 160 | 72 / 160 (45.0%) | 9 / 40 (22.5%) | 0 / 48 (0.0%) | 0 / 24 (0.0%) | 0 / 16 (0.0%) |
| **Claude Haiku 4.5** | 40 cases (480) | Camera Views | 0 / 160 *(fenced)* | 92 / 160 (57.5%) | 6 / 40 (15.0%) | 12 / 48 (25.0%) | 15 / 30 (50.0%) | 2 / 16 (12.5%) |
| **Claude Haiku 4.5** | 40 cases (480) | 2D Blueprint | 0 / 160 *(fenced)* | 76 / 160 (47.5%) | 16 / 40 (40.0%) | 10 / 48 (20.8%) | 10 / 18 (55.6%) | 0 / 16 (0.0%) |
| **Claude Haiku 4.5** | 40 cases (480) | Question-Only | 0 / 160 *(fenced)* | 16 / 160 (10.0%) | 4 / 40 (10.0%) | 0 / 48 (0.0%) | 0 / 0 (—) | 16 / 16 (100%) |
| **Qwen2.5-VL-3B-Instruct** *(NF4)* | 7 cases (84) | Camera Views | 0 / 28 *(fenced)* | 12 / 28 (42.9%) | **0 / 7 (0.0%)** | 1 / 8 (12.5%) | 1 / 4 (25.0%) | 1 / 4 (25.0%) |
| **Qwen2.5-VL-3B-Instruct** *(NF4)* | 7 cases (84) | 2D Blueprint | 0 / 28 *(fenced)* | 13 / 28 (46.4%) | **0 / 7 (0.0%)** | 2 / 8 (25.0%) | 2 / 4 (50.0%) | 1 / 4 (25.0%) |
| **Qwen2.5-VL-3B-Instruct** *(NF4)* | 7 cases (84) | Question-Only | 0 / 28 *(fenced)* | 11 / 28 (39.3%) | **0 / 7 (0.0%)** | 0 / 8 (0.0%) | 0 / 4 (0.0%) | 2 / 4 (50.0%) |
| **SmolVLM2-2.2B** *(BF16)* | 7 cases (84) | Camera / BP / Blind | 0 / 28 · 1 / 28 · 0 / 28 | 0 / 28 *(unreadable)* | **0 / 7 (0.0%)** | 0 / 8 (0.0%) | 0 / 0 (—) | 0 / 4 (0.0%) |

<p align="center">
  <img src="figures/circulareval_diagnostic_dashboard.png" alt="Edge-Model Counterfactual Proof Pilot CircularEval Diagnostic Dashboard comparing Qwen2.5-VL-3B-Instruct and SmolVLM2-2.2B across Strict JSON Validity, Post-Fence Validity, Post-Fence Accuracy, and 0/7 All-4-Rotations Consistency" width="94%">
</p>

### D. Four-Pillar Physical AI Scene Diversity & Rejection Funnel
Across **Exo-to-Ego Wrist Frame** (`P1`), **Counterfactual Stack Contact Dynamics** (`P2`), **Grasp Affordance & Clearance** (`P3`), and **Rollout Failure & RLVR Recovery** (`P4`), every candidate scene passes strict visibility, collision, and separation filters (`500 / 613` eval attempts and `1,500 / 1,808` SFT attempts accepted):

<p align="center">
  <img src="figures/render_verification_grid.png" alt="4x4 Render verification grid across all four Physical AI pillars at Tier 1 and Tier 5 comparing raw RGB and Set-of-Mark annotated views" width="92%">
</p>
<p align="center">
  <img src="figures/validator_funnel.png" alt="Scene validation acceptance funnel: 500 of 613 evaluation attempts accepted and 1,500 of 1,808 adaptation SFT attempts accepted" width="66%">
</p>

---

## Innodata Judging Rubric Alignment (100% Mapped)

<p align="center">
  <img src="figures/innodata_track2_architecture_scorecard.png" alt="PhysioLogic-3D Innodata Track 2 Executive Proof Scorecard showing 1,242 G1-G6 checks passed, 20/20 adversarial mutants killed, Harbor 0.25.0 Oracle 1.0/No-Op 0.0, +37.2 pp visual grounding gap, and 48.0s live zero-Docker Colab replay" width="96%">
</p>

| Official Rubric Criterion | Weight | PhysioLogic-3D Verified Implementation | Machine-Readable Evidence |
| :--- | :---: | :--- | :--- |
| **1. Working Implementation** | **25%** | Seed-deterministic MuJoCo OSMesa factory regenerates **40 proof cases + gate checks + 20/20 mutation audit** in **47.96 s live on Google Colab Free CPU** (**29.76 s** Docker CPU) with **zero benchmark contamination**; unit tests in `tests/` run by GitHub Actions CI; **Harbor 0.25.0** (`task.toml`, `instruction.md`, `tests/`, `solution/`) verified (**Oracle `1.0` / No-op `0.0`** on 12 tasks); FastAPI + Gradio live UIs. | [`results/colab_live_verification.json`](results/colab_live_verification.json) · [`judges/harbor_verification.json`](judges/harbor_verification.json) · [Live CI](https://github.com/RHUDHRESH/physiologic-3d/actions/workflows/ci.yml) |
| **2. Accuracy & Validation** | **25%** | **Integrity by construction via dual-route verification**: fresh MuJoCo replay at **2 ms & 1 ms** (`G1`, `6.8 µm` max delta, `196` checks) cross-checked against **independent 3D optical sphere back-projection** (`G2`, `0.074 mm` median / `0.103 mm` max across `144` fits, `624` checks, zero simulator poses), visibility (`G3`, `196`), separation margins (`G4`, `49.0 mm` min, `112`), triplet integrity (`G6`, `114`), and **20/20 corruptions killed** (`G7`). Four-pillar corpus passes **46/46** checks; recovery corpus passes **30/30**. | [`results/proof_gate_report.json`](results/proof_gate_report.json) · [`results/proof_mutation_report.json`](results/proof_mutation_report.json) · [`data/dataset_audit.json`](data/dataset_audit.json) · [`docs/VALIDATION_EVIDENCE.md`](docs/VALIDATION_EVIDENCE.md) |
| **3. Meaningful Variation** | **20%** | **3,540 audited rows** across locked minimal-pair `base` / `critical_flip` / `nuisance_keep` triplets (**3D frame chirality** & height), dual-world byte-identical **epistemic occlusion**, paired **3D Camera + 2D Blueprint** modalities, and a **2,000-scene 4-pillar × 5-tier** Physical AI corpus (TF-IDF prompt diversity `p99 = 0.7027 < 0.72`). | [`results/proof_seed42_release/manifest.json`](results/proof_seed42_release/manifest.json) · [`figures/render_verification_grid.png`](figures/render_verification_grid.png) · [`figures/validator_funnel.png`](figures/validator_funnel.png) |
| **4. Originality & Engineering** | **15%** | **Independent 3D optical auditing** breaks circular self-grading and eliminates **2D pixel-grid approximation error**; **counterworld replay** certifies `CANNOT_DETERMINE` mathematically; **4-rotation `CircularEval`** exposes placement bias; **Stack Majority-Shortcut Auditing** catches hidden silent failures instead of inflating headline accuracy. | [`validator/sensor_geometry.py`](validator/sensor_geometry.py) · [`validator/mutation_audit.py`](validator/mutation_audit.py) · [`results/qwen3b_constrained/stack_shortcut_audit.json`](results/qwen3b_constrained/stack_shortcut_audit.json) |
| **5. Practical Impact & Clarity** | **15%** | Closes the full **Physical AI / Embodied AI post-training lifecycle** (*eval → failure-mode analysis → targeted data mitigation → SFT/RLVR post-training → re-evaluation*) with `375` mm-precision signed recovery vectors + deterministic `recovery_reward.py`, plus a live 5-Chapter Showcase, Beat-the-VLM Quiz, and 10-Slide Web Pitch Deck. | [`PROOF_EDITION_REPORT.md`](PROOF_EDITION_REPORT.md) · [`SUBMISSION_REPORT.md`](SUBMISSION_REPORT.md) · [`docs/RECOVERY_CORPUS.md`](docs/RECOVERY_CORPUS.md) · [Live Pitch Deck](https://physiologic-3d.vercel.app/deck) |

### How PhysioLogic-3D Compares Against Existing Visual Task Factories

| Capability | Typical 2D Chart / Schematic Factories | Metadata-Graded 3D Scene Factories | **PhysioLogic-3D** |
| :--- | :---: | :---: | :---: |
| **3D Rigid-Body Physics + Paired Exo/Wrist + 2D Blueprint** | 2D flat only | 3D RGB only | **MuJoCo Dual-Timestep Physics + Exo/Wrist 3D + 2D Blueprint + SoM** |
| **Non-Circular Independent Verification** | Same renderer/script grades itself | Reads simulator JSON poses | **Independent Optical 3D Depth Back-Projection (Zero Sim Poses, `0.074 mm` median)** |
| **Executable Adversarial Self-Test** | Static gate checklist | Static gate checklist | **Live `20/20` Mutation Audit (`G7`: gravity off, depth swap, reflected chirality)** |
| **Certified Epistemic Abstention** | None or heuristic blur/cloud | Heuristic occlusion filter | **Dual-World Counterworld Replay (`0` px + Byte-Identical Public Views)** |
| **Anti-Shortcut VLM Harness + Post-Training Loop** | Single-pass accuracy | Dataset only | **4-Rotation `CircularEval` + QLoRA Shortcut Audit + 375 RLVR Recovery Vectors** |
| **Packaging & Live Judge Access** | CLI or static repo | Dataset card only | **Harbor 0.25.0 (`1.0`/`0.0`) + CI + Zero-Docker Colab Lab + Live Web Factory** |

---

## Run It Yourself: Zero-Docker Google Colab

No Docker, no local GPU, and no Linux OpenGL setup required.

### Option 1: Live Proof Lab, 20/20 Mutation Audit & Public Web Demo (FREE Colab CPU)
1. Click **[Open in Google Colab: Live Proof Lab & Demo](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb)** (`REPO_URL` is pre-configured).
2. Press **Runtime → Run all** (or run Cells 1–4):
   - **Cell 1**: Clones the repo and installs headless `libosmesa6` and Python packages.
   - **Cell 2** (~48 s on Colab Free CPU): Regenerates the **40-case Seed-42 Proof Pack**, runs the verification gates (`1,242` checks across `G1–G4` and `G6`), and kills **20/20 adversarial corruptions** live.
   - **Cell 3**: Renders `Base`, `Critical Flip`, `Nuisance Keep`, and `Occluded` 3D views plus 2D blueprints inline.
   - **Cell 4**: Starts the **FastAPI Geometry Proof Lab + 5-Chapter Judge Showcase** with a public HTTPS URL (`https://<random>.trycloudflare.com/showcase` and `/`).
3. *(Optional)* Set `LAUNCH_GRADIO_EXPLORER = True` in **Cell 5** to open the **Gradio 4-Pillar Explorer** (`share=True`).

### Option 2: Live GPU VLM Inference, RLVR & 4-Bit NF4 QLoRA (Colab T4 / L4 GPU)
1. Click **[Open in Google Colab: GPU VLM Eval & QLoRA](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_GPU_VLM_Eval_and_QLoRA.ipynb)** and choose **Runtime → T4 / L4 GPU**.
2. Set `RUN_VLM = True` (and `RUN_QLORA = True` to train) to run Qwen2.5-VL-3B evaluation, derivation QLoRA adaptation, RLVR recovery reward scoring, and stack shortcut auditing on Colab GPU.

### Option 2B: Industrial Scale Factory Sweep (Colab A100 / Multi-Core CPU)
1. Click **[Open in Google Colab: Industrial Factory Scale Sweep](https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_A100_Industrial_Factory_Sweep.ipynb)** to reproduce multi-seed throughput, determinism, and 20/20 mutation sweeps at scale (matching our 120-seed / 2,200-puzzle / 68,640-check study in [`results/scale_study/`](results/scale_study/)).

### Option 3: One-Command Native Python CPU Replay (Linux / CI with OSMesa)
```bash
python -m pip install -r requirements-colab-demo.txt
MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python -m judges.run_offline_check --output judge-output
# Expected output (~30-48 s): ALL APPLICABLE GATES & 20/20 MUTANTS PASSED
```

> **Artifact Availability & Deterministic Regeneration**: Large binary artifacts (`*.parquet` splits and raw `*.npy` depth/segmentation arrays) are excluded from git so cloning on Colab stays fast. Running `judges.run_offline_check` regenerates all 40 proof cases and `.npy` buffers in **47.96 s on Colab CPU** (`29.76 s` Docker CPU); `generate_benchmark.py --seed 42 --num-tasks 500 --split both` and `export_recovery.py` deterministically regenerate the 2,000-scene and 1,500-row Parquet splits. Recorded run: Google Colab Free CPU (`Python 3.13`, `mujoco 3.17.0`, [`results/colab_live_verification.json`](results/colab_live_verification.json)). CI and the Docker image are configured for Python 3.12 (`.github/workflows/ci.yml`, `Dockerfile`).

### 90-Second Live Hackathon Demo Script
1. **`0:00–0:20` · Dual-Modality Synthesis**: Open the live **Geometry Proof Lab** (`/`), enter **Seed `42`**, and click **Generate & verify**. Point to the paired **Exocentric + Wrist 3D views** and matching **2D Plan/Elevation Blueprint**.
2. **`0:20–0:45` · Minimal-Pair Flip & Nuisance Invariance**: Click **Base** → **Reveal reference answer** (`B`). Switch to **Critical flip** (`A`, wrist-pose chirality edit flips the answer with locked prompt/choices). Switch to **Nuisance keep** (`B`, lighting edit preserves geometry and answer). Expand **Compare all four cases side by side**.
3. **`0:45–1:00` · Certified Epistemic Abstention**: Click **Occluded**. Show **0 visible pixels** for Marker A in both cameras in the validator measurement panel; explain the dual-world identical-observation proof → **`CANNOT_DETERMINE`**.
4. **`1:00–1:30` · Live 20/20 Corruption Audit & Shortcut Reveal**: Click **Run corruption audit** live to watch all **20/20** injected faults get caught. End on **`/showcase`** Chapter 2 showing the **Qwen2.5-VL-3B Stack Shortcut Audit** and **Harbor 0.25.0 Oracle `1.0` / No-Op `0.0`** receipt.

---

## Multi-Domain Enterprise Physical AI Use Cases

PhysioLogic-3D's modular architecture maps directly onto **five Physical AI and Robotics Data Engineering workflows** aligned with Innodata's thesis (*"Physical AI starts with data, not models"*):

| Enterprise Use Case | Core PhysioLogic-3D Modules | Verified Deliverable Today | Production Extension Path |
| :--- | :--- | :--- | :--- |
| **1. Humanoid & Vicon MoCap Calibration Auditing** | `validator/sensor_geometry.py`, `validator/gates.py` (`G1–G4`), `validator/mutation_audit.py` (`G7`) | Independent 3D optical depth back-projection checking simulator poses (`0.074 mm` median across 144 fits, `1,242` checks, `20/20` fault canaries) | Ingest live RGB-D + ROS2 TF / Vicon rigid-body clusters for automated teleoperation QA |
| **2. Robotic Manipulation Affordance & Grasp QA** | `generator/scene_composer.py`, `generator/physics_verifier.py`, `generator/som_renderer.py`, `audit_dataset.py` | `2,000` audited 4-pillar tabletop scenes (`46/46` gates) covering exo-to-ego frames, jaw clearance, 1 s stack contact dynamics & SoM overlays | Swap analytical primitives for 6-DoF mesh/ICP verifiers and Isaac Sim industrial SKUs |
| **3. World Model & VLA Pre-Deployment Safety Gating** | `proof/generate.py`, `evaluator/proof_eval.py`, `evaluator/audit_qwen_stack.py` | Tri-modality counterfactual and occlusion abstention gate (`CANNOT_DETERMINE`), 4-shift `CircularEval`, ECE & majority-collapse auditing | Scale to `500+` private clusters in CI/CD to gate frontier VLA and World Model releases |
| **4. Closed-Loop RLVR Post-Training Recovery Factory** | `export_recovery.py`, `audit_recovery.py`, `recovery_reward.py` | Seed-isolated `1,500`-row SFT/RLVR corpus (`30/30` checks) with `375` mm-precision signed recovery vectors & deterministic bounded Euclidean reward | Plug `recovery_reward.py` into GRPO/RLVR loops and re-execute predicted corrections in MuJoCo |
| **5. Zero-Contamination Private Benchmark-as-a-Service** | `proof/generate.py`, `judges/run_offline_check.py`, `judges/harbor_sample/` | Fresh seed-rotated private packs regenerated in `47.96 s` Colab CPU (`29.76 s` Docker) + **Harbor 0.25.0** task bundles (`Oracle 1.0 / No-Op 0.0`) | Scheduled quarterly private seed rotation with signed manifests and automated Harbor VLM runners |

---

## System Architecture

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

    E --> F["Certified Visual Task Factory & Cloud Serving<br/>Vercel + Keyless OIDC → Private Cloud Run MuJoCo · Export API · Harbor 0.25.0 · RLVR (375 Vectors)"]
    F --> G["Anti-Shortcut VLM / VLA / World Model Harness<br/>CircularEval (1,128 Traces) · 7 Live Frontier Models (Claude & Gemini 3) · Majority Audit · ECE"]
```

---

## Repository Structure and Documentation

```text
.
├── api/
│   ├── mujoco.js                                       # Keyless Vercel OIDC → GCP WIF proxy to private Cloud Run MuJoCo engine
│   ├── eval-claude.js                                  # Live server-side inference proxy for 7 frontier models (Claude + Vertex Gemini 3)
│   ├── export.js                                       # Live Enterprise Export API (?format=jsonl|harbor|summary)
│   └── visit.js                                        # Privacy-respecting demo activity telemetry & owner alert hook
├── site/
│   ├── index.html                                      # 6-page sidebar Visual Task Factory (Overview, Puzzles, Data, Models, Scale, Export)
│   ├── app.js, factory.js & modules/                   # Modular UI: Data Lab, Model Insights, Scale Study, Angle Inspector & Exports
│   ├── evidence/                                       # Precomputed Seed-42 pack, Data Lab (561 files), 120-seed Scale & Model Insights
│   └── deck.html                                       # 10-Slide Interactive HTML Pitch Deck
├── notebooks/
│   ├── Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb   # Zero-Docker Colab CPU live demo, 7-gate proof & 20/20 audit
│   ├── Colab_GPU_VLM_Eval_and_QLoRA.ipynb              # Colab T4/L4 GPU VLM evaluation, CircularEval, RLVR & 4-bit NF4 QLoRA
│   └── Colab_A100_Industrial_Factory_Sweep.ipynb       # Multi-seed scale sweep, throughput & mutation verification notebook
├── proof/                      # Counterfactual triplet & occlusion MuJoCo generator, varied objects & sensor view renderers
├── validator/                  # 7-gate independent verifier (G1-G7), depth sphere-fit back-projection & 20-mutant audit
├── generator/                  # 4-pillar Physical AI scene composer, MuJoCo physics verifier & Set-of-Mark renderer
├── evaluator/                  # Paired ablation harness, CircularEval proof protocol, Frontier/Qwen/SmolVLM & QLoRA scripts
├── scripts/                    # Data Lab builder, 120-seed scale study, model insights, answer scorer & HF Parquet exporter
├── samples/seed42/             # Ready-to-use Seed-42 test set, answer key, HF Parquet splits & model score reports
├── demo/                       # FastAPI Geometry Proof Lab + Cloud Run container backend (Dockerfile.demo, cloudbuild.demo.yaml)
├── judges/                     # Offline judge verifier CLI + Harbor 0.25.0 verified sample tasks & reports
├── results/                    # Gate, mutation, 120-seed scale study, Claude Sonnet 4.6 / Haiku 4.5, Qwen3B & SmolVLM2 reports
├── figures/ & docs/screenshots/ # Tour GIF, 6-page factory screenshots, 300-DPI telemetry, heatmaps & forest plots
├── docs/                       # Data Scientist Guide, Technical Explanation, Validation Evidence & Recovery Corpus
├── tests/                      # Automated Python (pytest/unittest) & Node.js tests run by GitHub Actions CI
├── vercel.json                 # Vercel production routing, caching & serverless function bundling
├── JUDGES_START_HERE.md        # Concise judge quickstart & verification checklist
├── PROOF_EDITION_REPORT.md     # Geometric Proof Edition technical report & scope bounds
├── SUBMISSION_REPORT.md        # Four-Pillar benchmark & Qwen2.5-VL-3B QLoRA technical report
├── LICENSE                     # MIT open-source license
└── CITATION.cff                # Structured academic citation metadata
```

- **[Live Production App (`physiologic-3d.vercel.app`)](https://physiologic-3d.vercel.app)** · **[Interactive Pitch Deck](https://physiologic-3d.vercel.app/deck)** · **[Live Export API](https://physiologic-3d.vercel.app/api/export?format=summary)** · **[Static GitHub Pages Mirror](https://rhudhresh.github.io/physiologic-3d/)**
- **[Data Scientist Guide (`docs/DATA_SCIENTIST_GUIDE.md`)](docs/DATA_SCIENTIST_GUIDE.md)**: Fields, parameter spec, scoring a model, and leakage-safe Hugging Face splits.
- **[Judge Quickstart (`JUDGES_START_HERE.md`)](JUDGES_START_HERE.md)**: Zero-Docker Colab and native CPU replay, Harbor 0.25.0 verification, and evidence index.
- **[Validation Evidence (`docs/VALIDATION_EVIDENCE.md`)](docs/VALIDATION_EVIDENCE.md)**: Exact assertion counts (`1,242` passed subchecks across `G1–G6`), depth sphere-fit formulation, and `20/20` mutation breakdown.
- **[Technical Explanation (`docs/TECHNICAL_EXPLANATION.md`)](docs/TECHNICAL_EXPLANATION.md)**: Dual-route verification design and scope boundaries.
- **[Proof Edition Report (`PROOF_EDITION_REPORT.md`)](PROOF_EDITION_REPORT.md)** & **[Four-Pillar Report (`SUBMISSION_REPORT.md`)](SUBMISSION_REPORT.md)**: Full empirical findings, paired bootstrap intervals, and experimental limits.
