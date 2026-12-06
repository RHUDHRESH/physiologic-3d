"use strict";

const get = (id) => document.getElementById(id);
const form = get("run-form");
const seedInput = get("seed");
const variantNames = new Map([
  ["base", "Base"],
  ["critical_flip", "Critical flip"],
  ["nuisance_keep", "Nuisance keep"],
  ["unanswerable_occluded", "Occluded"],
]);
const gateNames = {
  G1: "Physics replay", G2: "Optical evidence", G3: "Visibility", G4: "Margins",
  G5: "Blind baseline scope", G6: "Triplet & pack integrity", G7: "Mutation execution",
};
const stateNames = {
  pass: "passed", reject: "rejected", not_applicable: "not applicable", unavailable: "unavailable",
};
const timeoutMs = 90_000;
let current = null;
let selected = 0;
let pending = false;

function node(tag, value) {
  const element = document.createElement(tag);
  element.textContent = value;
  return element;
}

function setStatus(message, state = "") {
  get("status").textContent = message;
  get("status").dataset.state = state;
}

function setError(message = "") {
  get("error").textContent = message;
  get("error").hidden = !message;
}

function revealAnswer(show) {
  get("answer").hidden = !show;
  get("reveal").setAttribute("aria-expanded", String(show));
  get("reveal").textContent = show ? "Hide reference answer" : "Reveal reference answer";
  const item = current.cases[selected];
  get("answer-value").textContent = show ? item.answer : "";
  get("notes").textContent = show ? item.notes : "";
}

function isPng(source) {
  return typeof source === "string" && /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(source);
}

function showImage(id, source) {
  const image = get(id);
  const valid = isPng(source);
  get(`${id}-error`).hidden = valid;
  get(`zoom-${id}`).hidden = !valid;
  image.hidden = !valid;
  if (valid) image.src = source;
  else image.removeAttribute("src");
}

function showMeasurements(item) {
  const {margin_mm: mm, margin_px: px, visible_pixels: counts} = item.measurements ?? {};
  const values = [
    ["Reconstructed separation", Number.isFinite(mm) ? `${mm.toFixed(2)} mm` : "Not applicable or unavailable"],
    ["Image centroid separation", Number.isFinite(px) ? `${px.toFixed(1)} px` : "Not applicable or unavailable"],
  ];
  get("optical-margins").replaceChildren(...values.flatMap(([label, value]) => [node("dt", label), node("dd", value)]));
  get("visible-pixels").replaceChildren(...[["exo", "Exocentric"], ["wrist", "Wrist"]].map(([view, label]) => {
    const row = node("tr", "");
    const header = node("th", label);
    header.scope = "row";
    row.append(header, ...["A", "B"].map((marker) => node("td", counts?.[view]?.[marker]?.toLocaleString() ?? "Unavailable")));
    return row;
  }));
}

function showComparison(reveal) {
  const type = get("comparison-view").value === "blueprint" ? "blueprint" : "camera";
  const toggle = get("compare-reveal");
  toggle.setAttribute("aria-pressed", String(reveal));
  toggle.textContent = reveal ? "Hide comparison answers" : "Reveal comparison answers";
  get("comparison-grid").replaceChildren(...current.cases.map((item) => {
    const label = variantNames.get(item.variant) ?? item.variant;
    const figure = node("figure", "");
    const caption = node("figcaption", "");
    caption.append(node("strong", label));
    if (reveal) caption.append(node("span", item.answer));
    if (isPng(item[type])) {
      const picture = node("img", "");
      picture.alt = `${label}: ${type === "blueprint" ? "top and side projections" : "paired camera views"}`;
      picture.width = 1024;
      picture.height = 512;
      picture.loading = "lazy";
      picture.src = item[type];
      figure.append(caption, picture);
    } else figure.append(caption, node("p", "View unavailable"));
    if (reveal) figure.append(node("p", item.notes));
    return figure;
  }));
}

function selectCase(index) {
  selected = index;
  const item = current.cases[index];
  for (const [i, control] of Array.from(get("cases").children).entries()) {
    control.setAttribute("aria-pressed", String(i === index));
  }
  revealAnswer(false);
  get("case-id").textContent = item.id;
  get("question").textContent = item.question;
  get("choices").replaceChildren(...item.choices.map((choice) => node("li", choice)));
  showImage("camera", item.camera);
  showImage("blueprint", item.blueprint);
  showMeasurements(item);
}

function showCases(variant) {
  const group = get("cases");
  group.replaceChildren(...current.cases.map((item, i) => {
    const control = node("button", variantNames.get(item.variant) ?? item.variant);
    control.type = "button";
    control.setAttribute("aria-controls", "case-detail");
    control.addEventListener("click", () => selectCase(i));
    return control;
  }));
  const index = current.cases.findIndex((item) => item.variant === variant);
  selectCase(index < 0 ? 0 : index);
}

function duration(seconds) {
  return Number.isFinite(seconds) ? ` · ${seconds.toFixed(2)} s` : "";
}

function showVerification(audited) {
  const { seed, summary, mutation } = current;
  const result = get("summary");
  result.classList.add("outcome");
  result.dataset.state = summary.passed ? "passed" : "failed";
  result.textContent = `${summary.passed ? "Applicable checks passed" : "Verification did not pass"} · Seed ${seed} · ${summary.cases} cases${duration(summary.elapsed_seconds)}`;
  get("gates").replaceChildren(...Object.entries(summary.gates).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).flatMap(([gate, counts]) => {
    const label = gateNames[gate] ? `${gate} · ${gateNames[gate]}` : gate;
    const tally = Object.entries(counts).map(([key, count]) => `${count} ${stateNames[key] ?? key}`).join(" · ");
    return [node("dt", label), node("dd", tally)];
  }));
  get("mutation").hidden = !mutation && !audited;
  get("mutation-detail").hidden = !mutation?.mutations?.length;
  get("mutation-detail").open = false;
  const mutationResult = get("mutation-summary");
  mutationResult.classList.add("outcome");
  mutationResult.dataset.state = mutation?.passed ? "passed" : "failed";
  mutationResult.textContent = mutation
    ? `${mutation.passed ? "Audit passed" : "Audit did not pass"} · ${mutation.killed} of ${mutation.executed} executed corruptions detected (${mutation.total} registered)${duration(mutation.elapsed_seconds)}`
    : "Audit did not run. The clean pack must pass first.";
  get("mutation-rows").replaceChildren(...(mutation?.mutations ?? []).map((row) =>
    node("li", `${row.killed ? "Detected" : "Not detected"} · ${row.mutant} · Expected: ${row.expected_gate}`)));
}

function setPending(isPending) {
  pending = isPending;
  seedInput.readOnly = isPending;
  for (const id of ["generate", "audit"]) get(id).setAttribute("aria-disabled", String(isPending));
}

function serverError(response, body) {
  const detail = body?.detail;
  if (response.status === 429) return "The renderer is busy. Wait a few seconds and try again.";
  if ([408, 504].includes(response.status)) return "The server timed out. Wait briefly before trying again.";
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail)) return detail.map((issue) => issue.msg).filter(Boolean).join("; ") || "The server rejected the input.";
  return `The server could not complete this request (HTTP ${response.status}).`;
}

async function run(seed, audit) {
  if (pending) return;
  setPending(true);
  setError();
  const isReplay = !audit && current?.seed === seed;
  const preferred = audit ? current.cases[selected].variant : "base";
  const shown = current ? ` Still showing seed ${current.seed}.` : "";
  setStatus(`${audit ? "Replaying and auditing" : isReplay ? "Regenerating and verifying" : "Generating and verifying"} seed ${seed}…${shown}`, "pending");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let returnFocus = false;
  try {
    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seed, audit }),
      signal: controller.signal,
    });
    const body = await response.json().catch((error) => {
      if (error.name === "AbortError") throw error;
      return null;
    });
    if (!response.ok) throw new Error(serverError(response, body));
    if (body?.seed !== seed || !Array.isArray(body.cases) || !body.cases.length || !body.summary?.gates) {
      throw new Error("The server returned an incomplete scene set.");
    }
    returnFocus = get("cases").contains(document.activeElement);
    current = body;
    showCases(preferred);
    showComparison(false);
    showVerification(audit);
    get("empty").hidden = true;
    get("results").hidden = false;
    const passed = body.summary.passed && (!audit || body.mutation?.passed);
    setStatus(`Seed ${body.seed} · ${body.summary.cases} cases · ${passed ? (audit ? "Verification and audit passed" : "Verification passed") : (audit ? "Verification or audit did not pass" : "Verification did not pass")}`, passed ? "passed" : "failed");
  } catch (error) {
    setStatus(`${audit ? "Audit" : "Generation"} did not complete for seed ${seed}.${shown}`, "failed");
    setError(error.name === "AbortError"
      ? "The browser timed out waiting for the server. The renderer may still be working; wait briefly before retrying."
      : error instanceof TypeError ? "Could not reach the server. Check the connection and retry." : error.message);
  } finally {
    clearTimeout(timer);
    setPending(false);
    if (returnFocus) get("cases").children[selected].focus();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (pending) return;
  if (!seedInput.validity.valid || !Number.isInteger(seedInput.valueAsNumber)) {
    seedInput.setAttribute("aria-invalid", "true");
    setError("Enter a whole-number seed from 0 to 999999.");
    seedInput.focus();
    return;
  }
  seedInput.removeAttribute("aria-invalid");
  run(seedInput.valueAsNumber, false);
});
seedInput.addEventListener("input", () => {
  if (seedInput.hasAttribute("aria-invalid")) setError();
  seedInput.removeAttribute("aria-invalid");
});
get("audit").addEventListener("click", () => { if (current) run(current.seed, true); });
get("reveal").addEventListener("click", () => revealAnswer(get("answer").hidden));
get("download-run").addEventListener("click", () => {
  if (!current) return;
  const {seed, summary, mutation, cases} = current;
  const report = {schema_version: 1, kind: "live_geometric_validation_not_model_scoring", seed, summary, mutation,
    cases: cases.map(({id, variant, question, choices, answer, notes, measurements}) =>
      ({id, variant, question, choices, answer, notes, measurements}))};
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2) + "\n"], {type: "application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = `physiologic-seed-${seed}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const comparisonReveal = get("compare-reveal");
comparisonReveal.addEventListener("click", () => showComparison(comparisonReveal.getAttribute("aria-pressed") !== "true"));
get("comparison-view").addEventListener("change", () => showComparison(comparisonReveal.getAttribute("aria-pressed") === "true"));
const dialog = get("observation-dialog");
get("close-observation").addEventListener("click", () => dialog.close());
for (const [id, title] of [["camera", "Camera views"], ["blueprint", "Blueprint"]]) {
  const image = get(id);
  const zoom = get(`zoom-${id}`);
  image.addEventListener("error", () => {
    image.hidden = true;
    zoom.hidden = true;
    get(`${id}-error`).hidden = false;
  });
  zoom.addEventListener("click", () => {
    get("observation-title").textContent = title;
    get("observation-image").src = image.src;
    get("observation-image").alt = image.alt;
    dialog.showModal();
    dialog.querySelector(".observation-scroll").scrollTo(0, 0);
  });
}
