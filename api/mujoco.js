/**
 * Keyless IAM-Authenticated Vercel Serverless Proxy for Private Cloud Run MuJoCo Factory (/api/mujoco)
 *
 * Architecture:
 * - Zero static GCP service account keys (100% compliant with disableServiceAccountKeyCreation).
 * - Exchanges Vercel's signed OIDC JWT (x-vercel-oidc-token) at Google STS -> IAM Credentials
 *   generateIdToken -> short-lived OIDC ID token scoped strictly to CLOUD_RUN_MUJOCO_URL.
 * - Cloud Run stays 100% private behind IAM (no public allUsers exposure).
 */

const WIF_AUDIENCE =
  "//iam.googleapis.com/projects/846396146839/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-oidc";
const INVOKER_SA = "vercel-mujoco-invoker@innodata-physiologic-3d.iam.gserviceaccount.com";

let cachedIdToken = null;
let cachedTokenExp = 0;
const rateBuckets = new Map();

async function getCloudRunIdToken(req, targetAudience) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedIdToken && now < cachedTokenExp - 120) {
    return cachedIdToken;
  }

  const vercelToken = req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN;
  if (!vercelToken) {
    throw new Error("Vercel OIDC token missing (x-vercel-oidc-token). Ensure Vercel OIDC is enabled on the project.");
  }

  // Step 1: Exchange Vercel OIDC JWT for federated GCP STS access token
  const stsRes = await fetch("https://sts.googleapis.com/v1/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
      audience: WIF_AUDIENCE,
      scope: "https://www.googleapis.com/auth/cloud-platform",
      requested_token_type: "urn:ietf:params:oauth:token-type:access_token",
      subject_token_type: "urn:ietf:params:oauth:token-type:jwt",
      subject_token: vercelToken,
    }),
  });
  const stsBody = await stsRes.json();
  if (!stsRes.ok || !stsBody.access_token) {
    let jwtClaims = {};
    try {
      const part = String(vercelToken).split(".")[1];
      jwtClaims = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    } catch {
      jwtClaims = {};
    }
    throw new Error(
      `GCP STS exchange failed (HTTP ${stsRes.status}): ${stsBody.error_description || stsBody.error || "unknown"} ` +
        `[iss=${jwtClaims.iss || "?"} aud=${jwtClaims.aud || "?"} project=${jwtClaims.project || "?"}]`
    );
  }

  // Step 2: Impersonate least-privilege invoker SA to mint Cloud Run OIDC ID token
  const idRes = await fetch(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(INVOKER_SA)}:generateIdToken`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stsBody.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        audience: targetAudience,
        includeEmail: true,
      }),
    }
  );
  const idBody = await idRes.json();
  if (!idRes.ok || !idBody.token) {
    throw new Error(`IAM generateIdToken failed (HTTP ${idRes.status}): ${idBody.error?.message || "unknown"}`);
  }

  cachedIdToken = idBody.token;
  cachedTokenExp = now + 3300;
  return cachedIdToken;
}

function checkRateLimit(ip) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const bucket = (rateBuckets.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (bucket.length >= 25) return false;
  bucket.push(now);
  rateBuckets.set(ip, bucket);
  return true;
}

const ROUTES = ["wrist_horizontal_order", "world_height_order"];
const OBJECT_STYLES = ["classic", "varied"];
const OBJECT_KEYS = ["style", "ball_radius_mm", "ball_a", "ball_b", "pillar_shape", "pillar_color"];

function isWhole(value) {
  return typeof value === "number" && Number.isInteger(value);
}

/**
 * The objects recipe field in a shape worth forwarding: "classic", "varied", or a plain object whose own keys
 * are a subset of OBJECT_KEYS with string or finite-number values (returned as a copy). Anything else gives
 * undefined, which buildPayload refuses. The engine checks names, the radius range and the colour rule, and answers 422.
 */
function screenObjects(objects) {
  if (OBJECT_STYLES.includes(objects)) return objects;
  if (objects === null || typeof objects !== "object" || Array.isArray(objects)) return undefined;
  const proto = Object.getPrototypeOf(objects);
  if (proto !== Object.prototype && proto !== null) return undefined;
  const copy = {};
  for (const [key, value] of Object.entries(objects)) {
    const primitive = typeof value === "string" || (typeof value === "number" && Number.isFinite(value));
    if (!OBJECT_KEYS.includes(key) || !primitive) return undefined;
    copy[key] = value;
  }
  return copy;
}

/**
 * Whitelist and validate the request body with the same ranges as demo/server.py FactoryInput.
 * Returns { action, payload } or { error } (sent as HTTP 422). The recipe fields routes, tier,
 * occluded and objects are forwarded only when the caller sends them, so older clients produce the
 * same upstream body as before. null for tier or occluded means "use the default"; objects that is
 * not in a forwardable shape (see screenObjects) is refused, like every other malformed field, so a request
 * for a custom look never quietly builds the classic one.
 */
function buildPayload(body) {
  const action = body.action === "factory" ? "factory" : "run";
  const seed = Number(body.seed);
  if (!Number.isInteger(seed) || seed < 0 || seed > 999999) {
    return { error: "Seed must be a whole number between 0 and 999999." };
  }
  if (action !== "factory") {
    return { action, payload: { seed, audit: Boolean(body.audit) } };
  }
  const payload = {
    seed,
    triplets: Math.max(1, Math.min(4, Number(body.triplets) || 1)),
    audit: Boolean(body.audit),
    include_images: body.include_images !== false,
  };
  // Small depth / segmentation / checker previews per puzzle. Sent only when asked for, so older engines
  // (which reject unknown fields) keep working for every other caller.
  if (body.include_sensors === true) payload.include_sensors = true;
  if (body.routes !== undefined) {
    const routes = body.routes;
    if (
      !Array.isArray(routes) ||
      routes.length < 1 ||
      routes.length > 2 ||
      !routes.every((route) => ROUTES.includes(route)) ||
      new Set(routes).size !== routes.length
    ) {
      return { error: `routes must list one or both of ${ROUTES.join(", ")}, without repeats.` };
    }
    payload.routes = routes.slice();
  }
  if (body.tier !== undefined && body.tier !== null) {
    if (!isWhole(body.tier) || body.tier < 1 || body.tier > 5) {
      return { error: "tier must be null or a whole number from 1 (easiest) to 5 (hardest)." };
    }
    payload.tier = body.tier;
  }
  if (body.occluded !== undefined && body.occluded !== null) {
    if (!isWhole(body.occluded) || body.occluded < 0 || body.occluded > 4) {
      return { error: "occluded must be null or a whole number from 0 to 4." };
    }
    payload.occluded = body.occluded;
  }
  if (body.objects !== undefined && body.objects !== null) {
    const objects = screenObjects(body.objects);
    if (objects === undefined) {
      return { error: 'objects must be "classic", "varied", or {"style": "custom", ...} with ball_radius_mm, ball_a, ball_b, pillar_shape and pillar_color.' };
    }
    payload.objects = objects;
  }
  return { action, payload };
}

async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const baseUrl = (
    process.env.CLOUD_RUN_MUJOCO_URL || "https://physiologic-3d-factory-sjfp5dstuq-uc.a.run.app"
  )
    .trim()
    .replace(/\/+$/, "");

  try {
    const idToken = await getCloudRunIdToken(req, baseUrl);
    if (req.method === "GET") {
      const r = await fetch(`${baseUrl}/health`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const body = await r.json().catch(() => ({}));
      return res.status(r.ok ? 200 : 502).json({
        status: r.ok && body.status === "ok" ? "ok" : "error",
        backend: "google-cloud-run",
        auth: "keyless-vercel-oidc-wif",
        region: "us-central1",
      });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const ip = (req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
    if (!checkRateLimit(ip)) {
      return res.status(429).json({ detail: "Cloud Run demo rate limit reached. Wait a few minutes and retry." });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const checked = buildPayload(body);
    if (checked.error) {
      return res.status(422).json({ detail: checked.error });
    }
    const { action, payload } = checked;

    const upstream = await fetch(`${baseUrl}/api/${action}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const text = await upstream.text();
    res.status(upstream.status);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.send(text);
  } catch (err) {
    return res.status(502).json({ detail: err.message || "Cloud Run MuJoCo proxy error." });
  }
}

module.exports = handler;
module.exports.buildPayload = buildPayload;
