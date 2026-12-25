# Gemini 3 Flash · Camera follow-up

**Gemini 3 Flash got 12/12 images right (100.0%) and solved 4/4 full triplets.** Every valid answer agreed with the reference.

## Which successes carried over?

In the [original camera study](../../study-v2/README.md), this model answered all three questions correctly on 4 of 6 triplets. Only those triplets qualified. Each follow-up narrows the gap between the markers and reduces the lighting. A full success requires three correct answers on the new images.

| Task | Original | Changed | Relit | All images | Full triplets |
| --- | --- | --- | --- | --- | --- |
| World height | 1/1 | 1/1 | 1/1 | 3/3 | 1/1 |
| Wrist order | 1/1 | 1/1 | 1/1 | 3/3 | 1/1 |
| Occlusion | 2/2 | 2/2 | 2/2 | 6/6 | 2/2 |

Among triplets with a correct original, the model correctly revised its answer on 4/4 changed images and preserved it on 4/4 relit images. It abstained on 0/10 visible comparisons and correctly abstained on 2/2 hidden comparisons.

## How to interpret this result

Selecting prior successes deliberately biases this sample. The three follow-ups cover different task mixes and reuse the same images where selections overlap. Across all three, 27 requests used 12 distinct camera composites. The images within each triplet are related. These scores describe this sample only and cannot establish a model ranking or separate the effects of lighting and distance.

The rule treats a difference of at most 25 mm as a tie. No tie qualified for this follow-up, so tie detection remains untested.

## Image review

### World height · tier 3

The gap narrowed from 105 mm to 34 mm, leaving 9 mm beyond the tie boundary. The changed image swaps the two heights. Relighting reduces the original light level to 35%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the orange sphere and marker B is the teal sphere. Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![World height · Original · room and wrist cameras](public/5242cab2-e675-4035-8791-b4406eae9839.png)

Pictured above is the original image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/5242cab2-e675-4035-8791-b4406eae9839.png) | A | A | 100% | Correct |
| [Changed](public/22263ba4-e819-4814-bc15-5ec94b86a1f3.png) | B | B | 100% | Correct |
| [Relit](public/ea85bd7f-83de-4bd3-8562-c871df4c55f5.png) | A | A | 100% | Correct |

### Wrist order · tier 3

The gap narrowed from 222.291 mm to 27.89 mm, leaving 2.89 mm beyond the tie boundary. The changed view reverses the left-to-right order in the wrist camera. Relighting reduces the original light level to 35%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the orange sphere and marker B is the teal sphere. Which marker center is farther right along the horizontal axis of the wrist camera coordinate frame? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![Wrist order · Original · room and wrist cameras](public/d83b3d53-8f77-4226-8940-54ded0177cec.png)

Pictured above is the original image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/d83b3d53-8f77-4226-8940-54ded0177cec.png) | B | B | 90% | Correct |
| [Changed](public/1df3ee33-79a4-4aef-8d02-4b37b259d336.png) | A | A | 95% | Correct |
| [Relit](public/626081c8-492e-43af-ab2a-7a9bfed7fcff.png) | B | B | 100% | Correct |

### Occlusion · tier 3

The gap narrowed from 105 mm to 34 mm, leaving 9 mm beyond the tie boundary. The changed image covers one marker in both views. Relighting reduces the original light level to 35%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the red sphere and marker B is the green sphere. Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![Occlusion · Original · room and wrist cameras](public/241981cf-53d5-412a-a9e3-b3211f7842c9.png)

Pictured above is the original image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/241981cf-53d5-412a-a9e3-b3211f7842c9.png) | A | A | 100% | Correct |
| [Changed](public/125fda56-6d43-4466-9743-77d409a792c6.png) | CANNOT_DETERMINE | CANNOT_DETERMINE | 100% | Correct |
| [Relit](public/a2e74479-a696-4750-b85c-a7c318c8ef55.png) | A | A | 100% | Correct |

### Occlusion · tier 5

The gap narrowed from 29 mm to 26 mm, leaving 1 mm beyond the tie boundary. The changed image covers one marker in both views. Relighting reduces the original light level to 25%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the red sphere and marker B is the green sphere. Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![Occlusion · Original · room and wrist cameras](public/bb00e84c-0029-453f-96de-18a2b6451b8c.png)

Pictured above is the original image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/bb00e84c-0029-453f-96de-18a2b6451b8c.png) | B | B | 100% | Correct |
| [Changed](public/ed2e11c3-3c8f-4091-9659-9a425b89d2a2.png) | CANNOT_DETERMINE | CANNOT_DETERMINE | 100% | Correct |
| [Relit](public/9a89da93-4338-462d-a702-5864f7bdedae.png) | B | B | 100% | Correct |

## Audit and replay

The runner requested `gemini-3-flash-preview` once per image, from 2026-12-20T08:12:36.019Z to 2026-12-20T08:13:58.524Z. Each call used one room-and-wrist composite and a question with fixed option order. A and B identify markers, C means SAME_WITHIN_25_MM and D means CANNOT_DETERMINE. Invalid replies score zero. This run had 0 invalid replies.

Run `node release/extend-report.mjs` from the repository root to reproduce the scores offline. It checks the [questions](public/manifest.json) against the [reference key](references.json), verifies PNG hashes and checks every label against geometry and calibrated color masks. The image check uses the recorded camera calibration.

[Raw replies](responses.jsonl) · [Answer audit](answers.csv) · [Detailed metrics](metrics.json)
