# Release record | 19 December 2026

**Field edition.** The expanded Node suite covers 76 checks including a build consistency test for the English order interpreter. See [FIELD-GUIDE.md](FIELD-GUIDE.md) for the new studies, dataset boundaries and reproduction steps. Embedded Chromium exercised the new workspaces, navigation, customer brief, 13 slides, label import, image masks, controller filters and downloads. A separate Python check confirmed all 11 delivered 3D endpoint answers against the encoded images and final poses. The results were calculated locally. No C-DAC job or new frontier inference is included.

**Research edition.** The expanded Node suite passed 45 tests. See [the research guide](RESEARCH-START.md) for the new workspaces, evidence files and limits. Chromium checked the five new screens and delivery downloads. Separate data checks exercise parsing, ROC ties, average precision, chart exports and review round trips. Five Colab workflow tests used local fixtures and the available matched order. No cloud inference was measured.

**Factory extension.** See [FACTORY.md](FACTORY.md) for the later production, verification and scoring runs. The extended Node suite passed 37 tests. The order desk was exercised in a DOM harness both with a worker and with a local fallback. Tabletop Lab checked 10,000 generated scenes separately. The earlier rehearsal kit remains available separately.

## Earlier rehearsal release

This is a separate implementation built beside the recovered PhysioLogic-3D submission at commit `e93849d7e31581c313ff52a828644d6ff4162dac`. The referenced Agent-Kit and Stage-Kit archives were unavailable. The original model outputs and camera images came from the recovered project. The grid orders and controller experiments were generated for this release.

## What changed

- Added a local editor, deterministic generator, seven task families, five modes, dual answer calculations, a second Python checker, separate ZIPs and offline CLI. Rejected attempts, shortages, distribution skew and duplicate counts stay visible.
- Added targeted regeneration after scoring, an extra-camera experiment, and a MuJoCo motion panel. The model grader can replay recorded answers or score new JSONL entries. Evaluation can reconstruct the exact packaged sample.
- Added a 12-screen interactive presentation with recorded trajectories, an editable 11-slide deck with notes, rehearsal materials, source logs and a separate preview of each principal view.
- Corrected first-slide back navigation, aligned sample IDs and template order, sorted SVG obstacles to avoid exposing edit order and restricted the local server to presentation assets. Top-level deployment ignores exclude this release.

## Tested here

| Check | Observed result |
| --- | --- |
| Core, motion, perception and delivery suites | 20 passed, including 100 deliberately corrupted records rejected and exhaustive 3×3 obstacle tests |
| Original grader | 3 scenes × 4 orders × 4 choices passed. Twelve wrong-key tests stopped scoring |
| Portable file in a DOM harness | Real embedded WebAssembly ran. Assembly collided at 0.82 s. A 100-world run yielded 700 questions. Both ZIP actions, sample scoring, targeting, camera requests, stage controls and 72 drill answers ran with remote fetch blocked |
| Separate Python read of public SVG primitives | All 10,080 answers matched the private key across 1,440 distinct plans. Each family contributed 1,440 questions. A separate 700-task delivery also passed |
| Sample regeneration | SHA-256 of the reconstructed public ZIP matched the shipped file. Saved hashes and four order recipes are in evidence/production.json |
| Matched route edits | 1,000 verified pairs. The two worlds in each pair differ by one occupied cell and have opposite answers |
| Separate scale test | 12,000 generated plans, 8 repeat renders and 112 further layout repeats excluded. 11,880 retained and 83,160 verified questions. Both digests reproduced. Time excludes motion, inference and packaging |
| Active view selection | 192 layouts × 3 tag states. Initial 132/576, fixed 281/576, random 281/576 and geometry rule 374/576. All three extra-view policies used 444 requests each. The rule still abstained 202 times |
| Motion | 96 route-feasible variants × 3 policies × 3 speeds. All 864 verdicts agreed with a separate swept-geometry check on those traces |
| Presentation | Offline links, archived inputs, PDF page counts, selected rasterized PDF pages and PowerPoint structure checked. [Plan](evidence/warehouse-plan.png), [isometric](evidence/warehouse-iso.png) and [inspection](evidence/inspection-plan.png) previews are rendered scene images |
| Offline video | Decoded 1,290 frames of silent H.264 at 1280×720 and inspected a contact sheet. Rebuild with build-replay.py, Pillow, Windows fonts and FFmpeg |

## Keep the claims separate

- The selected 63 mm example is illustrative. The archived Sonnet 4.6 camera result was 124/160, versus 72/160 blind and 116/160 blueprint. These are 40 scenes in four orders per condition, 480 responses overall. The physical-edit comparison was 40/48 versus 25/48. Its paired 95% bootstrap interval includes zero. See STATISTICS.md.
- Qwen marked-image scores rose from 123 to 213 on 500 cases. Stacking accounted for 87 of the 90 net gains. The reported semantic shortcut is from the archived audit. Its original training table was unavailable for a fresh semantic decode.
- A constant “yes” gets 91/100 standard warehouse route questions and 50/100 targeted ones with seed 42. The sampling rule deliberately balances labels. The interactive follow-up has 40 cases and may overlap the source. No training improvement follows from this comparison.
- Planned at 2 cells/s and turn-aware at 12 each finished 96/96. Mean simulated duration fell from 11.035 s to 7.249 s, a 34.3% reduction. Planned at 12 finished 0/96. Use these results for this build. The earlier 69.9%, 23/96, 3,456 native comparisons and 3× enrichment claims were not reproduced here.
- Motion uses a planar cart, fixed mass, bounded force and static obstacles. The second check replays positions without re-integrating forces. Assembly and sorting are floor layouts. CAD ingestion, free-form 3D manipulation, real hardware validation, new frontier inference, GPU training, cluster execution and new human judgments remain outside the tested scope.
- Windows denied standalone Chrome and Edge startup. Embedded Chromium 130 through PySide6 passed file navigation, MuJoCo execution, browser downloads, same-session IndexedDB retrieval, screenshots and narrow layout checks. Interactive Windows file dialogs, persistence after restarting, projector output and the installed PowerPoint application were not verified. CHECK-BROWSER.cmd uses the local Anaconda installation with PySide6 when available and otherwise runs the Node browser check.

## Repeat the checks

From the extracted folder with Node 22.14+ and Python 3.10+, run these commands in PowerShell. The main tests use only bundled code and standard libraries.

```powershell
node --test --test-isolation=none engine.test.mjs motion.test.mjs perception.test.mjs release.test.mjs
python check_delivery.py
node scale.mjs
Get-Content example-order.json -Raw | node orders.mjs my-new-order
python check_delivery.py my-new-order/Customer-Evaluation.zip my-new-order/PRIVATE-Audit.zip
```

Choose a new directory for each order. The optional DOM harness uses jsdom via NODE_PATH. Run `node ui-test.cjs`. The browser check uses an isolated temporary profile and a loopback server. It saves screenshots in the working directory.

For development, make a working copy before rebuilding. `node motion-benchmark.mjs`, `node stats.mjs` and `node production.mjs` write evidence. The production command adds both ZIPs in the parent directory only with `--export`. `node build-evidence.mjs` needs the recovered repository's results folder one level up. Its outputs already ship in the kit. Use `node build-stage.mjs` and `node portable.mjs` after changes. Rebuild documents with `python build-benchmarks.py` and `python build-slides.py` on Windows with Segoe UI, Consolas, ReportLab, Pillow and python-pptx. The MuJoCo distribution and its Apache license are in vendor.
