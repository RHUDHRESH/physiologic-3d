# Matched cart trajectories

Each layout gets all three controllers at every requested speed. The simulator starts each run at rest. All controllers for a given layout go to the same split. A training demonstration can therefore never share its exact layout with the evaluation cohort in the same order.

## Run locally

Use Node 22 or newer from the project root. The simulator and the WebAssembly runtime ship in the release directory. No server, GPU, API key or network request is required.

```sh
node release/trajectory-cli.mjs orders-local/motion
node release/trajectory-cli.mjs orders-local/motion/varied release/trajectory-order.json
node release/trajectory.test.mjs
```

The first command creates 216 assembly episodes. The second creates 432 warehouse episodes. Choose fresh output directories for another run. The CLI refuses to overwrite previous deliveries. It prints progress after verified rollouts and writes PRIVATE-report.json with the actual sample counts, outcomes, generation time and archive sizes.

The optional JSON order accepts the following fields.

| Field | Meaning |
|---|---|
| family | assembly, warehouse, inspection, sorting or blank |
| world | Optional [grid world](ENGINE.md) in place of the preset |
| count | 1–100 reachable, edited layouts |
| holdout | Evaluation layouts, default one quarter rounded up. Use 1 through count. With no training layouts the CLI omits the training archive. |
| speeds | 1–3 different requested speeds, each 0.5–12 cells/s |
| seed | Finite number or string used for layout sampling |
| variation | Set true to vary start and goal, cell scale, robot and pallet sizes as well as obstacles. The pallet has no role in the dynamics. |

The library entry point is `await trajectoryBatch(spec, onProgress)` in trajectory.mjs. The callback receives `{done,total,episode}`. The returned object contains spec, layouts, episodes and summary. Each episode includes a full in-memory trace. Calling `trajectoryZip(batch, kind)` with training, public or private returns ZIP bytes and repeats the validation. Large orders require memory proportional to the recorded samples.

## Which package to use

| Artifact | Intended use |
|---|---|
| Motion-Training.zip | Labeled episodes, SVG plans, structured worlds and individual CSV time series. Select success for imitation demonstrations. Keep collisions and timeouts for diagnosis or failure prediction. |
| Motion-Evaluation.zip | Blind questions about held-out layouts. Each question specifies a controller, requested speed and the commanded waypoints. Supply the corresponding grid image and rules in README.txt. Fill predictions-template.jsonl and return predictions.jsonl. |
| PRIVATE-Motion-Audit.zip | Held-out answer key, full-precision traces, worlds, recipe and verification summary. Keep this archive with the evaluator. |
| PRIVATE-report.json | Actual generation statistics for both splits. Keep private. |

Join answers and predictions on the opaque episode id. Use `parsePredictions` and `assess` from scoring.mjs to score terminal outcomes by controller. A missing prediction counts as an error. Compare controllers on matching layout and speed combinations. Several runs on one floor are related observations. Report the number of distinct layouts alongside episode counts. A controller and speed alone can predict some outcomes in the assembly order. The varied warehouse order includes both successes and collisions for multiple controller and speed combinations.

## Reading a demonstration

Each row represents the state **before** the outgoing action. Each CSV contains one more row than the number of actions. The final row has done equal to one, with empty force and target columns. The first velocity is zero. Join the layout field in episodes.jsonl to the id field in layouts.jsonl.

| CSV columns | Definition |
|---|---|
| step, t_s | Sample index and simulated seconds, 0.01 seconds apart |
| x_cells, y_cells | Top-left cart anchor in cells, positive x right and positive y down |
| vx_m_s, vy_m_s | Incoming velocity in metres per second from the previous position change |
| fx_N, fy_N | Outgoing force in newtons inferred from the next velocity change |
| target_x_cells, target_y_cells | Active waypoint in cell coordinates |
| done | One on the final observation only |

The cart is a rigid translating 10 kg box. For cell size c in metres, the velocity at sample i equals c times the anchor displacement from i−1 divided by 0.01 seconds. The estimated action is 10 times the velocity change to i+1 divided by 0.01 seconds. This inverse dynamics estimate applies to the free-motion steps of the supplied model. No step is taken through the first observed contact. The CSV rounds to ten decimal places. Full-precision positions drive all checks before rounding.

For behavior cloning, use current observation, active waypoint, policy and speed as inputs. Use the outgoing force pair as the regression target on nonterminal rows. Exclude future observations, status, total duration, peak speed and other rollout summaries from inputs. Keep all rows from a rollout together when subdividing the training set.

## Verification and limitations

The generator skips the original preset, selects distinct edits with a grid route before running physics, and fails on insufficient candidates. It takes the last holdout layouts for evaluation. Do not combine batches with overlapping recipes without checking scenes for duplicates across orders.

The first check compares MuJoCo contact or arrival to an independent swept-footprint replay over every sampled segment. It checks the first collision index. A second calculation reconstructs velocity, target switching and the expected capped servo force. Every outgoing force must agree within 0.000001 N and respect the 40 N vector limit within that tolerance. The verifier also checks sample timing, peak speed, waypoint geometry and the full controller matrix. A discrepancy stops delivery. The physics fields distanceM, maxForceN and maxResidualN describe the path length, peak reconstructed force and largest observed force discrepancy.

These are synthetic planar dynamics with ideal slide joints, fixed obstacles and no sensor noise, wheel slip or rotation. The checks share the recorded positions. They do not establish real hardware performance. [MOTION.md](MOTION.md) describes the simulator, controls and runtime license.
