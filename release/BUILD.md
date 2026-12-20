# Build the robot camera workspace

## Reproduce the public evidence pack

Run these commands from the repository root with Node 24 to validate the frozen diagrams, rescore the agent transcripts and build the camera site and public report downloads.

```sh
node --test --test-isolation=none research/vision-limits/validate.test.mjs research/vision-limits/stress/validate.test.mjs
node research/vision-limits/score.mjs
node release/build-desk.mjs
node research/vision-limits/pilot-figure.mjs
node research/vision-limits/astra-figure.mjs
node research/vision-limits/heatmaps.mjs
node research/vision-limits/inference.mjs
node research/vision-limits/report.mjs
```

The [findings report](https://physiologic-3d.vercel.app/report) links to CSVs, SVGs and a public ZIP. The two Gemini 49 mm cases are summary records only. The downloadable camera pair is a different seed-42 Sonnet case. See [direct-agent methods](../research/vision-limits/README.md) for the separate diagram test.

## Reproduce the judge report

Open [Vision-Audit.html](./Vision-Audit.html) directly or select **Results → Judge report** in Factory.html or Arena.html. On the hosted build the route is `#audit`. Expand **Inspect 40 scenes and all 120 original replies** to check individual answers.

Run from the repository root with Node 24. These commands use local data and do not invoke any model.

```sh
node release/vision-audit.mjs
node --test --test-isolation=none release/vision-audit.test.mjs
node release/build-desk.mjs
```

The build computes the report again and embeds it in both offline entry points and the site. Keep the checked-in results, camera images and `release/judge-gemini-42.jsonl` alongside the source. The separate `run-judge-gemini.mjs` collection script uses the deployed API for missing cases only. It can incur provider charges. The completed recording already contains every case.

The common trial uses camera input and shift 0 for the first two Claude folders under `results/frontier_claude_*` and the Gemini recording. One optional outer Markdown fence is the only cleanup. The JSON result includes strict and cleaned counts. A correct abstention on a hidden case receives one point. All guesses there and invalid replies receive zero. A missing trial, duplicate, wrong shift or model mismatch blocks the report.

The flip-consistency gap is the lighting success percentage minus the physical change success percentage, restricted to sets with correct originals. It is undefined without an eligible set. Complete-set success counts every set, including failed originals. The older 70- and 66-scene summaries allow count checks only. No claim of raw replay applies to those runs.

## Present the Vision arena

Open [Arena.html](./Arena.html) directly in a browser. The build generates this self-contained file alongside Factory.html. On the Create screen, **Open arena** starts the same experience. **Present** hides the sidebar.

1. Ask a judge to pick the higher marker. Reveal the 105 mm gap and open **All four replies**. In this recorded example Sonnet 4.6 answered “Within 25 mm” for every ordering of the choices.
2. Choose **Edit this setup**. Drag orange below teal, change the light and block the view. The side view compares equal-radius markers locally. Only the three matching presets have recorded MuJoCo camera images. **You vs AI** returns to the match. Complete the wrist and occlusion rounds.
3. Choose **Find the weakness**, then **Replay held-out scenes**. Sonnet missed two of three physical height changes in each half of the recording. It answered all six original and relit controls in the second half correctly.

The three rounds are curated. Scoring uses the first displayed answer order. The retrospective seed 42 split uses sets 000–005 and occlusions 000–001 for selection, with all remaining groups reserved. The replay uses only matched groups from that reserve. These small counts illustrate a failure mode. The 70-scene study is a separate experiment.

On a hosted instance, **Generate and retest** requests a new seed at the highest tier missed in the selected group. For the recorded example, this makes two height sets and a hidden scene. It verifies the batch before requesting seven Sonnet evaluations. No live requests are needed to present the offline file.

Open [Create](https://physiologic-3d.vercel.app/) to configure an order, [Tests](https://physiologic-3d.vercel.app/#sensors) to inspect recorded scenes and [Results](https://physiologic-3d.vercel.app/#results) to present the benchmark. See [camera orders](CAMERA-ORDER.md) for verification and delivery.

## Local application

Run `node release/build-desk.mjs` from the repository root with Node 24. Open `release/Factory.html` for the offline camera examples, recorded study, charts and exports. The build also creates `site/index.html` for hosting. Generating new batches requires the hosted MuJoCo renderer.

## Verification

```sh
node --test --test-isolation=none release/camera-bench.test.mjs release/proof-kit.test.mjs release/proof-score.test.mjs release/sensor-dataset.test.mjs release/camera-order.test.mjs
node --test --test-isolation=none release/arena-core.test.mjs release/arena-retest.test.mjs
node release/arena-browser.mjs
python release/camera-gallery-qt.py
python release/sensors-qt.py
```

The Chromium scripts use PySide6. Run `python release/camera-order-qt.py https://physiologic-3d.vercel.app/` to render a small hosted batch and verify both downloads. Screenshots go to `screenshots/factory`.

## Data handling

The recorded demonstration is public. Blind tests need fresh settings and a separate evaluator. Keep private keys, reports and labeled training packages in the producer workspace. Give the model only rendered test images and questions. Never use the training copies of a test batch to measure performance on that same batch.
