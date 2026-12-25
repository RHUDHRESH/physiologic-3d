# Independent planar replay for 400 shards

Run from the repository root with Node.js 22 or newer. The program uses only built-in modules. It reads the same immutable compressed batches as the producer and writes under `orders-local/scale100/replay/`.

```sh
node release/scale-replay.mjs orders-local/scale100 4
```

The worker count can be 1 through 4. The program waits for `shards/000.json.gz` through `shards/399.json.gz`, processing any available shard while production continues. Publish each complete input by atomic rename. If the producer stops early, interrupt replay and rerun the same command after restarting production. Run one replay coordinator per output directory.

For a one-shard test, append `1` as the last argument. This produces `replay/sample-1.json` and the same checkpoint the full run can reuse. The default 400-shard run writes `replay/summary.json` only after checking 40,000 distinct layout IDs and 360,000 distinct episode IDs. Each layout has three policies at 2, 6 and 12 cells/s. The total of 1,080,000 integrations counts the three update rates for each episode.

## Reading the results

* `000.jsonl.gz` and its peers contain one JSON object per episode. Each record carries the reference verdict, time and peak speed, plus independent results under keys `100`, `200` and `400`. Positions are top-left anchors in cells. Times are seconds. The first sampled positive overlap ends the trial. A negative minimum gap in metres indicates overlap.
* `000.json` and its peers commit the corresponding row file, IDs and partial counts. Restart reuses a completed shard only when SHA-256 digests of the program, compressed input and compressed output still match. The final report records the same digests in `code` and `files`.
* `results` gives outcomes by policy, changed verdicts and IDs, transition counts, changed stop times, peak speed differences and worst position differences against MuJoCo. Position errors cover only common 10 ms timestamps through the earlier stop. The signed gap threshold of 1 mm is descriptive.
* `baseline_agrees` requires all 100 Hz outcomes and times to match MuJoCo, with maximum position and peak speed differences at most 1e-7 cells and 1e-7 cells/s respectively. Numerical disagreements stay in the report. Malformed trials and incomplete matrices fail validation.
* `swept_verdict_changes` compares the producer's swept geometric check with MuJoCo. `swept_collision_index_changes` counts different contact indices when both recorded collision. A segment can clip a corner between sampled poses. `replay_contact_disagreements` compares the swept result with the independent 100 Hz run, including whether the named obstacle belongs to the complete set of overlaps at that sample. These counts can overlap.
* `changes_200_to_400_hz` compares the two finer verdicts directly. `changed_at_both_faster_rates` counts episodes where both differ from MuJoCo. Faster updates change both controller timing and collision sampling. They measure sensitivity and cannot establish continuous-time convergence.

The model follows [the Python replay](REINTEGRATE.md). At each rate the cart starts at rest and follows the saved waypoints. Only the running error calculation uses stored poses. Motion and stopping use the independent state. The comparison keeps the planner fixed and ends before impact response.

## Cross-check the original experiment

With the four original batches in `orders-local/comparisons` and the Python report at `orders-local/reintegration/reintegration.json`, run the following read-only check.

```sh
node release/scale-replay.mjs --check orders-local
```

The check verifies input digests, aggregate counts, changed IDs and maxima against the Python results. On the 3,600 original trials the 100, 200 and 400 Hz runs reproduced 0, 6 and 12 changed verdicts respectively. The 900 original warehouse trials also matched all 2,700 Python verdicts and stop times in a separate row comparison. These figures describe the original comparison set only.
