# Evaluating a pick-and-place arm

Ask the supplier to demonstrate your hardest pick and placement positions with the actual tool and parts. Include the nearest and farthest tray slots, the deepest bin, the widest part and the tightest turn past a fixture. Agree on acceptable placement error, cycle time and dropped or damaged part counts before the trial.

## Preview one pick

Send these arguments to `preview_arm`. Dimensions are in millimetres and angles in degrees. The target is relative to the arm base, with positive Z down. The three joint limits are symmetric, so `shoulder: 135` allows −135° to +135°. The start angles describe the initial pose. Yaw is the desired tool orientation.

```json
{
  "seed": 42, "count": 1, "family": "pick",
  "link1": 300, "link2": 240, "shoulder": 135, "elbow": 145, "wrist": 165,
  "stroke": 160, "grip": 65, "thickness": 38, "fixtureRadius": 45, "samples": 21,
  "partWidth": 48, "target": {"x": 400, "y": 120, "z": 75}, "yaw": 15,
  "fixture": {"x": 265, "y": 250},
  "start": {"shoulder": -40, "elbow": 60, "wrist": -20}, "branch": "positive"
}
```

The answer key for this pick is **YES**. Change only `branch` to `"negative"` to try the other elbow configuration. The answer becomes **NO** because the second link overlaps the fixture at the goal. Its centerline passes 50.8 mm from the post center. Clearing the 45 mm post radius and 19 mm link half-width requires more than 64 mm. Try the original pose with a 66 mm part to see what happens when the part exceeds the 65 mm jaw opening.

## Generate a comparison set

Send these arguments to `generate_arm` to create a repeatable batch of 12 mixed questions. Keep the seed and arm dimensions with your results.

```json
{
  "seed": 42, "count": 12, "family": "mixed",
  "link1": 300, "link2": 240, "shoulder": 135, "elbow": 145, "wrist": 165,
  "stroke": 160, "grip": 65, "thickness": 38, "fixtureRadius": 45, "samples": 21
}
```

| Family | What a YES means |
| --- | --- |
| `reach` | The target fits the two links' radial range and vertical stroke. |
| `limits` | Start and goal angles fit the joint limits. |
| `grip` | The part fits between the open jaws. |
| `collision` | A link touches or overlaps the round fixture at a sampled pose. |
| `pick` | Reach, limits and grip pass, and no sampled pose shows contact. |

## What still needs testing

The planar model checks both links at evenly spaced joint positions, including the endpoints. Contact can occur between samples. The tool and payload are outside the collision check.

For the next trial, ask the integrator to check the full 3D path with the tool, part and surrounding equipment. On the actual arm, measure repeatability, grip retention and cycle time under the intended load. Have the integrator assess the installed cell separately before operation.
