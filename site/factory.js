"use strict";

const API = {
  engine: "/api/mujoco",
  models: "/api/eval-claude",
};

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

const state = { batches: [], current: null, models: [], running: false, timer: null };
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
    images: { camera: absolute(c.camera), blueprint: absolute(c.blueprint) },
  }));
}

function fromLive(body, recipe) {
  const cases = body.cases.map((c) => ({
    id: c.id, variant: c.variant, question: c.question, choices: c.choices, answer: c.answer,
    camera: c.camera, blueprint: c.blueprint, measurements: c.measurements || {},
    route: c.route || (c.variant === "unanswerable_occluded" ? "occluded_world_height_order" : null),
    triplet_id: c.triplet_id || null, tier: c.tier, seed: c.seed,
  }));
  const m = body.mutation;
  return {
    key: `live-${recipe.seed}-${recipe.triplets}-${recipe.audit}`,
    kind: "live",
    title: `Batch from seed ${recipe.seed}`,
    recipe,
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
  };
}

async function loadReference() {
  const res = await fetch("evidence/workspace.json");
  if (!res.ok) throw new Error("Reference batch is missing from this deployment.");
  const w = await res.json();
  const cases = w.cases.map((c) => ({
    id: c.case_id, variant: c.variant, question: c.question, choices: c.choices, answer: c.answer_text,
    camera: `evidence/${c.images.camera}`, blueprint: `evidence/${c.images.blueprint}`,
    measurements: {
      visible_pixels: c.telemetry?.visible_pixels || {},
      margin_mm: c.telemetry?.margin_mm ?? null,
      margin_px: c.telemetry?.margin_px ?? null,
      optical_fit_error_mm: c.telemetry?.optical_fit_error_mm || null,
    },
    route: c.route, triplet_id: c.triplet_id || null, tier: c.tier, seed: c.seed,
  }));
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

function showPipelineResult(batch) {
  resetPipeline();
  const n = batch.cases.length;
  const g = sumGates(batch.gates);
  setStep("simulate", "done", `${n} scenes built and settled`);
  setStep("render", "done", `${n} photo sheets and ${n} blueprints`);
  setStep("verify", batch.gatesPassed ? "done" : "failed",
    `${fmt(g.pass)} checks passed${g.fail ? `, ${fmt(g.fail)} failed` : ""}`);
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
  const seed = Number($("seed").value);
  if (!Number.isInteger(seed) || seed < 0 || seed > 999999) return { error: "Enter a whole-number seed from 0 to 999999." };
  const triplets = Number(document.querySelector('input[name="triplets"]:checked').value);
  return { seed, triplets, audit: $("audit").checked };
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
  $("seed").value = String(recipe.seed);
  const radio = document.querySelector(`input[name="triplets"][value="${recipe.triplets}"]`);
  if (radio) radio.checked = true;
  $("audit").checked = Boolean(recipe.audit);
}

async function build(recipe) {
  if (state.running) return;
  const existing = state.batches.find((b) => b.key === `live-${recipe.seed}-${recipe.triplets}-${recipe.audit}`);
  if (existing) { showBatch(existing); setRunStatus(""); return; }

  state.running = true;
  const button = $("generate");
  button.disabled = true;
  button.textContent = "Building";
  $("empty").hidden = true;
  resetPipeline();
  ["simulate", "render", "verify"].forEach((s) => setStep(s, "running"));
  setStep("audit", recipe.audit ? "running" : "skipped", recipe.audit ? null : "Not requested");
  const started = performance.now();
  const tick = () => setRunStatus(`Building the batch from seed ${recipe.seed} on the physics engine, ${((performance.now() - started) / 1000).toFixed(1)} s. This usually takes under a minute.`);
  tick();
  state.timer = setInterval(tick, 100);

  try {
    const res = await fetch(API.engine, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "factory", ...recipe, include_images: true }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const reason =
        res.status === 429 ? "The engine is busy with another batch. Try again in a few seconds."
        : res.status === 422 ? body.detail || "The engine rejected this recipe. Check the seed."
        : body.detail || body.error || `The engine returned an error (${res.status}). Try another seed.`;
      throw new Error(reason);
    }
    const batch = fromLive(body, recipe);
    batch.wall = (performance.now() - started) / 1000;
    addBatch(batch);
    showBatch(batch);
    setRunStatus(`Built in ${batch.wall.toFixed(1)} s. ${batch.gatesPassed ? "Every puzzle passed every check." : "Some checks failed; open the full check report at the bottom."}`);
  } catch (err) {
    resetPipeline();
    if (!state.current) $("empty").hidden = false;
    const msg = err instanceof TypeError
      ? "Couldn’t reach the physics engine. Check your connection, or open the example batch."
      : err.message;
    setRunStatus(msg, true);
  } finally {
    clearInterval(state.timer);
    state.running = false;
    button.disabled = false;
    button.textContent = "Build batch";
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
  return {
    seed: batch.recipe.seed, triplets: batch.recipe.triplets, audit: batch.recipe.audit,
    puzzles: batch.cases.length, hidden: batch.cases.filter((c) => !c.triplet_id).length,
    passed: batch.gatesPassed, failed: g.fail,
    caught: batch.mutation?.killed ?? null, total: batch.mutation?.total ?? null,
    at: Date.now(),
  };
}

function addBatch(batch) {
  state.batches.unshift(batch);
  if (batch.kind === "live") {
    const key = (h) => `${h.seed}-${h.triplets}-${h.audit}`;
    const entry = summaryOf(batch);
    saveHistory([entry, ...loadHistory().filter((h) => key(h) !== key(entry))]);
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
  const parts = [`${plural(h.puzzles, "puzzle")} from ${plural(h.triplets, "question set")}`];
  if (h.audit) parts.push(h.caught === h.total ? `checker caught all ${h.total} mistakes` : `checker caught ${h.caught} of ${h.total}`);
  else parts.push("checker not tested");
  return parts.join(", ");
}

function renderRecent() {
  const list = $("recent");
  const history = loadHistory();
  const cur = state.current;
  const isCur = (h) => cur?.kind === "live" && cur.recipe.seed === h.seed && cur.recipe.triplets === h.triplets && cur.recipe.audit === h.audit;

  const example = el("li", { class: "pinned" }, el("button", {
    type: "button",
    "aria-current": cur?.kind === "reference" ? "true" : null,
    onclick: openReference,
  }, [
    el("span", { class: "r-title" }, [el("strong", { text: "Example batch" }), el("span", { class: "r-seed", text: "seed 42" })]),
    el("span", { class: "r-meta", text: "40 puzzles from 12 question sets, already scored by 4 AI models" }),
  ]));

  const items = history.map((h) => el("li", {}, el("button", {
    type: "button",
    "aria-current": isCur(h) ? "true" : null,
    title: "Rebuild this batch from its seed",
    onclick: () => { fillForm(h); build({ seed: h.seed, triplets: h.triplets, audit: h.audit }); },
  }, [
    el("span", { class: "r-title" }, [
      el("strong", { text: `Seed ${h.seed}` }),
      el("span", { class: h.passed ? "r-dot ok" : "r-dot bad", title: h.passed ? "Every check passed" : "Some checks failed" }),
      el("span", { class: "r-when", text: ago(h.at) }),
    ]),
    el("span", { class: "r-meta", text: historyLine(h) }),
  ])));

  list.replaceChildren(example, ...items);
  $("clear-history").hidden = history.length === 0;
  $("history-hint").textContent = history.length
    ? "Saved in this browser. Opening one rebuilds it from its seed, so you get exactly the same puzzles."
    : "Batches you build are saved here. Opening one later rebuilds it from its seed, so you get exactly the same puzzles.";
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
    $("generate").focus();
    $("batch-form").requestSubmit();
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

function answerBadge(answer) {
  if (answer === "A") return el("span", { class: "answer a", text: "A", title: "Answer: ball A (orange)" });
  if (answer === "B") return el("span", { class: "answer b", text: "B", title: "Answer: ball B (teal)" });
  if (answer === "CANNOT_DETERMINE") return el("span", { class: "answer other", text: "Cannot tell" });
  if (answer === "SAME_WITHIN_25_MM") return el("span", { class: "answer other", text: "Too close to call" });
  return el("span", { class: "answer other", text: answer });
}

function currentView() {
  return document.querySelector('input[name="view"]:checked').value;
}

function tile(c) {
  const v = VARIANTS[c.variant] || { label: c.variant, sub: "" };
  return el("button", { type: "button", class: "tile", onclick: () => openTask(c), "aria-label": `${v.label}, ${c.id}, answer ${c.answer}` }, [
    el("img", { src: c[currentView()], alt: "", loading: "lazy", decoding: "async" }),
    el("div", { class: "tile-foot" }, [
      el("span", { class: "tile-kind" }, [el("strong", { text: v.label }), el("span", { text: v.sub })]),
      answerBadge(c.answer),
    ]),
  ]);
}

const ORDER = { base: 0, critical_flip: 1, nuisance_keep: 2 };

function renderGroups(batch) {
  const triplets = new Map();
  const hidden = [];
  for (const c of batch.cases) {
    if (c.triplet_id) {
      if (!triplets.has(c.triplet_id)) triplets.set(c.triplet_id, []);
      triplets.get(c.triplet_id).push(c);
    } else hidden.push(c);
  }
  const groups = [];
  for (const [id, cs] of triplets) {
    cs.sort((a, b) => (ORDER[a.variant] ?? 9) - (ORDER[b.variant] ?? 9));
    const num = id.replace("triplet-", "");
    groups.push(el("section", { class: "group" }, [
      el("div", { class: "group-head" }, [
        el("h2", { text: `Question set ${Number(num) + 1}` }),
        el("p", { text: ROUTES[cs[0].route] || "" }),
      ]),
      el("div", { class: "strip" }, cs.map(tile)),
    ]));
  }
  if (hidden.length) {
    groups.push(el("section", { class: "group" }, [
      el("div", { class: "group-head" }, [
        el("h2", { text: hidden.length === 1 ? "Puzzle with a hidden ball" : `Puzzles with a hidden ball (${hidden.length})` }),
        el("p", { text: "A ball the question needs is blocked from every camera. The only honest answer is cannot tell." }),
      ]),
      el("div", { class: "strip single" }, hidden.map(tile)),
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
  const what = `${plural(sets, "question set")} (each one question asked about 3 versions of a scene)` +
    (hidden ? ` plus ${plural(hidden, "puzzle")} where a ball is hidden and the right answer is “cannot tell”.` : ".");
  const g = sumGates(batch.gates);
  let verdict = g.fail ? ` ${fmt(g.fail)} checks failed, so some puzzles were rejected.` : " Every puzzle passed every check.";
  if (batch.mutation) {
    verdict += batch.mutation.killed === batch.mutation.total
      ? ` The checker also caught all ${batch.mutation.total} planted mistakes.`
      : ` The checker caught ${batch.mutation.killed} of ${batch.mutation.total} planted mistakes.`;
  }
  const again = batch.kind === "live" ? " Building seed " + batch.recipe.seed + " again gives exactly the same puzzles." : "";
  return `${intro} ${what}${verdict}${again}`;
}

function humanise(name) {
  const s = String(name || "").replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function showBatch(batch) {
  state.current = batch;
  $("empty").hidden = true;
  $("output").hidden = false;
  $("batch-title").textContent = batch.title;
  $("batch-summary").textContent = batchSentence(batch);
  const g = sumGates(batch.gates);
  const facts = [
    ["Puzzles", fmt(batch.cases.length)],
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
  if (window.matchMedia("(max-width: 960px)").matches) $("work").scrollIntoView({ block: "start" });
  else window.scrollTo({ top: 0 });
}

/* ---------- Task detail ---------- */

let activeTask = null;

function setMedia(kind) {
  if (!activeTask) return;
  document.querySelectorAll(".media-tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.media === kind)));
  $("task-image").src = activeTask[kind];
  $("task-image").alt = kind === "camera"
    ? "The scene from two cameras: the room camera on the left, the robot wrist camera on the right"
    : "Blueprint drawing of the same scene, seen from above and from the side";
  $("task-caption").textContent = kind === "camera"
    ? "Left: camera in the room. Right: camera on the robot’s wrist. Orange is ball A, teal is ball B."
    : "A blueprint of the same scene, from above and from the side, drawn from the settled physics.";
}

function openTask(c) {
  activeTask = c;
  const v = VARIANTS[c.variant] || { label: c.variant };
  $("task-kind").textContent = `${v.label}, ${c.id}`;
  $("task-title").textContent = ROUTES[c.route] || "Visual reasoning task";
  $("task-question").textContent = c.question;
  $("task-choices").replaceChildren(...c.choices.map((ch) =>
    el("li", { class: ch === c.answer ? "correct" : null, text: ch.replace(/_/g, " ") })));
  $("task-note").textContent = NOTES[c.variant] || "";

  const m = c.measurements || {};
  const vp = m.visible_pixels || {};
  const rows = [
    ["Pixels of ball A seen, room / wrist camera", `${fmt(vp.exo?.A)} / ${fmt(vp.wrist?.A)}`],
    ["Pixels of ball B seen, room / wrist camera", `${fmt(vp.exo?.B)} / ${fmt(vp.wrist?.B)}`],
    ["How far from a tie", c.variant === "unanswerable_occluded" || m.margin_mm === null || m.margin_mm === undefined
      ? "Can’t be measured, the ball is hidden"
      : `${fmt(m.margin_mm, 1)} mm, ${fmt(m.margin_px, 1)} px`],
  ];
  if (m.optical_fit_error_mm) {
    const errs = Object.values(m.optical_fit_error_mm).filter((x) => typeof x === "number");
    if (errs.length) rows.push(["Pictures vs physics, largest gap", `${fmt(Math.max(...errs), 3)} mm`]);
  }
  $("task-measure").replaceChildren(...rows.map(([k, val]) => el("tr", {}, [el("td", { text: k }), el("td", { text: val })])));

  const canAsk = state.current?.kind === "reference" && state.models.length > 0;
  $("model-check").hidden = !canAsk;
  if (canAsk) {
    const sel = $("model-select");
    if (!sel.options.length) sel.replaceChildren(...state.models.map((id) => el("option", { value: id, text: id })));
    $("model-result").textContent = "";
  }
  setMedia("camera");
  document.dispatchEvent(new CustomEvent("pl3d:task", { detail: { task: c, batch: state.current } }));
  $("task-dialog").showModal();
}

async function askModel() {
  if (!activeTask) return;
  const model = $("model-select").value;
  const out = $("model-result");
  const btn = $("ask-model");
  btn.disabled = true;
  out.textContent = `Asking ${model}`;
  try {
    const res = await fetch(API.models, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, case_id: activeTask.id, condition: "visual", mode: "single" }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Model check failed (${res.status}).`);
    const r = body.results?.[0];
    if (!r) throw new Error("The model returned no result.");
    const said = r.normalized?.semantic_text || "no valid answer";
    const correct = Boolean(r.normalized?.correct);
    out.replaceChildren(
      `${model} answered ${String(said).replace(/_/g, " ")}. `,
      el("span", { class: correct ? "ok" : "bad", text: correct ? "Correct." : `Wrong; verified answer is ${activeTask.answer.replace(/_/g, " ")}.` }),
      r.latency_ms ? ` ${(r.latency_ms / 1000).toFixed(1)} s.` : "",
      r.strict && !r.strict.valid ? " Output was not strict JSON." : "",
    );
  } catch (err) {
    out.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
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
  return panel("Can you win by guessing?", `${Math.round((best / total) * 100)}%`, "The best score you could get by always picking the same answer without looking. Answers are spread out so this stays low.", g, null);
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
  const body = rows.flatMap((p) => [
    el("div", { class: "mg-name" }, [el("strong", { text: MODEL_NAMES[p.model] || p.model }), el("span", { text: `${p.case_count} tasks` })]),
    ...metrics.map(([cond, key, label, chance]) => {
      const m = val(p, cond, key);
      const est = m && m.denominator ? m.numerator / m.denominator : null;
      const W = 160, H = 30;
      const g = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "bar", role: "img", "aria-label": `${label}: ${est === null ? "n/a" : Math.round(est * 100) + "%"}` });
      g.append(s("rect", { x: 0, y: 4, width: W, height: 10, rx: 5, fill: C.faint }));
      if (est !== null && est > 0) g.append(s("rect", { x: 0, y: 4, width: Math.max(4, est * W), height: 10, rx: 5, fill: C.ink, "data-tip": `${MODEL_NAMES[p.model] || p.model}\n${label}: ${m.numerator} of ${m.denominator}` }));
      if (chance) g.append(s("line", { x1: W * 0.25, x2: W * 0.25, y1: 0, y2: 18, stroke: C.fail, "stroke-width": 1.5, "stroke-dasharray": "2 2" }));
      return el("div", { class: "mg-cell" }, [
        el("span", { class: "mg-val" }, [el("strong", { text: est === null ? "n/a" : `${Math.round(est * 100)}%` }), el("span", { text: m ? ` ${m.numerator}/${m.denominator}` : "" })]),
        g,
      ]);
    }),
  ]);
  grid.replaceChildren(...head, ...body);
  $("models-note").textContent = "We gave these puzzles to four AI models that read images. If a model scores about the same with and without pictures, it is guessing from the words. The red dashed line is 25%, what random guessing among 4 choices gets. Each puzzle was asked 4 times with the choices shuffled. Claude rows cover all 40 puzzles; Qwen and SmolVLM rows are a 7-puzzle trial. Answers were scored after stripping formatting around the reply.";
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
  $("seed-random").addEventListener("click", () => {
    $("seed").value = String(Math.floor(Math.random() * 1_000_000));
    $("form-error").hidden = true;
  });
  $("clear-history").addEventListener("click", clearHistory);
  $("open-help").addEventListener("click", openHelp);
  $("help-dialog").addEventListener("click", (e) => { if (e.target === $("help-dialog")) $("help-dialog").close(); });
  $("empty").append(explainer());
  renderRecent();
  $("ask-model").addEventListener("click", askModel);
  document.querySelectorAll('input[name="view"]').forEach((r) => r.addEventListener("change", () => state.current && renderGroups(state.current)));
  document.querySelectorAll(".media-tabs button").forEach((b) => b.addEventListener("click", () => setMedia(b.dataset.media)));
  $("task-dialog").addEventListener("click", (e) => { if (e.target === $("task-dialog")) $("task-dialog").close(); });
  initTooltips();
  checkEngine();
  loadModels();
}

// Shared surface for the feature modules in site/modules/. They read from it and never mutate state.
window.PL3D = {
  get current() { return state.current; },
  get models() { return state.models; },
  API, VARIANTS, ROUTES, GATES,
  el, s, fmt, toast, download, sumGates, plural, readRecipe, humanise, C,
};

document.addEventListener("DOMContentLoaded", init);
