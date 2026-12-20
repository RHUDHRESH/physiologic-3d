# PhysioLogic-3D • 100× motion study

The reference run used a local CPU and Node 24.19.0. The 100× factor measures trial count relative to the earlier 3,600-trial controller study. It measures neither wall-clock speedup nor real-world reliability.

## Run on a cluster

Use shared Linux storage inside a current Slurm allocation. Allow at least 3 GB of spare space for the run and extra room for any copies. The program runs without network access, a GPU, model services, customer data or third-party Python packages. It needs Node 24, Bash and Python 3.9+ on the compute nodes. See SCALE-SLURM.md for account and queue settings. From the extracted source directory, run the following commands. Use a fresh output directory each time.

```sh
sha256sum -c SHA256SUMS
bash scale-slurm.sh --check
bash scale-slurm.sh "$PWD/robot-run"
```

The preflight checks the software on the submission host. The last command submits the work. Inspect robot-run/slurm.jsonl and the site scheduler for the actual job IDs and exit states. Keep the source directory in place. Compare the final audit.json, trial totals and CSV digests against the local reference. Different platforms can change numerical edge cases and compression. Keep any disagreements visible.

## Run on a workstation

From the source folder in the ZIP, use the commands below. When using the repository, start in release/ instead. Choose a fresh OUT location. The 100× source and plan are bound together by SHA-256. Rerun an interrupted job using the same path and byte-identical code.

```sh
node scale100.mjs local OUT 6
node scale100.mjs merge OUT
node scale-replay.mjs OUT 4
python3 scale-report.py OUT
python3 scale-contact.py OUT OUT/Contact.html
python3 scale-dashboard.py OUT OUT/Scale100.html
```

To test a smaller slice replace the first command with `node scale100.mjs plan OUT` then `node scale100.mjs shard OUT 0` and `node scale-replay.mjs OUT 1 1`. This plans all layouts and runs 900 trials. Do not merge partial output.

## What the experiment measures

Each of four procedurally varied layout families contributes 10,000 distinct obstacle maps. The planner excludes disconnected start and goal pairs and repeated maps. Layout identity uses grid size and occupied cells. A single map is exercised nine times with three policies and three commanded speed limits. The simulator is MuJoCo 4.1.0 WebAssembly with a planar cart. Trials stop at sampled contact, arrival or timeout. This is a comparison within reachable synthetic layouts. Multiple trials on one map are correlated.

- **Scale100.html** shows all raw outcomes. The whole population stays visible to avoid conditioning the performance comparison on acceptance.
- **Contact.html** shows a collision inferred by linear interpolation between two samples. It is a geometric test of the recorded segment. The true continuous motion between samples is unknown.
- **summary.json** and **comparisons.csv** use a first-pass swept check. An accepted field there only means that the swept result and contact index agree with MuJoCo. A swept timeout can mean that the trace ended at a sampled impact and contains no strict interior overlap.
- **replay/summary.json** compares an independent numerical implementation of the same controller and waypoint plan at three rates. Both sampling and feedback timing change with rate. See SCALE-REPLAY.md.
- **audit.json**, **accepted.csv** and **quarantine.csv** apply the stricter delivery rule. The recorded and swept verdict and contact index must agree, the swept contact must match the independent baseline, and 100 Hz outcomes and stop times must match. The baseline tolerances are 1e-7 cells in position and 1e-7 cells/s in peak speed. Both 200 and 400 Hz verdicts must also agree with the recorded outcome. Flag counts overlap. Extra contact flags apply only when the swept check passed. Filtering checks consistency under these tests. It cannot establish physical safety.
- **plans/** contains world geometry. **shards/** holds full compressed traces. The compact reference results include all trial labels, layouts, replay summary and the complete shard for the illustrated case. The other raw traces can be regenerated from the source package.

These files contain private outcome labels. Keep them separate from blind evaluation prompts. For any training split, group by layout ID to keep matched policies together.
