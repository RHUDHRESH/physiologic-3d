# Tabletop Lab

Open [Lab.html](Lab.html) directly in a current desktop browser. Everything runs locally, including scene generation, previews and ZIP creation. The linked Studio and Production pages belong alongside it. Reloading resets the controls.

## Make an order

1. Choose a family or rotate through all three. Select 3–7 stacks, an integer seed from 0 through 4294967295 and 1–250 pairs. Select **Generate pairs**.
2. Read the question and switch between the opposite cameras. Each letter stays with one stack across views. Answer yes or no and use **Reveal reasoning** to inspect the key.
3. Switch from **Original** to **Edited**. The question stays fixed and the answer flips. Use the arrows to review other pairs.
4. Download both archives. Give the evaluator only the **blind ZIP**. Keep the private ZIP with the recipe and the matching version of Lab.html.

| Family | Question | Single edit |
|---|---|---|
| Relative height | Is one stack taller than another? | Transfer one top piece from the taller stack to the shorter one. |
| Support shape | Is the piece immediately under the top a cylinder? | Switch that piece between a square block and a cylinder, preserving color. |
| Tile adjacency | Do the two base tiles share an edge? | Slide one whole stack onto a vacant neighboring tile. |

The board contains nine tiles. Coordinates start at the far corner of view 1. The first coordinate increases down-right and the second down-left. Each layer contributes the same physical height. Viewing depth can change the apparent height on screen. Top labels identify stacks and color is incidental.

## Delivery and scoring

The blind ZIP has questions.jsonl and an images folder with one two-view SVG per item. Render the SVG on white and present each question separately. For a pixel-only evaluation, rasterize the SVG before sending it to the model. SVG geometry can be read programmatically.

The private ZIP includes recipe.json, answers.jsonl, worlds.jsonl and edits.jsonl. The world lists pieces bottom to top. For tile index i the coordinates are i modulo 3 and floor(i / 3). Color numbers index the palette in the recipe. Each edit links two question IDs. Separate the data by pair before creating any train and evaluation splits.

Join predictions to answers by id within this order. Predictions use the existing scoring.mjs format with one JSON object per line, for example `{"id":"<question id>","prediction":"yes"}`. Check coverage against the full key. To measure consistency, count a pair as correct only if both predictions match. The preview's yes and no totals describe the generated labels. They measure no model performance.

## Checks and limits

The first solver uses stack arrays and tile coordinates. A second solver reconstructs occupied positions on a padded 3D grid. It checks the highest occupied layer, the support below it or four neighboring positions. Both use the same generated world. Export repeats validation and reconstructs the authorized edit to catch unrelated changes. The proposed pair is discarded if a move is infeasible, either scene repeats within this batch or a stack lacks a clear view. The rejection count covers these discarded proposals.

The visibility check bounds each stack silhouette in both projections. Parallel lanes are 84 drawing units apart with a maximum half-width of 37. In each lane a nearer stack must clear the farther one's bottom edge in at least one camera for the farther stack to be visible. This is a geometric check. It does not test readability on every display, real-world stability or human difficulty. Inspect representative renders before delivery.

The same settings reproduce the batch. Increasing the pair count extends the previous sequence. IDs are deterministic and scoped to one order. Avoid treating different settings as a guarantee of disjoint scenes. This is a separate task family from the grid factory and its benchmarks.

## Local tests

From this folder with Node 22 or later, run `node lab.test.mjs`. It exercises every family and density, solver agreement, deterministic packages, altered-key rejection, scoring and UI handlers. The embedded ZIP writer is checked against zip.mjs.

Optionally run `node lab.browser.mjs` with Chrome or Edge available. Set CHROME_PATH for a custom location. This check opens the local file in an isolated headless profile, checks controls, captures screenshots and tests widths from 320 to 1440 pixels. It intercepts the two download links.
