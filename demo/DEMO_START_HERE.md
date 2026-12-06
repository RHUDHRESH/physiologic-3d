# PhysioLogic-3D Geometry Proof Lab

An interactive CPU demo for reviewers. Enter a seed to produce a fresh matched triplet and an occluded case, then compare the camera and blueprint views. The same request executes the on-disk validator. There are no model calls or precomputed scene images in the runtime image.

## Open it locally or on Google Colab

For **zero-Docker, one-click execution**, open [`notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb`](../notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb) in Google Colab and run Cells 1–4.

To run locally from the repository root with Docker Buildx:

```bash
docker buildx build --load --platform linux/amd64 -f Dockerfile.demo -t physiologic3d-demo:local .
docker run --rm -p 127.0.0.1:8080:8080 physiologic3d-demo:local
```

For a presentation, start at <http://127.0.0.1:8080/showcase>. It has five chapters matching the judging rubric, the five Qwen evaluation conditions, galleries of real saved scenes, and a clear boundary between live checks, saved experiments, and work not yet verified. The live workbench remains at <http://127.0.0.1:8080>.

For the read-only local run, image publishing steps and AWS configuration, see the [AWS runbook](AWS_RUNBOOK.md). The build needs network access to fetch pinned Python dependencies and system libraries. Live scene generation does not require an external service.

## One-minute walkthrough

1. Click **Generate & verify** on seed 42. Review both camera panels and the engineering blueprint. Change the seed and generate again to see a different scene.
2. Open **Base**, then reveal the reference answer. Open **Critical flip** to see the physical edit and reversed answer. Then open **Nuisance keep** to see an appearance change that leaves the answer unchanged.
3. Open **Occluded**. The reference answer is `CANNOT_DETERMINE` because the checker finds two physically distinct scenes with different hidden answers and matching public views.
4. Expand **Compare all four cases side by side** to see the edits in one grid. Inspect the independent geometry measurements for the current case; the occluded target shows zero visible pixels where the checker verified it.
5. Click **Run corruption audit** to change copies of selected artifacts and see the actual validator outcomes. The checked triplet itself is not modified. **Download verification JSON** saves the current seed, answers, measurements, and audit report without the images.

The demo covers geometric wrist-order comparison and a matched occlusion case. It is not a live VLM demo and does not independently certify dynamic contact. See the [local verification note](LOCAL_DOCKER_VERIFICATION.md), [desktop screenshot](../demo-review/proof-demo-desktop.png), and [mobile screenshot](../demo-review/proof-demo-mobile.png).

## Handoff checks

Run `python demo/smoke_http.py http://127.0.0.1:8080` against the started container. This exercises fresh generation and the mutation audit over HTTP. For browser regression, install Playwright and its Chromium build in a test environment, then run `python -m demo.browser_smoke --url http://127.0.0.1:8080 --screenshots demo-review`.

For AWS, use the [AWS runbook](AWS_RUNBOOK.md): push the Linux/amd64 image to ECR, deploy it as a CPU ECS/Fargate service on port `8080` with health path `/health`, and rerun the HTTP smoke against its HTTPS URL before sharing it. Restrict reviewer access and rate-limit generation requests. The bundle has been tested locally; no AWS resources were created.
