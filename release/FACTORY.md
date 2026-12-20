# PhysioLogic-3D | Production guide

Open [Factory.html](Factory.html) in a current Chrome or Edge. It runs offline. On Windows with Node 24, [START-FACTORY.cmd](START-FACTORY.cmd) also enables persistent bulk jobs on this machine. The downloaded application includes the million-order record and sample images. The large customer and private dataset ZIPs are separate.

See [the research guide](RESEARCH-START.md) for custom decisions, motion data, annotation and benchmark charts.

## From a customer request to an accepted shipment

1. **Specify the decision.** Choose routing, inspection or a mixed set as a starting point. Select a capability and purpose. Evaluation defaults to standard sampling, stress testing to answer-changing pairs, training to geometric variation, and human review to multiple tasks with CSV. Alternatively, open Describe your order and use Apply settings. Review any unrecognized or conflicting requirements. Only structured settings control the solver. [Supported wording](BRIEF.md)
2. **Define the physical constraints.** Select a layout and robot footprint, or use World editor to draw an environment, set scale, anchors, walls and pallet dimensions. Save the grid. Choose Saved world in the order desk and select that JSON. Use Standard for fixed footprint, scale and anchors. Variation can resample them.
3. **Set the order size.** Enter up to 1,000 units per desk order. One pair is two worlds. Multi-task and Variation create seven questions per world. Batch size controls the number of requested units per generation step. The seed and batch size both affect reproducibility. Save the recipe before leaving the page.
4. **Set acceptance rules.** Open Quality limits. Specify minimum order fulfillment, maximum single-answer share, model score target and optional hourly rate. Choose Output format below Quality limits. The model target is evaluated only on submitted predictions. Cost covers measured generation time at the entered rate.
5. **Run and inspect.** Click Start production. Select a step to see how it works. Use Asset preview to inspect the plan, prompt and answer, or Run log for batch timing and rejection reasons. Use Motion for controller comparisons.
6. **Challenge the verifier.** In Quality & repair, test a corrupted answer. A copy of the order gets one wrong key. The verifier checks it and leaves your data intact. A public export requires passing coverage, identifiers, layout uniqueness, answer verification, yield and concentration checks.
7. **Repair a failed order.** The default routing example produces 91 yes answers in 100. The 70% concentration limit holds delivery. Generate a repair candidate to obtain 50 yes and 50 no. Compare the two revisions. The repair produces a new diagnostic distribution for the weakest family. It can change scope and include some previous layouts. A revision must pass on its own. A narrower order cannot fulfill an unchanged multi-family contract.
8. **Ship and score.** Download only the blind ZIP for the evaluated party. Keep the audit file with your team. Model test accepts JSONL predictions with id and prediction. Compare files on the same order and inspect the first miss. Generate around a failure creates 40 diagnostic requests from its world. Supply fresh predictions for any new order.

The last ten desk runs are selectable during the page session. Save files before reload. It is possible for distinct seeds to generate related layouts. Split training and evaluation by source environment and related variations.

## Delivery formats

| Format | Intended use |
| --- | --- |
| JSONL and SVG | Streaming evaluation. Render SVGs as pixels before visual inference |
| JSONL and PNG | Pixel-only inputs without exposing SVG coordinates |
| CSV and SVG | Review in a spreadsheet. Preserve IDs as text |
| JSON and SVG | Local applications that consume a JSON array |
| ImageFolder and PNG | One raster per question and metadata.jsonl. The ZIP and images were checked. Loading in the Hugging Face library remains untested |

Every blind desk ZIP includes a prediction template and instructions. The private file adds reference answers, parameters, the order, acceptance report and any scores recorded at export time. Save the private file again after scoring if you need those results. Grading uses normalized exact match, accepting equivalent numeric responses. Missing rows count as errors. Duplicate and unknown IDs are rejected.

## Bulk manufacturing and evidence

[Production](Production.html) can show the saved run without a server. With START-FACTORY.cmd it also starts local jobs, tracks completed rounds, previews actual ZIP members, resumes checkpoints and checks file hashes at download. Keep the console window open. [BULK.md](BULK.md) covers disk requirements and replay. Bulk orders currently use all seven grid families in variation mode and JSONL with SVG. The desk's configurable formats and acceptance gates apply to desk orders. A bulk completion indicates verification under the bulk rules, without adoption of a desk customer's contract.

| Production measurement | Result |
| --- | ---: |
| Requested and accepted unique obstacle layouts | 144,000 |
| Verified questions across four layout families | 1,008,000 |
| ZIP pairs | 154 |
| Engine rejections | 1,193 |
| Repeated renders | 150 |
| Additional repeated layouts | 6,766 |
| Unused candidates after quota | 29 |
| Cross-order ID conflicts within this run | 0 |
| Generation, JS checks, packaging and writes | 50.529 s |
| Separate Python verification of exported plans | 209.437 s |

The measured **100×** increase compares the delivered question count with the 10,080-question sample. The earlier 11,880-plan throughput benchmark used a different workload. These numbers describe synthetic geometry on this computer. The seven questions about each image share evidence.

The Python verifier rebuilt the plan from SVG primitives and recomputed all seven answers. Each of four layout families was held out in turn. A nonvisual rule learned the most frequent answer for each question string on the other three families, backing off to the family majority. The step length was normalized. Route accuracy was 109,392/144,000 (76.0%), versus 96,296/144,000 (66.9%) with a constant family guess. This exposes a shortcut. [The matched challenge](STRESS.md) pairs opposite labels for the same words. Always answering yes scored 1,200/2,400 and 0/1,200 complete pairs. This is a deterministic baseline. No new frontier-model results are implied.

## Reproduce on a working copy

Run from the release directory with Node 24 and Python 3.10+. Choose unused output paths. The million order and the matched challenge have separate downloads.

```powershell
node bulk.mjs --out ../replay --plans 144000 --workers 4 --seed Delhi-100x
node bulk.mjs --out ../replay --resume
python verify_orders.py ../replay
python collect.py ../replay ../deliveries
python score_orders.py ../deliveries/PRIVATE-replay.zip predictions.jsonl private-score.json
```

For the matched challenge pass its private.zip to score_orders.py. The scorer also accepts a single grid private ZIP. It reports coverage, per-family counts, pair correctness when available and the first 50 errors. It does not load Tabletop Lab packages.

Rebuild the interface with `node build-desk.mjs`, `python build-console.py` and `node portable.mjs`. Run `node --test --test-isolation=none *.test.mjs` on a shell that expands wildcards or supply the filenames explicitly. The separate DOM checks use jsdom with `node desk-test.cjs` and `node ui-test.cjs`. The embedded Chromium run is documented in [QA.md](QA.md).

See the [public competitor review](COMPETITORS.md) and [open research systems](RESEARCH.md) for design references. The original submission, experimental records and earlier presentation remain separate from these extensions.
