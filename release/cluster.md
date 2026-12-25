# Ten-million-question Slurm order

The default production plan targets **1,440,000 distinct grid layouts and 10,080,000 verified questions**. This is a requested workload. The [local rehearsal](cluster-mini.json) verified 5,600 questions on 800 plans. No C-DAC allocation, Slurm execution or full production run is asserted.

## Prepare a shared workspace

Use an authorized Slurm environment with a filesystem mounted at the same absolute paths on the submission host and compute nodes. Copy the following files into one shared directory, preserving the source bytes.

- `cluster-submit.sh`, `cluster.py`, `cluster.mjs`
- `engine.mjs`, `delivery.mjs`, `zip.mjs`, `check_delivery.py`

Use Bash with Linux line endings, Node 24 and Python 3.10 or newer with assertions enabled. No package downloads or model credentials are needed. Run from that shared directory. Make sure `node` and `python3` are available on the compute nodes or set `NODE` and `PYTHON` to absolute executable paths. Choose the account, partition, time and memory limits appropriate for the allocation using local Slurm settings. The wrapper requests one CPU per task. The workload uses CPU algorithms and filesystem I/O. It has no GPU kernels.

Budget roughly 15 GB of shared free space for a default order with working files and logs. This estimate extrapolates from the miniature run. Check the actual filesystem quota, file-count limit and per-job memory during a pilot. Keep the output directory private.

## Rehearse first

The local mode runs sequentially without Slurm. It exercises every stage and repeats the full geometry verification.

```bash
bash cluster-submit.sh --local ./local-pilot
```

The eight-part local test used direct Node and Python stage commands. Three of 1,083 engine attempts failed the engine's initial checks. Among 1,080 generated layouts, five repeated layouts were removed and 275 unique reserves were unused. The eight ZIP pairs contained 800 plans and 5,600 questions. All 6,400 IDs were distinct. A fresh read-only verification reproduced the result. Two separate fault tests detected a repeated ID across parts and a truncated customer ZIP. The Windows test environment blocked Git Bash at startup. The Slurm submission wrapper awaits a Linux scheduler pilot.

## Submit a pilot and production order

The next commands submit real jobs. Choose a fresh shared directory for each order. First confirm that the pilot merge job completes successfully and the manifest passes verification. Run the production command separately when ready.

```bash
CLUSTER_LIMIT=2 bash cluster-submit.sh /shared/project/grid-pilot 800 8
```

```bash
CLUSTER_LIMIT=8 bash cluster-submit.sh /shared/project/grid-production 1440000 40 cluster-v1
```

Replace `/shared/project` with the site's writable shared path. The wrapper prints job IDs. Submission returns before calculation finishes. Inspect the scheduler status and the run's `logs/` directory. A successful final merge writes `manifest.json`. Failed dependencies may leave downstream jobs pending. Check them before resubmitting. Use only one pipeline per run directory.

The arguments after the directory are plans, parts and base seed. Parts must be a multiple of four and divide the plan target evenly. The default has ten parts each for warehouse, assembly, inspection and sorting. Each part selects 36,000 plans from 48,600 candidates. Array concurrency defaults to eight. Each worker handles at most 1,000 candidate worlds per engine batch.

## Pipeline and recovery

The five jobs are chained with `afterok`. The scan, export and audit stages use zero-based task arrays. Selection and merge each run once. The following direct commands also support manual recovery or a local execution environment. Here `ROOT` denotes the order directory and `i` a zero-based part number.

| Stage | Command | Scope |
| --- | --- | --- |
| Initialize | `python3 -B cluster.py plan "$ROOT" 800 8` | Once per pilot |
| Scan | `node cluster.mjs scan "$ROOT" "$i"` | Each part |
| Select | `python3 -B cluster.py select "$ROOT"` | After all scans |
| Export | `node cluster.mjs export "$ROOT" "$i"` | Each part after selection |
| Audit | `python3 -B cluster.py audit "$ROOT" "$i"` | Each exported part |
| Merge | `python3 -B cluster.py merge "$ROOT"` | After all audits |
| Recheck | `python3 -B cluster.py verify "$ROOT"` | Optional full serial recheck |

Run heavy audit and verification work on allocated compute resources. Re-run failed stages with the original plan and source files, then repeat dependent stages. Work files are replaced by rename after writing. Each part has its own folder. Preserve `work/` for rechecks. A changed plan or source revision needs a separate run directory. If a part lacks enough unique candidates, selection fails before export. Start a new plan with a different seed or revise the reserve ratio in a separate source version.

## What gets checked

1. The scan encodes each candidate as grid width, height and 192 occupancy bits. This covers the four fixed presets. A change of scale, robot or marker positions alone cannot make an obstacle layout unique.
2. Selection puts the compact records into 64 buckets by digest prefix and compares the exact occupancy records in each bucket. First occurrence is defined by part index and candidate order. Workers replay the chosen rows from their seeds. The exported world and question IDs are the first 16 hex digits of SHA-256 over `baseSeed/layoutHex/kind`, with kind equal to `world` or the task family. This remaps the generator's stream IDs.
3. Both export branches run the delivery audit. Python then reads each ZIP pair, checks checksums and schemas, reconstructs the visible SVG geometry, independently solves the seven questions, and checks the selected layout and derived identifiers. Each audit records the delivered layout and eight IDs per plan.
4. Merge rechecks archive hashes, binds each audit to the planned selection and export, and compares exact layouts and all IDs in separate partitioned global checks. The production target requires 11,520,000 distinct world and question IDs. Counts and answer frequencies come from the audited records. Any missing part, duplicate, invalid answer or count mismatch prevents a successful run.
5. The separate `verify` command re-solves every ZIP pair, reconstructs the audit records and compares the full manifest without writing output. The merge uses compact keys in memory, about 130 MB of raw key data at the default scale plus bucket, interpreter and archive overhead. Order size affects coordinator memory.

Only send the listed `customer/` ZIPs to evaluators after the successful merge. Retain `private/`, `work/`, the manifest, plan and logs privately. Deduplication applies within this single run. A fresh seed does not establish separation from previous training or evaluation orders. Distinct layouts can still be visually similar.
