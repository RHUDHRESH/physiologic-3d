# Where cable tracing broke down

**GPT‑6.3 Astra missed five cable images across two passes over the same 15 images. It answered all six clearance and hole-counting questions correctly on each pass.** The five misses occurred on different images. This is evidence of inconsistent tracing in these fixtures. It does not establish a general ranking of models.

[Inspect each answer in the live app](https://physiologic-3d.vercel.app/#limits) · [Original replies](stress/responses.json) · [Reverse-order replies](stress/repeat.json) · [Reference geometry](stress/key.json)

## Recorded runs on 20 December 2026

Each cell shows correct answers over attempts. A complete set requires all three variants. Each pair of rows uses the same 15 images, with a fresh agent and reversed presentation order on the second pass.

| Direct agent | Order | Cable routing | Clearance | Hole count | All images | Complete sets | Flip after correct original | Preserve after correct original |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| GPT‑6.3 Astra | Forward | 7/9 | 3/3 | 3/3 | **13/15** | 4/5 | 4/4 | 4/4 |
| GPT‑6.3 Astra | Reverse | 6/9 | 3/3 | 3/3 | **12/15** | 4/5 | 4/4 | 4/4 |
| GPT‑6.2 Astra | Forward | 9/9 | 3/3 | 3/3 | **15/15** | 5/5 | 5/5 | 5/5 |
| GPT‑6.2 Astra | Reverse | 9/9 | 3/3 | 3/3 | **15/15** | 5/5 | 5/5 | 5/5 |
| GPT‑6.1 Terra | Forward | 4/9 | 2/3 | 3/3 | **9/15** | 1/5 | 1/3 | 3/3 |
| GPT‑6.1 Terra | Reverse | 8/9 | 1/3 | 3/3 | **12/15** | 3/5 | 3/4 | 4/4 |

The preserve-minus-flip gaps were 0 and 0 percentage points for each Astra model, and 66.7 and 25 points for Terra. These conditional scores exclude sets where the original was wrong. On the second pass GPT‑6.3 Astra missed all three views of Cable 2. Its conditional scores still reached 4/4 because that entire set dropped out.

## Inspect the first failure

Trace the red socket through the crossings. The original and the background change both lead to A. The covered junction allows two possible paths. All three agents correctly abstained on this one ambiguous image in both passes. An explicit `CANNOT_DETERMINE` earns one point there. Guessing either label earns zero. On visible images an abstention earns zero.

| Original | Connection hidden | Background changed |
|---|---|---|
| [![Cable 3 original](stress/public/6737275272.png)](stress/public/6737275272.png) | [![Covered crossing](stress/public/b735745859.png)](stress/public/b735745859.png) | [![Same connection, different background](stress/public/ca8a9c528b.png)](stress/public/ca8a9c528b.png) |
| Reference A | Reference unknown | Reference A |
| GPT‑6.3 first **B** | Abstained | **B** |
| GPT‑6.3 repeat A | Abstained | A |

## How the data was collected

* All three direct agents scored 9/9 on the [pilot](public/manifest.json). [Pilot replies](responses.json) are retained. After seeing that result we built the [harder set](stress/public/manifest.json) with 17 stages of wiring, unequal radii and a two-pixel clearance difference, and plates differing by one open hole.
* The prompts and PNGs were frozen before each tier. For each batch, a fresh agent at medium reasoning effort was instructed to view only original images and prompts without transformations, pixel sampling, or answer files. Each agent saw the related items together. This was an instruction-based blind test in a shared workspace. There was no API key, separate access sandbox, or provider request log.
* The JSON recordings preserve the final answer strings transcribed from the agent messages, their requested model IDs, the collection instructions and the SHA-256 digest of each manifest. Nine agent runs yielded 117 answers on 24 distinct images. The scorer checks IDs and hashes and compares each reply against the key. It uses no saved score fields. No confidence scores were requested, so confidence AUROC is unavailable here.
* The reverse-order check was added after the first stress pass. Order and run changed together, so a score difference cannot be attributed to order alone. The images within a set are related, and the two passes repeat the same test. These small synthetic diagrams do not measure real-world robot safety or establish superiority over another model. The camera benchmarks use different tasks and protocols.

## Verify locally

Use Node 24 from the repository root. These commands need no model access.

```sh
node --test --test-isolation=none research/vision-limits/validate.test.mjs research/vision-limits/stress/validate.test.mjs
node research/vision-limits/score.mjs
```

[The stress validator](stress/validate.test.mjs) follows the rendered wire crossings, considers both hidden routes, counts open holes, and checks clearance geometry. The [pilot generator](generate.mjs) and [stress generator](stress/generate.mjs) can rebuild the stimuli. Keep the recorded PNGs for byte-level replay. PNG compression can differ across runtimes.
