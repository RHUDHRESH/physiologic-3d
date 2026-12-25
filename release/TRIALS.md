# Controller trials

Open [Trials.html](Trials.html) directly in a browser. This offline report reads an embedded copy of the audited comparison table. No simulation runs when you change a filter.

## Read the results

Across 400 varied layouts in four families, each controller ran at 2, 6 and 12 requested cells per second. Direct arrived on 207 of 1,200 starts, Planned on 632 and Turn-aware on 1,199. These are local MuJoCo runs on synthetic layouts.

Filter by family, requested speed or square robot width in cells. The CSV button exports every trial in the current selection, including all three controllers. The heat map gives the fraction that reached the goal. Hover over a cell for counts. The time chart divides cumulative arrivals by all starts for that controller, including failed runs.

The paired comparison matches the same family, layout and requested speed. A win means only one controller reached the goal. With all filters cleared, Turn-aware won 567 pairs against Planned and lost none. Both succeeded on 632 and both failed on one. Timing differences use only pairs in which both succeeded. The first controller's time minus the second controller's time is negative when the first arrived sooner. Speeds repeat layouts, so the 1,200 pairs are not independent layout samples.

## Rebuild

Run `python trials-build.py` from the release directory. The builder uses `reproduction/comparisons/comparisons.json` and `comparisons.csv` in the presenter bundle. In the source tree it also looks under `../orders-local/comparisons`. It checks IDs, the nine conditions per layout and agreement with the audited outcome counts before embedding the data.

To generate fresh comparison evidence in a new directory, run the following commands from the release directory.

```sh
node comparisons.mjs fresh-comparisons
python verify_comparisons.py fresh-comparisons
```

The four compressed family files contain the full traces. The Python verifier checks sampled positions every 10 ms against obstacle and boundary geometry, contact outcomes, endpoint conditions, elapsed time and peak speed. The dashboard embeds the resulting summaries and trial rows only. Rebuilding the page from these rows does not repeat the trace audit.
