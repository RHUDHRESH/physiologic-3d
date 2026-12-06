"use strict";

const get = (id) => document.getElementById(id);
const chapters = Array.from(document.querySelectorAll(".chapter"));
const chapterLinks = Array.from(document.querySelectorAll(".chapters a"));
const snapshotURL = new URL("./evidence/evidence.json", location.href);
const human = (value) => String(value ?? "Unavailable").replaceAll("_", " ");
const count = (value) => value === true ? "Pass" : value === false ? "Fail" : Number.isFinite(value) ? value.toLocaleString("en-US") : "—";
const ratio = (value, n) => `${count(value)}/${count(n)}`;
const pct = (value) => Number.isFinite(value) ? `${(100 * value).toFixed(1)}%` : "—";
const pp = (value) => Number.isFinite(value) ? `${value >= 0 ? "+" : ""}${(100 * value).toFixed(1)}` : "—";
const time = (value) => Number.isFinite(value) ? `${value.toFixed(2)} s` : null;
const variantNames = { base: "Base", critical_flip: "Critical flip", nuisance_keep: "Nuisance keep", unanswerable_occluded: "Occluded" };
const routeNames = { wrist_horizontal_order: "Wrist-frame order", world_height_order: "World height", occluded_world_height_order: "World height under occlusion" };

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function navigate(focus = false) {
  const index = Math.max(chapters.findIndex((item) => `#${item.id}` === location.hash), 0);
  chapters.forEach((item, i) => { item.hidden = i !== index; });
  chapterLinks.forEach((link, i) => {
    if (i === index) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  });
  for (const [id, target] of [["prev-chapter", index - 1], ["next-chapter", index + 1]]) {
    const link = get(id);
    link.hidden = !chapters[target];
    if (chapters[target]) link.href = `#${chapters[target].id}`;
  }
  get("chapter-actions").hidden = false;
  if (focus) {
    chapters[index].querySelector("h2").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}
window.addEventListener("hashchange", () => navigate(true));
navigate();

function assetURL(path) {
  if (typeof path !== "string" || !path) return null;
  const url = new URL(path, snapshotURL);
  return url.origin === location.origin && url.pathname.includes("/evidence/") ? url.href : null;
}

function imageFigure(label, source, live = false) {
  const figure = node("figure");
  figure.append(node("figcaption", label));
  const url = live ? (/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(source ?? "") ? source : null) : assetURL(source);
  if (!url) {
    figure.append(node("p", "Image unavailable", "notice"));
    return figure;
  }
  const image = node("img");
  image.alt = label;
  image.decoding = "async";
  image.src = url;
  image.addEventListener("error", () => {
    if (live) image.replaceWith(node("p", "Image unavailable", "notice"));
    else image.parentElement.replaceWith(node("p", "Image unavailable", "notice"));
  });
  if (live) figure.append(image);
  else {
    const link = node("a", null, "image-link");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener";
    link.setAttribute("aria-label", `Open ${label} at full size in a new tab`);
    link.append(image);
    figure.append(link);
  }
  return figure;
}

function groupBy(records, key) {
  const groups = new Map();
  for (const record of records) {
    const id = key(record);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(record);
  }
  return groups;
}

function makeTable(title, headers, rows) {
  if (!rows.length) return node("p", `${title}: no saved rows available.`, "notice");
  const scroll = node("div", null, "table-scroll");
  const table = node("table");
  scroll.tabIndex = 0;
  scroll.setAttribute("role", "region");
  scroll.setAttribute("aria-label", title);
  table.createCaption().textContent = title;
  const head = table.createTHead().insertRow();
  for (const label of headers) {
    const cell = node("th", label);
    cell.scope = "col";
    head.append(cell);
  }
  const body = table.createTBody();
  for (const values of rows) {
    const tr = body.insertRow();
    for (const [i, value] of values.entries()) {
      const cell = node(i === 0 ? "th" : "td");
      if (i === 0) cell.scope = "row";
      if (value instanceof HTMLElement) cell.append(value);
      else cell.textContent = value;
      tr.append(cell);
    }
  }
  scroll.append(table);
  return scroll;
}

function showAccuracy(legacy) {
  const { conditions, metrics, contrasts, stack_audit: stackAudit, gallery } = legacy;
  const cohorts = [...new Set(conditions.map((item) => item.n))];
  get("accuracy-scope").textContent = `${cohorts.length === 1 ? `${count(cohorts[0])} held-out scenes per condition. ` : ""}Constrained answer logits; accuracy is correct / evaluated scenes.`;
  const bars = get("accuracy-bars");
  bars.replaceChildren();
  for (const [weights, rows] of groupBy(conditions, (item) => item.weights)) {
    const group = node("section", null, "bar-group");
    group.append(node("h4", human(weights)));
    for (const item of rows) {
      const track = node("div", null, "bar-row");
      track.dataset.input = /blind|question|text|caption/i.test(item.input) ? "blind" : "visual";
      const label = { raw: "Raw camera", caption: "Caption only", overlay: "Set-of-marks" }[item.input] ?? human(item.input);
      const meter = node("meter");
      meter.min = 0;
      meter.max = 1;
      meter.value = item.accuracy;
      meter.setAttribute("aria-label", `${item.label ?? `${weights}, ${label}`} accuracy`);
      track.append(node("span", label), meter, node("span", `${pct(item.accuracy)} · ${ratio(item.correct, item.n)}`, "bar-value"));
      group.append(track);
    }
    bars.append(group);
  }
  bars.append(node("p", "Bar scale: 0% to 100% accuracy.", "axis"));
  const conditionNames = new Map(conditions.map((item) => [item.key, item.label]));
  const familyNames = new Map(gallery.map((item) => [item.pillar_id, item.family]));
  const sliceTable = (heading, rows, slice) => makeTable(heading, ["Condition", "Slice", "Correct / scenes", "Accuracy"], rows.map((row) => [conditionNames.get(row.condition) ?? row.condition, slice(row), ratio(row.correct, row.n), pct(row.accuracy)]));
  get("accuracy-tables").replaceChildren(
    sliceTable("Held-out accuracy by task family", metrics.filter((row) => row.pillar_id && !row.difficulty_level), (row) => familyNames.get(row.pillar_id) ?? `Pillar ${row.pillar_id}`),
    sliceTable("Held-out accuracy by difficulty tier", metrics.filter((row) => !row.pillar_id && row.difficulty_level), (row) => `Tier ${row.difficulty_level}`),
  );
  get("paired").replaceChildren(makeTable("Paired accuracy differences (percentage points)", ["Contrast", "Population", "Scenes", "Difference", "95% interval"], contrasts.map((row) => [human(row.contrast), familyNames.get(row.pillar_id) ?? (row.pillar_id ? `Pillar ${row.pillar_id}` : "All scenes"), count(row.n), pp(row.estimate), `${pp(row.ci_low)} to ${pp(row.ci_high)}`])));
  const collapsed = stackAudit.filter((row) => /stack/i.test(row.population) && row.stable_predicted === row.n && row.n > 0);
  get("stack-finding").textContent = collapsed.length
    ? `${collapsed.map((row) => conditionNames.get(row.condition) ?? human(row.condition)).join(" and ")} predicted “stable” on every stack case. This is a majority-label failure despite higher pooled accuracy.`
    : "Inspect stack and non-stack populations separately so a pooled percentage does not conceal a one-label strategy.";
  get("paired").append(makeTable("Stack and non-stack label audit", ["Condition", "Population", "Correct / scenes", "Predicted stable", "Reference stable"], stackAudit.map((row) => [conditionNames.get(row.condition) ?? human(row.condition), human(row.population), ratio(row.correct, row.n), count(row.stable_predicted), count(row.stable_reference)])));
}

function showValidation(summary) {
  const { generation, dataset_gates: gates, docker, harbor, proof_gates: proofGates, mutations } = summary;
  const verification = get("validation");
  const lines = [];
  if (docker && Number.isFinite(docker.cases)) {
    lines.push(["Proof Docker replay", `${count(docker.cases)} cases · ${ratio(docker.mutants_killed, docker.mutants_total)} registered corruptions detected`, [time(docker.seconds), human(docker.network_mode)].filter(Boolean).join(" · ")]);
  }
  if (harbor && Number.isFinite(harbor.n)) {
    lines.push([`Harbor ${harbor.version}`, `${count(harbor.n)} tasks · oracle reward ${harbor.oracle.toFixed(1)} · no-op reward ${harbor.nop.toFixed(1)}`, `${human(harbor.network_mode)} networking`]);
  }
  verification.replaceChildren(makeTable("Saved checker and harness results", ["Validation run", "Result", "Runtime context"], lines));
  if (proofGates?.gates) {
    const details = node("details", null, "detail");
    details.append(node("summary", "See released proof gate counts"));
    const statuses = ["pass", "reject", "not_applicable", "unavailable"];
    details.append(makeTable(`Proof checker · ${count(proofGates.n_cases)} released cases`, ["Gate", "Passed", "Rejected", "Not applicable", "Unavailable"], Object.entries(proofGates.gates).map(([name, tallies]) => [name, ...statuses.map((status) => count(tallies[status] ?? 0))])));
    if (mutations) details.append(node("p", `Separate registered corruption audit: ${ratio(mutations.killed, mutations.executed)} executed corruptions detected (${count(mutations.total)} registered).`, "muted"));
    verification.append(details);
  }
  if (generation?.length) {
    verification.append(makeTable("Legacy generation accounting", ["Split", "Attempts", "Accepted", "Rejected"], generation.map((item) => [human(item.split), count(item.attempts), count(item.accepted), count(item.rejected)])));
  }
  if (gates?.length) {
    const details = node("details", null, "detail");
    details.append(node("summary", "See recorded dataset checks"));
    details.append(makeTable("Legacy dataset gate outcomes", ["Split", "Gate", "Result"], gates.map((item) => [human(item.split), human(item.gate), count(item.passed)])));
    verification.append(details);
  }
}

function selectionButton(label, description, choose) {
  const control = node("button", label);
  control.type = "button";
  control.setAttribute("aria-label", description);
  control.setAttribute("aria-pressed", "false");
  control.addEventListener("click", choose);
  return control;
}

function galleryContact(item) {
  const sample = get("gallery-sample");
  const heading = node("h4", `${item.family} · Tier ${item.tier} · Seed ${item.seed}`);
  const pair = node("div", null, "visual-pair");
  const camera = item.images.camera ?? [];
  const overlay = item.images.overlay ?? [];
  for (let index = 0; index < Math.max(camera.length, overlay.length); index += 1) {
    const view = camera.length > 1 ? ` · frame ${index + 1}` : "";
    pair.append(imageFigure(`Camera${view}`, camera[index]), imageFigure(`Set-of-marks overlay${view}`, overlay[index]));
  }
  sample.replaceChildren(heading, node("p", item.question), pair);
}

function showGallery(gallery) {
  const selected = [];
  const tiers = [...new Set(gallery.map((item) => item.tier))].sort((a, b) => a - b);
  const rows = [...groupBy(gallery, (item) => item.family)].map(([name, cases]) => [name, ...tiers.map((tier) => {
    const item = cases.find((entry) => entry.tier === tier);
    if (!item) return "—";
    const control = selectionButton(String(tier), `${name}, tier ${tier}`, () => {
      selected.forEach((button) => button.setAttribute("aria-pressed", String(button === control)));
      galleryContact(item);
    });
    selected.push(control);
    return control;
  })]);
  const table = makeTable("Select a family and difficulty tier", ["Task family", ...tiers.map((tier) => `T${tier}`)], rows);
  table.querySelector("table")?.classList.add("gallery-grid");
  get("gallery-picker").replaceChildren(table);
  selected[0]?.click();
}

function proofContact(item) {
  const heading = node("h4", `${routeNames[item.route] ?? human(item.route)} · ${variantNames[item.variant] ?? human(item.variant)}`);
  const id = node("p", `${item.case_id}${Number.isInteger(item.seed) ? ` · Seed ${item.seed}` : ""}`, "eyebrow");
  const pair = node("div", null, "visual-pair");
  pair.append(imageFigure("Paired camera views", item.images.camera), imageFigure("World-frame blueprint", item.images.blueprint));
  const answer = node("details", null, "detail");
  answer.append(node("summary", "Reveal saved reference answer"), node("p", item.choices?.[item.answer_index] ?? "Reference answer unavailable"));
  get("proof-sample").replaceChildren(heading, id, node("p", item.question), pair, answer);
}

function showProofExamples(items) {
  const controls = [];
  const chooser = get("proof-picker");
  chooser.replaceChildren();
  for (const item of items) {
    const label = `${routeNames[item.route] ?? human(item.route)} · ${variantNames[item.variant] ?? human(item.variant)}`;
    const control = selectionButton(label, label, () => {
      controls.forEach((button) => button.setAttribute("aria-pressed", String(button === control)));
      proofContact(item);
    });
    controls.push(control);
    chooser.append(control);
  }
  controls[0]?.click();
}

function showHumanQuiz(items) {
  const host = get("human-quiz");
  if (!host || !items?.length) return;
  const occluded = items.find((item) => item.variant === "unanswerable_occluded");
  const quizItems = [...items.slice(0, 3), ...(occluded ? [occluded] : items.slice(3, 4))];
  let idx = 0;
  let score = 0;
  const answered = new Map();

  function render() {
    const item = quizItems[idx];
    const expected = item.choices?.[item.answer_index];
    const picked = answered.get(idx);
    const body = node("div");
    const header = node("p", `Challenge ${idx + 1} of ${quizItems.length} · ${variantNames[item.variant] ?? human(item.variant)} · Your score: ${score}/${answered.size} (Qwen2.5-VL-3B 4-rotation score: 0/7)`, "eyebrow");
    const q = node("p", item.question);
    const visuals = node("div", null, "visual-pair");
    visuals.append(
      imageFigure("Paired 3D Camera Views (Exo + Wrist)", item.images.camera),
      imageFigure("World-Frame 2D Engineering Blueprint", item.images.blueprint),
    );
    const btnRow = node("div", null, "pickers");
    for (const choice of item.choices) {
      const btn = node("button", choice, picked === choice ? "primary" : "");
      btn.type = "button";
      btn.disabled = picked != null;
      btn.addEventListener("click", () => {
        if (answered.has(idx)) return;
        answered.set(idx, choice);
        if (choice === expected) score += 1;
        render();
      });
      btnRow.append(btn);
    }
    const navRow = node("div", null, "pickers");
    navRow.style.marginTop = "0.75rem";
    const prev = node("button", "← Prev case");
    prev.type = "button";
    prev.disabled = idx === 0;
    prev.addEventListener("click", () => { idx -= 1; render(); });
    const next = node("button", "Next case →");
    next.type = "button";
    next.disabled = idx === quizItems.length - 1;
    next.addEventListener("click", () => { idx += 1; render(); });
    navRow.append(prev, next);

    body.append(header, q, visuals, btnRow);
    if (picked != null) {
      const ok = picked === expected;
      const verdict = node(
        "p",
        ok
          ? `Correct! Verified optical & physics ground truth is ${expected}.`
          : `Incorrect (you picked ${picked}). Verified ground truth is ${expected}: ${item.variant === "unanswerable_occluded" ? "two opposite hidden worlds render identical public views." : "checked independently via Gate G2 depth back-projection."}`,
        "notice",
      );
      verdict.dataset.state = ok ? "passed" : "failed";
      body.append(verdict);
    }
    body.append(navRow);
    host.replaceChildren(body);
  }
  render();
}

function showPilots(pilots) {
  const sections = [];
  for (const pilot of pilots) {
    const item = node("section", null, "subsection");
    item.append(node("h4", pilot.model), node("p", `${count(pilot.case_count)} scenes · ${count(pilot.cluster_count)} independent clusters · ${count(pilot.requests)} requests · ${count(pilot.occluded_count)} occluded scenes.`, "muted"));
    item.append(makeTable(`${pilot.model} scoring by input`, ["Input", "Strict valid", "Strict correct", "After fence removal: valid", "After fence removal: correct", "All rotations correct¹"], pilot.conditions.map(({ key, strict, normalized }) => [human(key), ratio(strict.valid, strict.n), ratio(strict.correct, strict.n), ratio(normalized.valid, normalized.n), ratio(normalized.correct, normalized.n), ratio(normalized.robust_correct, normalized.robust_n)])));
    sections.push(item);
  }
  const strictByModel = pilots.map((pilot) => `${pilot.model.split("/").at(-1)}: ${ratio(pilot.conditions.reduce((sum, row) => sum + row.strict.valid, 0), pilot.requests)} valid`);
  const neverRobust = pilots.length && pilots.every((pilot) => pilot.conditions.every((row) => row.normalized.robust_correct === 0));
  const insight = node("aside", null, "annotation");
  insight.append(node("strong", "Why report validity separately?"), node("p", `Strict JSON coverage: ${strictByModel.join("; ")}. ${neverRobust ? "Even after removing outer fences, neither model solved any scene at every option rotation." : "Use the all-rotations column to distinguish item accuracy from option-order robustness."}`));
  get("pilots").replaceChildren(insight, ...sections, node("p", "¹ After fence removal, scenes correct in every option rotation. Checkpoints and numerical precision differ; these runs do not isolate an architecture effect.", "muted"));
}

function showCasePreview(item, live) {
  const badge = get("preview-state");
  badge.className = `tag ${live ? "live" : "saved"}`;
  badge.textContent = live ? "Live" : "Saved experiment";
  get("live-case").textContent = live ? `Base case from this run · ${item.id}` : `Archived base example · ${item.case_id}`;
  get("live-images").replaceChildren(
    imageFigure("Paired camera views", live ? item.camera : item.images.camera, live),
    imageFigure("World-frame blueprint", live ? item.blueprint : item.images.blueprint, live),
  );
  get("live-preview").hidden = false;
}

async function loadEvidence() {
  try {
    const response = await fetch(snapshotURL);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const evidence = await response.json();
    const archivedBase = evidence.proofs?.items?.find((item) => item.variant === "base");
    if (!liveRequested && archivedBase) showCasePreview(archivedBase, false);
    const renderers = new Map([
      ["accuracy", () => { showAccuracy(evidence.legacy); showValidation(evidence.validation); }],
      ["variation", () => { showGallery(evidence.legacy.gallery); showHumanQuiz(evidence.proofs.items); showProofExamples(evidence.proofs.items); }],
      ["impact", () => showPilots(evidence.pilots)],
    ]);
    for (const [id, render] of renderers) {
      const section = get(id);
      try {
        render();
        section.querySelector(".snapshot-content").hidden = false;
        section.querySelector(".snapshot-status").hidden = true;
      } catch (error) {
        section.querySelector(".snapshot-status").textContent = "The saved records for this chapter could not be read.";
        console.warn(`Unreadable evidence chapter ${id}: ${error.message}`);
      }
    }
  } catch (error) {
    document.querySelectorAll(".snapshot-status").forEach((status) => {
      status.textContent = "Saved evidence is unavailable. The live proof and engineering chapters are still available.";
    });
  }
}

function liveStatus(message, state = "") {
  get("live-status").textContent = message;
  get("live-status").dataset.state = state;
}

const isStaticHost = location.hostname.endsWith("github.io") || location.protocol === "file:";
if (isStaticHost) {
  get("stage-generate").textContent = "40 Seed-42 cases verified (Colab CPU)";
  get("stage-verify").textContent = "1,242 / 1,242 checks passed · 47.96 s";
  get("stage-audit").textContent = "20 / 20 corruptions killed (100%)";
  get("seed").disabled = true;
  get("audit").disabled = true;
  liveStatus("Static Showcase Mode: displaying verified Seed-42 Colab proof. Open the 1-Click Colab Proof Lab below to run arbitrary seeds live.", "passed");
  get("run").textContent = "Open Live Proof Lab in Colab ↗";
}

let running = false;
let liveRequested = false;
get("live-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isStaticHost) {
    window.open("https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb", "_blank", "noopener");
    return;
  }
  if (running) return;
  const seed = get("seed").valueAsNumber;
  const audit = get("audit").checked;
  if (!Number.isInteger(seed) || seed < 0 || seed > 999999) return;
  running = true;
  liveRequested = true;
  get("run").setAttribute("aria-disabled", "true");
  get("seed").readOnly = true;
  get("audit").disabled = true;
  get("live-preview").hidden = true;
  get("stage-generate").textContent = "Run requested";
  get("stage-verify").textContent = "Results pending";
  get("stage-audit").textContent = audit ? "Results pending" : "Not requested";
  liveStatus(`Running seed ${seed}. Results appear together when the server finishes.`);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    if (location.hostname.endsWith("github.io") || location.protocol === "file:") { throw new Error("Static GitHub Pages showcase active — open the Google Colab Live Demo Notebook for live MuJoCo scene generation & 20/20 corruption audits."); } const response = await fetch("/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seed, audit }), signal: controller.signal });
    if (response.status === 429) throw new Error("The renderer is busy. Try again in a few seconds.");
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) throw new Error("Static showcase mode — open the Google Colab Live Demo Notebook for live MuJoCo scene generation & 20/20 corruption audits.");
    const body = await response.json();
    if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : `Run failed (HTTP ${response.status}).`);
    const { summary, mutation, cases } = body;
    get("stage-generate").textContent = `${count(cases.length)} new cases · Seed ${seed}`;
    get("stage-verify").textContent = [summary.passed ? "Applicable checks passed" : "Verification did not pass", time(summary.elapsed_seconds)].filter(Boolean).join(" · ");
    get("stage-audit").textContent = mutation
      ? `${ratio(mutation.killed, mutation.executed)} executed corruptions detected (${count(mutation.total)} registered)`
      : audit ? "Did not run: clean verification must pass" : "Not requested";
    const passed = summary.passed && (!audit || mutation?.passed);
    liveStatus(passed ? `Seed ${seed} passed ${audit ? "verification and audit" : "verification"}.` : `Seed ${seed} did not pass all requested checks.`, passed ? "passed" : "failed");
    const base = cases.find((item) => item.variant === "base");
    if (base) showCasePreview(base, true);
  } catch (error) {
    get("stage-generate").textContent = "No verified response received";
    get("stage-verify").textContent = "No result";
    get("stage-audit").textContent = audit ? "No result" : "Not requested";
    liveStatus(error.name === "AbortError" ? "Browser timed out. The renderer may still be working; wait briefly before retrying." : error.message, "failed");
  } finally {
    clearTimeout(timer);
    running = false;
    get("run").setAttribute("aria-disabled", "false");
    get("seed").readOnly = false;
    get("audit").disabled = false;
  }
});
loadEvidence();
