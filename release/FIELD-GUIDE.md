# PhysioLogic-3D | Field edition

Extract the private ZIP. Open [Factory.html](Factory.html) on the laptop. The **•••** button opens workspace tools, including [the previous workbench](Classic.html) and its full lab directory. Keep the folder intact. Use the original submission separately if event rules restrict later extensions. The earlier [research guide](RESEARCH-START.md) describes the grid workflow and original 648 simulated episodes.

## Interactive creation

Choose **+ Create** and select **Aisle clearance**. Click **Design scene**, leave the aisle at 1.5 m and move the robot width from 1 to 2 m. Watch the verdict change. Move it back to 1 m and choose **Review order**. Choose Counterfactual pairs, then **Open workspace**. For a guaranteed sample of a completed run, see [the 100-pair validation report](product-evidence/PRIVATE-validation.pdf).

Open **Quality** for a private PDF or JSON report, and **Analytics** to drill into measured coverage and errors. The **Model test** panel supports explicit billable samples with a temporary key, as well as a downloadable Colab notebook. Each notebook embeds the current public inputs. Only send data to services that you have permission to use. The **Export** panel offers separate evaluation, private audit, and private robotics ZIPs. Never distribute the presenter kit to a blind evaluator.

See [Product roadmap](PRODUCT-TODO.md) for remaining work, testing and scope.

## Quick start

1. In **Settings**, pick a template or choose **+ Create** to enter a name and a request. The offline parser recognizes a limited set of keywords. Review the matched settings and the sample question.
2. Choose **Edit layout** to toggle obstacles, move the start and goal or resize the grid. **Model input** shows the evaluation plan. The isometric scene is a design preview.
3. In **Generate**, review the strategy, quantity, batch size, seed, export format and quality limits. Choose **Generate dataset**. The warehouse template starts in Targeted mode.
4. In **Data**, open a run. **Questions** lets you inspect images and mark reviews. **Quality** shows label checks, answer distributions and rejected attempts. For a correction demo, start with Warehouse navigation, choose Standard, keep 100 layouts in one batch with seed 42 and a 70% answer limit. Choose **Rebalance** and compare against the saved original. A repair may narrow a multi-task order to a single family.
5. Under **Model test**, run the local baseline or import predictions in JSONL. Use a missed case to start a targeted draft. Local baseline scoring works offline. Only explicit live model requests use the supplied key.
6. Under **Export**, give the evaluation ZIP to the model operator. Keep the private audit ZIP and reviews CSV with the evaluator. To train a model, join the private labels to the public questions by ID on a separate training split. Avoid reusing repaired layouts as independent holdouts.

Runs, drafts and reviews stay in this browser. Use the same browser profile and opening method each time. The local server and direct file access can have separate storage. Save recipes and audit files before switching devices or clearing storage.

## Collision warnings and Colab

Open [Compute](Compute.html) and choose **Test collision warnings**. Drag the threshold, compare missed collisions with false alarms and switch to the Inspection holdout. The ROC curve ranks trials across thresholds. The dot and error counts describe the selected threshold. The reference experiments ran locally on CPU.

For a fresh run, open [Colab-Motion.ipynb](Colab-Motion.ipynb) in Google Colab and choose Run all. All layouts and private labels are inside the notebook. Keep it out of customer evaluation packages. The notebook writes Motion-Study.zip containing model weights, predictions, a figure and metrics. One training seed and related synthetic layouts limit these comparisons. The new risk study reuses the earlier benchmark as training and holdout data for a separate model. Do not treat these layouts as untouched future test data.

## Seven minutes at the projector

| Time | What to do | Point to make |
|---|---|---|
| 0:00–0:45 | [Failure replay](Failure.html) → Play, then Jump to contact | The same path crosses the boundary at one speed and finishes at another. The collision is a small simulated overlap. |
| 0:45–1:35 | [Workspace](Factory.html) → Describe task → Try an inspection request → Apply settings | Show which words became settings. Change the quantity or choose a layout. [Supported requests](BRIEF.md) |
| 1:35–2:20 | Warehouse navigation → Generate → Standard → Generate dataset → Quality → Rebalance | Hold the order for skewed answers, test a corrupt key and generate a repair. Keep private answers away from the evaluated model. |
| 2:20–3:15 | [3D physics](Dynamics.html) → Play → change X force from 15.6 to 10 N → Run physics | The cartesian force and the object's mass affect the result. The endpoint test compares the target center in XY against the goal radius at the final time. |
| 3:15–4:05 | [Force study](Push.html) → select 1 kg, friction 0.4, 16 N | The 16 N push succeeds. At 18 N the slider overshoots. Save either scene and open it in 3D physics. |
| 4:05–5:00 | [Controller trials](Trials.html) → warehouse → 12 cells/s | Each policy sees the same starting layout. The limit of 6 cells/s resolved all 133 collisions on the single-edit cases. The cases are related. |
| 5:00–5:50 | [Data lab](Data.html) → Held-out risk → change threshold | A metadata lookup reaches 0.992 ROC AUC on 162 held-out episodes of the earlier study. This score illustrates a shortcut. |
| 5:50–6:35 | [Learning lab](Learn.html) → [slides](Atlas.html) 11–13 | Failure discovery and model improvement need separate experiments. Our targeted strategy beat random sampling in 9 of 20 runs. Offer a reproducible order, its evidence and a way to dispute each label. |
| 6:35–7:00 | Stop for questions | Keep [PDF](Atlas.pdf) and [PowerPoint with speaker notes](Atlas.pptx) open as backups. |

## From simulation to a visual dataset

In 3D experiments add up to 12 boxes, spheres or cylinders. Positions and full sizes use metres. Use gravity, duration, friction, mass, fixed objects, initial yaw, the applied force and the goal to define a scene. The engine rejects initial overlaps. Drag to orbit. The player shows stored poses. The ground is infinite and a fast object can leave the view. This model has no robot arm, mesh import or hardware calibration. [Model and endpoint checks](RIGID.md)

- **RGB + masks ZIP** saves two cameras at the displayed time. Each PNG mask stores a visible object index in its red byte, so it looks almost black in a photo viewer. Zero is background. An occluded object can have zero pixels and a null box.
- **Editable boxes for Annotate** produces a project with both images and their visible boxes. Open it in [Annotate](Annotate.html), correct the boxes, add polygons, save the project or export COCO. Polygon masks edited by a reviewer are separate from pixel masks. [Annotation guide](ANNOTATE.md)
- **Run sweep** changes one parameter. Choose a bar to load that specific scene. CSV contains all measured trials. The private audit has the full pose traces. Only the evaluation ZIP goes to an external model. The pink dot indicates the final center in a top view. The question tests visual outcome recognition, not forward prediction. The endpoint and the image calculation must agree.
- The supplied [sample evaluation](examples-3d/Evaluation-endpoints.zip) starts from 17 pushes. Two borderline views and four out-of-frame cases are excluded. The 11 retained PNGs have 9 no and 2 yes answers. This is a skewed delivery example. A majority guess gets 9/11. Use separate scoring and balanced labels in a model benchmark. Reference files and an editable image project are in examples-3d.

## Distinct experiments

1. [Controller report](TRIALS.md) covers 400 edited floors in four families with three speeds and three controllers. This is separate from the 648-trial research edition. Raw MuJoCo comparison data lives in reproduction/comparisons in the kit.
2. [Independent integration](REINTEGRATE.md) uses the same waypoints but computes new motion from scratch. At 10 ms each of 3,600 verdicts and stop times matched, with 962,336 sampled poses. At 5 ms six verdicts changed. At 2.5 ms twelve changed. The controller and contact sampling rates change together.
3. [Failure study](FAILURE.md) uses 414 additional reachable layouts in three matched-size groups. At 12 cells/s the collision counts were 133/138 for one-wall edits near the failure, 97/138 for several edits preserving the physical setup and 0/138 for broader variations. All 414 reached the goal after the speed cap. No real-world safety inference follows.
4. [Learning study](LEARN.md) compares retraining on targeted and random additions. The model is logistic regression over explicit grid features. The measured experiment found no consistent targeting advantage. [Per-seed CSV](learn-seeds.csv)
5. [Force study](PUSH.md) uses 840 simulated endpoints. A 2 N increase improved 65 of 770 paired decisions and worsened 60. Adjacent pairs share trials. [Full CSV](push.csv)

## Reproduce the computation

The supplied results all ran locally. No hosted cluster run, GPU training or paid inference is claimed. The standalone [Robot-Audit.pyz](Robot-Audit.pyz) uses Python 3.8+ and bundles the 400 layouts and action commands. No data download, network or key is needed. Inside an approved CPU allocation run the following command once, choosing a fresh output directory.

```sh
python3 Robot-Audit.pyz results
```

The script independently simulates all 3,600 episodes at three rates and reads the reference outcomes after simulation. Keep results.csv alongside report.json. Open the report in [Compute](Compute.html) for a summary comparison. The job ID is self-reported. The scheduler accounting record establishes where a job ran.

For a fresh MuJoCo run use Node 24 and Python 3.10+. Run from the extracted folder on an allocated compute node or locally. Use fresh directory names. For a Slurm array with four single-CPU simulation tasks and a dependent audit, use `bash compare-slurm.sh new-comparisons` from a shared working directory instead of the first two commands. This submission path has not been tested on C-DAC. It requires the local account and partition settings for the specific allocation.

```sh
node comparisons.mjs new-comparisons
python verify_comparisons.py new-comparisons
python reintegrate.py new-comparisons new-integration
python check-3d.py
```

The last command needs Pillow. Browser checks use PySide6 Qt WebEngine. From PowerShell with Node 24, use the following suite. Optional jsdom, Python presentations and the older research experiments have additional instructions in RESEARCH-START.md.

```powershell
$tests = Get-ChildItem -File -Filter '*test.mjs' | Where-Object Name -ne 'data-test.mjs' | ForEach-Object { $_.Name }
node --test --test-isolation=none @tests
node data-test.mjs
python browser-qt.py
python extension-qt.py
```

Keep all private archives, the presenter folder, annotated files and machine reports away from blind evaluators. Project files and annotations are local. Export them before closing tabs.
