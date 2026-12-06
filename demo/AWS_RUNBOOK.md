# PhysioLogic-3D live demo on AWS

The demo renders a counterfactual proof triplet and an occlusion case from a user-selected seed, then runs the proof checker. The optional mutation audit checks whether the same validator rejects deliberately corrupted artifacts. The image contains the generator, validator, and browser interface. It needs no model service, AWS credentials in the container, precomputed artifacts, or GPU.

## Build and verify locally

Run from the PhysioLogic-3D project root, the directory containing `Dockerfile.demo`. Use Docker with BuildKit/Buildx and target Linux `amd64`, including on an ARM development machine. The build downloads Debian packages and Python wheels; the running app does not need outbound internet.

```sh
docker buildx build --load --platform linux/amd64 \
  -f Dockerfile.demo -t physiologic3d-demo:local .
docker run --rm --init --name physiologic3d-demo \
  --publish 127.0.0.1:8080:8080 \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=256m,mode=1777 \
  --cap-drop ALL --security-opt no-new-privileges \
  physiologic3d-demo:local
```

Open `http://127.0.0.1:8080/`. Once the service starts, run `python demo/smoke_http.py http://127.0.0.1:8080` in another terminal. It verifies the HTML, static assets, `/health`, and both a fresh proof and a mutation audit for seed 42. The smoke script is a release check; `/health` is deliberately lightweight and does not render. It should return HTTP 200 with `{"status":"ok"}` when the interface is ready. Requests to `/api/run` use `POST` with JSON such as `{"seed":42,"audit":true}`. Keep one Uvicorn worker per task: the guard against simultaneous renders is per process. Concurrent requests may receive HTTP 429 and `Retry-After`.

Local development defaults to a loopback port. Do not substitute host networking on a shared or internet-facing machine: Uvicorn listens on all interfaces inside its network namespace. A host-only Docker environment may lack both Buildx and bridge networking; see [local verification](LOCAL_DOCKER_VERIFICATION.md) for the measured fallback and its limits.

## Push to private Amazon ECR

Use a configured AWS CLI identity with ECR permissions. Check the selected account and Region before creating resources or pushing. Use the same Region for ECR and ECS. The commands below use an example Region and release tag; choose values for your deployment. Create the repository once in the ECR console or with the command shown.

```sh
set -eu
REGION=us-east-1
REPO=physiologic3d-demo
TAG=v1
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
REGISTRY="$ACCOUNT_ID.dkr.ecr.$REGION.amazonaws.com"
IMAGE="$REGISTRY/$REPO:$TAG"
aws ecr create-repository --repository-name "$REPO" --region "$REGION" \
  --image-tag-mutability IMMUTABLE
aws ecr get-login-password --region "$REGION" | \
  docker login --username AWS --password-stdin "$REGISTRY"
docker tag physiologic3d-demo:local "$IMAGE"
docker push "$IMAGE"
aws ecr describe-images --repository-name "$REPO" --region "$REGION" \
  --image-ids imageTag="$TAG" --query 'imageDetails[0].imageDigest' --output text
```

Select the image by its digest in ECS so deployments cannot change when a tag changes. See [Pushing a Docker image to Amazon ECR](https://docs.aws.amazon.com/AmazonECR/latest/userguide/docker-push-ecr-image.html).

## Start an ECS Express Mode service

1. Open [Amazon ECS](https://console.aws.amazon.com/ecs/v2), select the deployment Region, and choose **Express mode**. Select the private ECR image by digest under **Image configuration**. In **Permissions**, select or create a task execution role with `AmazonECSTaskExecutionRolePolicy` and an infrastructure role with `AmazonECSInfrastructureRoleforExpressGatewayServices`. The app does not need an application task role. See [AWS’s Express Mode console walkthrough](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-first-run.html).
2. In **Additional configurations**, set **Container port** to `8080` and **Health check path** to `/health`. Select `X86_64` and leave the image command unchanged. Start with **2 vCPU, 4 GiB RAM, one task**, with a maximum of one task for an initial controlled review. These are starting recommendations, not an AWS benchmark. Watch CPU, memory, request duration, and 429/5xx counts before increasing task count or opening access. The request uses disposable temporary directories; keep `/tmp` writable. Fargate does not support Docker’s `tmpfs` setting. For a read-only root filesystem, provide a writable task-scoped mount at `/tmp` and verify permissions for UID 10001; do not assume the local tmpfs size cap transfers to AWS. See [ECS task definition parameters](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/task_definition_parameters.html).
3. Prefer private subnets for an internal reviewer demo, with a network path for reviewers and for the tasks to pull from ECR and send CloudWatch logs. For private tasks with no NAT route, configure the ECR API and Docker interface endpoints, the S3 gateway endpoint, and a CloudWatch Logs interface endpoint for `awslogs`; see [Amazon ECR VPC endpoints](https://docs.aws.amazon.com/AmazonECR/latest/userguide/vpc-endpoints.html). Express Mode can default to public subnets of the default VPC when no subnets are specified. Choose placement explicitly. For an internet-facing demo, restrict the task security group's `8080` ingress to the load balancer security group. Do not expose a task IP directly.
4. Create the service and wait for a healthy target and the application URL. Express Mode terminates TLS on its ALB listener on `443` and forwards HTTP to the container. Check that the target group uses port `8080`, health checks on the traffic port, path `/health`, and HTTP 200. Use the generated **HTTPS application URL** for browser and HTTP tests; the raw ALB hostname need not match the host-based listener rule or certificate. See [Resources created by Express Mode](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/express-service-work.html).
5. Run `python demo/smoke_http.py "$APP_URL"` once `APP_URL` is set to the HTTPS URL. If a render request fails, inspect service events, target health, and CloudWatch Logs. The ALB idle timeout must exceed measured run duration with headroom; changes on a shared ALB also affect other services. A healthy target only proves readiness, so run the HTTP smoke before sharing the link.

For standard ECS Fargate without Express Mode, use a Linux/X86_64 task definition with `awsvpc` networking, an execution role, ECR digest, `awslogs`, and container port `8080`. Attach an ALB with an ACM certificate and HTTPS listener to an `ip` target group at HTTP `8080`; configure the same `/health` check and security group rules. With a task-level container health check, specify the health command explicitly in the task definition. ECS only monitors checks specified there. See [ALB for ECS services](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/alb.html) and [ECS container health checks](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/healthcheck.html).

## Control access and cost

For a public demo, restrict access to reviewers where possible and add admission and rate limits before exposing the URL. Use ALB authentication for a reviewer group or an IP allowlist, and use [AWS WAF rate-based rules](https://docs.aws.amazon.com/waf/latest/developerguide/waf-rule-statement-type-rate-based.html) scoped to the demo host and `POST /api/run`. A per-IP limit does not bound aggregate load. Start with a conservative aggregate budget or authenticated requester quota based on measured sequential proof and audit durations. Keep the per-task admission guard and maximum task count, and monitor rejected requests and billing. An unauthenticated demo protected only by a process lock can still have its renderer occupied continuously by one requester.

After review, delete the demo ECS service and confirm that its tasks and dedicated target group/listener rules are gone. Verify whether Express Mode retained any shared ALB, security group, or cluster resources; do not delete shared resources used by other services. Remove dedicated WAF rules, NAT gateways or endpoints, log groups, and ECR images or repositories only if no other workload needs them. Check [AWS pricing](https://aws.amazon.com/ecs/pricing/) for Fargate and related services. An idle service can still incur charges for tasks, load balancing, logs, image storage, and networking. No AWS resources are required to run the local smoke check.
