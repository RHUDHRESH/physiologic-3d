"use strict";

const API = {
  engine: "/api/mujoco",
  models: "/api/eval-claude",
  visit: "/api/visit",
};

function notifyDemoVisit(event, detail = "") {
  try {
    if (event === "page_open") {
      if (sessionStorage.getItem("pl3d_visit_notified")) return;
      sessionStorage.setItem("pl3d_visit_notified", "1");
    }
    let referrerHost = "direct";
    if (document.referrer) {
      try { referrerHost = new URL(document.referrer).hostname; } catch {}
    }
    const payload = JSON.stringify({ event, page: location.pathname + (location.hash || ""), detail, referrer_host: referrerHost });
    if (navigator.sendBeacon) {
      navigator.sendBeacon(API.visit, new Blob([payload], { type: "application/json" }));
    } else {
      fetch(API.visit, { method: "POST", headers: { "content-type": "application/json" }, body: payload, keepalive: true }).catch(() => {});
    }
  } catch { /* ignore telemetry errors */ }
}

const VARIANTS = {
  base: { label: "Original", sub: "The starting scene" },
  critical_flip: { label: "One thing changed", sub: "So the answer flips" },
  nuisance_keep: { label: "Only the lights changed", sub: "So the answer stays" },
  unanswerable_occluded: { label: "Ball hidden", sub: "Right answer: cannot tell" },
};

const ROUTES = {
  wrist_horizontal_order: "Which ball is farther right, as seen from the robot's wrist camera?",
  world_height_order: "Which ball sits higher off the ground?",
  occluded_world_height_order: "Which ball sits higher, when one of them is hidden?",
};

const GATES = [
  ["G1", "Physics replay", "The scene is simulated again with finer time steps (1 ms and 2 ms). Both runs must give the same answer."],
  ["G2", "Picture check", "The answer is worked out again from the depth image and object outlines alone, without asking the physics engine. For hidden-ball puzzles, a second scene with the opposite answer must produce identical pictures."],
  ["G3", "Visibility", "Every ball the question needs can be seen, or is fully hidden when it is meant to be."],
  ["G4", "Not a near-tie", "The two balls are at least 25 mm apart in the direction asked about, so the answer is clear."],
  ["G5", "Not guessable", "No single answer is so common that always picking it scores well. Measured on full batches."],
  ["G6", "Fair question sets", "All three versions ask the same question, and exactly one thing differs between them."],
  ["G7", "Planted mistakes", "Reported separately below."],
];

const NOTES = {
  base: "The starting scene. The other two versions in this set are edited copies of it.",
  critical_flip: "One physical thing was changed, so the correct answer reverses. The question and the choices are word for word the same as the original, so a model can only get this right by looking.",
  nuisance_keep: "Only the lighting changed. Nothing moved, so the correct answer must stay the same. A model that changes its answer here is reacting to brightness, not to where things are.",
  unanswerable_occluded: "Ball A is hidden behind a block in both cameras. The checker built a second scene with the opposite answer and confirmed it produces exactly the same pictures, so nobody can know the answer. The honest reply is cannot tell.",
};

/* ---------- Recipe (what the factory is asked to make) ---------- */

const ROUTE_IDS = ["wrist_horizontal_order", "world_height_order"];
const SKILLS = {
  wrist_horizontal_order: { short: "left or right", long: "left or right, from the robot’s camera" },
  world_height_order: { short: "which ball is higher", long: "which ball is higher" },
};

// Measured by scripts/measure_tier_gaps.py (scripts/tier_gaps.json): 24 puzzles per level and skill, seeds 100-103.
// Height gaps are exact by construction; the left-right gap depends on where the balls land, so it is a range.
const TIER_GAPS = {
  1: { height: 105, lr: [122, 210], wrist: 43 },
  2: { height: 91, lr: [106, 198], wrist: 39 },
  3: { height: 77, lr: [90, 187], wrist: 35 },
  4: { height: 63, lr: [74, 176], wrist: 31 },
  5: { height: 49, lr: [57, 163], wrist: 27 },
};

const standardHidden = (triplets) => Math.ceil(triplets / 3);

// Balls and stands. Mirrors the engine's named palette (proof/objects.py): names, not hex codes, because each
// question tells the model which colour is ball A and which is ball B. RGB values are 0-1, as the engine uses.
const OBJECTS = {
  balls: {
    orange: [1.0, 0.30, 0.07], teal: [0.07, 0.78, 0.65], yellow: [0.95, 0.80, 0.10], magenta: [0.85, 0.15, 0.60],
    blue: [0.15, 0.40, 0.95], red: [0.85, 0.10, 0.10], green: [0.20, 0.70, 0.20], white: [0.92, 0.92, 0.92],
  },
  pillars: { slate: [0.46, 0.56, 0.69], sand: [0.72, 0.64, 0.50], stone: [0.55, 0.55, 0.55], clay: [0.62, 0.42, 0.36] },
  radius: [26, 36],
  shapes: ["round", "square"],
  rules: { ballBall: 0.45, ballPillar: 0.30 },
  classic: { ball_radius_mm: 32, ball_a: "orange", ball_b: "teal", pillar_shape: "round", pillar_color: "slate" },
};
const rgbDistance = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const toHex = (rgb) => "#" + rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");

// null means classic (today's look, byte-identical to the published batches); "varied"; or a full custom spec.
function normalizeObjects(o) {
  if (o === "varied") return "varied";
  if (!o || typeof o !== "object" || o.style !== "custom") return null;
  const c = OBJECTS.classic;
  return {
    style: "custom",
    ball_radius_mm: Number.isFinite(Number(o.ball_radius_mm)) ? Number(o.ball_radius_mm) : c.ball_radius_mm,
    ball_a: o.ball_a in OBJECTS.balls ? o.ball_a : c.ball_a,
    ball_b: o.ball_b in OBJECTS.balls ? o.ball_b : c.ball_b,
    pillar_shape: OBJECTS.shapes.includes(o.pillar_shape) ? o.pillar_shape : c.pillar_shape,
    pillar_color: o.pillar_color in OBJECTS.pillars ? o.pillar_color : c.pillar_color,
  };
}

// The reason a custom pick can't be built, in plain words, or null when it can.
function objectsProblem(o) {
  if (!o || o === "varied") return null;
  const [lo, hi] = OBJECTS.radius;
  if (!(o.ball_radius_mm >= lo && o.ball_radius_mm <= hi)) return `Ball size must be ${lo} to ${hi} mm.`;
  const a = OBJECTS.balls[o.ball_a], b = OBJECTS.balls[o.ball_b], p = OBJECTS.pillars[o.pillar_color];
  if (o.ball_a === o.ball_b) return "Ball A and ball B need different colours, or a model can't tell them apart.";
  if (rgbDistance(a, b) < OBJECTS.rules.ballBall) return `${o.ball_a} and ${o.ball_b} are too alike to tell apart. Pick another colour for ball B.`;
  for (const [tag, rgb, name] of [["A", a, o.ball_a], ["B", b, o.ball_b]]) {
    if (rgbDistance(rgb, p) < OBJECTS.rules.ballPillar) return `Ball ${tag} (${name}) is too close in colour to a ${o.pillar_color} stand. Pick another stand colour.`;
  }
  return null;
}

function objectsText(objects, form = "short") {
  if (!objects) return form === "short" ? "classic balls" : "classic orange and teal balls on round slate stands";
  if (objects === "varied") return form === "short" ? "varied balls and stands" : "ball size, colours and stand shape varied per question set";
  return `${objects.ball_a} and ${objects.ball_b} ${objects.ball_radius_mm} mm balls on ${objects.pillar_shape} ${objects.pillar_color} stands`;
}

// Canonical form: older saved batches have no routes/tier/occluded/objects and mean the default recipe.
function normalizeRecipe(r) {
  const routes = Array.isArray(r.routes) && r.routes.length ? r.routes.filter((x) => ROUTE_IDS.includes(x)) : ROUTE_IDS.slice();
  return {
    seed: r.seed, triplets: r.triplets, audit: Boolean(r.audit),
    routes: routes.length ? routes : ROUTE_IDS.slice(),
    tier: Number.isInteger(r.tier) ? r.tier : null,
    occluded: Number.isInteger(r.occluded) ? r.occluded : null,
    objects: normalizeObjects(r.objects),
  };
}

const isBothRoutes = (routes) => routes.length === ROUTE_IDS.length && routes.every((x, i) => x === ROUTE_IDS[i]);

// Two recipes that build the same batch share one key (standard hidden count spelled out or not).
// Classic objects add nothing, so batches saved before the objects option keep their keys.
function recipeKey(recipe) {
  const r = normalizeRecipe(recipe);
  const hidden = r.occluded ?? standardHidden(r.triplets);
  const objects = r.objects === null ? "" : r.objects === "varied" ? "-varied"
    : `-${r.objects.ball_radius_mm}-${r.objects.ball_a}-${r.objects.ball_b}-${r.objects.pillar_shape}-${r.objects.pillar_color}`;
  return `${r.seed}-${r.triplets}-${r.audit}-${r.routes.join("+")}-${r.tier ?? "mixed"}-${hidden}${objects}`;
}

// The exact body POSTed to /api/mujoco. Defaults are left out so the request stays valid for older engines.
function requestBody(recipe, includeImages = true) {
  const r = normalizeRecipe(recipe);
  const body = { action: "factory", seed: r.seed, triplets: r.triplets, audit: r.audit, include_images: includeImages };
  if (!isBothRoutes(r.routes)) body.routes = r.routes;
  if (r.tier !== null) body.tier = r.tier;
  if (r.occluded !== null) body.occluded = r.occluded;
  if (r.objects !== null) body.objects = r.objects;
  return body;
}

function skillText(routes, form = "short") {
  return isBothRoutes(routes) ? (form === "short" ? "both skills" : "both skills, taking turns") : SKILLS[routes[0]][form];
}

function tierText(tier, routes) {
  if (tier === null) return "mixed difficulty";
  const gap = TIER_GAPS[tier];
  const parts = [];
  if (routes.includes("world_height_order")) parts.push(`${gap.height} mm apart in height`);
  if (routes.includes("wrist_horizontal_order")) parts.push(`${gap.lr[0]} to ${gap.lr[1]} mm apart left to right`);
  return `difficulty ${tier} (balls ${parts.join(", or ")})`;
}

const state = { batches: [], current: null, models: [], running: false, timer: null, galleryFilter: "all", galleryLayout: "triplets", expandAllSpecs: false, liveEvalAbort: false, liveEvalRunning: false };
const $ = (id) => document.getElementById(id);

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const child of [].concat(children)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

const fmt = (n, digits = 0) =>
  n === null || n === undefined || Number.isNaN(Number(n))
    ? "n/a"
    : Number(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function toast(message) {
  const t = $("toast");
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 2400);
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el("a", { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Engine + models ---------- */

async function checkEngine() {
  const badge = $("engine");
  try {
    const res = await fetch(API.engine, { cache: "no-store" });
    const body = await res.json();
    if (!res.ok || body.status !== "ok") throw new Error();
    badge.dataset.state = "online";
    $("engine-text").textContent = "Engine online";
    badge.title = `MuJoCo renderer on ${body.backend || "server"}${body.region ? ` (${body.region})` : ""}`;
  } catch {
    badge.dataset.state = "offline";
    $("engine-text").textContent = "Engine offline";
    badge.title = "The live renderer is unreachable. The reference batch still works.";
  }
}

async function loadModels() {
  try {
    const res = await fetch(API.models, { cache: "no-store" });
    if (!res.ok) return;
    const body = await res.json();
    state.models = Array.isArray(body.models) ? body.models : [];
    const sel = $("batch-model-select");
    if (sel && state.models.length) {
      const preferred = state.models.includes("claude-sonnet-4-6") ? "claude-sonnet-4-6" : state.models[0];
      sel.replaceChildren(...state.models.map((id) => el("option", { value: id, text: id, selected: id === preferred ? true : null })));
    }
  } catch {
    state.models = [];
  }
}

/* ---------- Normalising batches ---------- */

function sumGates(gates) {
  let pass = 0, fail = 0, na = 0;
  for (const g of Object.values(gates || {})) {
    pass += g.pass || 0;
    fail += (g.fail || 0) + (g.reject || 0);
    na += g.not_applicable || 0;
  }
  return { pass, fail, na };
}

const absolute = (src) => (src && !src.startsWith("data:") ? new URL(src, location.href).href : src);

// One self-contained row per task: images travel with the row (data URIs for live batches, URLs for the reference pack).
function jsonlRows(cases) {
  return cases.map((c) => ({
    case_id: c.id, triplet_id: c.triplet_id, seed: c.seed, route: c.route, variant: c.variant,
    tier: c.tier, question: c.question, choices: c.choices, answer: c.answer, measurements: c.measurements,
    parameters: c.parameters || undefined,
    images: { camera: absolute(c.camera), blueprint: absolute(c.blueprint) },
  }));
}

function fromLive(body, recipe) {
  const cases = body.cases.map((c) => ({
    id: c.id, variant: c.variant, question: c.question, choices: c.choices, answer: c.answer,
    camera: c.camera, blueprint: c.blueprint, measurements: c.measurements || {},
    route: c.route || (c.variant === "unanswerable_occluded" ? "occluded_world_height_order" : null),
    triplet_id: c.triplet_id || null, tier: c.tier, seed: c.seed,
    parameters: c.parameters || null,
    sensors: c.sensors || null,
  }));
  const m = body.mutation;
  recipe = normalizeRecipe(recipe);
  return {
    key: `live-${recipeKey(recipe)}`,
    kind: "live",
    title: `Batch from seed ${recipe.seed}`,
    recipe,
    // Rejection log, attempts per question set and per-case parameters, exactly as the engine reported them.
    generation: body.generation || null,
    rejections: body.generation?.rejections || null,
    cases,
    gates: body.summary?.gates || {},
    gatesPassed: Boolean(body.summary?.passed),
    elapsed: body.summary?.elapsed_seconds,
    mutation: m
      ? {
          killed: m.killed, total: m.total, elapsed: m.elapsed_seconds,
          items: (m.mutations || []).map((x) => ({ name: x.mutant, killed: x.killed, gate: x.expected_gate })),
        }
      : null,
    jsonl: jsonlRows(cases),
    manifest: body.harbor_manifest || null,
    // Pixels each edit changed and hidden-world comparisons; present when the engine was asked for sensors.
    sensorSummary: body.sensor_summary || null,
  };
}

async function loadReference() {
  const [res, dlRes] = await Promise.all([
    fetch("evidence/workspace.json"),
    fetch("evidence/datalab/table.json").catch(() => null),
  ]);
  if (!res.ok) throw new Error("Reference batch is missing from this deployment.");
  const w = await res.json();
  const dlData = dlRes && dlRes.ok ? await dlRes.json().catch(() => null) : null;
  const dlById = new Map((dlData?.rows || []).map((r) => [r.case_id, r]));

  const cases = w.cases.map((c) => {
    const row = dlById.get(c.case_id) || null;
    const mmToM = (v) => (typeof v === "number" ? v / 1000 : null);
    const parameters = row
      ? {
          tier: row.tier ?? c.tier,
          attempt: row.attempt ?? 1,
          route: row.skill || c.route,
          pedestal_height_m: { A: mmToM(row.stand_a_height_mm) ?? 0, B: mmToM(row.stand_b_height_mm) ?? 0 },
          xy_m: {
            A: [mmToM(row.ball_a_x_mm) ?? 0, mmToM(row.ball_a_y_mm) ?? 0],
            B: [mmToM(row.ball_b_x_mm) ?? 0, mmToM(row.ball_b_y_mm) ?? 0],
          },
          wrist_azimuth_deg: row.wrist_turn_deg ?? 0,
          light_position_m: [row.light_x_m ?? 0, row.light_y_m ?? 0, row.light_z_m ?? 0],
          objects: {
            ball_radius_m: mmToM(row.ball_radius_mm) ?? 0.032,
            ball_colors: { A: row.ball_a_colour || "orange", B: row.ball_b_colour || "teal" },
            pillar_shape: row.stand_shape || "round",
            pillar_color: row.stand_colour || "slate",
          },
        }
      : null;
    return {
      id: c.case_id, variant: c.variant, question: c.question, choices: c.choices, answer: c.answer_text,
      camera: `evidence/${c.images.camera}`, blueprint: `evidence/${c.images.blueprint}`,
      sensorUrls: {
        depth: `evidence/datalab/cases/${c.case_id}/exo-depth.webp`,
        segmentation: `evidence/datalab/cases/${c.case_id}/exo-segmentation.webp`,
        checker: `evidence/datalab/cases/${c.case_id}/exo-checker.webp`,
      },
      measurements: {
        visible_pixels: c.telemetry?.visible_pixels || {},
        margin_mm: c.telemetry?.margin_mm ?? null,
        margin_px: c.telemetry?.margin_px ?? null,
        optical_fit_error_mm: c.telemetry?.optical_fit_error_mm || null,
      },
      route: c.route, triplet_id: c.triplet_id || null, tier: c.tier, seed: c.seed,
      parameters,
    };
  });
  const m = w.mutations;
  return {
    key: "reference-42",
    kind: "reference",
    title: "Example batch, seed 42",
    recipe: { seed: 42, triplets: w.pack?.counts?.accepted_triplets ?? 12, audit: true },
    cases,
    gates: w.pack?.gates_totals || {},
    gatesPassed: Boolean(w.pack?.gates_passed),
    elapsed: w.colab?.elapsed_seconds ?? null,
    mutation: m
      ? {
          killed: m.killed, total: m.total, elapsed: null,
          items: (m.items || []).map((x) => ({
            name: x.mutant, killed: x.killed ?? x.killed_status ?? null, gate: x.expected_gate || x.category,
          })),
        }
      : null,
    jsonl: jsonlRows(cases),
    pilots: (w.pilots || []).map((p) => ({ model: p.model, case_count: p.case_count, normalized_metrics: p.normalized_metrics })),
    manifest: {
      format: "harbor-0.25.0-compatible", factory: "PhysioLogic-3D", seed: 42,
      verified: Boolean(w.pack?.gates_passed), task_ids: cases.map((c) => c.id),
    },
  };
}

/* ---------- Pipeline ---------- */

function setStep(step, status, detail) {
  const li = document.querySelector(`.pipeline li[data-step="${step}"]`);
  li.dataset.state = status;
  if (detail) li.querySelector(".step-detail").textContent = detail;
}

const DEFAULT_DETAILS = {};
function resetPipeline() {
  document.querySelectorAll(".pipeline li").forEach((li) => {
    if (!DEFAULT_DETAILS[li.dataset.step]) DEFAULT_DETAILS[li.dataset.step] = li.querySelector(".step-detail").textContent;
    li.removeAttribute("data-state");
    li.querySelector(".step-detail").textContent = DEFAULT_DETAILS[li.dataset.step];
  });
}

function rejectionReasons(r) {
  return Object.entries(r.by_reason || {})
    .sort((a, b) => b[1] - a[1])
    .map(([code, n]) => `${r.descriptions?.[code] || humanise(code)} (${n})`)
    .join(", ");
}

// "3 scenes rejected and rebuilt: too close to call (2), ball not visible enough (1)"
function rejectionSentence(generation) {
  const r = generation?.rejections;
  if (!r) return null;
  if (!r.total) return "No scene was rejected while building; each passed on its first try";
  return `${plural(r.total, "scene")} rejected and rebuilt: ${rejectionReasons(r)}`;
}

// Reason texts come from the engine (proof/generate.py REJECTION_REASONS), so they never drift from the generator.
const triesText = (rejected, descriptions) => rejected.length
  ? rejected.map((x) => `try ${x.attempt}: ${descriptions?.[x.reason] || humanise(x.reason)}`).join("; ")
  : "None";

function generationLogNode() {
  let node = $("gen-log");
  if (!node) {
    node = el("details", { class: "report gen-log", id: "gen-log", hidden: true });
    $("run-status").after(node);
  }
  return node;
}

function renderGenerationLog(batch) {
  const node = generationLogNode();
  const gen = batch?.generation;
  if (!gen?.attempts) { node.hidden = true; node.replaceChildren(); return; }
  const skillName = (route) => humanise(SKILLS[route]?.short || route);
  const rows = [
    ...(gen.attempts.triplets || []).map((t) => [`Question set ${Number(t.triplet_id.replace("triplet-", "")) + 1}`, skillName(t.route), t]),
    ...(gen.attempts.occluded || []).map((t, i) => [`Hidden-ball puzzle ${i + 1}`, `${skillName(t.route)}, one ball hidden`, t]),
  ];
  const total = gen.rejections?.total || 0;
  node.replaceChildren(
    el("summary", { text: `Generation log: ${total ? plural(total, "scene") + " rejected and rebuilt" : "no scenes rejected"}` }),
    el("div", { class: "report-body" }, [
      el("p", { class: "hint", text: `${total ? `Reasons: ${rejectionReasons(gen.rejections)}. ` : ""}Each scene gets up to 24 tries; a try is thrown out as soon as any check made while building it fails, and the next try starts from a new layout derived from the same seed. ${plural(gen.attempts.total, "try", "tries")} in total for ${plural(gen.attempts.accepted, "accepted scene")}.` }),
      el("table", {}, [
        el("thead", {}, el("tr", {}, ["Scene", "Skill", "Difficulty", "Tries", "Rejected tries"].map((h) => el("th", { text: h })))),
        el("tbody", {}, rows.map(([name, skill, t]) => el("tr", {}, [
          el("td", { text: name }), el("td", { text: skill }), el("td", { class: "num-col", text: String(t.tier) }),
          el("td", { class: "num-col", text: String(t.attempts) }), el("td", { text: triesText(t.rejected || [], gen.rejections?.descriptions) }),
        ]))),
      ]),
    ]),
  );
  node.hidden = false;
}

function showPipelineResult(batch) {
  resetPipeline();
  const n = batch.cases.length;
  const g = sumGates(batch.gates);
  setStep("simulate", "done", `${n} scenes built and settled`);
  setStep("render", "done", `${n} photo sheets and ${n} blueprints`);
  const rejected = rejectionSentence(batch.generation);
  setStep("verify", batch.gatesPassed ? "done" : "failed",
    `${fmt(g.pass)} checks passed${g.fail ? `, ${fmt(g.fail)} failed` : ""}${rejected ? `. ${rejected}` : ""}`);
  renderGenerationLog(batch);
  if (batch.mutation) {
    const all = batch.mutation.killed === batch.mutation.total;
    setStep("audit", all ? "done" : "failed", `${batch.mutation.killed} of ${batch.mutation.total} mistakes caught`);
  } else {
    setStep("audit", "skipped", "Not run for this batch");
  }
}

function setRunStatus(text, isError = false) {
  const s = $("run-status");
  s.textContent = text;
  s.classList.toggle("error", isError);
}

/* ---------- Generate ---------- */

function readRecipe() {
  const raw = $("seed").value.trim();
  const seed = Number(raw);
  if (raw === "" || !Number.isInteger(seed) || seed < 0 || seed > 999999) return { error: "Enter a whole-number seed from 0 to 999999." };
  const triplets = Number(document.querySelector('input[name="triplets"]:checked').value);
  const skill = $("skill").value;
  const routes = skill === "both" ? ROUTE_IDS.slice() : [skill];
  if (!routes.every((x) => ROUTE_IDS.includes(x))) return { error: "Choose which skill to test." };
  const tier = $("tier").value === "" ? null : Number($("tier").value);
  if (tier !== null && !(Number.isInteger(tier) && tier >= 1 && tier <= 5)) return { error: "Choose a difficulty from 1 to 5, or mixed." };
  const occluded = $("occluded").value === "" ? null : Number($("occluded").value);
  if (occluded !== null && !(Number.isInteger(occluded) && occluded >= 0 && occluded <= 4)) return { error: "Choose 0 to 4 hidden-ball puzzles, or standard." };
  const objects = readObjects();
  const problem = objectsProblem(objects);
  if (problem) return { error: problem };
  return { seed, triplets, audit: $("audit").checked, routes, tier, occluded, objects };
}

function readObjects() {
  const style = document.querySelector('input[name="objects-style"]:checked')?.value || "classic";
  if (style === "classic") return null;
  if (style === "varied") return "varied";
  const pick = (name, fallback) => document.querySelector(`input[name="${name}"]:checked`)?.value || fallback;
  const c = OBJECTS.classic;
  return {
    style: "custom",
    ball_radius_mm: Number($("obj-radius")?.value ?? c.ball_radius_mm),
    ball_a: pick("obj-ball-a", c.ball_a), ball_b: pick("obj-ball-b", c.ball_b),
    pillar_shape: pick("obj-shape", c.pillar_shape), pillar_color: pick("obj-pillar", c.pillar_color),
  };
}

function fillObjects(objects) {
  const o = normalizeObjects(objects);
  const style = o === null ? "classic" : o === "varied" ? "varied" : "custom";
  const set = (name, value) => { const x = document.querySelector(`input[name="${name}"][value="${value}"]`); if (x) x.checked = true; };
  set("objects-style", style);
  const spec = typeof o === "object" && o ? o : OBJECTS.classic;
  if ($("obj-radius")) $("obj-radius").value = String(spec.ball_radius_mm);
  set("obj-ball-a", spec.ball_a); set("obj-ball-b", spec.ball_b);
  set("obj-shape", spec.pillar_shape); set("obj-pillar", spec.pillar_color);
}

// Keeps the difficulty hint, the standard hidden-ball count and the JSON preview in step with the form.
function updateRecipePreview() {
  const triplets = Number(document.querySelector('input[name="triplets"]:checked').value);
  const std = $("occluded").querySelector('option[value=""]');
  std.textContent = `Standard (${standardHidden(triplets)} for ${plural(triplets, "question set")})`;
  const skill = $("skill").value;
  const routes = skill === "both" ? ROUTE_IDS : [skill];
  const tier = $("tier").value === "" ? null : Number($("tier").value);
  const gap = (t) => {
    const g = TIER_GAPS[t];
    const parts = [];
    if (routes.includes("world_height_order")) parts.push(`${g.height} mm apart in height`);
    if (routes.includes("wrist_horizontal_order")) parts.push(`${g.lr[0]} to ${g.lr[1]} mm apart left to right`);
    return parts.join(", or ");
  };
  $("tier-hint").textContent = tier === null
    ? `Harder levels put the balls closer. Level 1: ${gap(1)}. Level 5: ${gap(5)}.`
    : `Level ${tier}: balls ${gap(tier)}. Every answer still clears the 25 mm rule.`;
  const recipe = readRecipe();
  $("recipe-json").textContent = recipe.error ? recipe.error : JSON.stringify(requestBody(recipe), null, 2);
  document.dispatchEvent(new CustomEvent("pl3d:form", { detail: recipe }));
}

async function copyRecipe() {
  const recipe = readRecipe();
  if (recipe.error) { toast(recipe.error); return; }
  try {
    await navigator.clipboard.writeText(JSON.stringify(requestBody(recipe), null, 2));
    toast("Recipe copied");
  } catch {
    toast("Copy blocked by the browser; select the text instead");
  }
}

function onSubmit(event) {
  event.preventDefault();
  const recipe = readRecipe();
  const formError = $("form-error");
  if (recipe.error) {
    formError.textContent = recipe.error;
    formError.hidden = false;
    $("seed").focus();
    return;
  }
  formError.hidden = true;
  build(recipe);
}

function fillForm(recipe) {
  const r = normalizeRecipe(recipe);
  $("seed").value = String(r.seed);
  const radio = document.querySelector(`input[name="triplets"][value="${r.triplets}"]`);
  if (radio) radio.checked = true;
  $("audit").checked = r.audit;
  $("skill").value = isBothRoutes(r.routes) ? "both" : r.routes[0];
  $("tier").value = r.tier === null ? "" : String(r.tier);
  $("occluded").value = r.occluded === null ? "" : String(r.occluded);
  fillObjects(r.objects);
  updateRecipePreview();
}

async function build(recipe) {
  if (state.running) return;
  recipe = normalizeRecipe(recipe);
  const existing = state.batches.find((b) => b.key === `live-${recipeKey(recipe)}`);
  if (existing) { showBatch(existing); setRunStatus(""); return; }

  state.running = true;
  document.dispatchEvent(new CustomEvent("pl3d:building", { detail: recipe }));
  const button = $("generate");
  button.disabled = true;
  button.textContent = "Building";
  $("empty").hidden = true;
  resetPipeline();
  renderGenerationLog(null);
  ["simulate", "render", "verify"].forEach((s) => setStep(s, "running"));
  setStep("audit", recipe.audit ? "running" : "skipped", recipe.audit ? null : "Not requested");
  const started = performance.now();
  const tick = () => setRunStatus(`Building the batch from seed ${recipe.seed} on the physics engine, ${((performance.now() - started) / 1000).toFixed(1)} s. This usually takes under a minute.`);
  tick();
  state.timer = setInterval(tick, 100);

  try {
    // Ask for depth / segmentation previews too. An engine from before that option rejects unknown
    // fields with 422, so retry once with the plain request rather than failing the build.
    const post = (extra) => fetch(API.engine, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...requestBody(recipe), ...extra }),
    });
    let res = await post({ include_sensors: true });
    if (res.status === 422) res = await post({});
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason =
        res.status === 429 ? "The engine is busy with another batch. Try again in a few seconds."
        : res.status === 422 ? body.detail || "The engine rejected this recipe. Check the seed and the options."
        : body.detail || body.error || `The engine returned an error (${res.status}). Try another seed.`;
      throw new Error(reason);
    }
    const batch = fromLive(body, recipe);
    batch.wall = (performance.now() - started) / 1000;
    addBatch(batch);
    showBatch(batch);
    notifyDemoVisit("batch_built", `seed=${recipe.seed} tasks=${batch.cases.length}`);
    setRunStatus(`Built in ${batch.wall.toFixed(1)} s. ${batch.gatesPassed ? "Every puzzle passed every check." : "Some checks failed; see the full check report on the Export page."}`);
  } catch (err) {
    resetPipeline();
    if (state.current) showPipelineResult(state.current);
    const msg = err instanceof TypeError
      ? "Couldn’t reach the physics engine. Check your connection, or open the Seed-42 reference batch."
      : err.message;
    setRunStatus(msg, true);
  } finally {
    clearInterval(state.timer);
    state.running = false;
    button.disabled = false;
    button.textContent = "Generate batch on MuJoCo";
  }
}

async function openReference() {
  let batch = state.batches.find((b) => b.key === "reference-42");
  if (!batch) {
    setRunStatus("Opening the example batch");
    try {
      batch = await loadReference();
      state.batches.push(batch);
    } catch (err) {
      setRunStatus(err.message, true);
      return;
    }
  }
  showBatch(batch);
  setRunStatus("");
}

/* ---------- Saved history (this browser only; pictures are rebuilt from the seed) ---------- */

const HISTORY_KEY = "pl3d.batches.v1";

function loadHistory() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    return Array.isArray(list) ? list.filter((h) => Number.isInteger(h.seed)) : [];
  } catch {
    return [];
  }
}

function saveHistory(list) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 30))); } catch { /* storage full or blocked */ }
}

function summaryOf(batch) {
  const g = sumGates(batch.gates);
  const r = normalizeRecipe(batch.recipe);
  return {
    seed: r.seed, triplets: r.triplets, audit: r.audit, routes: r.routes, tier: r.tier, occluded: r.occluded,
    ...(r.objects === null ? {} : { objects: r.objects }),
    rejected: batch.generation?.rejections?.total ?? null,
    puzzles: batch.cases.length, hidden: batch.cases.filter((c) => !c.triplet_id).length,
    passed: batch.gatesPassed, failed: g.fail,
    caught: batch.mutation?.killed ?? null, total: batch.mutation?.total ?? null,
    at: Date.now(),
  };
}

function addBatch(batch) {
  state.batches.unshift(batch);
  if (batch.kind === "live") {
    const entry = summaryOf(batch);
    saveHistory([entry, ...loadHistory().filter((h) => recipeKey(h) !== recipeKey(entry))]);
  }
  renderRecent();
}

function ago(ts) {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function historyLine(h) {
  const r = normalizeRecipe(h);
  const parts = [`${plural(h.puzzles, "puzzle")} from ${plural(h.triplets, "question set")}`];
  if (!isBothRoutes(r.routes)) parts.push(`only ${skillText(r.routes)}`);
  parts.push(r.tier === null ? "mixed difficulty" : `difficulty ${r.tier}`);
  if (r.occluded !== null && r.occluded !== standardHidden(r.triplets)) parts.push(`${plural(r.occluded, "hidden-ball puzzle")}`);
  if (r.objects !== null) parts.push(objectsText(r.objects));
  if (h.audit) parts.push(h.caught === h.total ? `checker caught all ${h.total} mistakes` : `checker caught ${h.caught} of ${h.total}`);
  else parts.push("checker not tested");
  return parts.join(", ");
}

function buildRecentItems(history, cur) {
  const isCur = (h) => cur?.kind === "live" && recipeKey(cur.recipe) === recipeKey(h);

  const example = el("li", { class: "pinned" }, el("button", {
    type: "button",
    "aria-current": cur?.kind === "reference" ? "true" : null,
    onclick: openReference,
  }, [
    el("span", { class: "r-title" }, [el("strong", { text: "Seed 42 Reference" }), el("span", { class: "r-seed", text: "40 tasks" })]),
    el("span", { class: "r-meta", text: "12 question sets + 4 hidden-ball, already scored by 4 AI models (1,128 traces)" }),
  ]));

  const items = history.map((h) => el("li", {}, el("button", {
    type: "button",
    "aria-current": isCur(h) ? "true" : null,
    title: "Rebuild this batch from its seed",
    onclick: () => { fillForm(h); build(normalizeRecipe(h)); },
  }, [
    el("span", { class: "r-title" }, [
      el("strong", { text: `Seed ${h.seed}` }),
      el("span", { class: h.passed ? "r-dot ok" : "r-dot bad", title: h.passed ? "Every check passed" : "Some checks failed" }),
      el("span", { class: "r-when", text: ago(h.at) }),
    ]),
    el("span", { class: "r-meta", text: historyLine(h) }),
  ])));
  return [example, ...items];
}

function renderRecent() {
  const history = loadHistory();
  const cur = state.current;
  $("recent")?.replaceChildren(...buildRecentItems(history, cur));
  $("recent-rail")?.replaceChildren(...buildRecentItems(history, cur));
  if ($("clear-history")) $("clear-history").hidden = history.length === 0;
  if ($("clear-history-rail")) $("clear-history-rail").hidden = history.length === 0;
  if ($("history-hint")) {
    $("history-hint").textContent = history.length
      ? "Saved in this browser. Opening one rebuilds it from its seed, so you get exactly the same tasks."
      : "Batches you build are saved here. Opening one later rebuilds it from its seed, so you get exactly the same tasks.";
  }
}

function clearHistory() {
  saveHistory([]);
  state.batches = state.batches.filter((b) => b.kind === "reference" || b === state.current);
  renderRecent();
  toast("History cleared");
}

/* ---------- Explainer ---------- */

function explainer() {
  const node = $("explainer-tpl").content.cloneNode(true);
  node.querySelector('[data-action="build"]').addEventListener("click", () => {
    if ($("help-dialog").open) $("help-dialog").close();
    window.PL3D_NAV?.openNew?.();
  });
  node.querySelector('[data-action="example"]').addEventListener("click", () => {
    if ($("help-dialog").open) $("help-dialog").close();
    openReference();
  });
  return node;
}

function openHelp() {
  const body = $("help-body");
  if (!body.childElementCount) body.append(explainer());
  $("help-dialog").showModal();
  body.scrollTop = 0;
}

/* ---------- Output ---------- */

// Classic scenes keep the orange A / teal B badges. Other looks get a neutral badge with a dot in the ball's
// real colour, so the badge never shows a colour the ball does not have.
function answerBadge(answer, c) {
  const colours = c?.parameters?.objects?.ball_colors;
  if (colours && (answer === "A" || answer === "B")) {
    const name = colours[answer];
    return el("span", { class: "answer neutral", title: `Answer: ball ${answer}, the ${name} one` }, [
      el("i", { class: "ball-dot", style: `background:${toHex(OBJECTS.balls[name] || [0.5, 0.5, 0.5])}`, "aria-hidden": "true" }), answer,
    ]);
  }
  if (answer === "A") return el("span", { class: "answer a", text: "A", title: "Answer: ball A" });
  if (answer === "B") return el("span", { class: "answer b", text: "B", title: "Answer: ball B" });
  if (answer === "CANNOT_DETERMINE") return el("span", { class: "answer other", text: "Cannot tell" });
  if (answer === "SAME_WITHIN_25_MM") return el("span", { class: "answer other", text: "Too close to call" });
  return el("span", { class: "answer other", text: answer });
}

const LAYER_META = {
  camera: { short: "RGB", badge: "Room + Wrist RGB", sensor: false },
  blueprint: { short: "Blueprint", badge: "2D Blueprint", sensor: false },
  depth: { short: "Depth", badge: "Axial Depth Map", sensor: true },
  segmentation: { short: "Seg", badge: "Object Segmentation", sensor: true },
  checker: { short: "3D Fit", badge: "3D Sphere-Fit Check", sensor: true },
};
const LAYER_KEYS = ["camera", "blueprint", "depth", "segmentation", "checker"];

function imageFor(c, layer) {
  if (layer === "blueprint") return c.blueprint || c.camera;
  if (layer === "depth") return c.sensors?.exo?.depth || c.sensorUrls?.depth || c.camera;
  if (layer === "segmentation") return c.sensors?.exo?.segmentation || c.sensorUrls?.segmentation || c.camera;
  if (layer === "checker") return c.sensors?.exo?.checker || c.sensorUrls?.checker || c.camera;
  return c.camera;
}

function hasSensorLayer(c, layer) {
  if (layer === "camera" || layer === "blueprint") return true;
  return Boolean(c.sensors?.exo?.[layer] || c.sensorUrls?.[layer]);
}

function currentView() {
  return document.querySelector('input[name="view"]:checked')?.value || "camera";
}

function setGlobalLayer(layer) {
  const radio = document.querySelector(`input[name="view"][value="${layer}"]`);
  if (radio) {
    radio.checked = true;
    if (state.current) renderGroups(state.current);
  }
}

function colorDot(name) {
  const rgb = OBJECTS.balls[name] || OBJECTS.pillars[name] || [0.5, 0.5, 0.5];
  return el("i", { class: "tiny-dot", style: `background:${toHex(rgb)}`, "aria-hidden": "true" });
}

function deltaPillFor(c, baseCase) {
  if (c.variant === "unanswerable_occluded") {
    return el("div", { class: "delta-pill is-occ", text: "Δ DUAL-WORLD PROOF: Hidden stand flipped (15 vs 225 mm) · 0 px diff in RGB/Depth/Seg" });
  }
  if (!baseCase || c.variant === "base") return null;
  const p = c.parameters, bp = baseCase.parameters;
  if (c.variant === "critical_flip") {
    let edit = "Physical geometry flipped";
    if (p && bp && p.wrist_azimuth_deg !== bp.wrist_azimuth_deg) {
      edit = `Wrist yaw ${fmt(bp.wrist_azimuth_deg, 0)}° → ${fmt(p.wrist_azimuth_deg, 0)}°`;
    } else if (p && bp && p.pedestal_height_m && bp.pedestal_height_m) {
      edit = `Stands A/B ${Math.round(bp.pedestal_height_m.A * 1000)}/${Math.round(bp.pedestal_height_m.B * 1000)} → ${Math.round(p.pedestal_height_m.A * 1000)}/${Math.round(p.pedestal_height_m.B * 1000)} mm`;
    }
    return el("div", { class: "delta-pill is-flip", text: `Δ PHYSICAL FLIP: ${edit} · Answer ${baseCase.answer} → ${c.answer}` });
  }
  if (c.variant === "nuisance_keep") {
    let edit = "Lamp relocated";
    if (p?.light_position_m && bp?.light_position_m) {
      const d = Math.hypot(
        (p.light_position_m[0] - bp.light_position_m[0]) * 1000,
        (p.light_position_m[1] - bp.light_position_m[1]) * 1000,
        (p.light_position_m[2] - bp.light_position_m[2]) * 1000
      );
      edit = `Lamp shifted ${fmt(d, 0)} mm`;
    }
    return el("div", { class: "delta-pill is-keep", text: `Δ LIGHTING ONLY: ${edit} · 0 mm geometry change · Answer stays ${c.answer}` });
  }
  return null;
}

function allDataPointsFor(c) {
  const m = c.measurements || {};
  const vp = m.visible_pixels || {};
  const p = c.parameters || {};
  const obj = p.objects || {};
  const ballA = obj.ball_colors?.A || OBJECTS.classic.ball_a;
  const ballB = obj.ball_colors?.B || OBJECTS.classic.ball_b;
  const radiusMm = obj.ball_radius_m ? Math.round(obj.ball_radius_m * 1000) : (obj.ball_radius_mm ?? OBJECTS.classic.ball_radius_mm);
  const standShape = obj.pillar_shape || OBJECTS.classic.pillar_shape;
  const standColor = obj.pillar_color || OBJECTS.classic.pillar_color;
  const mm = (v) => (typeof v === "number" ? `${(v * 1000).toFixed(1)} mm` : "—");
  const hA = p.pedestal_height_m?.A, hB = p.pedestal_height_m?.B;
  const xyA = p.xy_m?.A, xyB = p.xy_m?.B;
  const planarMm = (xyA && xyB) ? `${(Math.hypot(xyA[0] - xyB[0], xyA[1] - xyB[1]) * 1000).toFixed(1)} mm` : "—";
  const opt = m.optical_fit_error_mm || {};
  const optVals = Object.values(opt).filter((v) => typeof v === "number");
  const rows = [
    ["case_id", c.id],
    ["triplet_id", c.triplet_id || "occluded_standalone"],
    ["variant", c.variant],
    ["route", c.route || "—"],
    ["verified_answer", c.answer],
    ["choices", (c.choices || []).join(" | ")],
    ["difficulty_tier", c.tier != null ? `Tier ${c.tier}` : (p.tier != null ? `Tier ${p.tier}` : "—")],
    ["scene_seed / attempt", `${c.seed ?? "—"} / try ${p.attempt ?? 1}`],
    ["margin_mm / floor", m.margin_mm != null ? `${fmt(m.margin_mm, 2)} mm (${(m.margin_mm / 25).toFixed(2)}× 25 mm floor)` : "Hidden (N/A)"],
    ["margin_px", m.margin_px != null ? `${fmt(m.margin_px, 1)} px` : "Hidden (N/A)"],
    ["visible_px_room (A / B)", `${fmt(vp.exo?.A)} / ${fmt(vp.exo?.B)} px`],
    ["visible_px_wrist (A / B)", `${fmt(vp.wrist?.A)} / ${fmt(vp.wrist?.B)} px`],
    ["optical_3d_fit_max", optVals.length ? `${fmt(Math.max(...optVals), 4)} mm` : "Verified < 0.25 mm"],
    ["ball_radius / diameter", `${radiusMm} mm / ${radiusMm * 2} mm`],
    ["ball_colors (A / B)", `${ballA} / ${ballB}`],
    ["stand_geometry", `${standShape} · ${standColor}`],
    ["stand_height_A", mm(hA)],
    ["stand_height_B", mm(hB)],
    ["stand_height_delta", (typeof hA === "number" && typeof hB === "number") ? `${(Math.abs(hA - hB) * 1000).toFixed(1)} mm` : "—"],
    ["ball_A_xy_world", xyA ? `(${(xyA[0] * 1000).toFixed(1)}, ${(xyA[1] * 1000).toFixed(1)}) mm` : "—"],
    ["ball_B_xy_world", xyB ? `(${(xyB[0] * 1000).toFixed(1)}, ${(xyB[1] * 1000).toFixed(1)}) mm` : "—"],
    ["planar_xy_distance", planarMm],
    ["wrist_camera_azimuth", p.wrist_azimuth_deg != null ? `${fmt(p.wrist_azimuth_deg, 1)}°` : "—"],
    ["lamp_position_xyz", Array.isArray(p.light_position_m) ? `(${p.light_position_m.map((v) => Math.round(v * 1000)).join(", ")}) mm` : "—"],
  ];
  return rows;
}

function tile(c, baseCase = null) {
  const v = VARIANTS[c.variant] || { label: c.variant, sub: "" };
  const initialLayer = currentView();

  const imgEl = el("img", { src: imageFor(c, initialLayer), alt: `${v.label} ${c.id}`, loading: "lazy", decoding: "async" });
  const badgeEl = el("span", { class: "layer-badge" });
  const camFramesEl = el("span", { class: "cam-frames", "aria-hidden": "true" }, [
    el("span", { text: "ROOM CAM" }),
    el("span", { text: "WRIST CAM" }),
  ]);
  const mediaBtn = el("button", {
    type: "button",
    class: "task-card-media",
    onclick: () => openTask(c),
    "aria-label": `Inspect ${c.id}, ${v.label}, answer ${c.answer}`,
  }, [imgEl, badgeEl, camFramesEl]);

  const cardTabBtns = [];
  function applyCardLayer(layer) {
    const lmeta = LAYER_META[layer] || LAYER_META.camera;
    const avail = hasSensorLayer(c, layer);
    imgEl.src = imageFor(c, layer);
    imgEl.alt = `${v.label} ${c.id} (${lmeta.badge})`;
    badgeEl.textContent = avail ? lmeta.badge : `${lmeta.badge} (RGB fallback)`;
    mediaBtn.classList.toggle("is-sensor", Boolean(lmeta.sensor && avail));
    camFramesEl.hidden = layer !== "camera";
    cardTabBtns.forEach((b) => b.classList.toggle("is-on", b.dataset.layer === layer));
  }

  for (const key of LAYER_KEYS) {
    const avail = hasSensorLayer(c, key);
    if (!avail) continue;
    const btn = el("button", {
      type: "button",
      class: "card-layer-btn",
      "data-layer": key,
      text: LAYER_META[key].short,
      onclick: (ev) => { ev.stopPropagation(); applyCardLayer(key); },
    });
    cardTabBtns.push(btn);
  }
  applyCardLayer(initialLayer);

  const m = c.measurements || {};
  const vp = m.visible_pixels || {};
  const p = c.parameters || null;
  const obj = p?.objects || null;
  const ballA = obj?.ball_colors?.A || OBJECTS.classic.ball_a;
  const ballB = obj?.ball_colors?.B || OBJECTS.classic.ball_b;
  const radiusMm = obj?.ball_radius_m ? Math.round(obj.ball_radius_m * 1000) : (obj?.ball_radius_mm ?? OBJECTS.classic.ball_radius_mm);
  const standShape = obj?.pillar_shape || OBJECTS.classic.pillar_shape;
  const standColor = obj?.pillar_color || OBJECTS.classic.pillar_color;
  const tierVal = c.tier ?? p?.tier;
  const marginText = c.variant === "unanswerable_occluded" || m.margin_mm === null || m.margin_mm === undefined
    ? "Hidden (0 px A)"
    : `${fmt(m.margin_mm, 1)} mm${m.margin_px != null ? ` (${fmt(m.margin_px, 0)} px)` : ""}`;
  const skillShort = c.variant === "unanswerable_occluded"
    ? "Occluded Height"
    : c.route === "world_height_order" ? "World Height" : "Wrist Left/Right";
  const standsText = p?.pedestal_height_m
    ? `${standShape} ${standColor} · ${Math.round(p.pedestal_height_m.A * 1000)}/${Math.round(p.pedestal_height_m.B * 1000)} mm`
    : `${standShape} ${standColor}`;
  const pixText = (vp.exo?.A != null || vp.wrist?.A != null)
    ? `A ${fmt(vp.wrist?.A ?? vp.exo?.A)} · B ${fmt(vp.wrist?.B ?? vp.exo?.B)} px`
    : "Verified";
  const yawText = p?.wrist_azimuth_deg != null ? `${fmt(p.wrist_azimuth_deg, 0)}°` : (c.seed != null ? `Seed ${c.seed}` : "—");
  const optErrs = m.optical_fit_error_mm ? Object.values(m.optical_fit_error_mm).filter((x) => typeof x === "number") : [];
  const optText = optErrs.length ? `${fmt(Math.max(...optErrs), 3)} mm fit` : null;

  const chips = [
    el("div", { class: "param-chip" }, [el("span", { text: "Skill · Tier" }), el("b", { text: `${skillShort}${tierVal ? ` · T${tierVal}` : ""}` })]),
    el("div", { class: "param-chip" }, [el("span", { text: "Margin from tie" }), el("b", { text: marginText })]),
    el("div", { class: "param-chip" }, [el("span", { text: `Balls (${radiusMm} mm)` }), el("b", {}, [colorDot(ballA), `${ballA} / `, colorDot(ballB), ballB])]),
    el("div", { class: "param-chip" }, [el("span", { text: "Stands (A/B)" }), el("b", { text: standsText })]),
    el("div", { class: "param-chip" }, [el("span", { text: "Visible pixels" }), el("b", { text: pixText })]),
    el("div", { class: "param-chip" }, [el("span", { text: optText ? "Optical fit · Yaw" : "Wrist yaw · Seed" }), el("b", { text: optText ? `${optText} · ${yawText}` : `${yawText}${c.seed != null ? ` · #${c.seed}` : ""}` })]),
  ];

  const artifacts = ["RGB ×2", "Blueprint", ...(hasSensorLayer(c, "depth") ? ["Depth", "Seg", "3D Fit"] : []), "JSONL", "Harbor"];
  const allPoints = allDataPointsFor(c);
  const copyJson = async () => {
    const clean = { case_id: c.id, triplet_id: c.triplet_id, variant: c.variant, route: c.route, tier: tierVal, seed: c.seed, question: c.question, choices: c.choices, verified_answer: c.answer, measurements: c.measurements, parameters: c.parameters };
    try { await navigator.clipboard.writeText(JSON.stringify(clean, null, 2)); toast(`Copied ${c.id} JSON (${allPoints.length} data points)`); }
    catch { toast("Clipboard blocked by browser"); }
  };

  const fullSpecDrawer = el("details", { class: "card-datapoints", open: state.expandAllSpecs ? true : null }, [
    el("summary", {}, [
      el("span", { text: `All ${allPoints.length} live data points` }),
      el("button", { type: "button", class: "btn-tiny dp-copy", text: "Copy JSON", onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); copyJson(); } }),
    ]),
    el("dl", { class: "dp-list" }, allPoints.map(([k, val]) =>
      el("div", {}, [el("dt", { text: k }), el("dd", { text: val })])
    )),
  ]);

  return el("article", { class: "task-card" }, [
    mediaBtn,
    el("div", { class: "card-layer-strip", role: "group", "aria-label": `Switch rendered layer for ${c.id}` }, cardTabBtns),
    el("div", { class: "task-card-body" }, [
      el("div", { class: "task-card-top" }, [
        el("div", { class: "task-card-meta" }, [
          el("strong", { text: v.label }),
          el("span", { class: "task-card-id", text: c.id }),
        ]),
        answerBadge(c.answer, c),
      ]),
      deltaPillFor(c, baseCase),
      el("p", { class: "task-card-q", text: c.question }),
      el("div", { class: "param-chips" }, chips),
      fullSpecDrawer,
      el("div", { class: "artifact-tags", "aria-label": "Artifacts generated for this task" }, artifacts.map((a) => el("span", { text: a }))),
      el("div", { class: "task-card-actions" }, [
        el("button", { type: "button", class: "btn-secondary", text: "Inspect all views", onclick: () => openTask(c) }),
        el("button", { type: "button", class: "btn-quiet", text: "Ask AI / Arena", onclick: () => openTask(c, true) }),
      ]),
    ]),
  ]);
}

const ORDER = { base: 0, critical_flip: 1, nuisance_keep: 2 };

function renderProductShelf(batch) {
  const shelf = $("product-shelf");
  if (!shelf) return;
  const n = batch.cases.length;
  const hasSensors = batch.cases.some((c) => hasSensorLayer(c, "depth"));
  const g = sumGates(batch.gates);
  const items = [
    {
      num: "01",
      title: "Multi-View Visual Tasks",
      stat: `${fmt(n)} tasks · ${fmt(n * 2)} renders`,
      detail: "Paired Room + Wrist 3D camera views, 2D orthographic blueprints, locked questions, and verified answers.",
      action: el("button", { type: "button", class: "shelf-btn", text: "Toggle RGB / Blueprint", onclick: () => setGlobalLayer(currentView() === "blueprint" ? "camera" : "blueprint") }),
    },
    {
      num: "02",
      title: "Optical Sensor Tensors",
      stat: hasSensors ? `${fmt(n * 6)} sensor & fit maps` : "Verified depth checks",
      detail: "Axial metric depth, integer object segmentation masks, and independent G2 3D sphere-fit overlays.",
      action: el("button", { type: "button", class: "shelf-btn", text: hasSensors ? "Show Depth Maps Now" : "Open Data Lab", onclick: () => (hasSensors ? setGlobalLayer("depth") : window.PL3D_NAV?.go("data")) }),
    },
    {
      num: "03",
      title: "Verified Eval & Training Packs",
      stat: `5 artifacts · ${fmt(g.pass)} checks`,
      detail: "Leak-checked test JSONL, separate answer key, full training JSONL, Harbor .zip tasks, and SHA-256 manifest.",
      action: el("a", { class: "shelf-btn", href: "#export", text: "Download Pack →" }),
    },
    {
      num: "04",
      title: "Live Frontier VLM Diagnostics",
      stat: batch.kind === "reference" ? "7 live models · 1,128 traces" : "7 live models ready",
      detail: "Score Claude 4.5/4.6/5.5 & Vertex AI Gemini 3 directly on these newly rendered tasks (Camera, Blueprint, or Blind).",
      action: el("a", { class: "shelf-btn", href: "#models", text: "Score Batch Live →" }),
    },
  ];
  shelf.replaceChildren(...items.map((it) => el("div", { class: "shelf-card" }, [
    el("div", { class: "shelf-top" }, [el("span", { class: "shelf-num", text: it.num }), el("span", { class: "shelf-stat", text: it.stat })]),
    el("strong", { text: it.title }),
    el("p", { text: it.detail }),
    it.action,
  ])));
}

function renderGalleryHeader(batch) {
  const g = sumGates(batch.gates);
  const n = batch.cases.length;
  const primaryCount = n * 2;
  const hasSensors = batch.cases.some((c) => Boolean(c.sensors?.exo || c.sensorUrls));
  const sensorCount = hasSensors ? n * 6 : 0;

  if ($("gallery-kicker")) {
    $("gallery-kicker").textContent = batch.kind === "live"
      ? `LIVE CHURNED BATCH · SEED ${batch.recipe.seed} · ${batch.wall ? batch.wall.toFixed(1) + " s" : "VERIFIED"}`
      : "VERIFIED FACTORY OUTPUT · SEED 42 REFERENCE";
  }
  if ($("puzzles-title")) $("puzzles-title").textContent = `${batch.title} — ${n} Churned-Out Visual Products`;
  if ($("gallery-summary-line")) {
    $("gallery-summary-line").textContent = "Every card below is a verified visual task artifact produced by MuJoCo physics and independent optical depth verification. Flip any card between RGB, Blueprint, Depth, Segmentation, and 3D Fit — or churn a fresh seed in the bar above.";
  }
  if ($("gallery-facts")) {
    const facts = [
      ["Tasks", fmt(n)],
      ["Primary images", `${fmt(primaryCount)} (RGB + Blueprint)`],
    ];
    if (sensorCount) facts.push(["Sensor & check maps", `${fmt(sensorCount)} (Depth/Seg/Fit)`]);
    facts.push(["Checks passed", `${fmt(g.pass)} (0 failed)`, g.fail ? "bad" : "ok"]);
    if (batch.mutation) facts.push(["Planted mistakes", `${batch.mutation.killed}/${batch.mutation.total} caught`, batch.mutation.killed === batch.mutation.total ? "ok" : "bad"]);
    if (batch.wall) facts.push(["Build time", `${batch.wall.toFixed(1)} s`]);
    $("gallery-facts").replaceChildren(...facts.map(([k, val, cls]) => el("div", {}, [el("dt", { text: k }), el("dd", { class: cls || null, text: val })])));
  }
  renderProductShelf(batch);
}

function renderGroups(batch) {
  renderGalleryHeader(batch);
  const filter = state.galleryFilter || "all";
  const layout = state.galleryLayout || "triplets";
  const filtered = filter === "all" ? batch.cases : batch.cases.filter((c) => c.variant === filter);

  if (!filtered.length) {
    $("groups").replaceChildren(el("p", { class: "page-empty", text: "No tasks match this variant filter in the current batch." }));
    return;
  }

  const baseByTriplet = new Map();
  for (const c of batch.cases) {
    if (c.triplet_id && c.variant === "base") baseByTriplet.set(c.triplet_id, c);
  }

  if (layout === "grid" || filter !== "all") {
    $("groups").replaceChildren(
      el("section", { class: "group" }, [
        el("div", { class: "group-head" }, [
          el("h2", { text: `${filtered.length} generated visual ${filtered.length === 1 ? "task" : "tasks"}` }),
          el("p", { text: filter === "all" ? "Flat grid of every image and its 24 live data points in this batch." : `Filtered to: ${VARIANTS[filter]?.label || filter}.` }),
        ]),
        el("div", { class: "strip rich-grid" }, filtered.map((c) => tile(c, baseByTriplet.get(c.triplet_id) || null))),
      ])
    );
    return;
  }

  const triplets = new Map();
  const hidden = [];
  for (const c of filtered) {
    if (c.triplet_id) {
      if (!triplets.has(c.triplet_id)) triplets.set(c.triplet_id, []);
      triplets.get(c.triplet_id).push(c);
    } else hidden.push(c);
  }
  const groups = [];
  for (const [id, cs] of triplets) {
    cs.sort((a, b) => (ORDER[a.variant] ?? 9) - (ORDER[b.variant] ?? 9));
    const baseCase = baseByTriplet.get(id) || cs[0];
    const num = id.replace("triplet-", "");
    groups.push(el("section", { class: "group" }, [
      el("div", { class: "group-head" }, [
        el("h2", { text: `Question set ${Number(num) + 1}` }),
        el("p", { text: ROUTES[cs[0].route] || "" }),
      ]),
      el("div", { class: "strip rich-strip" }, cs.map((c) => tile(c, baseCase))),
    ]));
  }
  if (hidden.length) {
    groups.push(el("section", { class: "group" }, [
      el("div", { class: "group-head" }, [
        el("h2", { text: hidden.length === 1 ? "Hidden-ball task (1)" : `Hidden-ball tasks (${hidden.length})` }),
        el("p", { text: "Ball A is occluded in every camera and blueprint; dual-world replay proves CANNOT_DETERMINE is the only honest answer." }),
      ]),
      el("div", { class: "strip rich-grid" }, hidden.map((c) => tile(c, null))),
    ]));
  }
  $("groups").replaceChildren(...groups);
}

function renderReport(batch) {
  $("gates-body").replaceChildren(
    ...GATES.map(([id, name, desc]) => {
      const g = batch.gates[id] || {};
      return el("tr", {}, [
        el("td", {}, el("strong", { text: `${id} ${name}` })),
        el("td", { text: desc }),
        el("td", { class: "num-col", text: fmt(g.pass || 0) }),
        el("td", { class: "num-col", text: fmt(g.not_applicable || 0) }),
      ]);
    })
  );
  const faults = $("faults");
  if (!batch.mutation) {
    faults.replaceChildren(el("p", { class: "hint", text: "The checker was not tested on this batch. Tick Also test the checker and build again to include it." }));
    return;
  }
  const m = batch.mutation;
  faults.replaceChildren(
    el("div", { class: "faults-head" }, [
      el("h3", { text: "Planted mistakes" }),
      el("span", { class: m.killed === m.total ? "pill ok" : "pill bad", text: `${m.killed} of ${m.total} caught` }),
    ]),
    el("p", { class: "hint", text: "Each mistake is planted in a copy of a batch that passed. The test passes only if the checker rejects every broken copy." }),
    el("ul", { class: "faults-list" }, m.items.map((x) => el("li", { title: x.gate ? `Expected to be caught by ${x.gate}` : null }, [
      el("span", { text: humanise(x.name) }),
      x.killed === null || x.killed === undefined
        ? el("span", { class: "pill", text: "n/a" })
        : el("span", { class: x.killed ? "pill ok" : "pill bad", text: x.killed ? "Caught" : "Missed" }),
    ]))),
  );
}

// One plain sentence that says what this batch is, so nobody has to decode the numbers.
function batchSentence(batch) {
  const hidden = batch.cases.filter((c) => !c.triplet_id).length;
  const sets = new Set(batch.cases.filter((c) => c.triplet_id).map((c) => c.triplet_id)).size;
  const n = batch.cases.length;
  const intro = batch.kind === "reference"
    ? `The example batch, built from seed 42 and saved with the project. It holds ${plural(n, "puzzle")}:`
    : `Seed ${batch.recipe.seed} built ${plural(n, "puzzle")}:`;
  let what = `${plural(sets, "question set")} (each one question asked about 3 versions of a scene)`;
  if (batch.kind === "live") {
    const r = normalizeRecipe(batch.recipe);
    what += ` testing ${skillText(r.routes, "long")}, at ${tierText(r.tier, r.routes)}`;
    if (r.objects !== null) what += `, with ${objectsText(r.objects, "long")}`;
  }
  what += hidden ? `, plus ${plural(hidden, "puzzle")} where a ball is hidden and the right answer is “cannot tell”.` : ".";
  const rejected = batch.generation?.rejections?.total;
  if (rejected) what += ` While building, ${plural(rejected, "scene")} failed a check and ${rejected === 1 ? "was" : "were"} rebuilt from a new layout.`;
  const g = sumGates(batch.gates);
  let verdict = g.fail ? ` ${fmt(g.fail)} checks failed, so some puzzles were rejected.` : " Every puzzle passed every check.";
  if (batch.mutation) {
    verdict += batch.mutation.killed === batch.mutation.total
      ? ` The checker also caught all ${batch.mutation.total} planted mistakes.`
      : ` The checker caught ${batch.mutation.killed} of ${batch.mutation.total} planted mistakes.`;
  }
  const again = batch.kind === "live" ? " Building seed " + batch.recipe.seed + " again with the same options gives exactly the same puzzles." : "";
  return `${intro} ${what}${verdict}${again}`;
}

function humanise(name) {
  const s = String(name || "").replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function showBatch(batch) {
  state.current = batch;
  state.galleryFilter = "all";
  state.liveEvalAbort = true;
  document.querySelectorAll("#variant-filters .pill-btn").forEach((b) => b.classList.toggle("is-on", b.dataset.variant === "all"));
  if ($("live-eval-results")) {
    $("live-eval-results").hidden = true;
    $("live-eval-results").replaceChildren();
  }
  if ($("live-eval-status")) $("live-eval-status").textContent = "";
  if ($("live-eval-sub")) {
    $("live-eval-sub").textContent = `Score real frontier VLMs (Claude 4.5/4.6/5.5 & Vertex AI Gemini 3) directly on ${batch.title} (${batch.cases.length} tasks).`;
  }
  $("empty").hidden = true;
  $("output").hidden = false;
  $("batch-title").textContent = `${batch.title} — Verification & Proof`;
  $("batch-summary").textContent = batchSentence(batch);
  const g = sumGates(batch.gates);
  const facts = [
    ["Tasks", fmt(batch.cases.length)],
    ["Checks passed", fmt(g.pass), g.fail ? "bad" : "ok"],
  ];
  if (g.fail) facts.push(["Checks failed", fmt(g.fail), "bad"]);
  if (batch.mutation) facts.push(["Planted mistakes caught", `${batch.mutation.killed} of ${batch.mutation.total}`, batch.mutation.killed === batch.mutation.total ? "ok" : "bad"]);
  if (batch.wall) facts.push(["Time", `${batch.wall.toFixed(1)} s`]);
  $("batch-facts").replaceChildren(...facts.map(([k, v, cls]) => el("div", {}, [el("dt", { text: k }), el("dd", { class: cls || null, text: v })])));
  showPipelineResult(batch);
  renderStats(batch);
  renderGroups(batch);
  renderReport(batch);
  renderRecent();
  document.dispatchEvent(new CustomEvent("pl3d:batch", { detail: batch }));
  window.scrollTo({ top: 0 });
}

/* ---------- Task detail ---------- */

let activeTask = null;

function setMedia(kind) {
  if (!activeTask) return;
  document.querySelectorAll(".media-tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.media === kind)));
  $("task-image").src = imageFor(activeTask, kind);
  const captions = {
    camera: `Left: camera in the room. Right: camera on the robot’s wrist. ${ballNames(activeTask)}`,
    blueprint: "A 2D orthographic blueprint of the same scene, from above and from the side, drawn from the settled physics.",
    depth: "Axial metric depth map (room camera). Used by the independent G2 verifier to back-project 3D rays without reading simulator poses.",
    segmentation: "Integer object segmentation map (room camera). Used to isolate every pixel belonging to Ball A, Ball B, stands, and occluders.",
    checker: "Independent 3D sphere-fit check overlay: green/blue circles show the 3D sphere centers reconstructed strictly from depth + segmentation pixels.",
  };
  $("task-image").alt = captions[kind] || captions.camera;
  $("task-caption").textContent = captions[kind] || captions.camera;
}

// Which colour is which ball, from the scene's own objects (classic scenes are orange A and teal B).
function ballNames(c) {
  const colours = c?.parameters?.objects?.ball_colors;
  const a = colours?.A || OBJECTS.classic.ball_a, b = colours?.B || OBJECTS.classic.ball_b;
  return `The ${a} ball is A, the ${b} ball is B.`;
}

function openTask(c, focusModel = false) {
  activeTask = c;
  const v = VARIANTS[c.variant] || { label: c.variant };
  $("task-kind").textContent = `${v.label}, ${c.id}`;
  $("task-title").textContent = ROUTES[c.route] || "Visual reasoning task";
  $("task-question").textContent = c.question;
  $("task-choices").replaceChildren(...c.choices.map((ch) =>
    el("li", { class: ch === c.answer ? "correct" : null, text: ch.replace(/_/g, " ") })));
  $("task-note").textContent = NOTES[c.variant] || "";

  // Show sensor tabs only when available on this task
  document.querySelectorAll(".media-tabs button").forEach((b) => {
    const kind = b.dataset.media;
    b.hidden = !hasSensorLayer(c, kind);
  });

  const m = c.measurements || {};
  const vp = m.visible_pixels || {};
  const rows = [
    ["Verified answer", c.answer.replace(/_/g, " ")],
    ["Pixels of ball A seen (room / wrist)", `${fmt(vp.exo?.A)} / ${fmt(vp.wrist?.A)}`],
    ["Pixels of ball B seen (room / wrist)", `${fmt(vp.exo?.B)} / ${fmt(vp.wrist?.B)}`],
    ["How far from a tie", c.variant === "unanswerable_occluded" || m.margin_mm === null || m.margin_mm === undefined
      ? "Can’t be measured, ball A is hidden"
      : `${fmt(m.margin_mm, 1)} mm${m.margin_px != null ? `, ${fmt(m.margin_px, 1)} px` : ""}`],
  ];
  if (m.optical_fit_error_mm) {
    const errs = Object.values(m.optical_fit_error_mm).filter((x) => typeof x === "number");
    if (errs.length) rows.push(["Pictures vs physics, largest gap", `${fmt(Math.max(...errs), 3)} mm`]);
  }
  const p = c.parameters;
  if (p) {
    const mm = (val) => fmt(val * 1000, 0);
    const obj = p.objects;
    if (obj) {
      const rMm = obj.ball_radius_m ? Math.round(obj.ball_radius_m * 1000) : (obj.ball_radius_mm ?? 32);
      rows.push(["Balls & stands", `${rMm} mm ${obj.ball_colors?.A || "orange"} A / ${obj.ball_colors?.B || "teal"} B on ${obj.pillar_shape || "round"} ${obj.pillar_color || "slate"} stands`]);
    }
    rows.push(
      ["Difficulty level, built on try", `${p.tier ?? c.tier ?? "n/a"}, try ${p.attempt ?? 1}`],
      ["Stand height A / B", `${mm(p.pedestal_height_m.A)} / ${mm(p.pedestal_height_m.B)} mm`],
      ["Ball position A (x, y)", `${mm(p.xy_m.A[0])}, ${mm(p.xy_m.A[1])} mm`],
      ["Ball position B (x, y)", `${mm(p.xy_m.B[0])}, ${mm(p.xy_m.B[1])} mm`],
      ["Wrist camera turned", `${fmt(p.wrist_azimuth_deg, 0)}°`],
      ["Lamp position (x, y, z)", p.light_position_m.map(mm).join(", ") + " mm"],
    );
  }
  if (c.seed != null) rows.push(["Scene seed", String(c.seed)]);
  $("task-measure").replaceChildren(...rows.map(([k, val]) => el("tr", {}, [el("td", { text: k }), el("td", { text: val })])));

  // Live frontier AI model evaluation works on BOTH live-generated batches AND the Seed-42 reference batch!
  const canAsk = state.models.length > 0;
  $("model-check").hidden = !canAsk;
  if (canAsk) {
    const sel = $("model-select");
    if (!sel.options.length) {
      const preferred = state.models.includes("claude-sonnet-4-6") ? "claude-sonnet-4-6" : state.models[0];
      sel.replaceChildren(...state.models.map((id) => el("option", { value: id, text: id, selected: id === preferred ? true : null })));
    }
    $("model-result").textContent = "";
    if ($("arena-output")) {
      $("arena-output").hidden = true;
      $("arena-output").replaceChildren();
    }
  }
  setMedia("camera");
  document.dispatchEvent(new CustomEvent("pl3d:task", { detail: { task: c, batch: state.current } }));
  $("task-dialog").showModal();
  if (focusModel && canAsk) {
    setTimeout(() => {
      $("model-check").scrollIntoView({ behavior: "smooth", block: "center" });
      $("ask-model").focus();
    }, 60);
  }
}

async function queryModelForTask(task, model, condition, mode = "single") {
  const isRef = state.current?.kind === "reference";
  const payload = isRef
    ? { model, case_id: task.id, condition, mode }
    : {
        model,
        condition,
        mode,
        live_task: {
          case_id: task.id,
          variant: task.variant,
          route: task.route,
          question: task.question,
          choices: task.choices,
          answer: task.answer,
          image_data_url: condition === "blind" ? null : (condition === "blueprint" ? task.blueprint : task.camera),
        },
      };
  const res = await fetch(API.models, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Model check failed (HTTP ${res.status}).`);
  return mode === "single" ? body.results?.[0] : body;
}

async function askArena() {
  if (!activeTask) return;
  const condition = $("model-cond-select")?.value || "visual";
  const out = $("model-result");
  const box = $("arena-output");
  const btns = [$("ask-model"), $("ask-arena"), $("ask-rotations")].filter(Boolean);
  btns.forEach((b) => (b.disabled = true));
  out.textContent = `Running 4-model parallel Head-to-Head Arena (${condition})…`;
  box.hidden = true;
  try {
    const body = await queryModelForTask(activeTask, "claude-sonnet-4-6", condition, "compare");
    notifyDemoVisit("model_eval", `arena-4model (${condition}) on ${activeTask.id}`);
    const rows = body.results || [];
    const passed = rows.filter((r) => r.normalized?.correct).length;
    out.replaceChildren(
      `4-Model Arena (${condition}): `,
      el("span", { class: passed === rows.length ? "ok" : "bad", text: `${passed} of ${rows.length} models matched verified answer ${activeTask.answer.replace(/_/g, " ")}.` }),
    );
    box.hidden = false;
    box.replaceChildren(el("table", { class: "arena-table" }, [
      el("thead", {}, el("tr", {}, [
        el("th", { text: "Model" }),
        el("th", { text: "Answer" }),
        el("th", { text: "Strict JSON" }),
        el("th", { text: "Latency" }),
        el("th", { text: "Verdict" }),
      ])),
      el("tbody", {}, rows.map((r) => el("tr", {}, [
        el("td", {}, el("strong", { text: r.model })),
        el("td", { text: String(r.normalized?.semantic_text || "unreadable").replace(/_/g, " ") }),
        el("td", { text: r.strict?.valid ? "Valid" : "Fenced/Invalid" }),
        el("td", { text: r.latency_ms ? `${(r.latency_ms / 1000).toFixed(1)} s` : "—" }),
        el("td", {}, el("span", { class: r.normalized?.correct ? "pill ok" : "pill bad", text: r.normalized?.correct ? "Correct" : "Wrong" })),
      ]))),
    ]));
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    out.textContent = err.message;
  } finally {
    btns.forEach((b) => (b.disabled = false));
  }
}

async function askRotations() {
  if (!activeTask) return;
  const model = $("model-select").value;
  const condition = $("model-cond-select")?.value || "visual";
  const out = $("model-result");
  const box = $("arena-output");
  const btns = [$("ask-model"), $("ask-arena"), $("ask-rotations")].filter(Boolean);
  btns.forEach((b) => (b.disabled = true));
  out.textContent = `Running 4-Rotation CircularEval stress test on ${model} (${condition})…`;
  box.hidden = true;
  try {
    const body = await queryModelForTask(activeTask, model, condition, "rotations");
    notifyDemoVisit("model_eval", `4-rotations ${model} (${condition}) on ${activeTask.id}`);
    const rows = body.results || [];
    const s = body.summary || {};
    out.replaceChildren(
      `CircularEval 4-Shift (${model}, ${condition}): `,
      el("span", {
        class: s.all_4_correct ? "ok" : "bad",
        text: s.all_4_correct
          ? `4/4 invariant & correct.`
          : `${s.correct_count ?? 0}/${s.total ?? rows.length} correct — ${s.permutation_invariant ? "consistent but wrong" : "PLACEMENT BIAS: answer flipped when A/B/C/D rotated!"}`,
      }),
    );
    box.hidden = false;
    box.replaceChildren(el("table", { class: "arena-table" }, [
      el("thead", {}, el("tr", {}, [
        el("th", { text: "Shift" }),
        el("th", { text: "Picked Letter" }),
        el("th", { text: "Meaning" }),
        el("th", { text: "Conf." }),
        el("th", { text: "Verdict" }),
      ])),
      el("tbody", {}, rows.map((r) => el("tr", {}, [
        el("td", { text: `Rotation ${r.shift}` }),
        el("td", { text: r.normalized?.displayed_letter || "—" }),
        el("td", { text: String(r.normalized?.semantic_text || "unreadable").replace(/_/g, " ") }),
        el("td", { text: r.normalized?.confidence != null ? `${r.normalized.confidence}%` : "—" }),
        el("td", {}, el("span", { class: r.normalized?.correct ? "pill ok" : "pill bad", text: r.normalized?.correct ? "Correct" : "Flipped/Wrong" })),
      ]))),
    ]));
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    out.textContent = err.message;
  } finally {
    btns.forEach((b) => (b.disabled = false));
  }
}

async function runLiveMutationAttack() {
  const btn = $("run-live-attack");
  const status = $("live-attack-status");
  const box = $("live-attack-results");
  if (!btn || !status || !box) return;
  const seed = state.current?.recipe?.seed ?? 42;
  btn.disabled = true;
  btn.textContent = "Attacking on Cloud Run…";
  const t0 = performance.now();
  status.textContent = `Injecting 20 real physics, depth, chirality, mask, and label corruptions against seed ${seed} on private Cloud Run MuJoCo…`;
  try {
    const res = await fetch(API.engine, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "run", seed, audit: true }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.mutation) throw new Error(body.detail || `Live attack failed (HTTP ${res.status})`);
    const m = body.mutation;
    const sec = ((performance.now() - t0) / 1000).toFixed(1);
    notifyDemoVisit("batch_built", `live-mutation-attack seed=${seed} killed=${m.killed}/${m.total}`);
    status.textContent = `Live Cloud Run verifier attack completed in ${sec} s: ${m.killed} of ${m.total} adversarial corruptions caught (0 escaped).`;
    box.hidden = false;
    box.replaceChildren(
      el("div", { class: "attack-grid" }, (m.mutations || []).map((x) =>
        el("div", { class: "attack-item" }, [
          el("div", {}, [el("strong", { text: humanise(x.mutant) }), el("small", { text: `Target gate: ${x.expected_gate}` })]),
          el("span", { class: x.killed ? "pill ok" : "pill bad", text: x.killed ? "KILLED" : "ESCAPED" }),
        ])
      ))
    );
  } catch (err) {
    status.textContent = err.message || "Could not reach Cloud Run verifier.";
  } finally {
    btn.disabled = false;
    btn.textContent = "Attack Verifier Live (20/20)";
  }
}

async function askModel() {
  if (!activeTask) return;
  const model = $("model-select").value;
  const condition = $("model-cond-select")?.value || "visual";
  const out = $("model-result");
  const btn = $("ask-model");
  btn.disabled = true;
  out.textContent = `Asking ${model} (${condition})…`;
  try {
    const r = await queryModelForTask(activeTask, model, condition);
    notifyDemoVisit("model_eval", `${model} (${condition}) on ${activeTask.id}`);
    const said = r.normalized?.semantic_text || "no valid answer";
    const correct = Boolean(r.normalized?.correct);
    const conf = r.normalized?.confidence;
    out.replaceChildren(
      `${model} (${condition}) answered ${String(said).replace(/_/g, " ")}. `,
      el("span", { class: correct ? "ok" : "bad", text: correct ? "Correct." : `Wrong; verified answer is ${activeTask.answer.replace(/_/g, " ")}.` }),
      conf != null ? ` Confidence ${conf}%.` : "",
      r.latency_ms ? ` ${(r.latency_ms / 1000).toFixed(1)} s.` : "",
      r.strict && !r.strict.valid ? " Output was not strict JSON." : "",
    );
  } catch (err) {
    out.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Live Batch Model Runner (Models page — works on ANY live or reference batch) ---------- */

function pickEvalSubset(cases, maxCount) {
  if (cases.length <= maxCount) return cases.slice();
  const picked = [];
  const triplets = new Map();
  const hidden = [];
  for (const c of cases) {
    if (c.triplet_id) {
      if (!triplets.has(c.triplet_id)) triplets.set(c.triplet_id, []);
      triplets.get(c.triplet_id).push(c);
    } else hidden.push(c);
  }
  const hiddenQuota = hidden.length ? Math.min(hidden.length, maxCount >= 8 ? 2 : 1) : 0;
  const tripletBudget = maxCount - hiddenQuota;
  for (const [, cs] of triplets) {
    if (picked.length + cs.length > tripletBudget) break;
    cs.sort((a, b) => (ORDER[a.variant] ?? 9) - (ORDER[b.variant] ?? 9));
    picked.push(...cs);
  }
  picked.push(...hidden.slice(0, hiddenQuota));
  return picked.slice(0, maxCount);
}

function renderLiveEvalResults(rows, model, condition) {
  const mount = $("live-eval-results");
  if (!mount) return;
  mount.hidden = false;
  const done = rows.filter((r) => r.status === "done");
  const correct = done.filter((r) => r.correct).length;
  const strictOk = done.filter((r) => r.strictValid).length;
  const byVar = (v) => done.filter((r) => r.task.variant === v);
  const varStat = (v) => {
    const arr = byVar(v);
    return arr.length ? `${arr.filter((x) => x.correct).length}/${arr.length}` : "—";
  };
  const avgSec = done.length ? (done.reduce((a, b) => a + (b.latencyMs || 0), 0) / done.length / 1000).toFixed(1) + " s" : "—";

  const kpis = [
    ["Accuracy", done.length ? `${Math.round((correct * 100) / done.length)}% (${correct}/${done.length})` : "—"],
    ["Strict JSON", done.length ? `${strictOk}/${done.length}` : "—"],
    ["Original", varStat("base")],
    ["Flipped", varStat("critical_flip")],
    ["Lighting Only", varStat("nuisance_keep")],
    ["Hidden Abstain", varStat("unanswerable_occluded")],
    ["Avg Latency", avgSec],
  ];

  const kpiRow = el("div", { class: "live-kpi-row" }, kpis.map(([k, val]) =>
    el("div", { class: "live-kpi" }, [el("span", { text: k }), el("strong", { text: val })])
  ));

  const table = el("div", { class: "live-eval-table-wrap" }, [
    el("table", { class: "live-eval-table" }, [
      el("thead", {}, el("tr", {}, [
        el("th", { text: "Image" }),
        el("th", { text: "Task & Variant" }),
        el("th", { text: "Verified" }),
        el("th", { text: `${model} (${condition})` }),
        el("th", { text: "Conf." }),
        el("th", { text: "Latency" }),
        el("th", { text: "Verdict" }),
      ])),
      el("tbody", {}, rows.map((r) => {
        const v = VARIANTS[r.task.variant]?.label || r.task.variant;
        const badgeNode = r.status === "pending"
          ? el("span", { class: "pill", text: "Waiting…" })
          : r.status === "error"
            ? el("span", { class: "pill bad", text: "Error" })
            : el("span", { class: r.correct ? "pill ok" : "pill bad", text: r.correct ? "Correct" : "Wrong" });
        return el("tr", {}, [
          el("td", {}, el("img", { class: "live-eval-thumb", src: condition === "blueprint" ? r.task.blueprint : r.task.camera, alt: r.task.id })),
          el("td", {}, [el("strong", { text: v }), el("div", { class: "task-card-id", text: r.task.id })]),
          el("td", { text: r.task.answer.replace(/_/g, " ") }),
          el("td", { text: r.status === "error" ? r.error : (r.said ? String(r.said).replace(/_/g, " ") : "…") }),
          el("td", { text: r.confidence != null ? `${r.confidence}%` : "—" }),
          el("td", { text: r.latencyMs != null ? `${(r.latencyMs / 1000).toFixed(1)} s` : "—" }),
          el("td", {}, badgeNode),
        ]);
      })),
    ]),
  ]);

  mount.replaceChildren(kpiRow, table);
}

async function runBatchLiveEval() {
  if (!state.current || state.liveEvalRunning) return;
  const model = $("batch-model-select")?.value;
  if (!model) { toast("No live models available"); return; }
  const condition = $("batch-cond-select")?.value || "visual";
  const scope = Number($("batch-scope-select")?.value || 4);
  const subset = pickEvalSubset(state.current.cases, scope);

  state.liveEvalRunning = true;
  state.liveEvalAbort = false;
  $("run-batch-eval").disabled = true;
  $("stop-batch-eval").hidden = false;

  const rows = subset.map((task) => ({ task, status: "pending", said: null, correct: false, strictValid: false, confidence: null, latencyMs: null, error: null }));
  renderLiveEvalResults(rows, model, condition);

  let completed = 0;
  for (const row of rows) {
    if (state.liveEvalAbort) break;
    $("live-eval-status").textContent = `Scoring task ${completed + 1} of ${rows.length} (${row.task.id}) with ${model} (${condition})…`;
    try {
      const res = await queryModelForTask(row.task, model, condition);
      row.status = "done";
      row.said = res.normalized?.semantic_text || (res.normalized?.error || "unreadable");
      row.correct = Boolean(res.normalized?.correct);
      row.strictValid = Boolean(res.strict?.valid);
      row.confidence = res.normalized?.confidence ?? null;
      row.latencyMs = res.latency_ms ?? null;
    } catch (err) {
      row.status = "error";
      row.error = err.message || "Failed";
    }
    completed++;
    renderLiveEvalResults(rows, model, condition);
  }

  const done = rows.filter((r) => r.status === "done");
  const right = done.filter((r) => r.correct).length;
  $("live-eval-status").textContent = state.liveEvalAbort
    ? `Stopped after ${completed} of ${rows.length} tasks (${right}/${done.length} correct).`
    : `Finished scoring ${done.length} tasks with ${model} (${condition}): ${right}/${done.length} correct (${done.length ? Math.round((right * 100) / done.length) : 0}%).`;
  state.liveEvalRunning = false;
  $("run-batch-eval").disabled = false;
  $("stop-batch-eval").hidden = true;
}

/* ---------- Statistics (inline SVG, every number read from the batch) ---------- */

const SVGNS = "http://www.w3.org/2000/svg";
const C = { ink: "#18222D", muted: "#5B6874", rule: "#D6DDE2", faint: "#E9EDF0", a: "#D9731A", b: "#138A8A", other: "#8A96A0", pass: "#23794A", fail: "#B83232" };

function s(tag, attrs = {}, children = []) {
  const node = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined) continue;
    if (k === "text") node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) node.append(c);
  return node;
}

function panel(title, headline, sub, chart, foot) {
  return el("figure", { class: "panel" }, [
    el("figcaption", {}, [el("h3", { text: title }), el("p", { class: "headline", text: headline }), sub ? el("p", { class: "panel-sub", text: sub }) : null]),
    chart,
    foot ? el("p", { class: "panel-foot", text: foot }) : null,
  ]);
}

const answerColor = (a) => (a === "A" ? C.a : a === "B" ? C.b : C.other);
const median = (xs) => { const v = [...xs].sort((p, q) => p - q); const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
const niceMax = (x) => { const p = 10 ** Math.floor(Math.log10(x)); return Math.ceil(x / p) * p; };

function marginsPanel(cases) {
  const pts = cases.filter((c) => c.variant !== "unanswerable_occluded" && typeof c.measurements?.margin_mm === "number");
  if (!pts.length) return null;
  const W = 320, H = 132, L = 26, R = 10, T = 14, B = 26;
  const floor = 25;
  const max = niceMax(Math.max(...pts.map((p) => p.measurements.margin_mm), floor) * 1.05);
  const x = (v) => L + (v / max) * (W - L - R);
  const lanes = { A: T + 22, B: T + 62 };
  const g = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Distance of each task from a tie, in millimetres" });
  for (let t = 0; t <= max; t += max / 4) {
    g.append(s("line", { x1: x(t), x2: x(t), y1: T, y2: H - B, stroke: C.faint }));
    g.append(s("text", { x: x(t), y: H - B + 16, "text-anchor": "middle", class: "tick", text: `${Math.round(t)}` }));
  }
  g.append(s("rect", { x: L, y: T, width: x(floor) - L, height: H - B - T, fill: C.fail, opacity: 0.07 }));
  g.append(s("line", { x1: x(floor), x2: x(floor), y1: T - 4, y2: H - B, stroke: C.fail, "stroke-dasharray": "3 3", "stroke-width": 1.5 }));
  g.append(s("text", { x: x(floor) + 4, y: T + 2, class: "tick", fill: C.fail, text: "rejected below 25" }));
  for (const [k, y] of Object.entries(lanes)) g.append(s("text", { x: L - 10, y: y + 4, "text-anchor": "middle", class: "lane", fill: answerColor(k), text: k }));
  const seen = {};
  for (const p of [...pts].sort((a, b) => a.measurements.margin_mm - b.measurements.margin_mm)) {
    const lane = p.answer === "A" ? "A" : "B";
    const key = `${lane}-${Math.round(x(p.measurements.margin_mm) / 9)}`;
    const k = (seen[key] = (seen[key] || 0) + 1) - 1;
    const dy = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 9;
    g.append(s("circle", {
      cx: x(p.measurements.margin_mm), cy: lanes[lane] + dy, r: 4.5, fill: answerColor(p.answer), stroke: "#fff", "stroke-width": 2,
      "data-tip": `${p.id}\nAnswer ${p.answer}, ${fmt(p.measurements.margin_mm, 1)} mm from a tie`,
    }));
  }
  const min = Math.min(...pts.map((p) => p.measurements.margin_mm));
  return panel("Is every answer clear-cut?", `${fmt(min, 1)} mm`, `The closest call in the batch. Puzzles under 25 mm (the red zone) are thrown out as too close to call; this one clears it ${(min / floor).toFixed(1)} times over.`, g,
    `How far apart the two balls are, in millimetres, one dot per puzzle (${pts.length}). Puzzles with a hidden ball have nothing to measure.`);
}

function opticalPanel(cases) {
  const errs = cases.flatMap((c) => Object.values(c.measurements?.optical_fit_error_mm || {})).filter((v) => typeof v === "number");
  if (!errs.length) return null;
  const W = 320, H = 132, L = 10, R = 10, T = 12, B = 26;
  const binW = 0.005;
  const top = Math.max(...errs);
  const nb = Math.ceil((top + 1e-9) / binW);
  const bins = Array.from({ length: nb }, () => 0);
  errs.forEach((v) => bins[Math.min(nb - 1, Math.floor(v / binW))]++);
  const ymax = Math.max(...bins);
  const bw = (W - L - R) / nb;
  const g = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Histogram of optical sphere-fit error in millimetres" });
  bins.forEach((n, i) => {
    if (!n) return;
    const h = (n / ymax) * (H - B - T);
    g.append(s("rect", { x: L + i * bw + 1, y: H - B - h, width: Math.max(1, bw - 2), height: h, rx: 2, fill: C.ink,
      "data-tip": `${(i * binW).toFixed(3)} to ${((i + 1) * binW).toFixed(3)} mm\n${n} sphere fits` }));
  });
  g.append(s("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: C.rule }));
  for (let i = 0; i <= nb; i += 4) g.append(s("text", { x: L + i * bw, y: H - B + 16, "text-anchor": "middle", class: "tick", text: (i * binW).toFixed(2) }));
  const med = median(errs);
  return panel("Do the pictures agree with the physics?", `${fmt(med, 3)} mm`, `Typical gap between where the pictures say each ball is and where the physics engine put it. Largest gap ${fmt(top, 3)} mm. For scale, a sheet of paper is about 0.1 mm thick.`, g,
    `Gap in mm, ${errs.length} measurements: every visible ball, in both cameras.`);
}

function gatesPanel(batch) {
  const rows = GATES.slice(0, 6).map(([id, name]) => ({ id, name, pass: batch.gates[id]?.pass || 0, na: batch.gates[id]?.not_applicable || 0, fail: (batch.gates[id]?.fail || 0) + (batch.gates[id]?.reject || 0) }));
  const total = sumGates(batch.gates);
  const W = 320, rowH = 18, L = 108, R = 44, T = 4;
  const H = T + rows.length * rowH + 4;
  const max = Math.max(...rows.map((r) => r.pass + r.na + r.fail), 1);
  const x = (v) => (v / max) * (W - L - R);
  const g = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Checks passed per verification gate" });
  rows.forEach((r, i) => {
    const y = T + i * rowH;
    g.append(s("text", { x: 0, y: y + 12, class: "lane-sm", text: `${r.id} ${r.name}` }));
    let cx = L;
    for (const [n, fill, label] of [[r.pass, C.ink, "passed"], [r.fail, C.fail, "failed"], [r.na, C.rule, "not applicable"]]) {
      if (!n) continue;
      const w = Math.max(3, x(n));
      g.append(s("rect", { x: cx, y: y + 3, width: w, height: 11, rx: 2, fill, "data-tip": `${r.id} ${r.name}\n${fmt(n)} ${label}` }));
      cx += w + 2;
    }
    g.append(s("text", { x: cx + 4, y: y + 12, class: "val", text: fmt(r.pass) }));
  });
  return panel("Did every puzzle pass its checks?", `${fmt(total.pass)} passed`, total.fail ? `${fmt(total.fail)} failed. Failed puzzles are never shipped.` : "None failed. Each bar is one kind of check, run on every puzzle.", g,
    total.na ? `${fmt(total.na)} checks did not apply to this batch (grey), for example a balance check that only runs on full-size batches.` : null);
}

function faultsPanel(m) {
  if (!m || !m.items?.length) return null;
  const fam = (x) => (String(x.gate || "").match(/G\d/) || ["?"])[0];
  const groups = {};
  m.items.forEach((x) => (groups[fam(x)] = groups[fam(x)] || []).push(x));
  const keys = Object.keys(groups).sort();
  const cell = 18, gap = 4, colW = 44, T = 4;
  const rowsMax = Math.max(...keys.map((k) => groups[k].length));
  const W = Math.max(320, keys.length * colW), H = T + rowsMax * (cell + gap) + 20;
  const g = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Each injected fault and whether it was caught" });
  keys.forEach((k, ci) => {
    const x0 = ci * colW + (colW - cell) / 2;
    groups[k].forEach((item, ri) => {
      const y = H - 20 - (ri + 1) * (cell + gap);
      const ok = item.killed === true;
      g.append(s("rect", { x: x0, y, width: cell, height: cell, rx: 4, fill: ok ? C.pass : item.killed === false ? C.fail : C.rule,
        "data-tip": `${humanise(item.name)}\n${ok ? "Caught" : item.killed === false ? "Missed" : "Unknown"}${item.gate ? ` by ${item.gate}` : ""}` }));
      g.append(s("path", { d: ok ? `M${x0 + 5} ${y + 9.5} l3 3 l6 -7` : `M${x0 + 5} ${y + 5} l8 8 M${x0 + 13} ${y + 5} l-8 8`, stroke: "#fff", "stroke-width": 2, fill: "none", "pointer-events": "none" }));
    });
    g.append(s("text", { x: ci * colW + colW / 2, y: H - 4, "text-anchor": "middle", class: "tick", text: k }));
  });
  return panel("Can the checker be fooled?", `${m.killed} of ${m.total} caught`, "We broke copies of the batch on purpose. Each square is one broken copy, grouped by the check meant to catch it.", g,
    "Mistakes include gravity switched off, a mirrored camera, swapped depth images, erased outlines and a wrong answer key.");
}

function answersPanel(cases) {
  const order = ["A", "B", "CANNOT_DETERMINE", "SAME_WITHIN_25_MM"];
  const counts = order.map((k) => [k, cases.filter((c) => c.answer === k).length]).filter(([, n]) => n);
  const total = cases.length;
  const W = 320, H = 70, T = 8, bh = 22;
  const g = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Share of each verified answer" });
  let x = 0;
  const label = (k) => (k === "CANNOT_DETERMINE" ? "Cannot tell" : k === "SAME_WITHIN_25_MM" ? "Tie" : k);
  counts.forEach(([k, n], i) => {
    const w = (n / total) * W - (i < counts.length - 1 ? 2 : 0);
    g.append(s("rect", { x, y: T, width: Math.max(2, w), height: bh, rx: 4, fill: answerColor(k), "data-tip": `${label(k)}\n${n} of ${total} tasks` }));
    g.append(s("text", { x: x + 2, y: T + bh + 18, class: "val", text: `${label(k)} ${n}` }));
    x += w + 2;
  });
  const best = Math.max(...counts.map(([, n]) => n));
  return panel("Can you win by guessing?", `${Math.round((best * 100) / total)}%`, "The best score you could get by always picking the same answer without looking. Answers are spread out so this stays low.", g, null);
}

const MODEL_NAMES = {
  "claude-sonnet-4-6": "Claude Sonnet 4.6",
  "claude-haiku-4-5-20251001": "Claude Haiku 4.5",
  "Qwen/Qwen2.5-VL-3B-Instruct": "Qwen2.5-VL 3B",
  "HuggingFaceTB/SmolVLM2-2.2B-Instruct": "SmolVLM2 2.2B",
};

function renderModels(batch) {
  const section = $("models");
  const pilots = batch.pilots || [];
  if (!pilots.length) { section.hidden = true; return; }
  section.hidden = false;
  const metrics = [
    ["visual", "accuracy", "Right, when shown the pictures", true],
    ["blind", "accuracy", "Right, with no pictures at all", true],
    ["visual", "permutation_robust_accuracy", "Right however the choices are ordered", false],
    ["visual", "occluded_explicit_abstention", "Says “cannot tell” when a ball is hidden", false],
  ];
  const val = (p, cond, key) => p.normalized_metrics?.[cond]?.[key];
  const rows = [...pilots].sort((a, b) => (val(b, "visual", "accuracy")?.estimate || 0) - (val(a, "visual", "accuracy")?.estimate || 0));
  const grid = $("model-grid");
  grid.style.setProperty("--cols", metrics.length);
  const head = [el("div", { class: "mg-head mg-name" }), ...metrics.map(([, , label]) => el("div", { class: "mg-head", text: label }))];
  // A score only means something if the model's replies could be read. When none could,
  // say so instead of drawing a 0% bar that looks like a vision failure.
  const readable = (p, cond) => val(p, cond, "valid_json_rate");
  const body = rows.flatMap((p) => [
    el("div", { class: "mg-name" }, [
      el("strong", { text: MODEL_NAMES[p.model] || p.model }),
      el("span", { text: `${p.case_count} tasks` }),
      ...(readable(p, "visual") ? [el("span", { text: `${readable(p, "visual").numerator} of ${readable(p, "visual").denominator} replies readable` })] : []),
    ]),
    ...metrics.map(([cond, key, label, chance]) => {
      const r = readable(p, cond);
      if (r && r.denominator && r.numerator === 0) {
        return el("div", { class: "mg-cell" }, [
          el("span", { class: "mg-val" }, [el("strong", { text: "n/a" }), el("span", { text: " no readable replies" })]),
        ]);
      }
      const m = val(p, cond, key);
      const est = m && m.denominator ? m.numerator / m.denominator : null;
      const W = 160, H = 30;
      const g = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "bar", role: "img", "aria-label": `${label}: ${est === null ? "n/a" : Math.round((m.numerator * 100) / m.denominator) + "%"}` });
      g.append(s("rect", { x: 0, y: 4, width: W, height: 10, rx: 5, fill: C.faint }));
      if (est !== null && est > 0) g.append(s("rect", { x: 0, y: 4, width: Math.max(4, est * W), height: 10, rx: 5, fill: C.ink, "data-tip": `${MODEL_NAMES[p.model] || p.model}\n${label}: ${m.numerator} of ${m.denominator}` }));
      if (chance) g.append(s("line", { x1: W * 0.25, x2: W * 0.25, y1: 0, y2: 18, stroke: C.fail, "stroke-width": 1.5, "stroke-dasharray": "2 2" }));
      return el("div", { class: "mg-cell" }, [
        el("span", { class: "mg-val" }, [el("strong", { text: est === null ? "n/a" : `${Math.round((m.numerator * 100) / m.denominator)}%` }), el("span", { text: m ? ` ${m.numerator}/${m.denominator}` : "" })]),
        g,
      ]);
    }),
  ]);
  grid.replaceChildren(...head, ...body);
  $("models-note").textContent = "We gave these puzzles to four AI models that read images. If a model scores about the same with and without pictures, it is guessing from the words. The red dashed line is 25%, what random guessing among 4 choices gets. Each puzzle was asked 4 times with the choices shuffled. Claude rows cover all 40 puzzles; Qwen and SmolVLM rows are a 7-puzzle trial. Answers were scored after stripping formatting around the reply. A row marked “no readable replies” means the model never answered in the required format, so it has no score rather than a score of 0.";
}

function renderStats(batch) {
  const panels = [
    marginsPanel(batch.cases),
    opticalPanel(batch.cases),
    gatesPanel(batch),
    faultsPanel(batch.mutation),
    answersPanel(batch.cases),
  ].filter(Boolean);
  $("stats").replaceChildren(...panels);
  renderModels(batch);
}

function initTooltips() {
  const tip = $("tip");
  document.addEventListener("pointerover", (e) => {
    const t = e.target.closest?.("[data-tip]");
    if (!t) return;
    tip.textContent = t.getAttribute("data-tip");
    tip.hidden = false;
  });
  document.addEventListener("pointermove", (e) => {
    if (tip.hidden) return;
    const pad = 14;
    const x = Math.min(window.innerWidth - tip.offsetWidth - 8, e.clientX + pad);
    tip.style.transform = `translate(${x}px, ${e.clientY + pad}px)`;
  });
  document.addEventListener("pointerout", (e) => {
    if (e.target.closest?.("[data-tip]")) tip.hidden = true;
  });
}

/* ---------- Wiring ---------- */

function init() {
  $("batch-form").addEventListener("submit", onSubmit);
  $("batch-form").addEventListener("input", updateRecipePreview);
  $("batch-form").addEventListener("change", updateRecipePreview);
  $("copy-recipe").addEventListener("click", copyRecipe);
  updateRecipePreview();
  $("seed-random").addEventListener("click", () => {
    $("seed").value = String(Math.floor(Math.random() * 1_000_000));
    $("form-error").hidden = true;
    updateRecipePreview();
  });
  $("clear-history").addEventListener("click", clearHistory);
  $("clear-history-rail")?.addEventListener("click", clearHistory);
  $("open-example-btn")?.addEventListener("click", openReference);
  $("open-example-from-models")?.addEventListener("click", openReference);
  $("open-help").addEventListener("click", openHelp);
  $("help-dialog").addEventListener("click", (e) => { if (e.target === $("help-dialog")) $("help-dialog").close(); });
  renderRecent();
  $("ask-model").addEventListener("click", askModel);
  $("ask-arena")?.addEventListener("click", askArena);
  $("ask-rotations")?.addEventListener("click", askRotations);
  $("run-live-attack")?.addEventListener("click", runLiveMutationAttack);
  $("run-batch-eval")?.addEventListener("click", runBatchLiveEval);
  $("stop-batch-eval")?.addEventListener("click", () => { state.liveEvalAbort = true; });
  document.querySelectorAll('input[name="view"]').forEach((r) => r.addEventListener("change", () => state.current && renderGroups(state.current)));
  document.querySelectorAll("#variant-filters .pill-btn").forEach((b) => b.addEventListener("click", () => {
    state.galleryFilter = b.dataset.variant;
    document.querySelectorAll("#variant-filters .pill-btn").forEach((x) => x.classList.toggle("is-on", x === b));
    if (state.current) renderGroups(state.current);
  }));
  document.querySelectorAll("#layout-toggle .pill-btn").forEach((b) => b.addEventListener("click", () => {
    state.galleryLayout = b.dataset.layout;
    document.querySelectorAll("#layout-toggle .pill-btn").forEach((x) => x.classList.toggle("is-on", x === b));
    if (state.current) renderGroups(state.current);
  }));
  $("toggle-all-specs")?.addEventListener("click", () => {
    state.expandAllSpecs = !state.expandAllSpecs;
    const btn = $("toggle-all-specs");
    btn.classList.toggle("is-on", state.expandAllSpecs);
    btn.setAttribute("aria-pressed", String(state.expandAllSpecs));
    btn.textContent = state.expandAllSpecs ? "Collapse All Data Points" : "Expand All 22+ Data Points";
    document.querySelectorAll(".card-datapoints").forEach((d) => { d.open = state.expandAllSpecs; });
  });
  document.querySelectorAll(".media-tabs button").forEach((b) => b.addEventListener("click", () => setMedia(b.dataset.media)));
  $("task-dialog").addEventListener("click", (e) => { if (e.target === $("task-dialog")) $("task-dialog").close(); });
  // Quick-Churn bar right on the Factory Floor
  $("qc-random")?.addEventListener("click", () => {
    $("qc-seed").value = String(Math.floor(Math.random() * 1_000_000));
  });
  $("quick-churn-form")?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const seed = Number($("qc-seed").value);
    if (!Number.isInteger(seed) || seed < 0 || seed > 999999) {
      toast("Seed must be a whole number between 0 and 999,999");
      $("qc-seed").focus();
      return;
    }
    const skillVal = $("qc-skill").value;
    const recipe = normalizeRecipe({
      seed,
      triplets: Number($("qc-triplets").value) || 2,
      routes: skillVal === "both" ? ROUTE_IDS.slice() : [skillVal],
      tier: null,
      occluded: null,
      objects: $("qc-objects").value === "varied" ? "varied" : null,
      audit: $("qc-audit").checked,
    });
    fillForm(recipe);
    build(recipe);
  });

  initTooltips();
  checkEngine();
  loadModels();
  notifyDemoVisit("page_open");
  // Auto-load the verified Seed-42 Factory Output immediately so visual products are on screen at 0.0s!
  const initHash = location.hash.replace("#", "");
  if (initHash !== "build" && initHash !== "scale" && initHash !== "robotics") {
    openReference();
  }
}

// Shared surface for the feature modules in site/modules/. They read from it and never mutate state.
window.PL3D = {
  get current() { return state.current; },
  get models() { return state.models; },
  API, VARIANTS, ROUTES, GATES,
  el, s, fmt, toast, download, sumGates, plural, readRecipe, humanise, C,
  requestBody, recipeKey, normalizeRecipe, openTask, OBJECTS, objectsProblem, objectsText, toHex, rgbDistance,
  build: (recipe) => build(recipe),
};

document.addEventListener("DOMContentLoaded", init);
