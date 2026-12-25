# Camera lab

[Open the visual editor](https://physiologic-3d.vercel.app/camera#design) · [Replay the study](https://physiologic-3d.vercel.app/camera#benchmark) · [Read the measured findings](../site/study-v2/README.md)

## Design and review a test

1. Choose **Relative height**, **Wrist perspective**, **Occlusion** or experimental **Pillar width**. Enter 1–100 in **Triplets**. Each set is a triplet containing the original, a change that requires a different answer and a relit original that keeps the answer. Four triplets give each model 12 scenes.
2. Adjust the objects, terrain, lighting and cameras in the visual editor. The first set uses the displayed settings. Later sets sample the ranges you select. Extra camera views show the same scene.
3. Open **Review test**. Select one scoring goal using the radio buttons and check one or more models. Set an optional percentage threshold, inspect the views and totals, then confirm.
4. Use **Evaluate** to run the selected models. The public service limits each chunk to 60 calls. If a run stops, resume missing calls from **Evaluate**. Keep the tab open and save the evidence ZIP before replacing a batch.

For example, choose **Lighting consistency** with a 90% threshold. The score measures how often the model stays correct after the lighting changes. Only correct originals enter the denominator. An empty denominator leaves the score undefined.

## Adjust the scene

- Visible height tests support two or three markers on separate pillars. Choose one shared shape per batch, either balls, cubes or cylinders. Wrist order, occlusion and experimental pillar width use two balls. The recorded study covers the original two-ball tasks.
- Drag a marker in **Orbit** to adjust pillar height from 50 to 320 mm. Use **Top** to adjust spacing. With three markers, B stays centered and A and C move symmetrically. Press Escape to clear selection.
- Under **Placement & terrain**, choose flat ground, steps, a ridge or 1–12 blocks in front of or behind the targets. Each block can be 40–200 mm wide and deep and 40–180 mm tall. Leave at least 10 mm between blocks. Every block must be visible in at least one camera.
- Choose one to three orthographic views. Wrist denotes a camera coordinate frame. There is no robotic arm or robot control. An opaque enclosure can hide either marker. Partial transparency and free-form environments are outside this design.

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

In a separate [three-scene staircase trial](camera-proof/ai-batch.png), Haiku answered 3/3 correctly. This was a workflow check with no errors to rank, so AUROC was undefined. The recorded benchmark and direct Astra sessions used separate protocols.

Select a heatmap cell to inspect its images, labels and replies. Compare the same scenes across models. The measurement chart has its own X and Y choices. Switch between ROC and precision–recall and change the confidence cutoff. AUROC ranks correct versus incorrect replies by confidence. It requires both classes. Related scenes within a triplet are correlated.

[Individual results](../site/study-v2/answers.csv) · [Raw API responses](../site/study-v2/responses.jsonl) · [Direct responses](../site/study-v2/direct.json) · [PNG measurements](../site/study-v2/pixel-audit.json) · [Metrics](../site/study-v2/metrics.json)

### Flip-consistency gap by model

The gap is **Keep minus Flip**, in percentage points. Keep measures correct answers after relighting, and Flip measures correct revisions after a physical change. Both rates use only the triplets each model answered correctly on the original scene. Haiku missed one revision and Sonnet missed one relit scene. With just three to five eligible triplets per model, a zero gap can still hide errors on the originals. Astra used a separate direct session with the same [reference answers](../site/study-v2/references.json).

| Model | Protocol | Originals correct | Keep | Flip | Gap |
| --- | --- | ---: | ---: | ---: | ---: |
| Gemini 3 Flash | API | 4/6 | 4/4 | 4/4 | 0.0 pp |
| Claude Haiku 5.5 | API | 4/6 | 4/4 | 3/4 | +25.0 pp |
| Claude Sonnet 4.6 | API | 3/6 | 2/3 | 3/3 | −33.3 pp |
| GPT-6.3 Astra | Direct | 5/6 | 5/5 | 5/5 | 0.0 pp |

Select a gap in **Analysis** or **Benchmark** to inspect all three images, reference answers and model replies for each eligible triplet. **Triplet summary CSV** exports one row per run. A missing or invalid follow-up counts as a miss. A model with no correct originals has no defined gap.

[Recorded CSV](camera-proof/flip-consistency.csv) · [Model comparison](camera-proof/flip-gap.png) · [Triplet evidence](camera-proof/flip-triplets.png)

## Reproduce locally

Run these commands from the repository root with Node 24 and Chromium. They do not initiate paid inference.

```sh
node release/build-camera.mjs
node release/camera-pixels.mjs
node release/camera-report.mjs
node release/extend-report.mjs
node --test --test-isolation=none release/camera-check.test.mjs release/triplet-contract.test.mjs release/scene-engine.test.mjs release/camera-pixels.test.mjs release/lab-analysis.test.mjs
node release/camera-browser.mjs --verify-images
```

The browser image check uses byte equality and may depend on the browser version, installed fonts and operating system. Model credentials stay on the server. Evaluation sends the selected camera images and question to the chosen provider. The application scores raw responses separately.

## Make a harder follow-up

From **Analysis** or **Benchmark**, choose **Extend successes**. Select the model, inspect the proposed changes, give the batch a distinct name and generate it. Only fully correct triplets qualify. New images get new identifiers. Each batch keeps its own response log and report. Use the batch picker to switch between studies in the current tab. Download each report before closing the tab.

| Separate study | Images correct | Full triplets | What happened |
| --- | ---: | ---: | --- |
| [Haiku 5.5](../site/extensions/haiku/README.md) | 6/9 | 1/3 | Missed a relit height comparison and two wrist cases |
| [Sonnet 4.6](../site/extensions/sonnet/README.md) | 4/6 | 1/2 | Called both visible 34 mm comparisons ties in the occlusion set |
| [Gemini 3 Flash](../site/extensions/gemini/README.md) | 12/12 | 4/4 | No observed miss on the qualifying follow-up |

The models saw different selections. Twelve unique composites account for 27 requests. No true tie qualified, so these scores say nothing about improved tie detection. Both margin and light changed. A follow-up isolating one variable at a time would help identify why a response changed.
