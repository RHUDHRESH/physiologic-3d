# PhysioLogic-3D research edition

Extract the private ZIP and open [Factory.html](Factory.html). This is an extension to the recovered submission. The original submission and previous release are preserved separately. All interactive demos run from files. On Windows, [START-FACTORY.cmd](START-FACTORY.cmd) with Node 24 adds local bulk jobs.

**Keep the studio and this archive private.** They contain labels. Share only the generated evaluation ZIP with a blind evaluator. Render vector plans to pixels for image-only tests. Export any work you want to keep before leaving a page.

## Show the customer a complete order

1. Open [Factory](Factory.html). Choose the decision and intended use. Document why it matters in Customer brief. Structured settings govern the simulator. Save the recipe. On the default order, click Start production. A 91% majority answer triggers the 70% quality limit. Test a damaged key, then generate a repair candidate. The new diagnostic order has a 50/50 split. The result measures label balance. It does not establish model improvement.
2. In [Custom tasks](Rules.html), keep both conditions. The first cart needs 5.5 m and has a clear view. Change 8 m to 2 m and click Generate & verify. The same image now has the opposite answer because the requirement changed. Choose up to 12 conditions from seven measurements. Require any, all or a specified minimum. The private ZIP includes each measurement and decision. A second calculation checks the clauses. This separate builder displays concentration warnings and does not enforce the order desk's release limits.
3. Use [World editor](Studio.html) to draw a floor, move endpoints and set robot and pallet dimensions. Save world.json and import it into the order desk, Custom tasks or [Motion Lab](Motion.html). For one-cell interventions use Studio. For camera selection open [Active perception](Studio.html?view=perception). [Tabletop](Lab.html) produces multi-view object problems.
4. In Motion Lab, select Planned at 12 cells/s on the assembly preset, then Turn-aware at the same speed. Play or scrub the traces. Generate a matched dataset and export the training, blind and audit archives separately. The [motion guide](MOTION-LAB.md) describes the labeled CSV. Training CSV velocities and forces are reconstructed from positions under this fixed simulation model. [Trajectory schema](trajectory.md)
5. In [Data lab](Data.html), open a motion CSV, a private annotation JSONL or your own CSV/JSON records. Pick a chart and fields, click a mark, tag the record, enter a correction and save the review. Export labels to resume later. Corrections remain separate from verified source labels. For a model comparison, import rows with a binary label and a numeric score. Inspect ROC, precision–recall, confusion counts, histograms, heatmaps and scatter plots. Save each chart as SVG. [Import and scoring guide](DATA.md)
6. Open [Benchmarks](Atlas.html). Press F for presentation mode and use the arrow keys. [PDF](Atlas.pdf) contains vector charts. [PowerPoint](Atlas.pptx) uses fixed slide images with editable speaker notes so Windows font substitutions cannot move figures.

## Defend the numbers

- The local visual order contains 144,000 unique obstacle layouts and 1,008,000 questions across seven families. The independent SVG checker recomputed the answers. The 2,400-item matched challenge is a subset. The two large visual archives and the matched PNG order are separate from this kit. See [production instructions](FACTORY.md).
- Motion covers 72 reachable edited layouts and 648 simulated trials. Every layout gets three controllers at three speeds. The 327 successes and 321 collisions cover both training and evaluation. Repeated runs share geometry. The independent replay checks the sampled positions. A physical robot, arbitrary CAD, free-form manipulation and sensor noise are outside this model.
- In Data lab choose **Held-out risk**. A training lookup keyed by order, controller and requested speed ranks 85 collisions against 77 successes on 18 unseen layouts. ROC AUC is 0.992. The 95% interval of 0.983 to 0.999 resamples whole test layouts within order and holds the training lookup fixed. This image-free shortcut is a reason to match settings across opposite outcomes. The **Training sample** button uses speed alone on 324 warehouse training trials and gives a different AUC of 0.633.
- [Compute](Compute.html) packages the C-DAC Slurm plan and optional Colab experiment. The 10,080,000-question plan has a local 5,600-question rehearsal. Remote execution, fresh paid inference and model training are unmeasured. The Colab experiment requires the separate matched customer ZIP. Keep grading local.

## Reproduce the release

The private kit includes the two motion orders under `reproduction/motion` and `reproduction/motion/varied`, visual summaries, an earlier 10,080-question sample, checksums, sources and screenshots. The main workspace keeps the source orders under `orders-local`. From the extracted folder, run these PowerShell commands as needed.

```powershell
node build-desk.mjs
node rollout-build.mjs
python build-compute.py
$tests = Get-ChildItem -File -Filter '*.test.mjs' | ForEach-Object { $_.Name }
node --test --test-isolation=none @tests
node data-test.mjs
python colab_test.py
python atlas.py
python atlas-pptx.py
python pack.py
```

Use Node 24. Presentation builds use Windows fonts, Python, reportlab, pypdfium2, Pillow and python-pptx. Rebuilding refreshes Data lab's held-out scores. Optional browser checks use PySide6 with Qt WebEngine. [QA record](QA.md) · [Data behind the graphs](atlas-metrics.json) · [Held-out scores](evidence/held-out-risk.jsonl)
