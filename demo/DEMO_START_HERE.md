# PhysioLogic-3D Geometry Proof Lab

An interactive CPU demo for reviewers. Enter any integer seed to generate a matched minimal-pair triplet and an occluded case on the fly, compare the 3D camera views against the 2D blueprint, and run the on-disk validator in the same request. No model calls or precomputed scene images live inside the runtime image.

## Open it locally or on Google Colab

For **zero-Docker execution**, open [`notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb`](../notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb) in Google Colab and run Cells 1–4.

To run locally from the repository root with Docker Buildx:

```bash
docker buildx build --load --platform linux/amd64 -f Dockerfile.demo -t physiologic3d-demo:local .
docker run --rm -p 127.0.0.1:8080:8080 physiologic3d-demo:local
```

For a structured walkthrough, start at <http://127.0.0.1:8080/showcase>. It maps five chapters to the judging rubric, covers all five Qwen evaluation conditions and saved scene galleries, and separates live checks, saved experiments, and open limits. The live workbench stays at <http://127.0.0.1:8080>.

For read-only local execution, image publishing, and AWS setup, see the [AWS runbook](AWS_RUNBOOK.md). Building the image requires network access for pinned Python and system packages; scene generation at runtime runs offline.

## One-minute walkthrough

1. Click **Generate & verify** on seed 42, then inspect both camera panels alongside the 2D blueprint. Change the seed and generate again to confirm fresh synthesis.
2. Open **Base** and reveal the reference answer. Switch to **Critical flip** to inspect the physical geometry edit and flipped answer, then open **Nuisance keep** to see a lighting-only change leave the answer intact.
3. Open **Occluded**. The reference answer is `CANNOT_DETERMINE` because the checker verifies two physically distinct worlds with opposite hidden answers and byte-identical public views.
4. Expand **Compare all four cases side by side** to view every edit in one grid, and check the independent geometry measurements panel: the occluded target reports zero visible pixels.
5. Click **Run corruption audit** to mutate copies of selected artifacts and inspect real validator failures without modifying the verified triplet. Click **Download verification JSON** to export the seed, answers, measurements, and audit report (without images).

This demo covers geometric wrist-order comparison and matched occlusion abstention. It does not invoke a live VLM or certify dynamic contact. See the [local verification note](LOCAL_DOCKER_VERIFICATION.md), [desktop screenshot](../demo-review/proof-demo-desktop.png), and [mobile screenshot](../demo-review/proof-demo-mobile.png).

## Handoff checks

Run `python demo/smoke_http.py http://127.0.0.1:8080` against the running container to test fresh generation and the mutation audit over HTTP. For browser checks, install Playwright and Chromium in a test environment and run `python -m demo.browser_smoke --url http://127.0.0.1:8080 --screenshots demo-review`.

For AWS deployment, follow the [AWS runbook](AWS_RUNBOOK.md): push the Linux/amd64 image to ECR, deploy it as a CPU ECS/Fargate service on port `8080` with health check `/health`, and rerun the HTTP smoke test against the HTTPS URL before sharing. Restrict reviewer access and rate-limit generation endpoints. Everything has been tested locally; no AWS resources were created.
