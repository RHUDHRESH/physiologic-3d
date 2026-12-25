# Describe an order

Open [Factory](Factory.html), select **Describe task** and enter a short English request. Check the list of recognized settings and warnings. Choose **Apply settings** and check the preview before starting production.

> 100 warehouse navigation tasks for model evaluation, robot side 2, seed 42, batch size 25, PNG, max majority 70%

This sets 100 units, warehouse layout, reachability, model evaluation, a two-cell robot, seed `42`, batches of 25, JSONL with PNG, and a 70% top-answer limit. The brief leaves the sampling method open. Choose **Standard** for one question per plan.

> 50 paired inspection visibility problems

This requests 50 one-change pairs on the inspection layout, with a line-of-sight question on both members. A complete order contains 100 questions.

## Useful phrases

| Setting | Examples |
| --- | --- |
| Layout | warehouse, assembly, inspection, sorting, blank grid |
| Capability | navigation, shortest distance, robot clearance, visibility, pallet capacity, obstacle groups, pallet fit |
| Use | model evaluation, training, human review, stress test |
| Sampling | standard, paired, targeted, multi-task, vary dimensions |
| Quantity | 100 plans, 50 pairs, count 250, batch size 25 |
| Geometry and seed | robot side 2 cells, seed Run_004 |
| Acceptance | min yield 95%, max majority 70%, required model score 85% |
| Cost | hourly cost 2.50 |
| Delivery | JSONL + SVG, CSV + SVG, JSON + SVG, JSONL + PNG, ImageFolder + PNG |

Use digits and a single value for each field. Counts and batches range from 1 to 1,000. Multi-task and dimension variation produce seven questions per plan, so specify how many plans to make. The robot side is a whole number of cells from 1 to 40 and must fit the selected layout, start and goal. A seed can contain up to 60 letters, digits, hyphens or underscores. Leading zeros and case are preserved. Percentage fields take whole numbers up to 100. Only model score accepts zero. Enter machine cost as a nonnegative number in your currency.

## What gets applied

The interpreter matches a local vocabulary and number patterns. It omits unspecified fields and flags recognized conflicts, invalid ranges and common unsupported formats. Positive requests with exact quantities work best. Split alternatives into separate orders. Import custom grids through the layout control.

Review the entire form, especially inherited settings. An unmatched phrase can be ignored even when other parts of the brief are recognized. Only structured fields govern generation and checks. Nothing in the text runs as code or calls a service.

For integration, `interpretBrief(text)` returns `patch`, `matched`, `warnings` and an optional numeric `robot`. The caller supplies the world, applies the robot size, retains the brief and validates the merged order. Run `node brief.test.mjs` from this folder to check parsing and compatibility with the Factory validator.
