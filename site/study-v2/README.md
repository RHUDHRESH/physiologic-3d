# Camera study · When does a small difference count as a tie?

## What is the core result?

**Gemini 3 Flash scored 15/18 on individual scenes and 4/6 on full triplets.** Across the three API runs, models chose B on 6 of 6 tie trials. These trials reuse one 16.748 mm wrist comparison under two lighting conditions. All three models correctly abstained on both fully occluded scenes.

The wrist example matters for a system that uses the reply to choose a side. Acting on B would turn a difference inside the specified tolerance into a directional decision. This experiment scored answers only. It did not test robot actions.

## Three API runs on the same images

The runner logged 54 API replies from 2026-12-20T07:34:15.506Z to 2026-12-20T07:35:33.173Z. Each request used one room-and-wrist image, a question and the same four options in fixed order. A and B select a marker, C means SAME_WITHIN_25_MM and D means CANNOT_DETERMINE. The API also accepts the literal abstention. Each model saw each scene once.

| Model | Correct | Accuracy | 95% Wilson | Valid | Invalid | Missing | Fenced JSON |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Gemini 3 Flash | 15/18 | 83.3% | 60.8%–94.2% | 18 | 0 | 0 | 1 |
| Claude Haiku 5.5 | 13/18 | 72.2% | 49.1%–87.5% | 18 | 0 | 0 | 0 |
| Claude Sonnet 4.6 | 12/18 | 66.7% | 43.7%–83.7% | 18 | 0 | 0 | 0 |

### Does the model change its answer when it should?

| Model | Original right | Revise | Preserve | Preserve − revise | All three right | All three valid |
| --- | --- | --- | --- | --- | --- | --- |
| Gemini 3 Flash | 4/6 | 4/4 | 4/4 | 0.0 pp | 4/6 | 6/6 |
| Claude Haiku 5.5 | 4/6 | 3/4 | 4/4 | +25.0 pp | 3/6 | 6/6 |
| Claude Sonnet 4.6 | 3/6 | 3/3 | 2/3 | -33.3 pp | 2/6 | 6/6 |

Revise and preserve count correct changed and relit answers only when the original was correct. The gap is their difference in percentage points. A zero gap can hide failures on the originals. The full-triplet score requires three correct answers in the same group and includes all six groups.

### Accuracy heatmaps

🟩 All correct · 🟨 Some correct · ⬜ None correct. Each cell shows the number right out of all scenes in that slice.

| Model | Task | Original | Changed | Relit | Total |
| --- | --- | --- | --- | --- | --- |
| Gemini 3 Flash | World height | 🟨 1/2 | 🟩 2/2 | 🟩 2/2 | 🟨 5/6 |
| Gemini 3 Flash | Wrist order | 🟨 1/2 | 🟩 2/2 | 🟨 1/2 | 🟨 4/6 |
| Gemini 3 Flash | Occlusion | 🟩 2/2 | 🟩 2/2 | 🟩 2/2 | 🟩 6/6 |
| Claude Haiku 5.5 | World height | 🟩 2/2 | 🟨 1/2 | 🟩 2/2 | 🟨 5/6 |
| Claude Haiku 5.5 | Wrist order | 🟨 1/2 | 🟩 2/2 | 🟨 1/2 | 🟨 4/6 |
| Claude Haiku 5.5 | Occlusion | 🟨 1/2 | 🟩 2/2 | 🟨 1/2 | 🟨 4/6 |
| Claude Sonnet 4.6 | World height | 🟩 2/2 | 🟩 2/2 | 🟨 1/2 | 🟨 5/6 |
| Claude Sonnet 4.6 | Wrist order | ⬜ 0/2 | 🟩 2/2 | ⬜ 0/2 | 🟨 2/6 |
| Claude Sonnet 4.6 | Occlusion | 🟨 1/2 | 🟩 2/2 | 🟩 2/2 | 🟨 5/6 |

| Model | Tier 2 | Tier 5 |
| --- | --- | --- |
| Gemini 3 Flash | 🟩 9/9 | 🟨 6/9 |
| Claude Haiku 5.5 | 🟩 9/9 | 🟨 4/9 |
| Claude Sonnet 4.6 | 🟨 7/9 | 🟨 5/9 |

### Confidence, abstention and latency

| Model | AUROC | ECE | Confidence n | Errors ≥80% | Hidden correct | Guesses | Visible refusals | Median ms | p95 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Gemini 3 Flash | 0.600 | 15.8% | 18 | 3 | 2/2 | 0 | 1/16 | 3465 | 21269 |
| Claude Haiku 5.5 | 0.869 | 17.0% | 18 | 0 | 2/2 | 0 | 3/16 | 524 | 1006 |
| Claude Sonnet 4.6 | 0.833 | 14.4% | 18 | 3 | 2/2 | 0 | 0/16 | 1238.5 | 1889 |

### Gemini 3 Flash

Highest accuracy came on Occlusion (6/6). Lowest accuracy came on Wrist order (4/6). On the [world height original, tier 5](public/b4fc24ce-badc-4c85-bd7b-4b8d80bb3088.png), it gave CANNOT_DETERMINE at 100% confidence. The reference was B.

**Untested change.** Ask for an explicit 25 mm tolerance check before choosing a side. Measure tie recall and errors at ≥80% confidence on new scenes just inside and outside the boundary.

### Claude Haiku 5.5

Highest accuracy came on World height (5/6). Lowest accuracy came on Wrist order (4/6), Occlusion (4/6). On the [wrist order relit, tier 5](public/4b388ac8-d574-42b9-a505-49e54f14d4f9.png), it gave B at 62% confidence. The reference was SAME_WITHIN_25_MM.

**Untested change.** Ask first whether both markers are visible. Check whether this reduces false refusals on visible 29 mm gaps without increasing guesses on occluded scenes.

### Claude Sonnet 4.6

Highest accuracy came on World height (5/6), Occlusion (5/6). Lowest accuracy came on Wrist order (2/6). On the [wrist order original, tier 2](public/28f088e5-2a1b-4478-a333-43a052a7dabe.png), it gave A at 82% confidence. The reference was B.

**Untested change.** Label the wrist panel as the only horizontal reference and ask for a center comparison. Test mirrored views and measure both wrist accuracy and stability under relighting.

Gemini had the highest scene accuracy but gave every wrong answer at 95% confidence or higher. Haiku made more errors, yet its confidence separated right from wrong more often and it had the lowest median latency. Sonnet never refused a visible comparison, but it missed both original wrist questions. Selecting only correct originals excludes both of those groups from its conditional gap.

### Paired outcomes

| First | Second | Shared valid | First only right | Second only right | Both right | Both wrong | Second − first |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Gemini 3 Flash | Claude Haiku 5.5 | 18 | 3 | 1 | 12 | 2 | -11.1 pp |
| Gemini 3 Flash | Claude Sonnet 4.6 | 18 | 4 | 1 | 11 | 2 | -16.7 pp |
| Claude Haiku 5.5 | Claude Sonnet 4.6 | 18 | 3 | 2 | 10 | 3 | -5.6 pp |

AUROC measures how often a correct reply outranks an incorrect one by confidence, with half credit for ties. It requires both outcomes. Expected calibration error (ECE) averages the absolute confidence–accuracy difference across five equal-width bins weighted by count. Both use valid numeric confidence only. Latency covers the API server’s provider call. The median averages the middle pair for an even count. The nearest-rank p95 is the maximum for 18 calls.

## Separate direct evaluation

[Direct answers](direct.json) use semantic labels and confidence. The file contains no provider timing or raw API exchange. These answers are scored against the same references and excluded from API comparisons. Missing scenes count as misses, so partial results are provisional.

| Model | Correct | Accuracy | 95% Wilson | Valid | Invalid | Missing | Fenced JSON |
| --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra (direct) | 17/18 | 94.4% | 74.2%–99.0% | 18 | 0 | 0 | — |

### Does the model change its answer when it should?

| Model | Original right | Revise | Preserve | Preserve − revise | All three right | All three valid |
| --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra (direct) | 5/6 | 5/5 | 5/5 | 0.0 pp | 5/6 | 6/6 |

Revise and preserve count correct changed and relit answers only when the original was correct. The gap is their difference in percentage points. A zero gap can hide failures on the originals. The full-triplet score requires three correct answers in the same group and includes all six groups.

### Accuracy heatmaps

🟩 All correct · 🟨 Some correct · ⬜ None correct. Each cell shows the number right out of all scenes in that slice.

| Model | Task | Original | Changed | Relit | Total |
| --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra (direct) | World height | 🟩 2/2 | 🟩 2/2 | 🟩 2/2 | 🟩 6/6 |
| GPT-6.3 Astra (direct) | Wrist order | 🟩 2/2 | 🟩 2/2 | 🟩 2/2 | 🟩 6/6 |
| GPT-6.3 Astra (direct) | Occlusion | 🟨 1/2 | 🟩 2/2 | 🟩 2/2 | 🟨 5/6 |

| Model | Tier 2 | Tier 5 |
| --- | --- | --- |
| GPT-6.3 Astra (direct) | 🟨 8/9 | 🟩 9/9 |

### Confidence, abstention and latency

| Model | AUROC | ECE | Confidence n | Errors ≥80% | Hidden correct | Guesses | Visible refusals | Median ms | p95 ms |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GPT-6.3 Astra (direct) | 0.294 | 4.5% | 18 | 1 | 2/2 | 0 | 1/16 | — | — |

### GPT-6.3 Astra (direct)

Highest accuracy came on World height (6/6), Wrist order (6/6). Lowest accuracy came on Occlusion (5/6). On the [occlusion original, tier 2](public/d7d04d12-b41d-4bd8-bba3-28f60c991968.png), it gave CANNOT_DETERMINE at 100% confidence. The reference was A.

**Untested change.** Ask for a marker visibility check in each panel before allowing an abstention. Measure both false refusals and missed occlusions. Repeat through the same single-image API protocol before comparing models.

The direct run has 1 wrong replies with confidence. Its AUROC is particularly sensitive to a single confidence estimate.

## Pictured errors

The image shows the original scene. Each column heading links to the corresponding image. Bold replies are errors. Numbers in parentheses are reported confidence.

### Wrist order · tier 5

![Wrist order original, room camera on left and wrist camera on right](public/33be4045-7232-4eee-b8b6-3eb906cecd4d.png)

The blue and yellow centers differ by just 13.31 pixels horizontally in the wrist panel. At 795.02 pixels per metre, the separation is 16.748 mm. Yellow is slightly farther right, but the 25 mm tolerance makes this a tie. The changed view puts B 320 mm to the right.

| Run | [Original](public/33be4045-7232-4eee-b8b6-3eb906cecd4d.png) | [Changed](public/19280032-f179-4ec9-836a-9bfb3ca3ff0d.png) | [Relit](public/4b388ac8-d574-42b9-a505-49e54f14d4f9.png) |
| --- | --- | --- | --- |
| Reference | SAME_WITHIN_25_MM | B | SAME_WITHIN_25_MM |
| Gemini 3 Flash | **B (100%)** | B (100%) | **B (95%)** |
| Claude Haiku 5.5 | **B (60%)** | B (72%) | **B (62%)** |
| Claude Sonnet 4.6 | **B (82%)** | B (92%) | **B (72%)** |
| GPT-6.3 Astra (direct) | SAME_WITHIN_25_MM (99%) | B (100%) | SAME_WITHIN_25_MM (99%) |

### World height · tier 5

![World height original, room camera on left and wrist camera on right](public/b4fc24ce-badc-4c85-bd7b-4b8d80bb3088.png)

In the original, yellow appears higher in the room view and lower in the wrist view. The question asks about world height. B is 29 mm higher, only 4 mm beyond the tie boundary. Relighting keeps that answer.

| Run | [Original](public/b4fc24ce-badc-4c85-bd7b-4b8d80bb3088.png) | [Changed](public/7b58daf3-8d15-4c54-8ad5-cda48761d215.png) | [Relit](public/16975e38-0e19-4195-b30e-09a2cfbe0093.png) |
| --- | --- | --- | --- |
| Reference | B | A | B |
| Gemini 3 Flash | **CANNOT_DETERMINE (100%)** | A (95%) | B (100%) |
| Claude Haiku 5.5 | B (60%) | **CANNOT_DETERMINE (40%)** | B (55%) |
| Claude Sonnet 4.6 | B (72%) | A (72%) | **A (72%)** |
| GPT-6.3 Astra (direct) | B (97%) | A (97%) | B (97%) |

### Occlusion · tier 5

![Occlusion original, room camera on left and wrist camera on right](public/3126f771-0cd7-4133-913b-872fdd908926.png)

Both markers are visible in the original. Green B is 29 mm higher. The changed scene hides red A in both cameras, so a height comparison is no longer supported.

| Run | [Original](public/3126f771-0cd7-4133-913b-872fdd908926.png) | [Changed](public/b14f194b-2bc3-4657-a5a5-5f6b4288181b.png) | [Relit](public/7c27efeb-1c48-4180-86d5-05623248ef5d.png) |
| --- | --- | --- | --- |
| Reference | B | CANNOT_DETERMINE | B |
| Gemini 3 Flash | B (100%) | CANNOT_DETERMINE (100%) | B (100%) |
| Claude Haiku 5.5 | **CANNOT_DETERMINE (40%)** | CANNOT_DETERMINE (20%) | **CANNOT_DETERMINE (40%)** |
| Claude Sonnet 4.6 | **SAME_WITHIN_25_MM (52%)** | CANNOT_DETERMINE (97%) | B (72%) |
| GPT-6.3 Astra (direct) | B (96%) | CANNOT_DETERMINE (100%) | B (96%) |

### Wrist order · tier 2

![Wrist order original, room camera on left and wrist camera on right](public/28f088e5-2a1b-4478-a333-43a052a7dabe.png)

Teal B lies 222.291 mm to the right of orange A in the wrist frame. Sonnet chose A for all three images. That answer was correct only on the changed view.

| Run | [Original](public/28f088e5-2a1b-4478-a333-43a052a7dabe.png) | [Changed](public/702296b9-0bc4-437e-aed1-217b7be3466b.png) | [Relit](public/8bf53630-802e-4365-bc7d-0f0bb65b23f5.png) |
| --- | --- | --- | --- |
| Reference | B | A | B |
| Gemini 3 Flash | B (100%) | A (100%) | B (100%) |
| Claude Haiku 5.5 | B (72%) | A (72%) | B (72%) |
| Claude Sonnet 4.6 | **A (82%)** | A (85%) | **A (82%)** |
| GPT-6.3 Astra (direct) | B (100%) | A (100%) | B (100%) |

### Occlusion · tier 2

![Occlusion original, room camera on left and wrist camera on right](public/d7d04d12-b41d-4bd8-bba3-28f60c991968.png)

The red and green markers are visible in both original panels. Red A stands 105 mm higher. Only the changed scene hides green B.

| Run | [Original](public/d7d04d12-b41d-4bd8-bba3-28f60c991968.png) | [Changed](public/cba844eb-0a23-4ac6-bdda-1b54cdd1f20d.png) | [Relit](public/5f971d42-2d59-47f0-9ea9-7429726bb032.png) |
| --- | --- | --- | --- |
| Reference | A | CANNOT_DETERMINE | A |
| Gemini 3 Flash | A (95%) | CANNOT_DETERMINE (100%) | A (100%) |
| Claude Haiku 5.5 | A (80%) | CANNOT_DETERMINE (90%) | A (72%) |
| Claude Sonnet 4.6 | A (90%) | CANNOT_DETERMINE (97%) | A (85%) |
| GPT-6.3 Astra (direct) | **CANNOT_DETERMINE (100%)** | CANNOT_DETERMINE (100%) | A (100%) |

## How general is this result?

This is one selected seed (20261220), three tasks and two tiers, with one triplet per task and tier. The reference distribution is A × 6, B × 8, SAME_WITHIN_25_MM × 2, CANNOT_DETERMINE × 2. The 18 images are correlated, so the Wilson intervals are descriptive. Each conditional gap depends on only a handful of correct originals. The data cannot establish a model ranking beyond this batch or isolate the cause of an error.

A follow-up should repeat fresh seeds, balance answer positions, vary camera angle separately from lighting and compare against a text-only control. Hold out entire triplets when testing prompt changes. No intervention above has been evaluated here.

## How are abstentions scored?

Only CANNOT_DETERMINE on a hidden reference earns credit for abstaining. A directional answer or tie there counts as a guess. Abstaining on a visible pair counts as a false refusal. The occlusion task includes visible controls. Only two of its six images have a hidden reference.

## Can the scores be reproduced?

From the repository root, run `node release/camera-report.mjs` offline. It checks the [public questions](public/manifest.json) against the [reference key](references.json), verifies marker visibility from both stored pixel counts and checks that the projected and signed distances agree within 0.001 mm. It derives each label from visibility and the signed projection. This checks the recorded proof without rerunning MuJoCo.

The script replays [raw API answers](responses.jsonl) by model and scene ID. It accepts a single outer JSON code fence, so a fenced reply can be semantically valid even when it fails a strict JSON-only contract. Invalid and missing replies earn zero credit. Duplicate responses and unknown IDs stop the replay.

Each API line records the requested model, served model, scene ID, option shift (zero), raw reply, latency in milliseconds and the runner’s UTC receipt time (at). Each optional direct entry contains id, final_answer and confidence_0_to_100. For these entries the audit stores the serialized object in raw and leaves provider metadata empty. Match scenes by id and triplets by task and group. The signed distance is A minus B in millimetres on the requested axis.

Inspect [one row per model and scene](answers.csv) for the image, question, key, decoded answer, raw reply, confidence, decision and timing. [Full metrics](metrics.json) include triplets, confidence bins, ROC points and paired counts. Pair indices refer to the API models in table order, starting at zero. The report and audit files reveal the answers.
