# PhysioLogic 3D | Product roadmap and release checklist

## Shipped in the visual workspace

- [x] Keep three navigation choices and support desktop, tablet and phone layouts.
- [x] Add six original template illustrations and an empty floor. Keep template art separate from generated evidence.
- [x] Build a three-step Create workflow with an editable project name, request, live scene and order review.
- [x] Link width, cell size, aisle and pallet controls to geometry. Keep wall painting, start, goal, erase and undo available.
- [x] Show a verified one-cell intervention and an option to manufacture pairs.
- [x] Preview seeded samples, change the initial obstacle edit budget and preserve it through batch generation.
- [x] Show real batch progress, accepted layouts, rejected attempts, throughput and reasons.
- [x] Add gallery, table, plan and isometric views, pair comparisons, filters and review labels.
- [x] Add a second geometry solver, SVG checks, provenance checks, intervention checks and export holds.
- [x] Export private PDF and JSON validation reports and a separate blind customer package.
- [x] Export private occupancy maps, COCO boxes and metric paths for planar tasks.
- [x] Add a run-specific Colab notebook and Claude/Gemini sample controls. Mock tests cover the interface. Live model execution is still open.
- [x] Display measured obstacle coverage and error heatmaps, with drill-down and sample coverage.
- [x] Run the local 20-order audit, inject 100 faults and reproduce the reference blind archive byte for byte.

## P0 · Prove real workloads and protect delivery

- [ ] **Provider smoke test.** With a fresh restricted key and a small explicit budget, run one visual and one blind prediction per provider. Record actual model ID, prompt version, usage, latency and response status. Recheck model availability before release.
- [ ] **Colab smoke test.** Upload the generated notebook for 10 paired layouts. Execute it on an authenticated runtime. Import the 20 IDs and verify against the private keys.
- [ ] **Compute health.** Add periodic synthetic generation, export and Cloud Run checks. Verify notification delivery and an outage drill before promising any uptime.
- [ ] **Credential safety.** Rotate previously shared keys. Move paid evaluation behind authenticated server-side secret storage, per-user quotas and an allowlist. Reject provider secrets in recipes, logs and reports.
- [ ] **Spend protection.** Provide a hard cost cap, retries with exponential backoff, cancellation and idempotency. Test that a double click never charges twice.
- [ ] **Human checks.** Have reviewers independently answer 100 stratified blind tasks. Save ambiguity reasons and adjudicate disagreements before releasing customer benchmarks.
- [ ] **Validation beyond SVG.** Decode every delivered PNG, reconstruct cell labels and compare them to source worlds at export time. Block corrupt images.
- [ ] **Reference replay.** Regenerate every private batch from recorded sources and compare IDs, placements, prompts and answers. Provide a stand-alone customer-side verifier.
- [ ] **Dataset balance.** Address the eight held orders in product-evidence/study.json without silently changing the requested task mix or relaxing thresholds.
- [ ] **Distribution targets.** Support customer-selected family percentages with integer rounding, infeasibility messages and a requested-versus-delivered report.
- [ ] **Version comparison.** Display template, seed, recipe changes, shared world count, split overlap and denominator changes before accepting a repair.
- [ ] **Tablet QA.** Confirm touch painting and drag direction with a physical tablet and a projector display. Test pinch zoom and large text.
- [ ] **Browser matrix.** Run end-to-end tests on Safari, Edge and Firefox, including private mode, denied storage and low disk space.
- [ ] **Performance.** Profile maximum size, long frame times and export peak memory. Stream large archives or move them to workers.
- [ ] **Accessibility.** Add keyboard navigation to each 3D editing tool, high-contrast mode, text alternatives for every chart and screen reader announcements for progress.
- [ ] **Version freeze.** Keep each tested release, a rollback target, dependency manifest and a signed release record.

## P1 · Shared workspaces and cloud execution

- [ ] Support optional accounts and guest mode. Ask before importing browser-local runs into a team workspace.
- [ ] Persist projects, immutable versions, reviews and model scores in a tenant-scoped database. Demonstrate cross-device continuity.
- [ ] Add owner, editor, reviewer and viewer roles. Prove an external reviewer cannot access private labels.
- [ ] Make exports private by default, with short-lived URLs, revocation, download history and retention periods.
- [ ] Add a queue for CPU simulation and GPU evaluation with job tokens, heartbeats, quotas, priority and cancellation.
- [ ] Partition generation by deterministic manifests. Verify single-worker and multi-worker answers match.
- [ ] Restore interrupted batches from checkpoints and prove duplicate requests are idempotent.
- [ ] Integrate cloud physics directly with the workspace world schema and surface the actual simulator version.
- [ ] Offer authenticated provider discovery and connection diagnostics. Hide unavailable or deprecated models.
- [ ] Store immutable prediction receipts with dataset digest, model version, decoding parameters and billed cost.
- [ ] Support authenticated Colab job handoff if the runtime allows it. Keep the downloadable notebook as fallback.
- [ ] Add an HPC adapter only with a current allocation approved for the workload. Verify job identity and resource caps.
- [ ] Add an API for recipes, run status, cancellation, scores and export manifests. Publish examples in Python and JavaScript.
- [ ] Provide a service health page, incident history and a tested backup restore procedure.

## P1 · Stronger scientific evaluation

- [ ] Add shuffled-image controls with a fixed derangement and no repeated scene identity.
- [ ] Compare text-only, correct-image, shuffled-image and additional-camera trials on identical question IDs.
- [ ] Collect calibrated numeric risk scores and both classes before plotting ROC, precision-recall and reliability curves.
- [ ] Calculate paired bootstrap intervals by source world or pair. Do not treat related views as independent scenes.
- [ ] Report selective accuracy, coverage, abstentions, timeouts and invalid-response rates by family.
- [ ] Audit whether filenames, prompt length, option order, resolution or rendering artifacts predict the answer.
- [ ] Keep pair members and near-duplicate scenes in one split. Freeze a never-trained-on test split before tuning.
- [ ] Compare random sampling, balanced sampling and failure-targeted sampling under equal compute and sample budgets.
- [ ] Repeat training across several seeds and report paired improvements, uncertainty and regressions on the frozen split.
- [ ] Compare active camera selection with random and fixed policies under the same camera budget.
- [ ] Add one-click disagreement replay with the solver witness, counterexample and exact model input.
- [ ] Validate on customer footage and physical robots before making claims about hardware reliability.

## P2 · Broader robotics data

- [ ] Define a versioned episode schema for actions, timestamps, observations, calibration, contacts and outcomes.
- [ ] Verify occupancy map loading against ROS 2 Nav2 in an isolated test environment.
- [ ] Validate COCO boxes with an external loader and render an annotated round trip.
- [ ] Add calibrated RGB-D, semantic IDs, instance masks and camera intrinsics and extrinsics for supported scenes.
- [ ] Support URDF and MJCF with joint, mass, collision geometry, scale and missing asset checks.
- [ ] Add bounded rigid-body pushing and placement with timestep sensitivity and independent final-state tests.
- [ ] Add picking and assembly only after testing contact, lift, grasp retention, placement tolerances and failure recovery.
- [ ] Support conveyor timing, occlusion, moving obstacles and multi-agent collision scenes.
- [ ] Add trajectories with timestamps, velocities, accelerations, control commands and safety margins.
- [ ] Add labelled training exports with split manifests and separate access controls. Validate each format with its actual consumer.
- [ ] Add Parquet and Arrow for large analytical workloads, plus ROS bag, LeRobot and RLDS adapters for appropriate episode types.
- [ ] Support licensed customer meshes and calibrated scans with unit checks and provenance records.
- [ ] Add custom task contracts with explicit observations, admissible answers, executable truth functions and independent validators.
- [ ] Expand the PDF into a customer evidence dossier covering source distribution, human review, model comparisons, failure clusters and remaining risks.

## Reproduce the current release

Run `node build-desk.mjs` from the release directory. Run `node product-audit.mjs` to refresh the sample evidence, then inspect `product-evidence/study.json`. Timestamped private reports change between runs. The sample public ZIP must reproduce exactly. Run `workspace-qt.py` with PySide6 and Qt WebEngine to exercise the visual workflow. Keep all files labelled PRIVATE outside public delivery.
