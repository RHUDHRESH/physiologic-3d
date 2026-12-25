# Offline grid factory

Run `node engine.test.mjs` in this folder. The tests print local generation time, excluding rendering, simulation and export. This is a single synchronous process with no dependencies for geometry.

```js
import { preset, validate, path, tasks, counterfactual, generate } from './engine.mjs'
const w = preset('warehouse')
console.log(validate(w), path(w), tasks(w), counterfactual(w))
const run = generate(w, {mode:'multi', seed:42, count:100, family:'route'})
console.log(run.accepted, run.rejected)
```

## World contract

`preset` accepts warehouse, assembly, inspection, sorting or blank. The same interface accepts a custom JSON object.

| Field | Meaning |
|---|---|
| width, height | Each 2–40 cells, integer |
| cell | Meters per side of a square cell, 0.001–100, up to three decimals |
| robot | Integer square side in cells |
| start, goal | [column,row] anchors of disjoint full robot footprints |
| walls | Unique occupied [column,row] cells, outside both footprints |
| pallet | [width,height] in cells, each integer 1–40 |

Coordinates are integers starting at zero from the top left, increasing right and down. A rectangle extends right and down from its top-left anchor. Markers occupy floor. Motion may touch a boundary without occupying a wall cell. A sight ray touching a wall does count as blocked. A valid scene may be unreachable or too small for a pallet. `validate` returns errors as strings. Invalid inputs cause the other operations to throw.

## Verification

`tasks` returns all seven questions with string answers. The verifier works from raw obstacle coordinates, without using the generator's clearance table, path or intermediate answers. A true verified flag means agreement on the computed geometric quantity. This checks the supplied grid model. It cannot detect a drawing error or establish that a real cart can follow a route.

| Task | Generator | Second computation |
|---|---|---|
| Route and distance | Breadth-first search, rectangular occupancy from a summed-area table | Reverse A* with Manhattan distance, square occupancy from dynamic programming |
| Sizing | Binary search on possible square sides, running breadth-first search | Join neighbors in descending order of largest available square |
| Visibility | Clip a segment between footprint centers to each obstacle | Test separating axes of segment and square |
| Capacity | Enumerate fixed slots tiled from the origin, discarding partial tiles | Subtract distinct occupied slots from complete slots |
| Groups | Flood fill obstacle cells by shared edges | Union adjacent walls while scanning the grid |
| Placement | Rectangle sum for a pallet anchored at goal | Bounds and explicit obstacle comparisons |

No diagonal steps or rotation. Distance converts the checked step count using integer millimeters, returning a number in meters or `impossible`. Sizing keeps the top-left anchors fixed while changing the robot side, returning 0 if even a single cell cannot pass. Capacity assumes a fixed tiling, with no packing optimization. Pallet tasks ignore markers and robot. Boolean answers are `yes` and `no`.

## Sampling

`count` is 1–1000, expressed in pairs for counterfactual and in worlds otherwise. Defaults are standard, route, count 1 and seed 42. A number or string seed initializes a deterministic Mulberry32 stream. Numeric and corresponding string seeds are equivalent. A separate stream generates opaque public handles. They are identifiers, with no secrecy guarantee. Keep the recipe and private answer files away from the evaluated model.

The input world is attempted first. Subsequent candidates toggle between one and the larger of three or one twelfth of the editable cells rounded up, capped by availability. Within a run the sorted obstacle cells must be unique even when dimensions of robot or pallet change. The maximum number of attempts is the smaller of 20 × count + 12 and count + 400. The returned accepted count may be short. Check rejected for the attempt and reason.

| Mode | Rule |
|---|---|
| standard | One selected family per world, preserving customer settings |
| multi | All seven families per world on the same samples as standard |
| variation | All families. Also resample robot size up to three cells, pallet sides up to four, markers and scale near 0.5–1.5 times the original. Remove walls under new markers. Grid extent stays fixed. |
| counterfactual | Both worlds must pass and differ by a single cell that changes the selected answer. Shared pairId and cell identify the intervention. |
| targeted | One family, requiring a verified one-cell perturbation that changes the answer. The cell field identifies this witness. Alternate yes/no sides for binary tasks and alternate original/edited sides otherwise. |

`counterfactual(w,family)` exhaustively looks for a legal one-cell change to the given world and returns null if none exists. In pair and targeted batches, later candidates try a successful pivot first. For monotone tasks the fallback adds or removes shuffled cells until the answer changes, using binary search over prefixes. The two sides then differ by one cell, though both can differ substantially from the customer layout. Groups uses direct search. A blank room may need several walls before a single edit is decisive.

## Failure-targeted example

On warehouse, seed 42, 100 standard route samples yield 91 reachable worlds. A constant yes predictor gets 91 right. With targeted sampling it gets 50 right. This comparison exposes how the sampling rule affects a baseline. The targeted distribution is a stress test, with no estimate of real failure prevalence. Hold entire customer layouts and derived variants together when splitting data.

The tests include all 128 obstacle subsets of a small diagonal grid, five modes, all preset and family combinations for pairs and targeting, and 100 deliberate export corruptions. Those last checks exercise the audit boundary, including changed answers and duplicate identifiers. They are distinct from the historical tabletop mutation study.
