# Offline bulk orders

Run these commands from the folder containing `bulk.mjs` with Node 24. The CLI needs no package installation, network access, model account or credentials. Choose a new output directory outside any web server's public files. For the default order, allow about 1.5 GB of free disk space.

```sh
node bulk.mjs --out ../my-order
node bulk.mjs --out ../my-order --resume
```

The first command requests **144,000 accepted plans and 1,008,000 verified questions**. The second validates the saved files and continues any unfinished work. For a short trial, run `node bulk.mjs --out ../my-trial --plans 80 --shard-size 10 --workers 2`.

## Settings

| Option | Default | Meaning |
| --- | --- | --- |
| `--out DIR` | Required | New or empty directory for this order. Use the same directory to resume. |
| `--plans N` | 144000 | Requested accepted layouts, 1 to 1,000,000. Each has seven questions. |
| `--shard-size N` | 1000 | Maximum accepted layouts per ZIP pair, 1 to 1,000. Larger values reduce file counts. |
| `--workers N` | 4 | One to four concurrent workers. A single custom grid uses one worker. |
| `--seed TEXT` | bulk-v1 | Base string for deterministic per-shard seeds. Use at most 256 characters. |
| `--world FILE.json` | Four presets | One raw grid object as described in [ENGINE.md](ENGINE.md). Use small orders for grids with few possible edits. |
| `--resume` | Off | Reuse saved settings and verify all committed files. Worker count may change. |

The default presets are warehouse, assembly, inspection and sorting, in that order. Each contributes 36,000 accepted layouts to the default order. Smaller orders split as evenly as possible, with any remainder assigned in preset order. All batches use variation mode. Each new seed starts with the unmodified preset, so the first candidate of a later batch is normally discarded. Extra batches fill shortfalls. A batch with no admissible layouts stops the run and reports an error. A custom grid with too few distinct layouts may need a new order with fewer requested plans.

## Delivery and privacy

Wait for `manifest.json` to say `"status": "complete"` and run the resume command to verify on-disk hashes before handoff. **Give the evaluator only the ZIPs in `customer/` listed in the manifest.** Keep every other file private, including the manifest. No encryption is applied.

| Path | Contents |
| --- | --- |
| `customer/000001.zip` | README, questions.jsonl and SVG plans. Each question has only id, image and question. |
| `private/000001.zip` | Matching answers, worlds, generation recipe and verification counts. Join questions and answers by id. |
| `.state/000001.json` | Accepted SVG digests, normalized wall layouts, world IDs and question IDs for duplicate checks on restart. |
| `manifest.json` | Order settings, source hashes, counts, answer frequencies, timings and all committed shard entries. |

The six-digit names pair matching ZIPs. Every path in a shard entry is relative to the output directory. Each customer, private and state entry records the file size in bytes and SHA-256 digest. `shardsSha256` covers the compact JSON serialization of the ordered shard list. Checksums detect changes relative to a trusted manifest. Store a separate trusted copy of the manifest for later comparison.

## How to check the counts

The engine compares each generated answer with its independent implementation. During export, the release delivery audit recomputes every retained task, verifies question text and answers, and checks IDs. The coordinator compares rendered SVG digests, grid dimensions and sorted obstacle cells, and a shared set of all world and question IDs across the order. It keeps the first admissible candidate in deterministic shard and row order. The checks apply within one order. Changing an order's seed does not ensure disjoint layouts across orders.

- `attempts = generated + engineRejected`. The engine's rejection reasons appear in `rejectedReasons`.
- `generated = acceptedPlans + repeatedSvg + repeatedLayout + repeatedId + unused`. A rejected candidate counts under its first matching check. Unused candidates arrived after a shard filled its quota.
- `verifiedQuestions = 7 × acceptedPlans`. Each family's answer frequencies sum to the accepted plan count.
- `elapsedMs` includes generation, delivery checks, packaging, and writes up to the checkpoint. On resume it adds time spent rechecking committed files. Work lost since the previous checkpoint and time offline are excluded.

These questions share the same plan within each group of seven. Distinct obstacle grids can still be similar. The counts describe synthetic grid tasks. They do not measure semantic diversity, model performance, physics simulation, or human review.

## Recovery and replay

The CLI writes temporary ZIPs and state files under `.state/`, then renames them into place. It replaces the manifest after a complete round of active presets. Only shards in the latest checkpoint count toward production. A crash may leave uncommitted files that the next run will overwrite. Keep one writer per output directory. The CLI checks the PID in `.bulk.lock` and clears a stale lock if the process has exited. If a host forcibly stopped an embedded worker while keeping the host process alive, confirm that the worker and its children have stopped before removing that lock.

Resume checks the source hashes, settings, file lengths, checksums, duplicate index and totals. A mismatch stops the run before new shards are committed. Restore the original files from backup or reproduce the order in a new directory with the original settings and source versions. Matching seeds and settings yield the same ordered shard list even with different worker counts. Timestamps and timing fields vary.

For single-shard replay, read `recipe.json` from the private ZIP and call `generate(world, recipe)` from `engine.mjs`. Retain `recipe.selectedRows` in order as zero-based indices into the returned rows. The recipe records the candidate count before global filtering.

Run the included failure, resume, corruption and replay tests with `node bulk.test.mjs`. To independently solve the exported visual plans in one pair, use Python 3 and [check_delivery.py](check_delivery.py).

```sh
python check_delivery.py ../my-order/customer/000001.zip ../my-order/private/000001.zip
```
