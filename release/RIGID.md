# 3D rigid-body scenes

## Open the local task editor

Open the [live editor](https://physiologic-3d.vercel.app/editor) or [Dynamics.html](Dynamics.html) offline. To rebuild both the standalone file and `site/editor.html`, run `node release/dynamics-build.mjs` from the repository root. This separate editor leaves the main camera demo unchanged.

1. Pick **Relative height**, **Wrist ordering** or **Occlusion** from **Start from**. These are editable examples using the local orthographic renderer. The original recorded benchmark has its own cameras and results.
2. Choose **New task** for a single body, or start from a push, drop or support removal. Use **Move objects** for XY placement and the position fields for height. Enter a task name, pick the moving target and set the action under **Physics**.
3. Combine up to eight checks with **All** or **Any**. Start with a slider, set distance to the goal edge to at most zero and add a minimum displacement of 1 m. Run a force sweep from 8 to 24 N in five trials. For the default setup only 16 N satisfies both checks.
4. Click **Run test**. Review the measured values, scrub the trajectory or pick a sweep bar. **Save task** stores the editable JSON. **Blind task ZIP** exports the specification, question and two initial views. Inspect object names before sharing user-authored scenes. The private replay includes the answers and full sampled poses. The separate sweep image ZIPs still ask only about the goal.

The scoring camera stays fixed while you orbit. **Use preview as test view** stores a new camera. The rightward offset is the projected target center minus the reference center in pixels. Visibility counts target pixels after depth testing at 1080 × 700. The scorer rejects off-frame targets and hidden ordering markers. The occlusion starter tests whether zero pixels remain, and does not infer hidden geometry from the image.

## ROS 2 visualization

Run a test and download **ROS 2 replay ZIP**. Extract the files and run `python3 replay.py` in an environment with ROS 2, rclpy and visualization_msgs. In RViz choose fixed frame `world` and add a MarkerArray display for `/physiologic/replay`. The script publishes recorded poses for visualization only. The MJCF file represents the starting scene after any removal. The simulator applies push forces externally from the JSON action.

The supported model is a collection of rigid bodies and initial actions. There is no articulated robot controller, hardware driver or general-purpose ROS graph editor.

### Recheck the local build

```sh
node release/dynamics-build.mjs
node --test --test-isolation=none release/rigid.test.mjs release/task-rules.test.mjs
node release/arena-browser.mjs --tasks
python release/check-task-export.py
```

After publishing, run `node release/arena-browser.mjs --live --tasks` to test the hosted editor.

Run a scene locally from the release folder with Node 22 or later. The engine uses the bundled [MuJoCo 4.1.0 runtime](vendor/mujoco-LICENSE.txt). It requires no package install or network access.

```sh
node --test --test-isolation=none rigid.test.mjs
```

In a JavaScript module alongside `rigid.mjs`, compare two forces on the same slider.

```js
import { rigidPreset, validateRigid, simulateRigid, replayRigid } from './rigid.mjs'

const spec = rigidPreset('push')
for (const force of [15.6, 10]) {
  spec.action.force[0] = force
  const errors = validateRigid(spec)
  if (errors.length) throw Error(errors.join(' '))
  const run = await simulateRigid(spec)
  console.log(force, run.status, run.displacement, run.verified)
  console.log(replayRigid(spec, run.frames))
}
```

The 15.6 N push ends inside the goal after about 1.451 m of displacement. The 10 N push stops short. Both last 0.25 seconds. Try `rigidPreset('stack')` to remove a bridge support, or `rigidPreset('drop')` to release a ball above a cylinder. Replacing the stack action with `{ type: 'release' }` keeps both supports in place.

## Scene fields

Coordinates are in metres with Z pointing up. The plane at Z = 0 extends indefinitely. Each of the 1–12 bodies starts at rest. A movable body has three translational and three rotational degrees of freedom.

| Field | Accepted values |
| --- | --- |
| `gravity`, `duration` | Downward acceleration of 0–30 m/s² and simulation time of 0.05–10 s |
| `bodies[].id` | Unique ID starting with an ASCII letter, up to 32 letters, digits, underscores or hyphens |
| `shape`, `size` | `box`, `sphere` or `cylinder` with full dimensions [X, Y, Z] of 0.04–2 m. A cylinder uses [diameter, diameter, height]. A sphere repeats the diameter three times. |
| `position`, `yaw` | Initial centre [X, Y, Z] within ±3 m. Each body must clear the floor and other bodies. Touching is allowed. Rotation around Z is ±360 degrees, default 0. |
| `mass`, `friction` | 0.05–50 kg and sliding friction coefficient 0–2. The floor uses the body's coefficient. Two bodies use the larger coefficient. |
| `fixed`, `color` | Optional boolean, default false, and optional display colour in #RRGGBB format |
| `target` | ID of the movable body to measure |
| `goal` | `center` is [X, Y] within ±3 m and `radius` is 0.01–3 m |

An `action` applies at the start of the run.

- `push` applies `force` in world coordinates [X, Y, Z] at the centre of mass of the movable `body`. Each component is within ±100 N. The positive `seconds` value can extend up to the scene duration. The last partial step scales the force to preserve impulse.
- `remove` excludes the named `body` from the first frame onward. The target must remain in the scene.
- `release` lets gravity and contacts act on all movable bodies. The `body` field is optional. Both release and remove ignore push force and time.

## Reading a run

MuJoCo uses semi-implicit Euler with a maximum step of 2 ms and an elliptic friction cone. `steps` and `stepSeconds` give the actual integration schedule. The trace includes the initial state, every tenth integration step and the exact final time. Each frame stores `t` in seconds, world-space poses with `id`, `position` and quaternion `quat` in [W, X, Y, Z] order, and the number of simultaneous contact points including floor contacts. `peakContacts` covers all integration steps, including those between frames.

`status` is `inside` when the final horizontal distance from target centre to goal centre (`goalDistance`) is at most the goal radius. Height, orientation and residual speed do not affect this result. `displacement` measures straight-line 3D distance between initial and final target centres. A target can land back where it started after travelling a long path.

`verified` means a second calculation from the first and last recorded poses agrees on the goal verdict and displacement within 10⁻⁹ m. This check covers the endpoint measurements only. It cannot establish physical accuracy or detect edits to intermediate poses. MuJoCo uses discrete steps and compliant contacts. Small penetrations can occur, and fast bodies may cross thin obstacles between steps. Review the trace before drawing conclusions from extreme forces, small objects or large mass ratios.
