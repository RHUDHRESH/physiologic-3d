# A route with a speed limit

Open Studio through the local HTTP server and select **Assembly**. Keep the floor plan fixed. Compare the following runs.

| Controller | Requested cells/s | Peak cells/s | Stopped at | Outcome |
|---|---:|---:|---:|---|
| Planned | 2 | 2.00 | 17.55 s | Reached the goal |
| Planned | 12 | 4.25 | 0.82 s | Hit the wall at column 4, row 1 |
| Turn-aware | 12 | 6.42 | 10.97 s | Reached the goal |

The shortest path turns south at (3, 1). The faster planned cart still has forward velocity there. Its motors cannot redirect it before it hits the wall. Braking earlier preserves the route. All times are simulated.

## Reproduce offline

From the release directory, run `node motion.test.mjs` for the tests and `node motion-benchmark.mjs` to rebuild [the observations](evidence/motion.json). Both use the same single-threaded WebAssembly engine as the browser. Serve `.mjs` as JavaScript and `.wasm` as `application/wasm`.

```js
import { preset } from './engine.mjs'
import { simulate, replay } from './motion.mjs'
const w = preset('assembly')
const result = await simulate(w, { policy: 'planned', speed: 12 })
console.log(result.status, result.seconds, replay(w, result.trace))
```

The benchmark takes the first 24 distinct reachable edits per preset from 128 multi-task samples, skipping the unedited preset. Seeds are 20261219-warehouse, 20261219-assembly, 20261219-inspection and 20261219-sorting. Each of the same 96 layouts gets three controllers at three speeds. The saved JSON includes every world, policy, requested speed, peak speed, contact count, duration and outcome. Mean arrival time includes successful runs only.

| Successes out of 96 | 2 cells/s | 6 cells/s | 12 cells/s |
|---|---:|---:|---:|
| Direct | 15 | 0 | 0 |
| Planned | 96 | 0 | 0 |
| Turn-aware | 96 | 96 | 96 |

All failures were collisions. Independent geometry replay agreed on 864 of 864 runs. These are deterministic controller comparisons on related floor plans. Their rates depend on the layout distribution, control gains, body size and acceleration limit.

## Model and checks

* A rigid 10 kg box translates on two frictionless horizontal slide joints. Obstacles and boundaries are static boxes. Coordinates are measured from the upper left, with positive y down. The cart occupies the specified square with 0.05 cell clearance on each edge. The pallet dimensions are unrelated to motion.
* Each 10 ms Euler step uses MuJoCo force integration. The controller requests at most 0.5–12 cells/s according to the speed setting. It also limits speed to five times the remaining distance per second. The velocity servo has a 40 ms time constant and a 40 N vector force limit, equivalent to 4 m/s².
* Direct aims at the goal. Planned follows the corners of a four-neighbor shortest path. Turn-aware follows those same corners and caps speed at the square root of twice the remaining distance in metres times 2.4 m/s², leaving 40% of the acceleration budget in reserve.
* The run stops at first contact, arrival within 0.02 cells at no more than 0.1 cells/s, or 300 seconds. Contact count measures simultaneous MuJoCo contact points. A missing grid path skips physics for both path followers.
* Replay receives only the world and recorded top-left anchors. It sweeps the box between consecutive samples, checks the boundary, computes terminal speed from finite differences and compares the first collision step. A missing path is checked by a separate depth-first search. A disagreement stays visible in the report. Replay checks geometry and arrival, without independently re-simulating motor forces.

This planar model omits rotation, traction, wheel slip, sensing noise and actuator delays beyond the servo. Its results describe a synthetic experiment. Real equipment needs separate calibration and testing.

## Runtime

The vendored files come from the single-threaded distribution of Google DeepMind's `@mujoco/mujoco` 4.1.0 under the [Apache License 2.0](vendor/mujoco-LICENSE.txt). The JavaScript file is renamed from `mujoco.js` to `mujoco.mjs` for standalone module loading. Both files are otherwise unchanged.
