# 3D rigid-body scenes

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
