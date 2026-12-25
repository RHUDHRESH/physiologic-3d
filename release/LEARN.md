# Learning lab

Open [Learn.html](Learn.html) directly. It embeds the grid engine, model, styles and experiment. No server, API key or installation is needed for the page. Select a seed and an extra layout budget, then choose **Run experiment**. The default seed is 42. Changing the budget for a fixed seed preserves the initial and held-out sets. Only the last completed run is exported.

The question is whether a square robot can reach its goal by moving one cell at a time in four directions. Switching to **Both sizes correct** counts only layouts for which both decisions match the engine. Use the prediction inspector to step through mistakes, corrections, regressions or disagreements between the two retrained models. Orange text denotes incorrect decisions. The printed scores are rounded after deciding at 0.5.

## Results across 20 seeds

The following means cover seeds 0 through 19, each with 32 initial layouts, 240 candidate layouts and 120 unseen layouts. The two retrained models each acquired 24 layouts or 48 task labels. Each model was tested on the same 240 held-out tasks within a seed. Each seed contributes equally. The default interactive seed 42 is outside this sweep.

| Model | Mean ROC AUC | AUC sample SD | Accuracy | Both sizes correct |
| --- | ---: | ---: | ---: | ---: |
| Initial | 0.9581 | 0.0094 | 87.21% | 74.42% |
| Random | 0.9598 | 0.0099 | 87.77% | 75.54% |
| Targeted | 0.9595 | 0.0090 | 87.60% | 75.21% |
| Size alone | 0.7746 | 0.0285 | 77.31% | 54.63% |
| Density alone | 0.8137 | 0.0305 | 72.19% | 44.88% |

**Targeting showed no consistent advantage over random selection.** Its paired AUC difference averaged −0.00026 with sample SD 0.00686 across seeds. It won on 9 seeds and lost on 11. Accuracy averaged 0.17 percentage points lower, with 7 wins, 3 ties and 10 losses. Even the single-feature models exploit substantial regularities in this generator. These measurements do not establish general route reasoning or physical safety.

The [per-seed CSV](learn-seeds.csv) records fractions at full precision. The targeted model uses the prefix `score`. Standard deviations describe variation across runs. Tasks from the same layout share obstacles, so counting all individual tasks as independent would overstate the available evidence.

## Protocol

1. Draw fresh 14 × 10 layouts from the engine's blank preset with a seeded 32-bit linear congruential generator. Start and goal columns are 1 and 11. Draw their rows independently from 0 through 8. Choose a per-layout wall probability uniformly from 0.04 to 0.46. Sample cells independently outside the two reserved 2 × 2 footprints. Reject repeated wall grids anywhere within a run. Query the same anchors with side lengths 1 and 2. Never split a pair.
2. Use [engine.mjs](engine.mjs) to label initial tasks and check agreement between breadth-first search and reverse A*. Features come exclusively from the grid. They include robot side, wall fraction, Manhattan separation, minimum and mean free sides of the two footprints, peak wall fraction in a column, wall fraction across the rows spanned by the footprints and side times wall fraction. Free sides count unobstructed adjacent strips in bounds. No route, answer, solver output, seed or ID enters a feature.
3. Fit logistic regression from zero with training-only standardization, a free intercept, 180 full-batch gradient steps of size 0.22 and an L2 gradient coefficient of 0.015. Compute initial errors with four folds, holding out every fourth layout together with its size pair. Each fold refits its own scaler and weights. Group these errors by 0–20, 21–41 and 42 or more walls.
4. Score the unlabeled pool with the full initial fit. Rank layouts by `(errors + 1) / (tasks + 2) + 0.5 × max(1 − 2 × abs(score − 0.5))`. The error term uses the wall count group. The maximum is over the two robot sizes. Select the highest ranks, breaking ties in original draw order. The random control takes the same number from the start of the unsorted independent draw. Selections can overlap.
5. Request labels only after selection. Refit each model from scratch using the initial set plus its own additional layouts. Fit two one-feature controls on the targeted training set. Obtain held-out labels last. Predict **yes** at scores of at least 0.5. ROC AUC gives half credit to ties and is undefined for a single class. Repeated tuning on the same holdout makes it unsuitable for an independent final test.

## Exports and verification

**Predictions · JSONL** contains all held-out rows, including labels, worlds, layout IDs and five unrounded scores. Keep it separate from blind evaluation inputs. In [Data lab](Data.html) choose **Open CSV or JSON**, then select the JSONL file. The positive label is `yes`. Use `score` for targeted, `before` for initial, `random` for random selection, and `robotOnly` or `densityOnly` for shortcut controls.

**Recipe · JSON** records seed, budget, protocol settings, selected group IDs, diagnostic counts, feature order, fitted models and metrics. Re-enter the seed and budget in the same version of the page to reproduce the run. Model indices are zero-based. Each weight vector starts with the intercept.

From the project root, use Node to rebuild, exercise five tests, or regenerate the CSV and print paired summaries. The optional Python check uses PySide6 to open the local page in offscreen Chromium, test narrow and desktop widths, change settings, download both files and reproduce ROC AUC in Data lab.

```sh
node release/learn-build.mjs
node release/learn-test.mjs
node release/learn-seeds.mjs
python release/learn-qt.py
```
