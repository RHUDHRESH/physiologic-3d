# Build the robotics test factory

Open the [live builder](https://physiologic-3d.vercel.app/) or the [arm editor](https://physiologic-3d.vercel.app/#arm). Pick equipment, choose the question, and enter your measurements. The 3D arm view illustrates the setup. Test image shows the actual drawing used for scoring. Contact is checked only at sampled link poses.

## Local application

From the repository root with Node 24, run the following commands.

```sh
node release/build-desk.mjs
node release/dynamics-build.mjs
node release/rollout-build.mjs
node release/portable.mjs
node release/serve.mjs
```

Open http://127.0.0.1:5252/ or double-click the resulting release/Factory.html. The main build embeds the recorded sensor images from site/evidence for offline use. It also builds site/index.html for hosting and creates local packages. New MuJoCo camera batches require the hosted renderer. The drawing, arm and floor generators work offline.

## Verification

```sh
node --test --test-isolation=none mcp/arm.test.mjs mcp/floor.test.mjs release/vision-maker.test.mjs release/vision-kit.test.mjs release/proof-kit.test.mjs release/proof-score.test.mjs release/sensor-dataset.test.mjs
```

The Chromium scripts in this folder use PySide6. Run arm-qt.py, vision-qt.py, sensors-qt.py and workspace-qt.py from the project root after the build. Screenshots go to screenshots/factory. See [the MCP instructions](../mcp/README.md) for server setup, additional tests and example requests.

## Data handling

The recorded demonstration is public. Blind tests need fresh settings and a separate evaluator. Keep private keys, reports and labeled training packages in the producer workspace. Give the model only rendered test images and questions. Never use the training copies of a test batch to measure performance on that same batch.
