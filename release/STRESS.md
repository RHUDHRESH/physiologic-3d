# Matched visual challenge

This order contains **2,400 distinct plans and 1,200 pairs** selected from the first four shards of the completed million-question order. Each plan appears once. The challenge is a subset of that order, so exclude the source plans from any training or calibration data used for this evaluation.

| Preset | Route pairs | Placement pairs | Visibility pairs | Questions |
| --- | ---: | ---: | ---: | ---: |
| Warehouse | 100 | 100 | 100 | 600 |
| Assembly | 100 | 100 | 100 | 600 |
| Inspection | 100 | 100 | 100 | 600 |
| Sorting | 100 | 100 | 100 | 600 |
| Total | 400 | 400 | 400 | 2,400 |

Each pair contains one yes and one no answer for the same question text and preset. Route and visibility questions match on robot size. Placement questions match on pallet dimensions. Plans may differ in multiple cells and other properties. These pairs test sensitivity to visual differences without isolating a single causal change.

## Evaluation

Give the evaluator **customer.zip** only. The supplied version contains 2,400 PNGs and a questions.jsonl file with opaque IDs, image paths and question text. Deterministically hashed IDs shuffle question order separately from image order. Pair membership and original identifiers stay in the private archive.

Collect one prediction per question ID. Join against answers.jsonl in private.zip. Count missing or invalid predictions as incorrect. For pair accuracy, use pairs.jsonl and give credit only when both answers are correct. Keep the summary and source order private. Having access to the original order could allow direct image matching.

The supplied set has 1,200 yes and 1,200 no answers. Each of its 21 exact question strings is individually balanced. The global majority baseline scores **50%**, as does the best single answer chosen separately for each exact question string. Both score **0%** on complete pairs. These are counts calculated from answer frequencies. No model was run. A predictor using row order, IDs, image features or an external lookup has information outside these baselines. The sampling procedure does not estimate accuracy on the entire source population.

## Rebuild and check

From the release folder, use Node 24 with a completed [bulk order](BULK.md). Run with no arguments to read `../orders-local/million` and write `../orders-local/stress`. To preserve the supplied delivery, name a separate output directory.

```sh
node stress.mjs ../orders-local/million ../orders-local/stress-replay
python check_delivery.py ../orders-local/stress-replay/svg.zip ../orders-local/stress-replay/private.zip
```

The script checks each consumed archive's SHA-256 against the source manifest. It reads stored ZIP entries written by the bulk CLI, matches eligible candidates in source order, and checks every retained question and answer through the release engine and delivery audit. It stops if any preset and family cannot supply 100 pairs. The source hashes, label counts, renderer versions and output checksums are in summary.json.

When the local Node environment can resolve **sharp**, the script renders the PNG delivery from the audited SVGs. The supplied run used sharp 0.35.5. Fonts and renderer versions can affect PNG bytes. Without sharp, customer.zip contains the SVG version and summary.json records `"format": "svg"`. The script always writes svg.zip for independent geometric verification.

The Python checker decoded and solved all 2,400 supplied vector plans, 800 per family. The PNG archive also passed ZIP integrity checks and contained 2,400 distinct PNG digests with matching question records. A visual spot check confirmed legible coordinates and markers. Independent answer verification operates on the SVG geometry.
