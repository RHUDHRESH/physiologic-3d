# Offline generation throughput

A single serial Node process produced **11,880 unique obstacle layouts and 83,160 verified questions in 5.903 seconds** on an Intel Core 5 210H running Windows x64 and Node v24.19.0. The saved run began on 19 December 2026 at 14:27:38 UTC. Its end-to-end rate was **2,013 accepted plans per second** or **14,088 verified questions per second**.

[The measured report](evidence/scale.json) records each seed, the counts for each batch, answer frequencies, timings and two SHA-256 digests. The script keeps one batch of worlds in memory at a time and saves only the report.

## Reproduce the run

Run the following command from the release directory. It needs Node and the included local modules.

```sh
node scale.mjs
```

The default command compares the full deterministic result against the saved report. It checks counts, answer frequencies and digests, then prints fresh timings. A second run matched the saved results and both digests. To replace the local reference measurement intentionally, use `node scale.mjs --record`.

## What passed

The generator ran three batches of 1,000 worlds for each of Warehouse, Assembly, Inspection and Sorting. Each batch used a distinct fixed seed in variation mode. The generator starts each batch with the source world and varies obstacle cells, markers, robot size, pallet dimensions and scale on subsequent attempts.

| Stage | Count |
| --- | ---: |
| Candidate attempts | 12,100 |
| Duplicate layouts rejected within a batch | 100 |
| Generated plans passed to the delivery audit | 12,000 |
| Questions checked by the delivery audit | 84,000 |
| Repeated delivery SVGs removed across batches | 8 |
| Additional repeated obstacle layouts removed | 112 |
| Accepted plans | 11,880 |
| Verified questions retained, seven per plan | 83,160 |

The delivery audit recomputed the seven answers for each world and checked question text, verification flags and IDs. The benchmark rendered each candidate with the public SVG renderer and compared the SHA-256 digest of its UTF-8 bytes against previously accepted plans. It also rejected matches on grid dimensions plus sorted occupied cells, even when the scale, robot or markers differed. Every accepted world and question ID had to be unique across all batches.

The accepted SVGs totaled 51,173,965 bytes in memory over the run. The first digest covers the accepted SVG hashes in generation order. The second covers the corresponding world IDs, SVG hashes and task records. The seeds, answer frequencies and checks belong with the private evaluation records.

## Timing and estimated cost

| Measured stage | Wall time |
| --- | ---: |
| Generation and built-in answer checks | 2,592.086 ms |
| Delivery audit | 2,335.438 ms |
| Rendering, duplicate checks and record accounting | 972.703 ms |
| Total including loop overhead and final checks | 5,902.724 ms |

To estimate costs, supply a hypothetical machine rate in currency units per hour. For example, `node scale.mjs --hourly-rate=1` applies an illustrative rate of one unit per hour to a fresh run. The formula for each accepted plan is `hourly rate × elapsed milliseconds / 3,600,000 / accepted plans`. Replace the last divisor with the verified question count for a cost per question. No billing information was measured.

## Limits

This is one local CPU measurement for four small grid presets. Timing includes all rejected attempts and the delivery audit. It excludes Node startup, module loading, ZIP construction, disk writes, network transfer, model inference, motion simulation and human review. SVG checks compare the exported vector content. They do not assess raster quality, semantic diversity, difficulty, label balance or model performance. Hardware, background load, larger grids and different generation modes can change throughput.
