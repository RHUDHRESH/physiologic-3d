# Independent cart integration

The Python implementation recomputed all 3,600 trials from 400 layouts and reproduced every MuJoCo verdict and stop time at 10 ms. Across 962,336 matched samples the largest Euclidean position difference was 1.55 × 10⁻¹³ cells, or at most 9.52 × 10⁻¹⁴ m. The largest peak speed difference was 5.33 × 10⁻¹⁵ cells/s.

## Timestep sensitivity

Each controller had 1,200 starts at each timestep. Counts show arrivals by 300 seconds. Every other run stopped at first contact.

| Step | Direct | Planned | Turn-aware | Total arrivals | Changed verdicts vs 10 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| 10 ms | 207 | 632 | 1,199 | 2,038 | 0 |
| 5 ms | 207 | 627 | 1,198 | 2,032 | 6 |
| 2.5 ms | 207 | 625 | 1,194 | 2,026 | 12 |

All changed verdicts went from arrival to collision. The six that changed at 5 ms also changed at 2.5 ms. Reducing the timestep increases both controller update frequency and collision sampling frequency. Waypoint switching and acceleration commands can therefore change. The finer runs measure sensitivity to that combined change. These results do not establish convergence to continuous time.

### The original turn-aware collision

Warehouse episode `ca3543c1e8d564d5` requested 12 cells/s on layout `0c805bd520e8ad64`, with a one-cell cart and 0.678 m cells. During the leftward leg along the top edge, the cart crossed the upper boundary at all three resolutions.

| Step | First sampled contact | Overlap at stop | Peak speed |
| --- | ---: | ---: | ---: |
| 10 ms | 2.260 s | 0.0450 mm | 5.368 cells/s |
| 5 ms | 2.125 s | 0.1119 mm | 4.660 cells/s |
| 2.5 ms | 2.055 s | 0.0687 mm | 4.306 cells/s |

The first sampled overlap is a small negative clearance. Its size depends on where the sample falls relative to the crossing. At 10 ms, 269 collisions stopped within 1 mm of zero overlap and three successful trajectories came within 1 mm of a wall or boundary. The 1 mm threshold is descriptive and never changes a label. A shallow overlap at first contact says little about how far a cart would travel through the obstacle if allowed to continue.

## Reproduce on one CPU

Use Python 3.8 or newer with its standard library. The script needs the four compressed comparison files, no installed physics runtime and no network access. Run from the source root.

```sh
python3 release/reintegrate.py orders-local/comparisons orders-local/reintegration
```

On a compute node, copy `reintegrate.py` and the four files to a readable directory. If the inputs are in `reproduction/comparisons`, run the following from the extracted release.

```sh
python3 reintegrate.py reproduction/comparisons reintegration-output
```

The first directory contains `warehouse.json.gz`, `assembly.json.gz`, `inspection.json.gz` and `sorting.json.gz`. The second must be outside the first. The command creates or replaces two files there.

- `reintegration.json` contains source SHA-256 digests, aggregate differences, changed trial IDs, outcomes by policy and the original turn-aware failure.
- `reintegration.csv` has one row per trial. Prefixes `100_`, `200_` and `400_` denote update rates in Hz. Each group gives the independently computed verdict, elapsed seconds, peak speed, contact details, minimum signed gap in metres, terminal anchor coordinates in cells, matched sample count and maximum position error. Position comparisons use only common 10 ms timestamps up to the earlier stop, without interpolation or extrapolation.

The command exits with an error if the reference trial matrix is incomplete or duplicated, if the baseline verdict, stop time or recorded contact disagrees, or if the maximum baseline position or peak speed difference exceeds 10⁻⁷ cells or 10⁻⁷ cells/s respectively. Floating point differences can vary slightly by Python build and CPU.

## Model and scope

The independent integrator uses each stored world, waypoint route, controller and requested speed. It initializes the cart at rest. It never reads a stored position, command, force or verdict to advance or stop the simulation. The supplied routes keep the planner fixed. The comparison checks the dynamics and controller implementation only.

The 10 kg square cart translates on two horizontal axes without rotation, friction or gravity. The controller caps desired speed at the requested speed and five times the remaining distance in metres per second. Turn-aware also caps it at the square root of twice the remaining distance times 60% of the 4 m/s² acceleration limit. Velocity error over 40 ms sets the command, limited to a total force of 40 N. A semi-implicit Euler step updates velocity before position. A waypoint advances at 0.02 cells or when the cart passes its end plane. The current command still points at the old waypoint for that step. Arrival requires a final position error at most 0.02 cells and speed at most 0.1 cells/s.

Each edge of the square footprint has a 0.05-cell inset. The cart stops before another update at its first positive-area overlap with a wall or boundary. The signed gap uses the largest axis separation from each expanded wall rectangle and the minimum across obstacles and boundaries. Negative values mean overlap. `first_contact` identifies the deepest overlap at that first sample. `contacts_at_stop` lists all overlapping obstacles at the sample. When more than one wall overlaps, the reference geometric replay may list a different wall from the deepest one. The check accepts its recorded obstacle only if present at the same stop time.

At 10 ms, 259 trials overlapped multiple obstacles at the stopping sample. In three of those trials the geometric replay named a different obstacle from the deepest overlap. All recorded obstacles were present at the original stop times.

The integration ends at contact. It does not simulate impact response, recovery, hardware delays or sensing errors. Sampled contact can miss intervening crossings. Agreement with the original discrete simulation gives no real-world safety guarantee.
