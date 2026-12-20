# PhysioLogic-3D evidence library

[Open the live report](https://physiologic-3d.vercel.app/report#models) · [Download the public evidence ZIP](https://github.com/RHUDHRESH/physiologic-3d/raw/refs/heads/main/site/PhysioLogic-Evidence.zip) · [Reproduce the figures](../../release/BUILD.md)

Start with the [12 model profiles](profiles.csv). Each row separates measured results from a proposed inference change and its validation metric.

| Study | Figures | Data |
|---|---|---|
| Standard camera tests, 70 scenes | [Capability heatmap](camera-skills.svg) · [Misses by difficulty](task-misses.svg) · [Accuracy intervals](intervals.svg) | [Standard and harder camera scores](camera.csv) · [Recorded summaries](../../release/camera-benchmark.js) |
| Confidence and review | [Confidence ROC](confidence.svg) · [Calibration](calibration.svg) · [Latency](latency.svg) | [Review at 90% confidence](review.csv) · [Camera scores](camera.csv) |
| Direct GPT agents, 9 pilot and 15 harder images | [Heatmap for both passes](gpt-skills.svg) · [Traced cable](astra.svg) | [117 answers](direct.csv) · [Images, prompts and raw replies](../../research/vision-limits/README.md) |
| Four answer orders, 40 scenes per Claude model | [Voting comparison](inference.svg) | [80 scene and model pairs](inference.csv) · [Scorer](../../research/vision-limits/inference.mjs) |
| Seven-scene small-model pilot | [Response matrix](pilot.svg) | [SmolVLM2 and Qwen replies](pilot.json) |
| Matched judge comparison, 12 triplets and 4 hidden scenes | [Original](sonnet-base.png) · [Physical change](sonnet-critical_flip.png) | [Scores](matched.csv) · [120 recorded replies](../../release/vision-audit.json) · [Case details](evidence.json) |

The two 49 mm Gemini errors are preserved as summaries. The camera pair above shows a separate 105 mm Sonnet example. The GPT agents answered different diagrams from the camera models. Compare scores within each study.
