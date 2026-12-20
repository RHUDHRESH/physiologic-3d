# Camera lab

[Create a batch](https://physiologic-3d.vercel.app/camera#new) · [Replay the study](https://physiologic-3d.vercel.app/camera#benchmark) · [Read the measured findings](../site/study-v2/README.md)

## Define a decision before making data

**Cube staircase** asks Claude Haiku 5.5 to lay out four terrain blocks behind two cubes. For custom terrain, request 1–12 blocks in front of or behind the targets. The editor accepts block widths and depths of 40–200 mm and heights of 40–180 mm. MuJoCo simulates the targets. The renderer checks that every terrain block is visible in at least one camera. The preview reports the planning call's input and output token counts when the provider returns usage.

![Generated staircase and two camera views](camera-proof/ai-stairs.png)

The live staircase trial included a [lighting change to 70%](camera-proof/ai-light.png) and [one three-scene test](camera-proof/ai-batch.png). Haiku answered 3/3 correctly. This is a workflow check with no errors to rank, so AUROC is undefined. The trial is separate from the recorded benchmark.

Give each batch one goal. Try “Find the highest of 3 balls using 2 cameras in 4 triplets. Make marker B green.” Check the decision and batch size, select one or more models, then preview. Four triplets give each model 12 scenes to answer. Additional camera views show the same scene.

Continue in the same conversation with “make the green ball pillar height very less”. Check the changed pillar in the preview before confirming. For a precise edit, ask “Set pillar B to 60 mm.” Pillar heights range from 50 to 320 mm. Open **Supported controls** for examples and parameter limits.

For a lighting test, ask “Can it still tell which ball is higher under dimmer light with at least 90% reliability? Use three cameras and four triplets.” Only correct originals enter the relighting denominator. An empty denominator leaves the score undefined.

![Follow-up edit lowers teal B from 110 to 50 mm, retaining the lighting target](camera-proof/live-green.png)

- Use `/height`, `/wrist`, `/occlusion` or experimental `/width` to choose a task. Use `/terrain` for flat ground, steps or a ridge. The benchmark stays on the original three tasks.
- Use `@light`, `@occlusion`, `@camera`, `@height`, `@difficulty` or `@terrain` to insert an editable instruction. The planner accepts 600 characters per request. It proposes a bounded configuration. No model code runs in the browser.
- Visible height tests support two or three markers on separate pillars. Choose one shared shape per batch, either balls, cubes or cylinders. Wrist order, occlusion and experimental pillar width use two balls. The recorded study covers the original two-ball tasks.
- Drag a preview camera to aim it. In **Position objects**, use the top view to adjust spacing. With three markers, B stays centered and A and C move symmetrically. Press Escape to clear selection.
- Choose one to three orthographic views. Wrist denotes a camera coordinate frame. There is no robotic arm or robot control. An opaque enclosure can hide either marker. Partial transparency and free-form environments are outside this design.
- Enter 1–100 triplets or 3–300 scenes in multiples of three. Each triplet contains the original, a change that requires a different answer, and a relit original that keeps the answer. The first set uses the displayed settings. Later sets sample configured ranges. Fixed settings repeat the scene.
- **Evaluate** lets you choose the available models and shows the call count. The public service limits each chunk to 60 calls. Availability and rate limits can interrupt a run. Resume missing calls from Evaluate. Keep the tab open and save the evidence ZIP before replacing a batch.
- **AI review** requests nine independent Haiku 5.5 suggestions on aggregate measurements. The planner is the tenth Haiku role. Neither the planner nor the reviewers set the answer key. Direct Astra answers are a separate recorded protocol.

## Check data

![Per-batch audit and replay](camera-proof/audit.png)

1. MuJoCo runs in the browser for 160 ms of simulated time at 2 ms per step. The app checks finite states, contacts and each marker’s position relative to its pillar top across nine sampled frames. A deviation of 1 mm or more fails validation. Changes to light or camera pose reuse the same physical state.
2. A second calculation in [camera-check.mjs](camera-check.mjs) derives labels from configured dimensions and camera orientation. A difference up to and including 25 mm is a tie. With three markers, the gap is between the two highest centers. A covered comparison requires an explicit abstention.
3. The renderer checks visible-instance masks in every selected view. The covered ball must have zero visible pixels. Each required visible marker needs at least 40 pixels. These are visibility criteria, not a guarantee of human readability.
4. **Check data** shows answer balance, repeated configurations, comparisons within 5 mm of the decision boundary, and seven faults injected into a copied set. Three-marker scenes add five faults. Block terrain adds one visibility fault. **Replay in MuJoCo** regenerates the scenes. The audit download includes the per-scene checks and replay results when run.
5. For the recorded study, a separate [PNG decoder](camera-pixels.mjs) locates colored marker pixels without looking at the saved marker poses or mask counts. It recovered all 18 answers. The angles and pixels-per-metre scale are shared inputs, so this check cannot establish calibration independently. These findings apply to the saved colors and lighting. Generalization to real cameras requires calibrated physical captures and human review.

## Inspect model behavior

![Full-screen heatmap and calibration comparison](camera-proof/reference-heatmap.png)

Use **Add test** to reuse a setup with a new goal. Switch between separate reports in the same tab. Select a square to see the [corresponding scenes](camera-proof/reference-tile.png). The blue comparison bars show accuracy. Red bars show expected calibration error, where lower is better.

Under **Strengths, misses and what to test next**, select **Ask Haiku 5.5** to request [feedback for one model](camera-proof/haiku-feedback.png). The server computes the counts from submitted aggregates. Treat suggestions as hypotheses. Compare a proposed change with the original on held-out scenes before claiming improvement.

Select a heatmap cell to inspect its images, labels and replies. Compare the same scenes across models. The measurement chart has its own X and Y choices. Switch between ROC and precision–recall and change the confidence cutoff. AUROC ranks correct versus incorrect replies by confidence. It requires both classes. Related scenes within a triplet are correlated.

[Individual results](../site/study-v2/answers.csv) · [Raw API responses](../site/study-v2/responses.jsonl) · [Direct responses](../site/study-v2/direct.json) · [PNG measurements](../site/study-v2/pixel-audit.json) · [Metrics](../site/study-v2/metrics.json)

## Reproduce locally

For live checks that incur provider calls, run `node release/prompt-check.mjs` for the planner, `node release/chat-browser.mjs --live --staircase` for the staircase and three Haiku evaluations, or `node release/camera-browser.mjs --live --insight` for a single feedback request.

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
