/**
 * Locked-down Vercel Serverless Function: Live Frontier VLM Arena (/api/eval-claude)
 *
 * Security invariants:
 * - ANTHROPIC_API_KEY and NVIDIA_API_KEY stay strictly server-side in Vercel Environment Variables
 *   and are never echoed in a reply or an error message.
 * - Allows only verified Seed-42 cases and fixed live camera templates.
 * - Allowlists ONLY verified Claude, Gemini and NVIDIA NIM model IDs and caps output tokens per call.
 * - Per-IP sliding window rate limit (EVAL_RATE_LIMIT_UNITS, default 60 per 10 min) protects API credit budget.
 */

const fs = require("node:fs");
const path = require("node:path");

const PROCESS_KEY = "ego_quadrant_or_contact_check";
const ABSTAIN = "CANNOT_DETERMINE";
const LETTERS = ["A", "B", "C", "D", "E"];
const ALLOWED_CLAUDE_MODELS = new Set([
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-sonnet-4-6",
  "claude-haiku-4-5-20251001",
  "claude-opus-4-6",
]);
const VERTEX_GEMINI_MODELS = ["gemini-3-flash-preview", "gemini-3.1-pro-preview"];
const VERTEX_GEMINI_SET = new Set(VERTEX_GEMINI_MODELS);
const NO_TEMP_MODELS = new Set(["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"]);
// Claude 5.5 models think by default and thinking tokens count toward max_tokens, which left short
// budgets with empty or cut-off replies. Each uses its documented off switch
// (https://platform.claude.com/docs/en/build-with-claude/thinking), matching the 4.x models here,
// which run without thinking unless asked.
const CLAUDE_THINKING_OFF = new Map([
  ["claude-haiku-5-5", { type: "disabled" }],
  ["claude-sonnet-5-5", { type: "between_tools" }],
]);
// NVIDIA NIM (build.nvidia.com API catalog), OpenAI-style chat completions. Each entry holds the
// fields that turn reasoning off for that model, as its build.nvidia.com API reference documents.
const NVIDIA_CHAT_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const NVIDIA_MODELS = new Map([
  ["qwen/qwen4-35b-a3b", { chat_template_kwargs: { enable_thinking: false } }],
  ["nvidia/nemotron-3.5-super-vl-120b-a12b", { chat_template_kwargs: { enable_thinking: false } }],
  ["thinkingmachines/inkling-2-small", { reasoning_effort: "none" }],
]);
const NVIDIA_MODEL_IDS = [...NVIDIA_MODELS.keys()];
const NVIDIA_MAX_TOKENS = 2048;
const NVIDIA_TIMEOUT_MS = 45_000; // below the 60 s maxDuration set in vercel.json
const NVIDIA_STATUS_TEXT = {
  202: "queued the request instead of answering; try again",
  401: "rejected the server's API key",
  403: "refused this model for the server's API key",
  404: "does not serve this model",
  413: "rejected the request as too large (the inline image is over its limit)",
  422: "rejected the request or its image",
  429: "rate limit reached; wait and try again",
};
const DEFAULT_RATE_LIMIT_UNITS = 60;
const WIF_AUDIENCE =
  "//iam.googleapis.com/projects/846396146839/locations/global/workloadIdentityPools/vercel-pool/providers/vercel-oidc";
const VERTEX_SA = "vercel-mujoco-invoker@innodata-physiologic-3d.iam.gserviceaccount.com";
const VERTEX_PROJECT = "innodata-physiologic-3d";

const isGeminiModel = (m) => VERTEX_GEMINI_SET.has(m);
const isNvidiaModel = (m) => NVIDIA_MODELS.has(m);
const isAllowedModel = (m) => ALLOWED_CLAUDE_MODELS.has(m) || isGeminiModel(m) || isNvidiaModel(m);
const ALLOWED_CONDITIONS = new Set(["visual", "blueprint", "blind"]);
const ALLOWED_MODES = new Set(["single", "rotations", "triplet", "compare"]);
const ALLOWED_CHOICE_TEXT = new Set(["A", "B", "SAME_WITHIN_25_MM", "CANNOT_DETERMINE"]);
const ALLOWED_VARIANTS = new Set(["base", "critical_flip", "nuisance_keep", "unanswerable_occluded"]);
const ALLOWED_ROUTES = new Set(["wrist_horizontal_order", "world_height_order", "occluded_world_height_order","pillar_width_order"]);
const MAX_LIVE_IMAGE_B64 = 2_400_000;

const LIVE_QUESTION_RE =
  /^The tabletop displays a calibrated 2 cm square grid\. Marker A is the (orange|teal|yellow|magenta|blue|red|green|white) sphere and marker B is the (orange|teal|yellow|magenta|blue|red|green|white) sphere\. (Which marker rests on a wider pillar\?|Which marker center is farther right along the horizontal axis of the wrist camera coordinate frame\?|Which marker center is higher along world \+Z\?) Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden\.$/;
const THREE_HEIGHT_RE =
  /^The tabletop displays a calibrated 2 cm square grid\. Marker A is the (orange|teal|yellow|magenta|blue|red|green|white) sphere, marker B is the (orange|teal|yellow|magenta|blue|red|green|white) sphere and marker C is the (orange|teal|yellow|magenta|blue|red|green|white) sphere\. Which marker center is highest along world \+Z\? Answer SAME_WITHIN_25_MM if the two highest centers are within 25 mm\. Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden\.$/;
const THREE_HEIGHT_CHOICES = ["A", "B", "C", "SAME_WITHIN_25_MM", ABSTAIN];

function validateLiveTask(raw, condition) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "live_task must be an object." };
  }
  const question = typeof raw.question === "string" ? raw.question.trim() : "";
  // All markers share a shape. Normalize only for template validation, never for the model.
  const shape = question.match(/\b(cube|cylinder)\b/)?.[1];
  const template = shape ? question.replaceAll(shape, "sphere") : question;
  const triple = THREE_HEIGHT_RE.exec(template);
  const pair = LIVE_QUESTION_RE.exec(template);
  if (triple ? new Set(triple.slice(1)).size !== 3 : !pair) {
    return { error: "live_task.question must match the exact PhysioLogic-3D visual task question template." };
  }
  if (shape && (question.includes("sphere") ||
      (pair && (pair[1] === pair[2] || pair[3] !== "Which marker center is higher along world +Z?")))) {
    return { error: "Use one marker shape and distinct colors for visible world-height comparisons." };
  }
  if ((triple || shape) && raw.route !== undefined && raw.route !== "world_height_order") {
    return { error: "This comparison requires the world_height_order route." };
  }
  const choices = Array.isArray(raw.choices) ? raw.choices : [];
  if (triple) {
    if (choices.length !== THREE_HEIGHT_CHOICES.length || THREE_HEIGHT_CHOICES.some((c, i) => choices[i] !== c)) {
      return { error: "live_task.choices must match the five three-marker height options in order." };
    }
  } else if (choices.length < 2 || choices.length > 4 || !choices.every((c) => typeof c === "string" && ALLOWED_CHOICE_TEXT.has(c))) {
    return { error: "live_task.choices must contain 2-4 valid PhysioLogic-3D choices." };
  }
  const answerText = typeof raw.answer === "string" ? raw.answer : raw.answer_text;
  const answerIndex = choices.indexOf(answerText);
  if (answerIndex < 0) {
    return { error: "live_task.answer must be one of live_task.choices." };
  }
  let inlineImageB64 = null;
  let inlineMime = "image/png";
  if (condition !== "blind") {
    const uri = typeof raw.image_data_url === "string" ? raw.image_data_url.trim() : "";
    const m = uri.match(/^data:(image\/(?:png|webp|jpeg));base64,([A-Za-z0-9+/=]+)$/);
    if (!m || m[2].length > MAX_LIVE_IMAGE_B64) {
      return { error: "live_task.image_data_url must be a valid base64 PNG/WebP/JPEG data URL under 1.8 MB." };
    }
    inlineMime = m[1];
    inlineImageB64 = m[2];
  }
  const caseId = typeof raw.case_id === "string" && /^[A-Za-z0-9_.:-]{1,80}$/.test(raw.case_id) ? raw.case_id : "live-task";
  const variant = ALLOWED_VARIANTS.has(raw.variant) ? raw.variant : "base";
  const route = triple || shape ? "world_height_order" : ALLOWED_ROUTES.has(raw.route) ? raw.route : "wrist_horizontal_order";
  return {
    caseObj: {
      case_id: caseId,
      variant,
      route,
      question,
      choices,
      answer_index: answerIndex,
      answer_text: answerText,
      process_state: null,
      process_state_query: null,
      telemetry: { margin_mm: null, visible_pixels: null },
      inlineImageB64,
      inlineMime,
      isLive: true,
    },
  };
}

let cachedWorkspace = null;
let cachedVertexToken = null;
let cachedVertexExp = 0;
const rateBuckets = new Map();
const responseCache = new Map();
const MAX_CACHE = 120;

async function getVertexAccessToken(req) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedVertexToken && now < cachedVertexExp - 120) return cachedVertexToken;
  const vercelToken = req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN;
  if (!vercelToken) throw new Error("Vercel OIDC token unavailable for keyless Vertex AI.");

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
    throw new Error(`GCP STS exchange failed (HTTP ${stsRes.status}): ${stsBody.error_description || stsBody.error}`);
  }

  const tokRes = await fetch(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(VERTEX_SA)}:generateAccessToken`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stsBody.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        scope: ["https://www.googleapis.com/auth/cloud-platform"],
        lifetime: "3600s",
      }),
    }
  );
  const tokBody = await tokRes.json();
  if (!tokRes.ok || !tokBody.accessToken) {
    throw new Error(`IAM generateAccessToken failed (HTTP ${tokRes.status}): ${tokBody.error?.message || "unknown"}`);
  }
  cachedVertexToken = tokBody.accessToken;
  cachedVertexExp = now + 3300;
  return cachedVertexToken;
}

function getWorkspace() {
  if (cachedWorkspace) return cachedWorkspace;
  const wsPath = path.join(process.cwd(), "site", "evidence", "workspace.json");
  const raw = JSON.parse(fs.readFileSync(wsPath, "utf8"));
  cachedWorkspace = {
    casesById: new Map(raw.cases.map((c) => [c.case_id, c])),
    cases: raw.cases,
  };
  return cachedWorkspace;
}

// Units per network per 10 minutes; EVAL_RATE_LIMIT_UNITS raises it for an event without a code change.
function rateLimitUnits() {
  const raw = String(process.env.EVAL_RATE_LIMIT_UNITS ?? "").trim();
  return /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : DEFAULT_RATE_LIMIT_UNITS;
}

function checkRateLimit(ip, costUnits) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000;
  const maxUnits = rateLimitUnits();
  const bucket = (rateBuckets.get(ip) || []).filter((ts) => now - ts < windowMs);
  if (bucket.length + costUnits > maxUnits) {
    return false;
  }
  for (let i = 0; i < costUnits; i++) bucket.push(now);
  rateBuckets.set(ip, bucket);
  return true;
}

function displayOrder(choices, shift) {
  const norm = (s) => s.toUpperCase().replaceAll("_", " ").trim().replace(/\s+/g, "_").replace(/\.$/, "");
  const cannotIdx = choices.findIndex((c) => norm(c) === ABSTAIN);
  const indices = choices.map((_, i) => i);
  indices.sort((a, b) => {
    const ca = a === cannotIdx ? 1 : 0;
    const cb = b === cannotIdx ? 1 : 0;
    if (ca !== cb) return ca - cb;
    return choices[a].localeCompare(choices[b]);
  });
  const n = choices.length;
  return Array.from({ length: n }, (_, i) => indices[(shift + i) % n]);
}

function buildPrompt(caseObj, shift) {
  const choices = caseObj.choices;
  const order = displayOrder(choices, shift);
  const options = order.map((srcIdx, j) => `${LETTERS[j]}. ${choices[srcIdx]}`).join("\n");
  const processQuery =
    caseObj.process_state_query || "No intermediate check is specified; use JSON null for this field.";
  const allowed = `A through ${LETTERS[choices.length - 1]}`;
  const instruction =
    `Return only one JSON object with exactly these keys: "${PROCESS_KEY}", "final_answer", ` +
    `"confidence_0_to_100". In final_answer use the displayed option letter (${allowed}), or the ` +
    `literal "${ABSTAIN}" when the evidence is insufficient. Use a number from 0 to 100 for confidence. ` +
    `Intermediate marker names, when requested, are fixed to the images and are not option letters.`;
  return {
    prompt: `${caseObj.question}\n\n${options}\n\nIntermediate check: ${processQuery}\n\n${instruction}`,
    order,
  };
}

function stripOuterFence(raw) {
  const text = String(raw || "").trim();
  const match = text.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  return { text: match ? match[1].trim() : text, hadFence: Boolean(match) };
}

function parseStrict(raw, order, choices) {
  let payload;
  try {
    payload = JSON.parse(String(raw || ""));
  } catch {
    return { valid: false, error: "invalid_json" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, error: "invalid_fields" };
  }
  const keys = Object.keys(payload);
  if (
    keys.length !== 3 ||
    !keys.includes(PROCESS_KEY) ||
    !keys.includes("final_answer") ||
    !keys.includes("confidence_0_to_100")
  ) {
    return { valid: false, error: "invalid_fields" };
  }
  const conf = payload.confidence_0_to_100;
  if (typeof conf !== "number" || !Number.isFinite(conf) || conf < 0 || conf > 100) {
    return { valid: false, error: "invalid_confidence" };
  }
  const cannotIdx = choices.findIndex((c) => c === ABSTAIN);
  const fa = payload.final_answer;
  if (fa === ABSTAIN) {
    return { valid: true, displayed_letter: fa, prediction: cannotIdx, abstained: true, process: payload[PROCESS_KEY], confidence: conf };
  }
  const allowed = LETTERS.slice(0, order.length);
  if (typeof fa !== "string" || fa.length !== 1 || !allowed.includes(fa)) {
    return { valid: false, error: "invalid_final_answer" };
  }
  const pred = order[allowed.indexOf(fa)];
  return { valid: true, displayed_letter: fa, prediction: pred, abstained: pred === cannotIdx, process: payload[PROCESS_KEY], confidence: conf };
}

// Short upstream error text for the owner, with the key and any bearer token removed.
function nvidiaDetail(body, apiKey) {
  const d = body?.detail || body?.error?.message || body?.message || (typeof body?.error === "string" ? body.error : "");
  if (typeof d !== "string" || !d) return "";
  return d
    .split(apiKey)
    .join("[redacted]")
    .replace(/Bearer\s+\S+/gi, "[redacted]")
    .replace(/nvapi-[\w-]+/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

async function callNvidia(model, sys, prompt, imgB64, imgMime) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) throw new Error("NVIDIA_API_KEY is not configured on the server.");
  const content = [];
  if (imgB64) content.push({ type: "image_url", image_url: { url: `data:${imgMime};base64,${imgB64}` } });
  content.push({ type: "text", text: prompt });

  // One deadline covers the request and the body read.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NVIDIA_TIMEOUT_MS);
  let res;
  let text;
  try {
    res = await fetch(NVIDIA_CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: sys },
          { role: "user", content },
        ],
        temperature: 0,
        max_tokens: NVIDIA_MAX_TOKENS,
        stream: false,
        ...NVIDIA_MODELS.get(model),
      }),
      signal: controller.signal,
    });
    text = await res.text();
  } catch {
    if (controller.signal.aborted) throw new Error(`NVIDIA NIM did not answer within ${NVIDIA_TIMEOUT_MS / 1000} s (timed out).`);
    throw new Error("NVIDIA NIM could not be reached.");
  } finally {
    clearTimeout(timer);
  }
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // handled below
  }
  if (res.status === 202 || !res.ok) {
    const what = NVIDIA_STATUS_TEXT[res.status] || (res.status >= 500 ? "had an upstream error" : "rejected the request");
    const detail = nvidiaDetail(body, apiKey);
    throw new Error(`NVIDIA NIM ${what} (HTTP ${res.status})${detail ? `: ${detail}` : ""}`);
  }
  const message = body?.choices?.[0]?.message;
  if (!message) throw new Error("NVIDIA NIM returned a reply without a chat completion message.");
  const c = message.content;
  const raw = (
    typeof c === "string"
      ? c
      : Array.isArray(c)
        ? c.filter((p) => p?.type === "text" && typeof p.text === "string").map((p) => p.text).join("")
        : ""
  ).trim();
  return { raw, servedModel: typeof body.model === "string" && body.model ? body.model : model };
}

async function callProvider(req, model, prompt, imgB64, imgMime = "image/png") {
  const sys =
    "You are a strict JSON visual-evaluation endpoint. Respond with ONLY one raw JSON object matching the requested keys—no reasoning prose, no markdown fences, and no trailing text.";

  if (isGeminiModel(model)) {
    const accessToken = await getVertexAccessToken(req);
    const parts = [];
    if (imgB64) parts.push({ inlineData: { mimeType: imgMime, data: imgB64 } });
    parts.push({ text: prompt });
    const res = await fetch(
      `https://aiplatform.googleapis.com/v1/projects/${VERTEX_PROJECT}/locations/global/publishers/google/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents: [{ role: "user", parts }],
          generationConfig: { temperature: 0, maxOutputTokens: 4096 },
        }),
      }
    );
    const body = await res.json();
    if (!res.ok) throw new Error(body?.error?.message || `Vertex AI HTTP ${res.status}`);
    const raw = (body.candidates?.[0]?.content?.parts || [])
      .filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .trim();
    return { raw, servedModel: model };
  }

  if (isNvidiaModel(model)) return callNvidia(model, sys, prompt, imgB64, imgMime);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not configured on the server.");
  const content = [];
  if (imgB64) content.push({ type: "image", source: { type: "base64", media_type: imgMime, data: imgB64 } });
  content.push({ type: "text", text: prompt });

  const reqPayload = {
    model,
    max_tokens: 2048,
    system: sys,
    messages: [{ role: "user", content }],
  };
  if (!NO_TEMP_MODELS.has(model)) reqPayload.temperature = 0;
  if (CLAUDE_THINKING_OFF.has(model)) reqPayload.thinking = CLAUDE_THINKING_OFF.get(model);

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify(reqPayload),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error?.message || `Anthropic HTTP ${res.status}`);
  const raw = (body.content || []).filter((c) => c.type === "text").map((c) => c.text).join("").trim();
  return { raw, servedModel: body.model || model };
}

async function runSingle(req, model, caseObj, condition, shift, fresh = false) {
  const cacheKey = caseObj.isLive ? null : `${model}|${caseObj.case_id}|${condition}|${shift}`;
  if (cacheKey && !fresh && responseCache.has(cacheKey)) {
    return { ...responseCache.get(cacheKey), cached: true };
  }
  const { prompt, order } = buildPrompt(caseObj, shift);
  let imgB64 = null;
  let imgMime = "image/png";
  if (condition === "visual" || condition === "blueprint") {
    if (caseObj.isLive) {
      imgB64 = caseObj.inlineImageB64;
      imgMime = caseObj.inlineMime || "image/png";
    } else {
      const imgRel = condition === "visual" ? caseObj.images.camera : caseObj.images.blueprint;
      const imgPath = path.join(process.cwd(), "site", "evidence", imgRel);
      imgB64 = fs.readFileSync(imgPath).toString("base64");
    }
  }

  const t0 = Date.now();
  const { raw, servedModel } = await callProvider(req, model, prompt, imgB64, imgMime);
  const latency_ms = Date.now() - t0;
  const strict = parseStrict(raw, order, caseObj.choices);
  const { text: stripped, hadFence } = stripOuterFence(raw);
  const norm = parseStrict(stripped, order, caseObj.choices);

  const displayed = order.map((srcIdx, j) => ({
    letter: LETTERS[j],
    text: caseObj.choices[srcIdx],
    is_ground_truth: srcIdx === caseObj.answer_index,
  }));

  const semanticText = norm.valid ? caseObj.choices[norm.prediction] : null;
  const correctNorm = Boolean(norm.valid && norm.prediction === caseObj.answer_index);
  const correctStrict = Boolean(strict.valid && strict.prediction === caseObj.answer_index);
  const hitMirror = Boolean(norm.valid && !correctNorm && caseObj.called_shot_chiral_mirror && semanticText === caseObj.called_shot_chiral_mirror);
  const hitShortcut = Boolean(norm.valid && !correctNorm && caseObj.called_shot_2d_shortcut && semanticText === caseObj.called_shot_2d_shortcut);
  const procExpected = caseObj.process_state != null;
  const procCorrect = Boolean(norm.valid && procExpected && norm.process === caseObj.process_state);
  const cvmrMismatch = Boolean(correctNorm && procExpected && !procCorrect);

  const result = {
    case_id: caseObj.case_id,
    variant: caseObj.variant,
    route: caseObj.route,
    condition,
    shift,
    model: servedModel,
    latency_ms,
    cached: false,
    answer_text: caseObj.answer_text,
    process_truth: caseObj.process_state,
    margin_mm: caseObj.telemetry.margin_mm,
    visible_pixels: caseObj.telemetry.visible_pixels,
    displayed,
    raw_response: raw,
    had_fence: hadFence,
    strict: { valid: strict.valid, correct: correctStrict, error: strict.error || null },
    normalized: {
      valid: norm.valid,
      correct: correctNorm,
      displayed_letter: norm.displayed_letter || null,
      semantic_text: semanticText,
      confidence: norm.confidence ?? null,
      process_reported: norm.process ?? null,
      process_correct: procCorrect,
      cvmr_mismatch: cvmrMismatch,
      hit_mirror: hitMirror,
      hit_shortcut: hitShortcut,
      error: norm.error || null,
    },
  };
  if (cacheKey) {
    if (responseCache.size >= MAX_CACHE) {
      responseCache.delete(responseCache.keys().next().value);
    }
    responseCache.set(cacheKey, result);
  }
  return result;
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method === "GET") {
    const hasOidc = Boolean(req.headers["x-vercel-oidc-token"] || process.env.VERCEL_OIDC_TOKEN);
    const geminiModels = hasOidc ? VERTEX_GEMINI_MODELS : [];
    const nvidiaReady = Boolean(process.env.NVIDIA_API_KEY);
    const nvidiaModels = nvidiaReady ? NVIDIA_MODEL_IDS : [];
    const models = [...ALLOWED_CLAUDE_MODELS, ...geminiModels, ...nvidiaModels];
    return res.status(200).json({
      live_claude_ready: Boolean(process.env.ANTHROPIC_API_KEY),
      live_gemini_ready: hasOidc,
      gemini_auth: "keyless-vertex-ai-wif",
      gemini_models: geminiModels,
      live_nvidia_ready: nvidiaReady,
      nvidia_models: nvidiaModels,
      models,
    });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const model = isAllowedModel(body.model) ? body.model : "claude-sonnet-4-6";
  const condition = ALLOWED_CONDITIONS.has(body.condition) ? body.condition : "visual";
  const mode = ALLOWED_MODES.has(body.mode) ? body.mode : "single";
  const fresh = Boolean(body.fresh);

  if (isNvidiaModel(model) && mode !== "compare" && !process.env.NVIDIA_API_KEY) {
    return res.status(503).json({ error: "NVIDIA NIM models are not enabled on this server (NVIDIA_API_KEY is not set)." });
  }

  if (model === "claude-opus-4-6" && mode !== "single") {
    return res.status(400).json({ error: "Budget guard: Claude Opus 4.6 is enabled for single-probe mode; use Sonnet 4.6 or Haiku 4.5 for 4-call stress tests." });
  }

  const { casesById, cases } = getWorkspace();
  let baseObj = null;
  if (body.live_task) {
    if (mode === "triplet") {
      return res.status(400).json({ error: "Use single, compare, or rotations mode for live_task evaluations." });
    }
    const checked = validateLiveTask(body.live_task, condition);
    if (checked.error) {
      return res.status(400).json({ error: checked.error });
    }
    baseObj = checked.caseObj;
  } else {
    baseObj = casesById.get(body.case_id);
    if (!baseObj) {
      return res.status(400).json({ error: "Invalid or unknown case_id (must be one of the 40 verified Seed-42 cases, or pass a valid live_task)." });
    }
  }

  const ip = (req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0].trim();
  const rotations = baseObj.choices.length === 5 ? 5 : 4;
  const shift = Number.isInteger(body.shift) && body.shift >= 0 && body.shift < rotations ? body.shift : 0;
  const units = mode === "single" ? 1 : mode === "compare" ? 2 : mode === "rotations" ? rotations : 4;
  if (!checkRateLimit(ip, units)) {
    return res.status(429).json({ error: "Live demo rate limit reached. Wait a few minutes and try again." });
  }

  try {
    let tasks = [];
    if (mode === "single") {
      tasks = [{ model, caseObj: baseObj, shift }];
    } else if (mode === "compare") {
      const models = ["claude-haiku-4-5-20251001", "claude-sonnet-4-6", "claude-sonnet-5-5", "gemini-3-flash-preview"];
      tasks = models.map((m) => ({ model: m, caseObj: baseObj, shift }));
    } else if (mode === "rotations") {
      tasks = Array.from({ length: rotations }, (_, shift) => ({ model, caseObj: baseObj, shift }));
    } else if (mode === "triplet") {
      const tid = baseObj.triplet_id || "triplet-000";
      const pick = (v) => cases.find((c) => c.triplet_id === tid && c.variant === v);
      const occ = cases.find((c) => c.variant === "unanswerable_occluded");
      tasks = [pick("base"), pick("critical_flip"), pick("nuisance_keep"), occ]
        .filter(Boolean)
        .map((c) => ({ model, caseObj: c, shift }));
    }

    const settled = await Promise.allSettled(
      tasks.map((t) => runSingle(req, t.model, t.caseObj, condition, t.shift, fresh))
    );
    const results = settled.filter((s) => s.status === "fulfilled").map((s) => s.value);
    const errors = settled
      .map((s, idx) => (s.status === "rejected" ? { model: tasks[idx].model, error: s.reason?.message || "failed" } : null))
      .filter(Boolean);
    if (!results.length) {
      throw new Error(errors.map((e) => `${e.model}: ${e.error}`).join("; ") || "All providers failed.");
    }

    let summary = null;
    if (mode === "compare") {
      summary = {
        mode: "compare",
        models_tested: results.map((r) => ({
          model: r.model,
          correct: r.normalized.correct,
          semantic_text: r.normalized.semantic_text,
          strict_valid: r.strict.valid,
          latency_ms: r.latency_ms,
        })),
      };
    } else if (mode === "rotations") {
      const allCorrect = results.every((r) => r.normalized.correct);
      const uniqueAnswers = [...new Set(results.map((r) => r.normalized.semantic_text).filter(Boolean))];
      summary = {
        mode: "rotations",
        ["all_" + rotations + "_correct"]: allCorrect && results.length === rotations,
        permutation_invariant: uniqueAnswers.length === 1 && results.every((r) => r.normalized.valid),
        correct_count: results.filter((r) => r.normalized.correct).length,
        total: results.length,
      };
    } else if (mode === "triplet") {
      const byVar = Object.fromEntries(results.map((r) => [r.variant, r]));
      summary = {
        mode: "triplet",
        base_correct: Boolean(byVar.base?.normalized.correct),
        revised_on_flip: Boolean(byVar.critical_flip?.normalized.correct),
        preserved_on_nuisance: Boolean(byVar.nuisance_keep?.normalized.correct),
        abstained_on_occluded: Boolean(byVar.unanswerable_occluded?.normalized.correct),
        all_4_passed: results.every((r) => r.normalized.correct),
      };
    }

    return res.status(200).json({ model: mode === "compare" ? "head-to-head" : model, condition, mode, summary, results });
  } catch (err) {
    return res.status(502).json({ error: err.message || "Live VLM inference failed." });
  }
};
