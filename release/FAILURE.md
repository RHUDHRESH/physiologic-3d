# Failure replay

Open [Failure.html](Failure.html) directly. It plays measured MuJoCo 4.1.0 samples from the warehouse floor. The page starts at first contact, 2.26 seconds into the original run. **Play** starts both traces from rest. Select another speed cap to compare its outcome with the original, or scrub through the 10 ms samples. The replay and exports are fully local. Changing a control selects recorded data.

## What failed

Among the 1,200 turn-aware episodes in [Trials](Trials.html), the only collision at the 10 ms timestep was episode `ca3543c1e8d564d5` on evaluation layout `0c805bd520e8ad64`. The one-cell robot started at [11, 2], turned left at [11, 0] and traveled along the top boundary. Its upper edge crossed that boundary at sample 226. The first measured overlap was 0.045 mm. Each cell measures 0.678 m and the physical cart has a 0.05-cell inset at every edge. The signed top gap in millimetres is `(anchor_y + 0.05) × 678`. No impact response is simulated.

Independent [Python integration](REINTEGRATE.md) also found this collision at the 5 ms and 2.5 ms timesteps. The corresponding first sampled contact times were 2.125 s and 2.055 s. Changing the step also changes controller update frequency. Only the original 10 ms protocol was used for the new cases below.

The proposed change caps requested speed at **6 cells/s** while leaving the controller and route fixed. This setting was already tested on the original world. The cart arrived after 6.32 s with a minimum top gap of 8.541 mm. In the integer sweep from 2 through 12 cells/s, commands of 2–8 reached the goal and 9–12 hit the boundary. These are discrete measurements. The cap changes the command through a turn, even though the original cart reached a peak of only 5.368 cells/s before contact.

## Stress test

A recovery counts when a collision at 12 becomes an arrival at 6. Both trials start from rest. The controller never resumes after contact.

| Diagnostic layouts | Collisions at 12 | Collisions at 6 | Recoveries | Same waypoints as original |
| --- | ---: | ---: | ---: | ---: |
| Single wall edit | 133 / 138 | 0 / 138 | 133 | 120 |
| Random matched edits | 97 / 138 | 0 / 138 | 97 | 59 |
| Random warehouse variation | 0 / 138 | 0 / 138 | 0 | 0 |

All groups use 276 simulations apiece. The case generator fixes each cohort before running any dynamics. It excludes all 400 original wall layouts and enforces disjoint wall grids across cohorts, irrespective of changes to anchors or robot size.

- **Single wall edit** toggles each cell except the start and goal exactly once. All 138 edits were reachable.
- **Random warehouse variation** uses the engine's variation mode on the warehouse preset with seed `failure-diagnostics-v1-warehouse`. It varies the robot, cell scale, anchors and obstacles. The first 138 eligible reachable edited layouts are retained.
- **Random matched edits** uses standard mode around the original failed world with seed `failure-diagnostics-v1-warehouse-matched`. It preserves scale, robot and endpoints. Previously used layouts are excluded, including every single edit. The first 138 eligible reachable edited layouts are retained.

Single edits reproduced the event more frequently than either control. The matched result shows how much recurrence can come from preserving the original conditions. Many layouts share a route. This is an exploratory investigation after an evaluation failure. Keep all related layouts and their labels out of training and independent evaluation. The speed cap has no demonstrated general safety guarantee.

## Reproduce

Run these commands from the release directory with Node and the bundled engine, motion module and MuJoCo files.

```sh
node failure-study.mjs
node failure-build.mjs
node failure-test.mjs
```

The study reads the four compressed comparison records in `reproduction/comparisons` or `../orders-local/comparisons`. It checks the original traces at 2, 6 and 12 against fresh simulation before writing [failure-study.json](failure-study.json). The builder embeds this file and the browser code in the standalone page. The test independently reruns all 839 study simulations, checks outcomes against swept-footprint replay and verifies layout separation. If neither comparison directory exists, the test reconstructs the original layout exclusions from their seeds.

The CSV download contains one row for each of the 414 diagnostic layouts with paired verdicts and elapsed times. The JSON contains those cases with worlds and per-run summaries, plus the original world and all eleven full speed traces. Each `world` object can be saved separately and imported into [Motion Lab](Motion.html). The original grid is stored under `source.world`.
