# PhysioLogic 3D product plan

Robotics dataset software for engineers and data teams. The first complete job is to design a navigation test, manufacture labelled variations, measure whether a vision model uses the image, and build a second version around its misses.

## 1. What the user sees

Keep the three navigation items **Settings**, **Generate** and **Data**. A project name, version, save state and primary action follow the user across all three. On narrow screens keep the same names in a compact top bar and put controls in a bottom sheet. Preserve the live app and offline package during development. Keep the presentation outside the working interface.

### Settings · Design the test

```text
PhysioLogic 3D       Warehouse clearance   /   Draft         Saved locally    Preview batch →
────────────────────────────────────────────────────────────────────────────────────────────
 Settings       Scene     Model input     Compare                      Task
 Generate                                                             Can the robot pass? ▾
 Data                ┌─────────────────────────────────┐               Robot width
                     │                                 │                ━━━●━━━━━━  1.0 m
                     │     Editable warehouse scene    │               Aisle width
                     │     Start → bottleneck → goal   │                ━━━━━●━━━━  1.5 m
                     │                                 │               Clearance   +0.5 m
                     └─────────────────────────────────┘               Show limiting cells
                Move   Wall   Erase   Start   Goal   Undo              Find a change
                01 Original        02 Wider robot       03 Narrow aisle
```

- **New dataset** offers a short request field, three illustrated templates and an empty grid. Highlight recognized settings and show unmatched requirements. The existing parser supports a fixed vocabulary. Keep the original request beside the resolved settings.
- **Direct editing** lets users drag start and goal, paint walls by touch or mouse, box-select obstacles, undo, redo, reset the camera and switch to the exact model input. Provide buttons and numeric fields for every pointer action. Preserve work across navigation.
- **One causal interaction first.** Start with a straight corridor and a 0.5 m grid. A 2-cell square robot clears a 3-cell gap. Moving to 3 cells gives zero spare width and remains geometrically passable. At 4 cells it fails. Keep both endpoint footprints valid. Highlight the blocked cells and let the user scrub between results. The route solver determines feasibility. Label this as grid geometry, with no claim about real-world tolerances.
- **Sliders are tied to actual parameters.** Snap dimensions to valid integer cells and display metres. Pair every slider with an editable value and units. Show the corridor-width handle only for a designated corridor. For free layouts, let users drag wall runs instead. Explain invalid values beside the control. Keep the last valid scene visible.
- **Task-specific controls.** Navigation uses footprint and obstacles. Inspection uses the sight line and occluders. Placement uses pallet dimensions and goal position. Maintain all seven task families. Speed, mass, friction and gravity belong only to connected simulation tasks. Label previews, actual evaluation images and answer overlays separately.

### Generate · Inspect before committing

1. Show a seeded contact sheet of 12 proposed examples, or the full request if smaller. Make each thumbnail inspectable. Keep pairs together. Display the edited factors and a before/after scrubber. For a fixed recipe the preview must match the corresponding production rows.
2. Put **quantity**, **batch size**, **variation** and **format** up front. Keep seeds, acceptance thresholds and hourly cost under advanced settings. Use synchronized range and number inputs. Distinguish pairs, scenes and questions. Show the exact multiplication before generation.
3. Variation has an explicit edit budget in cells. Add it to generation, replay, saved recipes and audit exports. Preserve the old default for imported recipes. Estimate difficulty from measured properties such as clearance and detour. Avoid a difficulty dial until its effect is measurable.
4. Run in a worker. Stream actual finished batches, accepted units, rejected attempts by reason, rate and elapsed time. Show estimated time only after measured progress. Support stopping at a batch boundary. Keep interrupted results visibly incomplete and unavailable for delivery.
5. On completion, offer **Inspect dataset**. A failed acceptance rule leads to the specific problem, affected examples and a proposed change. Before applying a repair, show its effect on family coverage and volume. Keep the original version, lock the holdout and show overlapping layouts.

### Data · Review, evaluate and improve

- Start with a gallery and table toggle. Search IDs and filter by task, label, check, review or prediction error. Selecting an example opens an inspector without losing filters or scroll position. Include the blind input, optional answer, evidence, recipe, related pair and review notes.
- Make charts interactive. Click a bar to inspect its rows. Start with answer distribution, rejection causes, clearance versus failure heat map and matched-pair accuracy. Show counts and denominators, a text alternative and an empty state for insufficient data.
- Add a model comparison for blind, correct-image and shuffled-image trials. Show errors changed by evidence. Only draw ROC and precision–recall curves when numeric scores and both classes exist. Use a threshold slider to update the confusion matrix. Report abstentions and invalid predictions separately.
- Select a failure cluster, inspect examples, choose **Generate similar cases**, preview the proposed version and evaluate on the same frozen holdout. Keep paired worlds and near-duplicates in one split. Measure improvement using new predictions. A better-balanced batch alone establishes a distribution change.
- Clearly separate the public evaluation ZIP, private audit ZIP, review CSV and training export. Preview contents before download. Make public packages pass an automated key-leakage check. Support a labelled training split with its own explicit export. Keep held-out answers out of the training export.

## 2. Visual assets and design system

Use a quiet graphite and warm-white work surface. Reserve teal for primary actions and verified results, amber for interventions and red for failures. Use an offline-capable sans serif, tabular figures, compact labels and consistent line icons. Avoid a landing screen, decorative status panels and generic AI chat.

| Asset | Production method | Use |
| --- | --- | --- |
| Warehouse, inspection and assembly covers | Three original Create Image renders, same 3/4 camera, graphite equipment, teal details, orange robot, soft neutral light and no lettering | Template chooser only |
| Editable scene and camera tools | Real scene state rendered as interactive geometry | Immediate feedback on each edit |
| Bottleneck, sight-line and footprint overlays | Computed from the solver | Explain the result and isolate a changed factor |
| Paired examples, filmstrip and gallery | Actual generator outputs | Show exactly what a model receives |
| Quality and comparison charts | Run data with accessible tables | Connect findings to individual records |

Use the ChatGPT Create Image interface when a controllable signed-in session is available. Otherwise use the built-in image generator and disclose the change. Supply only generic scene descriptions. Keep generated illustrations out of the evidence, labels and training data. Store optimized local assets, document provenance and test the offline fallback.

## 3. Colab experiment that earns a place in the product

**Question.** Does the model change its answer when the relevant geometry changes, and how much does the correct image help?

**Reality check.** The current web workspace can generate and score locally. Its default JSONL/SVG export and prediction template differ from the strict PNG archive read by `release/colab_factory.py`. The installed Colab launcher failed to resolve its executable in this session. No runtime is confirmed. The existing motion notebook trains on a separate snapshot.

1. **Contract first.** Add a versioned Colab export built from the selected run. Use unique PNG paths per question, opaque IDs and prompts. Strip answers, pair associations, generator state, metadata that reveals labels and private audit records. Store the export digest and full ID map with the private run. Keep the old notebook format reproducible.
2. **First real workload.** Start with 10 verified navigation pairs and three conditions per question, yielding 60 attempted predictions. Use one compatible open-weight vision model, pin its revision and decoding settings, and record runtime, hardware, errors and completed counts. For shuffled images use a reproducible permutation with no self-matches. Keep prompt and answer format fixed. Expand to 100 pairs and 600 predictions only after the smoke test passes and compute is available.
3. **Return results.** Import predictions with run digest, opaque IDs, condition, model revision and timing. Reject wrong-run files, duplicate IDs and unknown cases. Show partial coverage explicitly. Grade against the private answer key in the workspace. Display accuracy by condition, both-correct pair rate and failure examples. Use paired uncertainty estimates for larger runs and label the smoke test exploratory.
4. **Connection options.** First support an explicit notebook handoff and results import. Confirm an authenticated runtime using a small capability check before marking it connected. Where a supported authenticated compute path exists, add queued jobs, heartbeat, cancellation and resumable result retrieval. Keep credentials server-side. Show disconnected, queued, running, interrupted and complete states based on actual evidence. Do not depend on a permanently running personal notebook.
5. **Feedback.** Turn a missed pair into an editable task recipe. Train or evaluate new examples separately from the locked evaluation set. If compute is unavailable, keep local generation and the labelled deterministic baseline available.

## 4. From local workspace to hosted product

Keep guest mode and offline capabilities. Offer deliberate sign-in and migration of selected local datasets. Persist team projects, immutable recipe versions, job records, reviews and evaluation results in a tenant-scoped database. Use private object storage for bulk images and exports. Gate private keys by role, use expiring download links, record export history and provide deletion controls. Keep user data out of the public static site. Do not upload existing local data automatically.

| Execution order | Deliverable | Required demonstration |
| --- | --- | --- |
| 1 | Working corridor editor and original template visuals | Change width, see a verdict flip, undo and inspect the blind plan on desktop and touch |
| 2 | Seeded preview, production and quality report | Reproduce a preview, reject a bad key, repair a biased order and compare both versions |
| 3 | Review gallery, linked charts and exports | Select a chart cell, inspect the source rows and export the right package |
| 4 | Colab round trip | Verify a real run against its digest, score all three conditions and start a follow-up from a miss |
| 5 | Hosted project persistence | Reopen the same project on another device and verify that another account cannot access the private data |
| 6 | Release checks | Test phone, tablet, laptop, keyboard, offline, reload, interrupted compute, data isolation and rollback |

Engineering can validate the Colab runtime and draw the original template assets while the editor is built. Keep one public production URL, a tested fallback and the previous working deployment. Publish only after the relevant checks pass. Record which features were exercised against real services and which used local fixtures.
