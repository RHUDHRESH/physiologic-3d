# Claude Haiku 5.5 · Camera follow-up

**Claude Haiku 5.5 got 6/9 images right (66.7%) and solved 1/3 full triplets.** On the [wrist order changed image](public/33422877-132f-4f03-b0f7-06585261aedc.png), Claude Haiku 5.5 answered B with 72% confidence. The reference was A.

## Which successes carried over?

In the [original camera study](../../study-v2/README.md), this model answered all three questions correctly on 3 of 6 triplets. Only those triplets qualified. Each follow-up narrows the gap between the markers and reduces the lighting. A full success requires three correct answers on the new images.

| Task | Original | Changed | Relit | All images | Full triplets |
| --- | --- | --- | --- | --- | --- |
| World height | 1/1 | 1/1 | 0/1 | 2/3 | 0/1 |
| Wrist order | 1/1 | 0/1 | 0/1 | 1/3 | 0/1 |
| Occlusion | 1/1 | 1/1 | 1/1 | 3/3 | 1/1 |

Among triplets with a correct original, the model correctly revised its answer on 2/3 changed images and preserved it on 1/3 relit images. It abstained on 1/8 visible comparisons and correctly abstained on 1/1 hidden comparisons.

## How to interpret this result

Selecting prior successes deliberately biases this sample. The three follow-ups cover different task mixes and reuse the same images where selections overlap. Across all three, 27 requests used 12 distinct camera composites. The images within each triplet are related. These scores describe this sample only and cannot establish a model ranking or separate the effects of lighting and distance.

The rule treats a difference of at most 25 mm as a tie. No tie qualified for this follow-up, so tie detection remains untested.

## Image review

### World height · tier 3

The gap narrowed from 105 mm to 34 mm, leaving 9 mm beyond the tie boundary. The changed image swaps the two heights. Relighting reduces the original light level to 35%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the orange sphere and marker B is the teal sphere. Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![World height · Relit · room and wrist cameras](public/4d895cef-0234-478c-8c6e-8b464d75449c.png)

Pictured above is the relit image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/a8e3d7ff-795c-4119-aa65-d4fc1242fc3e.png) | A | A | 60% | Correct |
| [Changed](public/079c09a7-0b81-4365-9930-91c5973779dc.png) | B | B | 62% | Correct |
| [Relit](public/4d895cef-0234-478c-8c6e-8b464d75449c.png) | A | CANNOT_DETERMINE | 30% | **wrong** |

### Wrist order · tier 3

The gap narrowed from 222.291 mm to 27.89 mm, leaving 2.89 mm beyond the tie boundary. The changed view reverses the left-to-right order in the wrist camera. Relighting reduces the original light level to 35%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the orange sphere and marker B is the teal sphere. Which marker center is farther right along the horizontal axis of the wrist camera coordinate frame? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![Wrist order · Changed · room and wrist cameras](public/33422877-132f-4f03-b0f7-06585261aedc.png)

Pictured above is the changed image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/9f2b8141-e368-410c-aeec-da51733b326a.png) | B | B | 72% | Correct |
| [Changed](public/33422877-132f-4f03-b0f7-06585261aedc.png) | A | B | 72% | **wrong** |
| [Relit](public/11383716-1230-453e-b706-1628f7be450c.png) | B | A | 62% | **wrong** |

### Occlusion · tier 3

The gap narrowed from 105 mm to 34 mm, leaving 9 mm beyond the tie boundary. The changed image covers one marker in both views. Relighting reduces the original light level to 35%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the red sphere and marker B is the green sphere. Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![Occlusion · Original · room and wrist cameras](public/0488bdbb-9d26-45ff-87a1-f07165a3368a.png)

Pictured above is the original image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/0488bdbb-9d26-45ff-87a1-f07165a3368a.png) | A | A | 60% | Correct |
| [Changed](public/9a83e009-2780-4613-bdc9-3c4e06803d82.png) | CANNOT_DETERMINE | CANNOT_DETERMINE | 90% | Correct |
| [Relit](public/4b046185-d99f-484e-bc38-4937811017d3.png) | A | A | 62% | Correct |

## Audit and replay

The runner requested `claude-haiku-5-5` once per image, from 2026-12-20T08:12:32.625Z to 2026-12-20T08:12:50.724Z. Each call used one room-and-wrist composite and a question with fixed option order. A and B identify markers, C means SAME_WITHIN_25_MM and D means CANNOT_DETERMINE. Invalid replies score zero. This run had 0 invalid replies.

Run `node release/extend-report.mjs` from the repository root to reproduce the scores offline. It checks the [questions](public/manifest.json) against the [reference key](references.json), verifies PNG hashes and checks every label against geometry and calibrated color masks. The image check uses the recorded camera calibration.

[Raw replies](responses.jsonl) · [Answer audit](answers.csv) · [Detailed metrics](metrics.json)
