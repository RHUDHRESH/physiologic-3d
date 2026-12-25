# PhysioLogic-3D | Visual task factory

**Field edition.** Start at [the order desk](Factory.html) and use **All tools** to switch workspaces. [Field guide](FIELD-GUIDE.md) · [3D physics](Dynamics.html) · [Failure replay](Failure.html) · [Controller trials](Trials.html) · [Force study](Push.html) · [Training comparison](Learn.html) · [Image annotation](Annotate.html)

**Research edition.** [Quick tour and evidence](RESEARCH-START.md) · [Custom decisions](Rules.html) · [Motion Lab](Motion.html) · [Data lab](Data.html) · [Benchmark atlas](Atlas.html) · [PowerPoint with notes](Atlas.pptx)

**Start with [Factory.html](Factory.html).** Use the [production guide](FACTORY.md) for customer orders, quality holds, revisions, delivery and scoring. On Windows, START-FACTORY.cmd enables the [bulk workstation](Production.html). [Tabletop Lab](Lab.html) generates multi-view tasks.

## Earlier demonstration and presentation materials

**Presenter copy. Keep this folder private.** Extract the whole ZIP before opening anything. No API keys, installation or Wi-Fi are needed for the two main HTML files. Use a current desktop Chrome or Edge.

1. Open [Stage.html](Stage.html) on the projector. Press **F** for fullscreen, **Space** to reveal or advance and **Left** to go back. If extensions are restricted, choose **Original only** before you start. This filters the presentation. For an exact submission-only requirement, use the original submitted deck and video from the recovered repository.
2. Open [Studio.html](Studio.html) in a second tab. Keep the filename unchanged for navigation. On Windows with Node 22.14 or newer, **START-FACTORY.cmd** also opens the modular workstation on this machine. Leave its console open. Prefer this option if the browser limits storage for local files.
3. Keep [Delhi-Pitch.pptx](Delhi-Pitch.pptx) and [Cue-Card.pdf](Cue-Card.pdf) handy. [Pitch-and-Defense.pdf](Pitch-and-Defense.pdf) gives the timed script and 72 answers. [Drill.html](Drill.html) has seven- and three-minute timers. [Benchmarks.pdf](Benchmarks.pdf) has the graphs, denominators and sources.
4. Open [Offline-Replay.mp4](Offline-Replay.mp4) if the browser is unavailable. Narrate the 64.5-second silent video. At 00:16 show the full camera comparison, at 00:22 explain the customer order and at 00:40 point out the three controller runs.

## Open with the audience

“Which sphere’s center is higher above the table, orange or teal?”

Pause. Reveal **orange by 63 mm**. Lower orange by 126 mm. Now teal is higher. Restore the geometry and change the light. Orange wins again. The recorded Claude Sonnet 4.6 scores were 4/4, 0/4 and 4/4 on this selected example. Show the full 40-scene results immediately afterwards. Four answer orders per scene are correlated.

“Move a part and the answer may need to change. Move a light and it should stay the same. How would you build thousands of tests that tell the difference?”

Introduce yourself, then show the customer workflow. Save 25 seconds for transitions. Use the timed guide for the full talk.

## Live customer order

- **Studio** → Warehouse → Reachability → **Find counterfactual**. Inspect the changed cell, then undo. Invite the jury to edit a wall or move the goal. Plan is editable. Isometric is a preview. Save a world before switching away.
- **Factory** → enter “100 multi-task worlds, seed 42” → **Preview settings** → **Generate dataset**. On the untouched warehouse, expect 100 worlds and 700 questions. Edits can reduce yield. Show the actual accepted count, rejected attempts, per-family distribution and any warnings in Datasets.
- **Datasets** → inspect one question. Download the public and private ZIPs separately. Only **Customer-Evaluation.zip** goes to the evaluated party. Keep **PRIVATE-Audit.zip** with your team. Only a requested Studio trajectory accompanies the geometry dataset.
- **Evaluation** → check the order name before scoring. It uses the most recent saved order or a marked 100-world sample. Use **Inspect a failure** then **Generate targeted set**. The new set tests a weak family near single-cell changes. A repeated layout can occur. Use fresh predictions to measure performance on it.
- **Request a camera** → inspect the first observation, request another view and rerun the comparison. The selector is a geometric rule with perfect detection of visible tags.
- **Studio** → fresh **Assembly** preset → **Planned**, 2 cells/s → **Run motion**. Repeat with Planned at 12, then Turn-aware at 12. Expect arrival at 17.55 s, collision at 0.82 s and arrival at 10.97 s. These are simulated seconds. The Stage buttons replay recorded trajectories if the live run is interrupted.
- **Evidence** → choose a scene, change option order and grade an answer. Corrupt the key to see grading stop. Restore it before continuing.

## Score the packaged sample

In the extracted kit, only `samples/Visual-Orders.zip` is for blind delivery. In the repository the two sample ZIPs sit one directory above this file. Each public row provides a task ID, relative SVG and question. The private ZIP holds the keys. Render SVGs to pixels before testing a vision model if the objective is visual reasoning. Passing SVG markup also tests code reading.

In Evaluation, choose **Load Visual-Orders.zip sample**. This reconstructs the exact 10,080 tasks from four saved recipes. Download the prediction template, then import the returned JSONL with one nonempty prediction per ID. Missing rows score as errors. Unknown and duplicate IDs are rejected. **Download private scores** includes errors and reference answers.

## If anything goes wrong

Use the recorded Stage replays, the static deck or the scene previews in [evidence](evidence/). Keep a second extracted copy on another device. If the browser blocks persistence, download both packages before navigating away. Studio, Stage and the presenter ZIP contain answers. Never send them to a blind evaluator.

Read [QA.md](QA.md) for tests, scope and known limitations. [ENGINE.md](ENGINE.md), [MOTION.md](MOTION.md), [STATISTICS.md](STATISTICS.md) and [SCALE.md](SCALE.md) give the methods.
