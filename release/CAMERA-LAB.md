# Camera lab

[Create a batch](https://physiologic-3d.vercel.app/camera#new) · [Replay the study](https://physiologic-3d.vercel.app/camera#benchmark) · [Read the measured findings](../site/study-v2/README.md)

## Define a decision before making data

Try “Use three cameras.” The planner asks what the model should decide. Continue with “Can it still tell which ball is higher under dimmer light with at least 90% reliability? Give me four triplets.” The preview shows the question, the proposed success measure, and each view. Change a color or angle, then confirm. For this objective, only correct originals enter the relighting denominator. An empty denominator leaves the score undefined.

![Three cameras and an explicit lighting target](camera-proof/objective.png)

- Use `/height`, `/wrist`, `/occlusion` or experimental `/width` to choose a task. Use `/terrain` for flat ground, steps or a ridge. The benchmark stays on the original three tasks.
- Use `@light`, `@occlusion`, `@camera`, `@height`, `@difficulty` or `@terrain` to insert an editable instruction. The planner accepts 600 characters per request. It proposes a bounded configuration. No model code runs in the browser.
- Drag a preview camera to aim it. In **Position objects**, select a ball or pillar and use the top view for placement. The pair moves symmetrically around the center. Each ball stays attached to its own pillar. Click empty space or press Escape to clear selection.
- Choose one to three orthographic views. Wrist denotes a camera coordinate frame. There is no robotic arm or robot control. An opaque enclosure can hide either marker. Partial transparency and free-form environments are outside this design.
- Review up to 100 sets. Each contains the original, a change that requires a different answer, and a relit original that keeps the answer. The first set uses the displayed settings. Later sets sample configured ranges. Fixed settings repeat the scene.
- **Evaluate** lets you choose the available models and shows the call count. The public service limits each chunk to 60 calls. Availability and rate limits can interrupt a run. Resume missing calls from Evaluate. Keep the tab open and save the evidence ZIP before replacing a batch.
- **AI review** requests nine independent Haiku 5.5 suggestions on aggregate measurements. The planner is the tenth Haiku role. Neither the planner nor the reviewers set the answer key. Direct Astra answers are a separate recorded protocol.

## Check data

![Per-batch audit and replay](camera-proof/audit.png)

1. MuJoCo runs in the browser for 160 ms of simulated time at 2 ms per step. The app checks finite states, contacts and both marker positions relative to their pillar tops across nine sampled frames. A deviation of 1 mm or more fails validation. Changes to light or camera pose reuse the same physical state.
2. A second calculation in [camera-check.mjs](camera-check.mjs) derives labels from configured dimensions and camera orientation. A difference up to and including 25 mm is a tie. A covered comparison requires an explicit abstention.
3. The renderer checks visible-instance masks in every selected view. The covered ball must have zero visible pixels. Each required visible marker needs at least 40 pixels. These are visibility criteria, not a guarantee of human readability.
4. **Check data** shows answer balance, repeated configurations, comparisons within 5 mm of the decision boundary, and seven faults injected into a copy of the first set. **Replay in MuJoCo** regenerates the scenes. The audit download includes the per-scene checks and replay results when run.
5. For the recorded study, a separate [PNG decoder](camera-pixels.mjs) locates colored marker pixels without looking at the saved marker poses or mask counts. It recovered all 18 answers. The angles and pixels-per-metre scale are shared inputs, so this check cannot establish calibration independently. These findings apply to the saved colors and lighting. Generalization to real cameras requires calibrated physical captures and human review.

## Inspect model behavior

![Selectable heatmap axes and an example scene](camera-proof/heatmap.png)

Select a heatmap cell to inspect its images, labels and replies. Compare the same scenes across models. The measurement chart has its own X and Y choices. Switch between ROC and precision–recall and change the confidence cutoff. AUROC ranks correct versus incorrect replies by confidence. It requires both classes. Related scenes within a triplet are correlated.

[Individual results](../site/study-v2/answers.csv) · [Raw API responses](../site/study-v2/responses.jsonl) · [Direct responses](../site/study-v2/direct.json) · [PNG measurements](../site/study-v2/pixel-audit.json) · [Metrics](../site/study-v2/metrics.json)

## Reproduce locally

Run these commands from the repository root with Node 24 and Chromium. They do not initiate paid inference.

```sh
node release/build-camera.mjs
node release/camera-pixels.mjs
node release/camera-report.mjs
node release/extend-report.mjs
node --test --test-isolation=none release/camera-check.test.mjs release/camera-plan.test.mjs release/scene-engine.test.mjs release/camera-pixels.test.mjs release/lab-analysis.test.mjs
node release/camera-browser.mjs --verify-images
node release/chat-browser.mjs
```

The browser image check uses byte equality and may depend on the browser version, installed fonts and operating system. The server-side planner uses ANTHROPIC_API_KEY. Model credentials stay on the server. Live planner requests send the request and current plan to Haiku. Evaluation sends the selected camera images and question to the chosen provider. The application scores raw responses separately.

## Make a harder follow-up

From **Analysis** or **Benchmark**, choose **Extend successes**. Select the model, inspect the proposed changes, give the batch a distinct name and generate it. Only fully correct triplets qualify. New images get new identifiers. Each batch keeps its own response log and report. Use the batch picker to switch between studies in the current tab. Download each report before closing the tab.

| Separate study | Images correct | Full triplets | What happened |
| --- | ---: | ---: | --- |
| [Haiku 5.5](../site/extensions/haiku/README.md) | 6/9 | 1/3 | Missed a relit height comparison and two wrist cases |
| [Sonnet 4.6](../site/extensions/sonnet/README.md) | 4/6 | 1/2 | Called both visible 34 mm comparisons ties in the occlusion set |
| [Gemini 3 Flash](../site/extensions/gemini/README.md) | 12/12 | 4/4 | No observed miss on the qualifying follow-up |

The models saw different selections. Twelve unique composites account for 27 requests. No true tie qualified, so these scores say nothing about improved tie detection. Both margin and light changed. A follow-up isolating one variable at a time would help identify why a response changed.
