# Build the robot camera workspace

Open [Create](https://physiologic-3d.vercel.app/) to configure an order, [Tests](https://physiologic-3d.vercel.app/#sensors) to inspect recorded scenes and [Results](https://physiologic-3d.vercel.app/#results) to present the benchmark. See [camera orders](CAMERA-ORDER.md) for verification and delivery.

## Local application

Run `node release/build-desk.mjs` from the repository root with Node 24. Open `release/Factory.html` for the offline camera examples, recorded study, charts and exports. The build also creates `site/index.html` for hosting. Generating new batches requires the hosted MuJoCo renderer.

## Verification

```sh
node --test --test-isolation=none release/camera-bench.test.mjs release/proof-kit.test.mjs release/proof-score.test.mjs release/sensor-dataset.test.mjs release/camera-order.test.mjs
python release/camera-gallery-qt.py
python release/sensors-qt.py
```

The Chromium scripts use PySide6. Run `python release/camera-order-qt.py https://physiologic-3d.vercel.app/` to render a small hosted batch and verify both downloads. Screenshots go to `screenshots/factory`.

## Data handling

The recorded demonstration is public. Blind tests need fresh settings and a separate evaluator. Keep private keys, reports and labeled training packages in the producer workspace. Give the model only rendered test images and questions. Never use the training copies of a test batch to measure performance on that same batch.
