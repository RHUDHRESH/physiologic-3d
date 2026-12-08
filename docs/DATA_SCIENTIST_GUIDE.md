# Data scientist guide

How to use PhysioLogic-3D puzzles to test or train a vision-language model: what each file and field means, how the scenes are parameterised, how to score a model, and how to split the data without leaking answers.

Every number in this guide comes from a committed file, named next to it.

## 1. What a puzzle is

Each puzzle is one multiple-choice question about two balls on a tabletop: A (orange) and B (teal). The scene is built and settled by the MuJoCo physics engine, photographed by two cameras (an overhead "exo" view and a robot wrist view, side by side in one 1024×512 image) and drawn as a 1024×512 blueprint.

Puzzles come in groups:

| variant | what changed from the base scene | correct answer |
|---|---|---|
| `base` | nothing | A or B |
| `critical_flip` | one physical parameter, so the answer reverses | the opposite of base |
| `nuisance_keep` | only the light position | the same as base |
| `unanswerable_occluded` | ball A is hidden from both cameras | `CANNOT_DETERMINE` |

`base`, `critical_flip` and `nuisance_keep` share one `triplet_id`, the same question text and the same choice order. Hidden-ball puzzles have no triplet.

The four choices are always `A`, `B`, `SAME_WITHIN_25_MM` and `CANNOT_DETERMINE`, shuffled per triplet. `SAME_WITHIN_25_MM` is never correct in an accepted puzzle, because the checker rejects scenes where the balls are closer than 25 mm (see section 3); it is a distractor that catches models which hedge.

The committed example batch (seed 42) has 40 puzzles: 12 triplets plus 4 hidden-ball puzzles, with answers A 18, B 18, CANNOT_DETERMINE 4 (`site/evidence/workspace.json`, `pack.counts` and `pack.answer_counts`).

## 2. Files you can download

All five come from the factory page (`site/index.html`, buttons beside the batch title). Samples built by the same code from the seed-42 batch are in [`samples/seed42/`](../samples/seed42/).

| file | fields | use |
|---|---|---|
| Test file (no answers) | `case_id`, `question`, `choices`, `images.camera`, `images.blueprint` | Send to the model. Sample: [`test-file-first-row.jsonl`](../samples/seed42/test-file-first-row.jsonl) |
| Answer key | `case_id`, `answer`, `answer_index`, `variant`, `triplet_id`, `route`, `source_case_id` | Keep on the scoring side. Sample: [`answer-key.jsonl`](../samples/seed42/answer-key.jsonl) |
| Full training file | everything below | Training, analysis, conversion. Sample: [`full-training-file.jsonl`](../samples/seed42/full-training-file.jsonl) |
| Harbor task bundle (.zip) | one Harbor task folder per puzzle | Agent evaluation with Harbor; same layout as `judges/export_harbor.py` |
| Summary (.json) | recipe, gate results, audit, image and file sha256, leak check | Provenance. Sample: [`summary.json`](../samples/seed42/summary.json) |

### How the test file avoids leaking answers

- Only the four allowed fields are written. No `answer`, `answer_index`, `variant`, `triplet_id`, `route`, `seed`, `measurements` or `parameters`.
- `case_id` is opaque (`q` + 12 hex digits of a SHA-256 of seed, recipe and source ID). Source IDs such as `occluded-000` or `triplet-003-critical_flip` would give the answer or the variant away.
- Images are embedded as PNG data URIs. Linked file names (`pack40/occluded-000/camera.png`) would leak in the same way.
- Rows are sorted by the opaque ID, so their order does not follow the triplet structure.
- An automated leak check (`leakCheck` in `site/modules/exports.js`) runs every time the test file or summary is built. It fails, and the download is blocked, if any row has a field outside the schema, any answer-revealing key at any depth, a source case ID or triplet ID, a variant word, or an image that is a link instead of embedded bytes. `tests/test_exports_js.mjs` plants seven kinds of leak and checks each is caught.

The answer key carries both the opaque `case_id` and the `source_case_id`, so the scorer accepts predictions keyed either way.

### Full training file fields

| field | meaning |
|---|---|
| `case_id` | source ID, e.g. `triplet-000-base`, `occluded-002` |
| `test_id` | the opaque ID used in the test file and answer key |
| `triplet_id` | `triplet-NNN`, or null for hidden-ball puzzles |
| `seed` | scene seed for this triplet or hidden puzzle (see section 3) |
| `route` | question family: `wrist_horizontal_order`, `world_height_order` or `occluded_world_height_order` |
| `variant` | see the table in section 1 |
| `tier` | difficulty tier 1 to 5; higher tiers have smaller separations and camera angles |
| `question`, `choices` | exactly what the model sees |
| `answer`, `answer_index` | verified answer text and its index in `choices` |
| `measurements.margin_mm` | separation of the two ball centres along the asked axis, from the optical re-measurement |
| `measurements.margin_px` | separation of the two ball masks in the image, in pixels |
| `measurements.visible_pixels` | visible pixels per ball per camera (`exo`, `wrist`) |
| `measurements.optical_fit_error_mm` | per camera and ball, the distance in mm between the ball centre fitted from depth pixels and the physics centre at 1 ms steps |
| `parameters` | scene parameters (section 3), when the batch carries them |
| `process_state`, `process_state_query` | an intermediate visual question and its answer (reference batch) |
| `called_shot_2d_shortcut`, `called_shot_chiral_mirror` | the answer index a specific wrong heuristic would give: reading the flat overhead image, or mirroring the wrist camera. Null when the heuristic gives the right answer or does not apply |
| `images` | links to the camera sheet and the blueprint |

## 3. Parameter spec

From `make_parameters` and `nuisance_or_critical` in `proof/generate.py`. Distances in metres.

| parameter | how it is drawn |
|---|---|
| `tier` | `ordinal % 5 + 1`, where `ordinal` is the triplet number (plus 10 per retry) |
| `xy.A` | x uniform in [0.11, 0.145], y uniform in [0.007, 0.031] with a random sign; A and B swap sides on alternating pairs of triplets |
| `xy.B` | x uniform in [-0.145, -0.11], y as for A with the opposite sign |
| `height.B` | 0.12 |
| `height.A` | 0.12 ± gap, gap = 0.105 − 0.014 × (tier − 1); the sign alternates by triplet and route so A is higher in half the scenes |
| `wrist_azimuth_deg` | wrist route: ±(43 − 4 × (tier − 1)), sign alternating every four triplets. Height route: −56 |
| `light_position` | [−0.33, −0.28, 0.72]; the `nuisance_keep` variant moves it to [0.31, 0.25, 0.67] |
| `occluded` | true only for hidden-ball puzzles, which add an opaque cover over ball A |

Controlled edits:

- `critical_flip`, wrist route: `wrist_azimuth_deg` changes sign. The balls do not move; the camera turns, so left and right swap.
- `critical_flip`, height route: `height.A` is mirrored around `height.B` (2 × 0.12 − height.A), and ball A settles again.
- `nuisance_keep`: only `light_position` changes. The checker (gate G6) confirms that exactly this one field differs from the base.

Scene seeds: triplet `g` of a batch built from seed `s` uses `s + g + 200000 + 4001 × attempt`; hidden-ball puzzle `g` uses `s + g + 400000 + 4001 × attempt`, where `attempt` counts rejected tries. Choices are shuffled with a generator seeded from the same values. A batch with `n` triplets has ceil(n / 3) hidden-ball puzzles.

The fixed quality rules (not settings) are listed on the factory page under "Recipe and rebuild" with the code that enforces each: at least 25 mm and 12 px separation (`validator/gates.py` `MIN_METRES`, `MIN_PIXEL_MARGIN`), at least 250 visible pixels and 25% of the unblocked outline per needed ball (`MIN_PIXELS`, `MIN_FRACTION`), physics replay at 2 ms and 1 ms for 0.2 s with matching answers (`proof/generate.py` `physical`), and an optical re-measurement from depth and segmentation (`validator/sensor_geometry.py` `fit_sphere`).

## 4. Scoring a model

Write one prediction per line:

```json
{"case_id": "q01deab264795", "answer": "B"}
```

`answer` must be one of the case's choices (case and spaces are normalised); an integer `answer_index` is also accepted. Anything else is counted as invalid and wrong. If you run the same puzzle several times (for example with the choices rotated), add a `run` field so triplet consistency compares answers from the same run.

```bash
python scripts/score_answers.py --key answer-key.jsonl --predictions predictions.jsonl --json report.json
```

The key can also be the full training file, a pack folder (`results/proof_seed42_release`) or `site/evidence/workspace.json`.

The report gives:

- accuracy with a 95% Wilson interval;
- accuracy per variant and per route;
- triplet consistency, two ways: all three versions correct, and "flips on the flip and holds on the lighting change", which needs no answer key and shows whether the model reacts to the right thing;
- abstention on hidden-ball puzzles, and how often it guessed A or B instead;
- false abstention on answerable puzzles;
- invalid answers, unknown case IDs and key cases with no prediction.

### Checked against the recorded runs

`--recorded` re-parses the raw replies in `results/*/predictions.jsonl` with the same option-order and strict-JSON rules as `scripts/run_claude_proof_eval.mjs` and `evaluator/proof_eval.py`; `--strip-fences` applies their fence-stripped ("normalized") rule; `--check-stored` compares with the stored metrics next to the predictions.

```bash
python scripts/score_answers.py --key site/evidence/workspace.json \
  --predictions results/frontier_claude_sonnet46_40case/predictions.jsonl \
  --recorded --condition visual --strip-fences --check-stored
```

Accuracy, hidden-puzzle abstention and valid-reply counts match the stored files exactly for all four recorded models (Claude Sonnet 4.6 and Haiku 4.5 on 40 puzzles, Qwen2.5-VL-3B and SmolVLM2-2.2B on 7), in all three conditions (camera, blueprint, question only), strict and fence-stripped. `tests/test_score_and_hf.py` re-checks the two Claude runs.

What the scorer adds beyond the stored totals, for Claude Sonnet 4.6 with camera images (from [`samples/seed42/scores/claude_sonnet46_visual_normalized.txt`](../samples/seed42/scores/claude_sonnet46_visual_normalized.txt)): overall 124/160, but 40/48 on base scenes against 25/48 on `critical_flip`, and all three versions right in 16 of 48 triplet runs. The pooled number hides that the model often fails to change its answer when the scene changes.

## 5. Making splits

Never split per puzzle. The three versions of one scene share the question, the choices and most pixels, so putting `base` in train and `critical_flip` in test leaks the scene.

`scripts/to_hf_dataset.py` groups every puzzle that shares a `triplet_id` or a `seed`, stratifies the groups by route, orders them by a salted SHA-256 hash and assigns whole groups to train, validation and test (default 0.7 / 0.15 / 0.15 of groups). It then checks that no triplet, seed or group appears in two splits and refuses to write anything if one does.

```bash
python scripts/to_hf_dataset.py --pack results/proof_seed42_release --output hf_seed42
python scripts/to_hf_dataset.py --workspace site/evidence/workspace.json --output hf_seed42
python scripts/to_hf_dataset.py --jsonl physiologic3d-seed42-example-full.jsonl --output hf_seed42 --fetch-images
```

Output: `data/{train,validation,test}.parquet` with Hugging Face image features, `answer_key_test.jsonl`, `split_report.json` and `DATASET_CARD.md` with distributions computed from the rows written. On the seed-42 batch the split is 26 / 7 / 7 puzzles in 10 / 3 / 3 groups, identical from the pack folder and from `workspace.json`; see [`samples/seed42/hf/DATASET_CARD.md`](../samples/seed42/hf/DATASET_CARD.md).

```python
from datasets import load_dataset

ds = load_dataset("parquet", data_dir="hf_seed42/data")
hidden = ["answer", "answer_index", "process_state", "parameters_json", "measurements_json", "margin_mm"]
test_inputs = ds["test"].remove_columns(hidden)
```

For a fresh held-out test, build a new batch from a seed you have not used: every puzzle in it is new, and the checks are the same.

## 6. Limits

- Synthetic scenes from one simulator and renderer, two balls, three question families. Good scores here do not show general spatial reasoning.
- Small batches give wide intervals: 40 puzzles cannot separate models a few points apart. Report the Wilson interval, and prefer triplet-level metrics.
- Byte-identical rebuilds assume the same MuJoCo, Mesa and font versions (`proof/README.md`).
