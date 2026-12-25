# Run the 100× robotics comparison on Slurm

The target is 40,000 distinct layouts, 360,000 simulated trials and 1,080,000 independent integrations. The scheduler runs all computation on CPU nodes.

Use Bash, Node 24 and Python 3.9+ on a Linux submission host and its compute nodes. The Python scripts use the standard library. Keep these files together on shared storage, with LF line endings for the shell script.

- `scale-slurm.sh`, `scale100.mjs`, `scale-replay.mjs`
- `scale-report.py`, `scale-contact.py`, `scale-dashboard.py`
- `engine.mjs`, `motion.mjs`, `vendor/mujoco.mjs`, `vendor/mujoco.wasm`

Keep the sources unchanged until the run finishes. Choose an existing shared parent directory with space for all compressed traces, receipts and replay files. If compute nodes need absolute executable paths, export `NODE` and `PYTHON` before checking and submitting. Ensure Slurm forwards those settings.

## Submit

Run from the source directory. The preflight checks JavaScript and Python syntax, the Python version and standard library imports, WebAssembly file access, worker settings and availability of `sbatch`. Confirm the allocation, shared paths and storage quota separately.

```bash
bash scale-slurm.sh --check
```

The following command submits real jobs. Replace the example path with a **new** directory on shared storage. Add site settings to the environment as needed.

```bash
SCALE_WORKERS=16 SCALE_LIMIT=8 bash scale-slurm.sh /shared/project/robots-100x
```

| Setting | Default | Purpose |
| --- | --- | --- |
| `SCALE_WORKERS` | 16 | 4–16 array tasks sharing the 400 shards |
| `SCALE_LIMIT` | Smaller of 8 or worker count | Concurrent tasks, from 1 through worker count |
| `SCALE_ACCOUNT`, `SCALE_PARTITION`, `SCALE_QOS` | Site defaults | Scheduler allocation and queue |
| `SCALE_TIME`, `SCALE_MEM` | `02:00:00`, `4G` | Requested wall time and node memory per task or single job |
| `NODE` | `node` | Node executable |
| `PYTHON` | `python3` | Python executable, without arguments |

## Check results

Each submission appends a receipt to `OUT/slurm.jsonl`. Use the recorded job IDs with `squeue` or `sacct` and inspect `OUT/logs/`. Each stage waits for successful completion of the previous stage through `afterok`.

1. **Plan** creates 400 groups of 100 layouts.
2. **Shard** processes contiguous ranges, 25 shards per task by default. Each writes its own compressed traces in `shards/` and records hashes in `receipts/`.
3. **Merge** checks every shard and writes `comparisons.csv` and `summary.json`.
4. **Replay** uses four CPUs to independently integrate at 100, 200 and 400 Hz and writes `replay/summary.json`. Earlier tasks use one CPU each. The replay job then runs the audit, contact illustration and dashboard in order. A failed command stops the job before the next step.

The audit produces `accepted.csv`, `quarantine.csv` and `audit.json`. Open `Contact.html` to inspect a recorded corner crossing and `Scale100.html` to explore the comparison offline. The contact illustration requires a sampled success with a confirmed swept wall crossing.

Check the final job exit status and both summaries. Report held trials separately and inspect `baseline_agrees` and any replay differences before claiming agreement. A submission receipt only records scheduling.

If submission stops partway, check the last accepted job and any pending dependencies before starting another run. After all writers stop, an allocated compute shell can rerun a failed shard with `node scale100.mjs shard OUT INDEX`. Restore any other missing shards, then run `node scale100.mjs merge OUT` followed by `node scale-replay.mjs OUT 4`. Use the original plan and source bytes. Start a fresh run for source changes.

To rebuild reports after a successful merge and replay, set `OUT` to the shared run directory and run the same commands in order.

```bash
"${PYTHON:-python3}" scale-report.py "$OUT" &&
"${PYTHON:-python3}" scale-contact.py "$OUT" "$OUT/Contact.html" &&
"${PYTHON:-python3}" scale-dashboard.py "$OUT" "$OUT/Scale100.html"
```

For an offline scheduling test, run `python3 scale-slurm-test.py` with Python 3.9+ and Node. It mocks Slurm and worker execution, checks all 400 assignments, verifies the report commands and exercises failures. Linux also checks the Bash syntax.
