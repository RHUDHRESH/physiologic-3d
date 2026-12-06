# PhysioLogic-3D: judge quickstart

Start with the proof mini-batch to see how visual inputs, answers, and verification connect. The four-pillar benchmark and the smaller proof pack cover different task families, so keep results from the two separate.

## 1. Problem and deliverable

Can a model revise a physical answer when geometry changes, preserve it when only appearance changes, and abstain when the evidence is hidden? The proof pack pairs 3D camera views with a 2D engineering blueprint for every scene. Inside each matched minimal-pair triplet, the question and choices stay locked while the generator applies either a physical geometry edit (including 3D frame chirality) or an appearance-only lighting edit.

## 2. Reproduce the CPU proof (Zero-Docker Google Colab or Native Python)

### Option A: Zero-Docker Google Colab (recommended, no local setup)
Open [`notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb`](notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb) on a **free Google Colab CPU runtime** and run Cells 1–4. It installs headless OSMesa, regenerates all 40 seed-42 cases, runs the 7-gate independent validator (**1,242** applicable checks) plus the **20/20** adversarial mutation audit (**47.96 s** measured on Colab Free CPU), and opens a public HTTPS link to the **Geometry Proof Lab** and **5-Chapter Judge Showcase**.

### Option B: Native Python CPU Host (Linux with OSMesa)
```sh
python -m pip install -r judges/requirements-cpu.txt
MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python -m judges.run_offline_check --output judge-output
```

The default run uses MuJoCo's CPU OSMesa renderer, seed `42`, no API key, and no external model service. It regenerates 40 scenes (12 matched triplets and 4 occluded cases) and runs both the gate checker and the 20-mutant audit. The summary marker `ALL APPLICABLE GATES & 20/20 MUTANTS PASSED` only prints when both reports pass. Gate `G5` logs descriptive label balance; it cannot certify question-only nonsolvability without running a model. See [Validation evidence](docs/VALIDATION_EVIDENCE.md) for exact scope and counts.

### Option C: Optional / Archived Docker Replay
For teams or CI runners using Docker, the archived OSMesa container regenerated all 40 cases and caught all 20 registered corruptions in **29.76 s** of application time. See the [run summary](judges/container_verification.json), [gate report](judges/container_gate_report.json), and [mutation report](judges/container_mutation_report.json).

```sh
docker build -t physiologic3d .
docker run --rm --network=none physiologic3d
```

On the tested workspace host, `--network=none` failed at container startup even on an unmodified Python base image; the archived run used `--network=host`, verifying the container’s checks and timing rather than network isolation.

## 3. Inspect a case and its checks

- Open any subfolder of `judge-output/cases` and compare `view_3d_multiview.png` against `view_2d_blueprint.png`. Both render the same physical state.
- `task.json` holds judge metadata and the verified answer, so do not pass it to an evaluated model. The independent checker reads saved sensor arrays (depth, segmentation, intrinsics) alongside scoped physics replay evidence.
- Compare `gate_report.json` and `mutation_report.json` in `judge-output`. The mutation report injects single-change corruptions against the checker to confirm which invariants fail.
- For architecture details and exclusions, see [Technical explanation](docs/TECHNICAL_EXPLANATION.md).

## 4. Inspect evaluation and Harbor packaging

The [legacy report](SUBMISSION_REPORT.md) covers the four-pillar benchmark. In the proof pack, camera, blueprint, and question-only inputs are separate evaluation conditions; paired differences on the same cases measure input ablation rather than model internals. Oracle and no-op checks verify the scoring path, not a vision model.

For Harbor 0.25.0, install `harbor==0.25.0` in a separate Python environment on a Docker host and run the local sample dataset:

```sh
harbor run -p judges/harbor_sample -a nop -e docker
harbor run -p judges/harbor_sample -a oracle -e docker
```

The [measured Harbor 0.25.0 runs](judges/harbor_verification.json) returned mean reward **0.0** for no-op and **1.0** for oracle across the same 12 tasks. Both used a [local Compose host-network override](judges/harbor-host-network.override.yaml) because the test host could not start Docker's isolated network namespace. Treat these as verifier plumbing checks, not model scores or a network-isolation test.

The Docker build context includes only the public visual inputs, while the solution and expected answer live in Harbor's separate solution and test directories. Because anyone with the repository archive can inspect those files, treat this export as a reproducibility sample rather than a hidden test split. See the [Harbor task tutorial](https://docs.harborframework.com/tutorials/create-a-task) for task layout and oracle conventions.

## 5. Presentation and evidence checklist

- [Validation evidence](docs/VALIDATION_EVIDENCE.md): exact checks, counts, and limitations.
- [Technical explanation](docs/TECHNICAL_EXPLANATION.md): case construction, independent checking, and evaluation protocol.
- [Deck outline and demo script](docs/JUDGE_DECK_OUTLINE.md): original presentation materials. This is a project organization, not a verified reproduction of the official participant guide or slide template.
