# Data lab

Open [Data.html](Data.html) directly in a browser. The file embeds the example and runs without a server. Import a local file, pick a row or a chart mark, fill in a review and select **Save review** before moving to another row. Export before closing the tab. No data is uploaded or saved to browser storage.

## Included example

The 324 records come from `episodes.jsonl` in `orders-local/motion/varied/Motion-Training.zip`. The warehouse simulation used seed `warehouse-matched-v1`, 36 training layouts, three controllers and three requested speeds. The held-out layouts are absent. Source fields include policy, speed in cells per second, status, elapsed seconds, peak speed in cells per second, distance in metres, contact count and opaque episode and layout IDs.

The initial ROC ranks **collision** above success by **requested speed**. AUC rounds to 0.633. This describes one association in training simulations. It does not measure model performance or establish causality. Nine episodes share each layout. Use the heatmap to check counts by speed and policy, then search for a policy to see how its distribution changes.

## Import and annotate

Choose **Held-out risk** to reproduce slide 8 of [the benchmark atlas](Atlas.html). The 162 labels come from 18 unseen layouts. Each score is the collision frequency for that order, controller and speed on training layouts. Select **Training sample** to return to the separate 324-row speed example. Scores use full precision. Hover over the displayed threshold for its exact value. The source for the held-out example is [held-out-risk.jsonl](evidence/held-out-risk.jsonl).

- Choose UTF-8 CSV with a unique header, JSONL or NDJSON with one object per line, or JSON containing an array, a single object or a `rows` array. Limits are 32 MiB, 50,000 records and 256 columns. CSV values remain strings. Use top-level fields for chart axes.
- The [Factory](Factory.html) private annotation file includes answers. Keep that file and its exports private. Grid descriptions under `world` can be objects or JSON strings. Preview colors indicate obstacles in ink, start in teal and goal in copper.
- [Motion](Motion.html) CSV files with `label` and `score` columns select them automatically. Check what the positive class and score mean before interpreting a chart. Avoid post-outcome fields and identifiers as predictors.
- Search covers source fields and saved reviews. Filters update both plots, counts and the table. Each chart saves separately as SVG. A histogram or heatmap click selects the first matching record.
- **Export labels** writes every record, including filtered-out and unreviewed rows, to `reviewed.jsonl`. Each line contains `format` set to `lab-v1`, the original `record`, and a `review` object with decision, tags, correction and notes. Reopen that file to continue. Corrections do not alter the source or silently change metric inputs.

## Interpreting the charts

Scatter and histogram plots require finite numeric values. The heatmap counts records in up to ten distinct categories per axis. The ranking panel requires two nonempty classes and a separate score column. Missing labels, blank or nonfinite scores and incompatible rows are excluded. Both classes must remain after filtering. One-class views leave the ranking undefined.

The threshold predicts positive for scores at or above the selected value. Equal scores move together. The confusion counts and copper marker follow the slider. ROC area uses trapezoids, giving half credit to ties. The precision–recall view reports average precision (AP), summing each recall increment times the precision at that threshold. The initial precision of one at zero recall is a plotting convention. The reference lines show the ROC diagonal and the observed positive fraction for precision–recall.

Run `node release/data-test.mjs` for parsing and ranking checks. Add `--dom` with jsdom available to exercise interaction and exports. Add `--browser` with Playwright and Chromium available to check the page at four widths. Set `CHROME_PATH` to use a local Chrome executable.
