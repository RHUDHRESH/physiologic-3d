# Claude Sonnet 4.6 · Camera follow-up

**Claude Sonnet 4.6 got 4/6 images right (66.7%) and solved 1/2 full triplets.** On the [occlusion original image](public/c8cc3010-ce54-4aa3-b9c2-f580d4c34bd9.png), Claude Sonnet 4.6 answered SAME_WITHIN_25_MM with 62% confidence. The reference was A.

## Which successes carried over?

In the [original camera study](../../study-v2/README.md), this model answered all three questions correctly on 2 of 6 triplets. Only those triplets qualified. Each follow-up narrows the gap between the markers and reduces the lighting. A full success requires three correct answers on the new images.

| Task | Original | Changed | Relit | All images | Full triplets |
| --- | --- | --- | --- | --- | --- |
| World height | 1/1 | 1/1 | 1/1 | 3/3 | 1/1 |
| Occlusion | 0/1 | 1/1 | 0/1 | 1/3 | 0/1 |

Among triplets with a correct original, the model correctly revised its answer on 1/1 changed images and preserved it on 1/1 relit images. It abstained on 0/5 visible comparisons and correctly abstained on 1/1 hidden comparisons.

## How to interpret this result

Selecting prior successes deliberately biases this sample. The three follow-ups cover different task mixes and reuse the same images where selections overlap. Across all three, 27 requests used 12 distinct camera composites. The images within each triplet are related. These scores describe this sample only and cannot establish a model ranking or separate the effects of lighting and distance.

The rule treats a difference of at most 25 mm as a tie. No tie qualified for this follow-up, so tie detection remains untested.

## Image review

### World height · tier 3

The gap narrowed from 105 mm to 34 mm, leaving 9 mm beyond the tie boundary. The changed image swaps the two heights. Relighting reduces the original light level to 35%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the orange sphere and marker B is the teal sphere. Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![World height · Original · room and wrist cameras](public/95499aef-817d-4663-8f7d-3604dc44f63c.png)

Pictured above is the original image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/95499aef-817d-4663-8f7d-3604dc44f63c.png) | A | A | 72% | Correct |
| [Changed](public/d5c3cdd6-a70d-4b33-aae4-f9d29e215329.png) | B | B | 72% | Correct |
| [Relit](public/ea9240da-8104-4a5e-ad88-0f31c917cc09.png) | A | A | 72% | Correct |

### Occlusion · tier 3

The gap narrowed from 105 mm to 34 mm, leaving 9 mm beyond the tie boundary. The changed image covers one marker in both views. Relighting reduces the original light level to 35%.

The tabletop displays a calibrated 2 cm square grid. Marker A is the red sphere and marker B is the green sphere. Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.

![Occlusion · Original · room and wrist cameras](public/c8cc3010-ce54-4aa3-b9c2-f580d4c34bd9.png)

Pictured above is the original image. Each row links to its own camera pair.

| Image | Reference | Model answer | Confidence | Result |
| --- | --- | --- | --- | --- |
| [Original](public/c8cc3010-ce54-4aa3-b9c2-f580d4c34bd9.png) | A | SAME_WITHIN_25_MM | 62% | **wrong** |
| [Changed](public/d4c1a2b7-ede5-4129-9c32-912967954af8.png) | CANNOT_DETERMINE | CANNOT_DETERMINE | 95% | Correct |
| [Relit](public/f4d53dd3-a2fc-4889-9e75-6e17f134bcd9.png) | A | SAME_WITHIN_25_MM | 62% | **wrong** |

## Audit and replay

The runner requested `claude-sonnet-4-6` once per image, from 2026-12-20T08:12:32.370Z to 2026-12-20T08:12:49.083Z. Each call used one room-and-wrist composite and a question with fixed option order. A and B identify markers, C means SAME_WITHIN_25_MM and D means CANNOT_DETERMINE. Invalid replies score zero. This run had 0 invalid replies.

Run `node release/extend-report.mjs` from the repository root to reproduce the scores offline. It checks the [questions](public/manifest.json) against the [reference key](references.json), verifies PNG hashes and checks every label against geometry and calibrated color masks. The image check uses the recorded camera calibration.

[Raw replies](responses.jsonl) · [Answer audit](answers.csv) · [Detailed metrics](metrics.json)
