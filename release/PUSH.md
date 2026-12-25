# Paired pushes on a level plane

Open [Push.html](Push.html) directly. Change the sliding friction coefficient and choose a cell to compare that trial with the next stronger push. The last column shows the final pair. Save either scene as JSON, open [3D experiments](Dynamics.html) and choose **Open JSON** to rerun or edit it. The CSV button exports all 840 trials.

## Design

The grid in `push-study.mjs` was fixed before simulation. The study crosses every listed mass, friction coefficient and force once, with no tuning or selection of successful trials.

| Input | Minimum | Maximum | Increment | Levels |
|---|---:|---:|---:|---:|
| Mass (kg) | 0.6 | 1.5 | 0.1 | 10 |
| Sliding friction coefficient | 0.2 | 0.8 | 0.1 | 7 |
| Force along +X (N) | 8 | 30 | 2 | 12 |

Each run starts a single free 0.42 × 0.42 × 0.24 m box at rest, centred at (−0.90, 0, 0.12) m with zero yaw. The ground is an unbounded horizontal plane. Gravity is 9.81 m/s². A horizontal force acts through the centre of mass for 0.25 s. Local MuJoCo 4.1.0 integrates for 2 s at 2 ms per step. See [RIGID.md](RIGID.md) for the contact model.

The goal is a horizontal disk centred at (0.55, 0) m with radius 0.33 m. An arrival means the final centre projects into that disk, including its boundary. Final speed does not affect the verdict. Outside the disk, an endpoint before the goal centre counts as short and one beyond it as overshoot. Lateral drift stayed below 1 μm. The page shows forward displacement along X. The CSV also gives 3D displacement and horizontal distance to goal in metres.

## Findings

The grid contains 327 short endpoints, 112 arrivals and 401 overshoots. Across 770 adjacent comparisons matched on mass and friction, increasing the force by 2 N gained an arrival 65 times and lost one 60 times. The other 645 comparisons kept the same success outcome.

A reversal requires a gain followed by a loss within one mass and friction series. This occurred in 57 of 70 series. At 1 kg and friction 0.4, for example, forward displacement rose from 0.772 m at 12 N to 1.539 m at 16 N and 2.018 m at 18 N. The middle push arrived inside the 1.12–1.78 m interval. The final one overshot.

The 770 pairs reuse endpoints. These are descriptive counts for this deterministic grid. The finite force range can miss one or both transitions, and a slider can still be moving at 2 s. Replay independently recalculates arrival and displacement from recorded poses. It does not independently establish the physical accuracy of the solver.

## Reproduce offline

From the release directory, use Node 22 or later with the bundled `rigid.mjs` and `vendor` runtime.

```sh
node push-study.mjs
node push-build.mjs
node --test --test-isolation=none push.test.mjs
```

The first command rewrites `push.json` and `push.csv`. The second checks the summary and CSV before embedding the study in `Push.html`. Tests rerun all 840 simulations, recompute verdicts and reversals, and exercise the embedded controls and downloads with a lightweight DOM harness.
