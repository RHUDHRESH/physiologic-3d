# Local Docker verification

The Linux `amd64` image was built from `Dockerfile.demo` and tested with a read-only root, UID/GID `10001:10001`, all Linux capabilities dropped, and a 256 MiB writable `/tmp`. The application files in the image matched the allowlisted source files byte-for-byte. The measured image used MuJoCo `3.3.7`, Debian `libosmesa6` `22.3.6-1+deb12u2`, and `fonts-dejavu-core` `2.37-6`.

| HTTP request | Observed result |
| --- | --- |
| `GET /health` | 200, JSON readiness response; Docker reported `healthy` |
| `GET /` | 200, HTML |
| `GET /static/app.js` and `GET /static/style.css` | 200 for each asset, with JavaScript and CSS content types |
| `POST /api/run`, seed 42, audit off | 200, four fresh cases, applicable gates passed, 2.278 s end to end |
| `POST /api/run`, seed 42, audit on | 200, four fresh cases, applicable gates passed, 20 of 20 registered corruptions rejected, 8.086 s end to end |

The smoke client checked that both responses contained the baseline, a counterfactual that flips the answer, a lighting change that preserves the answer, and an occlusion case. Each case contained a camera PNG and a blueprint PNG. No proof work directories remained under `/tmp` after the requests. The timings are a single sequential local smoke test, not an AWS sizing benchmark.

This Docker host had no Buildx and no bridge network. A `--network none` container failed during runtime initialization (`protocol not supported`), before Uvicorn could start. The passing HTTP run used host networking with Uvicorn explicitly bound to `127.0.0.1`; Docker port publishing, network-isolated startup, and AWS deployment were not verified here. No AWS resources were created.

## Reproduce on an equivalent constrained host

On a standard Docker host, use the Buildx and loopback publishing commands in [the runbook](AWS_RUNBOOK.md). The following reproduces the constrained-host build with a tar context containing only the explicit file allowlist. Run from the project root in a trusted Linux environment.

```sh
tar -cf - Dockerfile.demo $(sed -n '/^!.*[^/]$/s/^!//p' Dockerfile.demo.dockerignore) | \
  DOCKER_BUILDKIT=0 docker build --platform linux/amd64 --network host \
  -f Dockerfile.demo -t physiologic3d-demo:local -
docker run --rm --init --name physiologic3d-demo \
  --network host --read-only \
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=256m,mode=1777 \
  --cap-drop ALL --security-opt no-new-privileges \
  physiologic3d-demo:local \
  python -m uvicorn demo.server:app --host 127.0.0.1 --port 8080 --workers 1
```

In a second terminal, run `python demo/smoke_http.py http://127.0.0.1:8080`. Stop the container after verification. Do not use `--network host` with the image's default `0.0.0.0` listener on a shared machine.
