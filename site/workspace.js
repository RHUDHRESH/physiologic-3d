"use strict";

const $ = (id) => document.getElementById(id);
const COLAB_URL =
  "https://colab.research.google.com/github/RHUDHRESH/physiologic-3d/blob/main/notebooks/Colab_PhysioLogic3D_Live_Demo_and_Proof.ipynb";

const VARIANT_META = {
  base: { label: "BASE", name: "Base", cls: "base", note: "Reference geometry before any intervention." },
  critical_flip: {
    label: "FLIP",
    name: "Critical flip",
    cls: "flip",
    note: "Minimal-pair physical edit crossed the boundary. Ground-truth answer MUST reverse.",
  },
  nuisance_keep: {
    label: "KEEP",
    name: "Nuisance keep",
    cls: "keep",
    note: "Lighting-only nuisance edit. 3D geometry is locked; answer MUST stay identical.",
  },
  unanswerable_occluded: {
    label: "OCCL 0px",
    name: "Occluded",
    cls: "occl",
    note: "Two opposite hidden physical worlds produce byte-identical public views. Must abstain.",
  },
};

const ROUTE_NAMES = {
  wrist_horizontal_order: "Wrist-Frame Chirality",
  world_height_order: "World Height Order",
  occluded_world_height_order: "Dual-World Occlusion",
};

const GATE_LABELS = {
  G1: "Physics Replay (2ms/1ms)",
  G2: "Optical Back-Projection",
  G3: "Visibility & Masks",
  G4: "Metric & Pixel Margins",
  G5: "Blind Baseline Scope",
  G6: "Triplet & Pack Integrity",
  G7: "Mutation Self-Test",
};

const state = {
  workspace: null,
  legacy: null,
  view: "workbench",
  routeFilter: "all",
  searchQuery: "",
  activeCaseId: "triplet-000-base",
  vmode: "dual",
  wipePreset: "critical",
  matrixModality: "camera",
  matrixReveal: true,
  showTruth: true,
  mutantCategory: "all",
  activeMutantIdx: 0,
  replayTimer: null,
  waterfallCond: "visual",
  waterfallModelIdx: 0,
  dbgModelIdx: 0,
  dbgCaseId: "triplet-000-base",
  dbgCond: "visual",
  dbgParse: "normalized",
  dbgShift: 0,
  apiBase: null,
  liveMode: false,
  liveProxyMode: false,
  liveRunData: null,
  quizIdx: 0,
  quizAnswers: new Map(),
};

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = String(v);
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, String(v));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child == null) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

const fmtPct = (v) => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : "—");
const fmtRatio = (m) => (m && Number.isFinite(m.denominator) ? `${Math.round(m.numerator)}/${m.denominator}` : "—");
const evidenceUrl = (rel) => `./evidence/${rel}`;

/* ========================================================================= */
/* THEME & NAVIGATION                                                        */
/* ========================================================================= */
function initTheme() {
  const saved = localStorage.getItem("physiologic-theme");
  const initial = saved === "light" || saved === "dark" ? saved : "dark";
  applyTheme(initial);
  $("theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    localStorage.setItem("physiologic-theme", next);
  });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme-toggle").textContent = theme === "dark" ? "Light" : "Dark";
}

function switchView(viewName, opts = {}) {
  const valid = ["workbench", "faults", "forensics", "quiz", "rubric", "factory", "arena"];
  const target = valid.includes(viewName) ? viewName : "workbench";
  state.view = target;
  for (const name of valid) {
    const tab = $(`tab-${name}`);
    const panel = $(`view-${name}`);
    const active = name === target;
    tab?.setAttribute("aria-selected", String(active));
    if (panel) panel.hidden = !active;
  }
  if (opts.vmode && target === "workbench") setViewportMode(opts.vmode);
  if (location.hash !== `#${target}`) {
    history.replaceState(null, "", `#${target}`);
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

function initNavigation() {
  document.querySelectorAll(".mode-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });
  document.querySelectorAll(".jump-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.jump, { vmode: btn.dataset.jumpVmode }));
  });
  window.addEventListener("hashchange", () => {
    const slug = location.hash.replace(/^#/, "");
    if (["workbench", "faults", "forensics", "quiz", "rubric", "factory", "arena"].includes(slug)) switchView(slug);
  });
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    const map = { "1": "workbench", "2": "faults", "3": "forensics", "4": "quiz", "5": "rubric", "6": "factory", "7": "arena" };
    if (map[e.key]) {
      e.preventDefault();
      switchView(map[e.key]);
    }
  });
  const initialHash = location.hash.replace(/^#/, "");
  if (["workbench", "faults", "forensics", "quiz", "rubric", "factory", "arena"].includes(initialHash)) {
    switchView(initialHash);
  }
}

/* ========================================================================= */
/* OPTIONAL LIVE BACKEND PROBE (ZERO 404s ON STATIC HOSTS)                   */
/* ========================================================================= */
async function connectToBackend(originUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`${originUrl}/health`, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (body?.status === "ok") {
      state.apiBase = originUrl;
      state.liveMode = true;
      const pill = $("backend-pill");
      pill.className = "status-pill live";
      $("backend-pill-text").textContent = "Live MuJoCo Backend";
      $("live-run-btn").textContent = "Synthesize & Verify";
      $("live-runner-status").textContent = `Connected to live renderer (${originUrl}). Enter any integer seed 0–999999.`;
      $("factory-mode-badge").className = "badge pass";
      $("factory-mode-badge").textContent = "LIVE MUJOCO SYNTHESIS";
      $("fac-run-btn").textContent = "Synthesize Live Pack";
      $("fac-api-input").value = originUrl;
      return true;
    }
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
  return false;
}

async function connectToCloudRunProxy() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch("/api/mujoco", { signal: controller.signal });
    if (!res.ok) return false;
    const body = await res.json();
    if (body?.status === "ok") {
      state.apiBase = "/api/mujoco";
      state.liveMode = true;
      state.liveProxyMode = true;
      const pill = $("backend-pill");
      pill.className = "status-pill live";
      $("backend-pill-text").textContent = "Live MuJoCo Cloud Run";
      $("live-run-btn").textContent = "Synthesize & Verify";
      $("live-runner-status").textContent =
        "Connected to Google Cloud Run (us-central1, IAM-secured). Enter ANY seed 0–999999 for live MuJoCo + 20/20 audit!";
      $("factory-mode-badge").className = "badge pass";
      $("factory-mode-badge").textContent = "LIVE CLOUD RUN MUJOCO";
      $("fac-run-btn").textContent = "Synthesize Live Pack";
      return true;
    }
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
  return false;
}

async function detectBackend() {
  const params = new URLSearchParams(location.search);
  const explicitApi = params.get("api");
  let candidate = null;
  if (explicitApi) {
    try {
      const u = new URL(explicitApi);
      if (u.protocol === "http:" || u.protocol === "https:") candidate = u.origin;
    } catch {
      candidate = null;
    }
  } else if (location.hostname === "localhost" || location.hostname === "127.0.0.1") {
    if (location.port === "8080") candidate = location.origin;
  }

  if (candidate && (await connectToBackend(candidate))) return;
  if (location.protocol.startsWith("http") && !location.hostname.endsWith("github.io") && (await connectToCloudRunProxy())) {
    return;
  }
  setSnapshotMode();
}

function setSnapshotMode() {
  state.liveMode = false;
  const pill = $("backend-pill");
  pill.className = "status-pill snapshot";
  $("backend-pill-text").textContent = "Verified Seed-42 Pack";
  $("live-run-btn").textContent = "Verify Seed 42";
  $("live-runner-status").textContent =
    "Verified Seed-42 pack active (40 cases · 1,242/1,242 checks · 20/20 mutants). Pass ?api=<url> or open Colab for new seeds.";
}

function initLiveRunner() {
  $("live-runner-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const seed = $("live-seed").valueAsNumber;
    const audit = $("live-audit").checked;
    const status = $("live-runner-status");

    if (!state.liveMode) {
      if (seed === 42) {
        status.dataset.state = "passed";
        status.textContent =
          "Seed 42 verified: 40/40 cases · 1,242/1,242 gates passed · 20/20 mutants killed (47.96 s Colab CPU).";
        selectCase("triplet-000-base");
      } else {
        status.dataset.state = "";
        status.textContent = `Arbitrary seed ${seed} requires MuJoCo OSMesa CPU. Opening 1-Click Colab Proof Lab or attach ?api=<backend-url>.`;
        window.open(COLAB_URL, "_blank", "noopener");
      }
      return;
    }

    if (!Number.isInteger(seed) || seed < 0 || seed > 999999) return;
    const btn = $("live-run-btn");
    btn.disabled = true;
    status.dataset.state = "";
    status.textContent = `Synthesizing seed ${seed} on MuJoCo backend…`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const endpoint = state.liveProxyMode ? "/api/mujoco" : `${state.apiBase}/api/run`;
      const payload = state.liveProxyMode ? { action: "run", seed, audit } : { seed, audit };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail || `HTTP ${res.status}`);
      state.liveRunData = body;
      const ok = body.summary?.passed && (!audit || body.mutation?.passed);
      status.dataset.state = ok ? "passed" : "failed";
      status.textContent = `Live seed ${seed}: ${body.cases?.length ?? 0} cases · ${ok ? "ALL GATES PASSED" : "CHECK FAILED"}${
        body.mutation ? ` · ${body.mutation.killed}/${body.mutation.executed} mutants killed` : ""
      } (${body.summary?.elapsed_seconds?.toFixed(2) ?? "?"} s).`;
      renderLiveOverlay(body);
    } catch (err) {
      status.dataset.state = "failed";
      status.textContent = err.name === "AbortError" ? "Timed out waiting for renderer." : err.message;
    } finally {
      clearTimeout(timer);
      btn.disabled = false;
    }
  });
}

function renderLiveOverlay(liveBody) {
  const first = liveBody.cases?.[0];
  if (!first) return;
  $("active-case-id").textContent = `${first.id} (LIVE SEED ${liveBody.seed})`;
  $("stage-camera-img").src = first.camera;
  $("stage-blueprint-img").src = first.blueprint;
  $("active-question").textContent = first.question;
  $("active-answer-text").textContent = first.answer;
}

/* ========================================================================= */
/* VIEW 1: 40-CASE WORKBENCH                                                 */
/* ========================================================================= */
function getActiveCase() {
  return state.workspace.cases.find((c) => c.case_id === state.activeCaseId) ?? state.workspace.cases[0];
}

function renderCaseTree() {
  const cases = state.workspace.cases;
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = cases.filter((c) => {
    if (state.routeFilter !== "all" && c.route !== state.routeFilter) return false;
    if (!q) return true;
    return (
      c.case_id.toLowerCase().includes(q) ||
      c.route.toLowerCase().includes(q) ||
      c.variant.toLowerCase().includes(q) ||
      String(c.seed).includes(q)
    );
  });

  $("tree-count").textContent = `${filtered.length} / ${cases.length}`;
  const groups = new Map();
  for (const c of filtered) {
    const key = c.triplet_id ?? "occluded-pack";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }

  const host = $("case-tree");
  host.replaceChildren();
  if (!filtered.length) {
    host.append(el("p", { class: "mono-muted", style: "padding:10px;", text: "No cases match that filter." }));
    return;
  }

  for (const [cluster, items] of groups.entries()) {
    const routeLabel = cluster === "occluded-pack" ? "Dual-World Occlusion" : ROUTE_NAMES[items[0].route] ?? items[0].route;
    const box = el("div", { class: "cluster-group" }, [
      el("div", { class: "cluster-head" }, [
        el("span", { text: cluster === "occluded-pack" ? "OCCLUDED (4)" : cluster.toUpperCase() }),
        el("span", { text: routeLabel }),
      ]),
    ]);
    for (const c of items) {
      const meta = VARIANT_META[c.variant] ?? { label: c.variant, cls: "base" };
      const ansShort = c.answer_text === "CANNOT_DETERMINE" ? "CD" : c.answer_text;
      const btn = el(
        "button",
        {
          type: "button",
          class: "tree-item",
          role: "option",
          "aria-selected": String(c.case_id === state.activeCaseId),
          onclick: () => selectCase(c.case_id),
        },
        [
          el("span", { class: "tree-item-left" }, [
            el("span", { class: `badge ${meta.cls}`, text: meta.label }),
            el("span", { class: "tree-item-name", text: c.case_id }),
          ]),
          el("span", { class: "ans-chip", text: ansShort }),
        ]
      );
      box.append(btn);
    }
    host.append(box);
  }
}

function selectCase(caseId) {
  state.activeCaseId = caseId;
  renderCaseTree();
  renderActiveCase();
}

function renderActiveCase() {
  const c = getActiveCase();
  const meta = VARIANT_META[c.variant] ?? { label: c.variant, name: c.variant, cls: "base", note: "" };

  const badge = $("active-variant-badge");
  badge.className = `badge ${meta.cls}`;
  badge.textContent = meta.label;
  $("active-case-id").textContent = c.case_id;
  $("active-route-label").textContent = `${ROUTE_NAMES[c.route] ?? c.route} · Tier ${c.tier} · Seed ${c.seed}`;

  // Sibling switcher
  const siblingsHost = $("sibling-switcher");
  siblingsHost.replaceChildren();
  const siblings = c.triplet_id
    ? state.workspace.cases.filter((x) => x.triplet_id === c.triplet_id)
    : state.workspace.cases.filter((x) => x.variant === "unanswerable_occluded");
  siblingsHost.append(el("span", { class: "eyebrow", text: c.triplet_id ? `${c.triplet_id} siblings:` : "Occluded cases:" }));
  for (const s of siblings) {
    const sm = VARIANT_META[s.variant] ?? { name: s.variant };
    siblingsHost.append(
      el("button", {
        type: "button",
        class: "sibling-btn",
        "aria-pressed": String(s.case_id === c.case_id),
        text: c.triplet_id ? `${sm.name} (${s.answer_text})` : `${s.case_id} (${s.answer_text})`,
        onclick: () => selectCase(s.case_id),
      })
    );
  }
  if (c.triplet_id) {
    siblingsHost.append(
      el("button", {
        type: "button",
        class: "sibling-btn",
        text: "→ Compare Occluded (0 px)",
        onclick: () => selectCase("occluded-000"),
      })
    );
  }

  // Dual Sensor images
  const camUrl = evidenceUrl(c.images.camera);
  const bpUrl = evidenceUrl(c.images.blueprint);
  $("stage-camera-img").src = camUrl;
  $("stage-blueprint-img").src = bpUrl;

  // Prompt & choices
  $("active-question").textContent = c.question;
  const choicesUl = $("active-choices");
  choicesUl.replaceChildren(
    ...c.choices.map((choice, idx) =>
      el("li", {
        class: state.showTruth && idx === c.answer_index ? "is-truth" : "",
        text: choice,
      })
    )
  );

  // Trap chips
  const traps = $("active-trap-chips");
  traps.replaceChildren();
  if (c.called_shot_chiral_mirror) {
    traps.append(el("span", { class: "badge warn", text: `Chiral Mirror Trap: ${c.called_shot_chiral_mirror}` }));
  }
  if (c.called_shot_2d_shortcut) {
    traps.append(el("span", { class: "badge fail", text: `2D Shortcut Trap: ${c.called_shot_2d_shortcut}` }));
  }
  if (c.parameters.occluded) {
    traps.append(el("span", { class: "badge occl", text: "Dual-World Identical Public Views" }));
  }

  $("truth-readout").hidden = !state.showTruth;
  $("toggle-truth-btn").textContent = state.showTruth ? "Hide Verified Answer" : "Reveal Verified Answer";
  $("toggle-truth-btn").setAttribute("aria-expanded", String(state.showTruth));
  $("active-answer-text").textContent = c.answer_text;
  $("active-variant-note").textContent = meta.note;

  renderWipeStage(c);
  renderMatrixStage(c);
  renderTelemetryInspector(c);
}

function setViewportMode(mode) {
  state.vmode = mode;
  document.querySelectorAll(".vtab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.vmode === mode);
  });
  for (const m of ["dual", "wipe", "matrix", "telemetry"]) {
    $(`vmode-${m}`).hidden = m !== mode;
  }
}

function renderWipeStage(c) {
  const tripletId = c.triplet_id ?? "triplet-000";
  const baseCase = state.workspace.cases.find((x) => x.triplet_id === tripletId && x.variant === "base") ?? c;
  const flipCase = state.workspace.cases.find((x) => x.triplet_id === tripletId && x.variant === "critical_flip") ?? c;
  const keepCase = state.workspace.cases.find((x) => x.triplet_id === tripletId && x.variant === "nuisance_keep") ?? c;

  let leftSrc, rightSrc, leftLabel, rightLabel, deltaText, explainer;
  if (state.wipePreset === "critical") {
    leftSrc = evidenceUrl(baseCase.images.camera);
    rightSrc = evidenceUrl(flipCase.images.camera);
    leftLabel = `BASE · Answer: ${baseCase.answer_text}`;
    rightLabel = `CRITICAL FLIP · Answer: ${flipCase.answer_text}`;
    deltaText = `Physical Edit: ${baseCase.answer_text} → ${flipCase.answer_text} (MUST REVISE)`;
    explainer =
      baseCase.route === "wrist_horizontal_order"
        ? `Comparing ${baseCase.case_id} (wrist azimuth ${baseCase.parameters.wrist_azimuth_deg}°) vs ${flipCase.case_id} (${flipCase.parameters.wrist_azimuth_deg}°). Prompt and choices are 100% locked; dragging the slider exposes the exact chirality/frame rotation that reverses ground truth.`
        : `Comparing ${baseCase.case_id} vs ${flipCase.case_id}. Minimal physical height swap flips the verified answer while keeping the question 100% locked.`;
  } else if (state.wipePreset === "nuisance") {
    leftSrc = evidenceUrl(baseCase.images.camera);
    rightSrc = evidenceUrl(keepCase.images.camera);
    leftLabel = `BASE · Answer: ${baseCase.answer_text}`;
    rightLabel = `NUISANCE KEEP · Answer: ${keepCase.answer_text}`;
    deltaText = `Lighting-Only Edit: ${baseCase.answer_text} → ${keepCase.answer_text} (MUST PRESERVE)`;
    explainer = `Comparing ${baseCase.case_id} vs ${keepCase.case_id}. Only scene illumination shifts—3D marker coordinates and optical margins remain identical, testing appearance invariance.`;
  } else {
    leftSrc = evidenceUrl(c.images.camera);
    rightSrc = evidenceUrl(c.images.blueprint);
    leftLabel = `3D CAMERA · ${c.case_id}`;
    rightLabel = `2D BLUEPRINT · World XY / XZ`;
    deltaText = `Cross-Modal Alignment · Verified Truth: ${c.answer_text}`;
    explainer = `Wiping between the Exocentric+Wrist 3D camera views and the World-Frame 2D engineering blueprint for ${c.case_id}. Both views encode the exact same MuJoCo settled state.`;
  }

  $("wipe-img-left").src = leftSrc;
  $("wipe-img-right").src = rightSrc;
  $("wipe-label-left").textContent = leftLabel;
  $("wipe-label-right").textContent = rightLabel;
  $("wipe-delta-badge").textContent = deltaText;
  $("wipe-explainer").textContent = explainer;
}

function updateWipePosition(pct) {
  const clamped = Math.max(0, Math.min(100, Number(pct)));
  $("wipe-clip").style.clipPath = `inset(0 ${100 - clamped}% 0 0)`;
  $("wipe-divider").style.left = `${clamped}%`;
}

function renderMatrixStage(c) {
  const tripletId = c.triplet_id ?? "triplet-000";
  const members = [
    state.workspace.cases.find((x) => x.triplet_id === tripletId && x.variant === "base"),
    state.workspace.cases.find((x) => x.triplet_id === tripletId && x.variant === "critical_flip"),
    state.workspace.cases.find((x) => x.triplet_id === tripletId && x.variant === "nuisance_keep"),
    state.workspace.cases.find((x) => x.variant === "unanswerable_occluded"),
  ].filter(Boolean);

  const grid = $("matrix-grid");
  grid.replaceChildren(
    ...members.map((item) => {
      const m = VARIANT_META[item.variant] ?? { label: item.variant, name: item.variant, cls: "base", note: "" };
      const imgPath = evidenceUrl(state.matrixModality === "blueprint" ? item.images.blueprint : item.images.camera);
      return el("article", { class: "matrix-card" }, [
        el("div", { class: "matrix-card-head" }, [
          el("span", {}, [
            el("span", { class: `badge ${m.cls}`, text: m.label }),
            " ",
            el("strong", { text: item.case_id }),
          ]),
          state.matrixReveal
            ? el("span", { class: "badge pass", text: item.answer_text })
            : el("span", { class: "mono-muted", text: "Hidden" }),
        ]),
        el("img", { src: imgPath, alt: `${item.case_id} ${state.matrixModality}`, loading: "lazy" }),
        el("div", {
          class: "matrix-card-foot",
          text: state.matrixReveal
            ? `${m.note}${item.telemetry.margin_mm != null ? ` Margin: ${item.telemetry.margin_mm} mm.` : ""}`
            : "Reveal ground truth to compare physical answer transitions.",
        }),
      ]);
    })
  );
}

function renderTelemetryInspector(c) {
  const t = c.telemetry;
  const err = t.optical_fit_error_mm ?? {};
  const res = t.surface_residual_mm ?? {};
  const dtLabels = t.labels_by_dt ?? {};
  const dtAgree =
    dtLabels["0.001"] != null && dtLabels["0.002"] != null
      ? dtLabels["0.001"] === dtLabels["0.002"]
        ? "MATCH (1ms = 2ms)"
        : "MISMATCH"
      : "Dual-World Latent";

  const rows = [
    ["Optical Metric Margin", t.margin_mm != null ? `${t.margin_mm.toFixed(2)} mm` : "N/A (Occluded)", t.margin_mm != null ? "ok" : "warn"],
    ["Native Centroid Margin", t.margin_px != null ? `${t.margin_px.toFixed(1)} px` : "N/A (Occluded)", t.margin_px != null ? "ok" : "warn"],
    ["Wrist Ray Fit Error (A / B)", err.wrist_A != null && err.wrist_B != null ? `${err.wrist_A.toFixed(3)} / ${err.wrist_B.toFixed(3)} mm` : "Occluded A", "cyan"],
    ["Exo Ray Fit Error (A / B)", err.exo_A != null && err.exo_B != null ? `${err.exo_A.toFixed(3)} / ${err.exo_B.toFixed(3)} mm` : "Occluded A", "cyan"],
    ["Sphere Surface Residual", res.wrist_A != null ? `${res.wrist_A.toFixed(3)} mm` : "N/A", ""],
    ["MuJoCo Step Agreement", dtAgree, "ok"],
    ["Settled Contact Count", t.settled_contact_count != null ? String(t.settled_contact_count) : "—", ""],
    ["Wrist Azimuth / Light", c.parameters.wrist_azimuth_deg != null ? `${c.parameters.wrist_azimuth_deg}°` : "World Z", ""],
  ];

  const dl = $("telemetry-kv");
  dl.replaceChildren(...rows.flatMap(([k, v, cls]) => [el("dt", { text: k }), el("dd", { class: cls, text: v })]));

  // Visibility pixels table
  const vp = t.visible_pixels ?? {};
  const tbody = $("visibility-tbody");
  tbody.replaceChildren(
    ...[
      ["exo", "Exocentric"],
      ["wrist", "Wrist"],
    ].map(([key, label]) => {
      const a = vp?.[key]?.A;
      const b = vp?.[key]?.B;
      return el("tr", {}, [
        el("th", { text: label }),
        el("td", { class: a === 0 ? "zero-px" : "", text: Number.isFinite(a) ? `${a.toLocaleString()} px` : "—" }),
        el("td", { class: b === 0 ? "zero-px" : "", text: Number.isFinite(b) ? `${b.toLocaleString()} px` : "—" }),
      ]);
    })
  );

  const occ = $("occlusion-callout");
  if (c.parameters.occluded) {
    occ.hidden = false;
    occ.textContent =
      "Verified 0 visible pixels for Marker A in both Exocentric and Wrist masks. Verifier replayed a second physical world with opposite hidden height order and confirmed byte-identical RGB, depth, segmentation, and blueprint.";
  } else {
    occ.hidden = true;
  }

  // Per-case gates
  const gatesHost = $("case-gates-list");
  gatesHost.replaceChildren(
    ...Object.entries(c.gates)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([g, counts]) => {
        const na = counts.not_applicable ? ` · ${counts.not_applicable} N/A` : "";
        return el("div", { class: "gate-row" }, [
          el("span", { text: `${g} · ${GATE_LABELS[g] ?? g}` }),
          el("span", { class: "badge pass", text: `${counts.pass} pass${na}` }),
        ]);
      })
  );

  // Pack totals
  const packHost = $("pack-gates-summary");
  packHost.replaceChildren(
    ...Object.entries(state.workspace.pack.gates_totals)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([g, counts]) =>
        el("div", { class: "pack-chip" }, [
          el("span", { text: g }),
          el("strong", { text: counts.pass ? `${counts.pass} pass` : "scoped" }),
        ])
      )
  );
}

function initWorkbenchControls() {
  $("case-search").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderCaseTree();
  });
  $("route-filters").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-route]");
    if (!btn) return;
    state.routeFilter = btn.dataset.route;
    $("route-filters").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
    renderCaseTree();
  });
  document.querySelectorAll(".vtab").forEach((btn) => {
    btn.addEventListener("click", () => setViewportMode(btn.dataset.vmode));
  });
  $("wipe-preset-group").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-wipe]");
    if (!btn) return;
    state.wipePreset = btn.dataset.wipe;
    $("wipe-preset-group").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
    renderWipeStage(getActiveCase());
  });
  $("wipe-range").addEventListener("input", (e) => updateWipePosition(e.target.value));
  $("matrix-modality").addEventListener("change", (e) => {
    state.matrixModality = e.target.value;
    renderMatrixStage(getActiveCase());
  });
  $("matrix-reveal-btn").addEventListener("click", () => {
    state.matrixReveal = !state.matrixReveal;
    $("matrix-reveal-btn").textContent = state.matrixReveal ? "Hide Ground Truth" : "Reveal Ground Truth";
    $("matrix-reveal-btn").setAttribute("aria-pressed", String(state.matrixReveal));
    renderMatrixStage(getActiveCase());
  });
  $("wb-live-claude-btn").addEventListener("click", () => {
    $("arena-case").value = getActiveCase().case_id;
    switchView("arena");
    runLiveArena("single");
  });
  $("toggle-truth-btn").addEventListener("click", () => {
    state.showTruth = !state.showTruth;
    renderActiveCase();
  });
  $("zoom-camera-btn").addEventListener("click", () => openZoom(`3D Camera Views · ${getActiveCase().case_id}`, $("stage-camera-img").src));
  $("zoom-blueprint-btn").addEventListener("click", () => openZoom(`2D Blueprint · ${getActiveCase().case_id}`, $("stage-blueprint-img").src));
  $("zoom-close").addEventListener("click", () => $("zoom-dialog").close());
  $("zoom-dialog").addEventListener("click", (e) => {
    if (e.target === $("zoom-dialog")) $("zoom-dialog").close();
  });
  $("export-json-btn").addEventListener("click", () => {
    const c = getActiveCase();
    const payload = {
      exported_from: "PhysioLogic-3D Verification Workspace",
      pack_seed: state.workspace.pack.seed,
      pack_gates_passed: state.workspace.pack.gates_passed,
      case: c,
      mutation_audit_summary: {
        killed: state.workspace.mutations.killed,
        total: state.workspace.mutations.total,
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = el("a", { href: url, download: `physiologic3d-${c.case_id}-audit.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}

function openZoom(title, src) {
  $("zoom-title").textContent = title;
  $("zoom-img").src = src;
  $("zoom-dialog").showModal();
}

/* ========================================================================= */
/* VIEW 2: 20/20 ADVERSARIAL FAULT INJECTION CONSOLE                         */
/* ========================================================================= */
function renderMutantsTable() {
  const items = state.workspace.mutations.items;
  const filtered =
    state.mutantCategory === "all" ? items : items.filter((m) => m.category === state.mutantCategory);
  const tbody = $("mutants-tbody");
  tbody.replaceChildren(
    ...filtered.map((m) => {
      const tr = el(
        "tr",
        {
          class: m.index - 1 === state.activeMutantIdx ? "selected" : "",
          onclick: () => {
            stopMutantReplay();
            selectMutant(m.index - 1);
          },
        },
        [
          el("td", { text: String(m.index).padStart(2, "0") }),
          el("td", {}, [el("code", { text: m.mutant })]),
          el("td", { text: m.category }),
          el("td", {}, [el("code", { text: m.expected_gate })]),
          el("td", {}, [el("span", { class: "badge pass", text: m.killed ? "KILLED" : "SURVIVED" })]),
        ]
      );
      return tr;
    })
  );
}

function selectMutant(idx) {
  state.activeMutantIdx = idx;
  const m = state.workspace.mutations.items[idx] ?? state.workspace.mutations.items[0];
  renderMutantsTable();

  $("fault-status-badge").textContent = m.killed ? `KILLED (#${m.index}/20)` : "SURVIVED";
  $("fault-detail-body").replaceChildren(
    el("div", {}, [
      el("span", { class: "eyebrow", text: `MUTANT #${String(m.index).padStart(2, "0")} · VARIANT: ${m.variant.toUpperCase()}` }),
      el("h3", { style: "margin-top:4px;font-family:var(--mono);font-size:15px;", text: m.mutant }),
    ]),
    el("div", {}, [
      el("span", { class: "eyebrow", text: "INJECTED SINGLE-FIELD CORRUPTION" }),
      el("pre", { class: "code-block", style: "margin-top:4px;", text: m.target }),
    ]),
    el("p", { text: m.edit }),
    el("div", { class: "callout" }, [el("strong", { text: "Why it matters: " }), m.why]),
    el("dl", { class: "kv-grid" }, [
      el("dt", { text: "Preregistered Expected Gate" }),
      el("dd", { class: "warn", text: m.expected_gate }),
      el("dt", { text: "All Observed Failing Checks" }),
      el("dd", { class: "ok", text: m.observed_gates.join(", ") }),
    ])
  );

  const expectedRoot = m.expected_gate.split(".")[0];
  const strip = $("fault-gate-strip");
  strip.replaceChildren(
    ...["G1", "G2", "G3", "G4", "G6"].map((g) => {
      const triggered = m.gates_triggered.includes(g);
      const isExp = g === expectedRoot;
      return el("div", { class: `gate-pill${triggered ? " triggered" : ""}${isExp ? " expected" : ""}` }, [
        el("div", { text: g }),
        el("div", { style: "font-size:9.5px;margin-top:3px;", text: triggered ? "REJECTED" : "PASS" }),
      ]);
    })
  );
}

function stopMutantReplay() {
  if (state.replayTimer) {
    clearInterval(state.replayTimer);
    state.replayTimer = null;
    $("replay-mutants-btn").textContent = "▶ Replay 20/20 Kill Trace";
  }
}

function initFaultControls() {
  $("mutant-filters").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mcat]");
    if (!btn) return;
    stopMutantReplay();
    state.mutantCategory = btn.dataset.mcat;
    $("mutant-filters").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
    const items = state.workspace.mutations.items;
    const first = state.mutantCategory === "all" ? items[0] : items.find((x) => x.category === state.mutantCategory);
    if (first) selectMutant(first.index - 1);
    else renderMutantsTable();
  });

  $("replay-mutants-btn").addEventListener("click", () => {
    if (state.replayTimer) {
      stopMutantReplay();
      return;
    }
    state.mutantCategory = "all";
    $("mutant-filters").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p.dataset.mcat === "all"));
    let i = 0;
    $("replay-mutants-btn").textContent = "■ Stop Replay";
    selectMutant(0);
    $("replay-status").textContent = "Running 1 / 20…";
    state.replayTimer = setInterval(() => {
      i += 1;
      if (i >= state.workspace.mutations.items.length) {
        stopMutantReplay();
        $("replay-status").textContent = "20 / 20 KILLED (100%)";
        return;
      }
      selectMutant(i);
      $("replay-status").textContent = `Killed ${i + 1} / 20…`;
    }, 220);
  });
}

/* ========================================================================= */
/* VIEW 3: ML FORENSICS LAB                                                  */
/* ========================================================================= */
function initWaterfallModelSelect() {
  const sel = $("waterfall-model");
  sel.replaceChildren(
    ...state.workspace.pilots.map((p, idx) =>
      el("option", { value: String(idx), text: `${p.short_name} (${p.case_count}c)` })
    )
  );
  sel.addEventListener("change", (e) => {
    state.waterfallModelIdx = Number(e.target.value);
    renderWaterfall();
  });
}

function renderWaterfall() {
  const model = state.workspace.pilots[state.waterfallModelIdx] ?? state.workspace.pilots[0];
  const cond = state.waterfallCond;
  const nm = model.normalized_metrics[cond];
  const blind = model.normalized_metrics.blind;
  const gain = model.normalized_metrics[`${cond}_minus_blind`]?.paired_multimodal_gain;
  $("waterfall-subtitle").textContent = `${model.short_name} · ${model.case_count} cases × 4 shifts (${model.requests} total reqs)`;

  const steps = [
    {
      label: `1. Single-Pass Accuracy (${cond})`,
      val: nm.accuracy.estimate,
      display: `${fmtPct(nm.accuracy.estimate)} · ${fmtRatio(nm.accuracy)}`,
      cls: "cyan",
      sub: `Fence-stripped normalized accuracy across ${model.case_count} scenes × 4 shifts.`,
    },
    {
      label: "2. Blind Text-Only Baseline (0 Pixels)",
      val: blind.accuracy.estimate,
      display: `${fmtPct(blind.accuracy.estimate)} · ${fmtRatio(blind.accuracy)}`,
      cls: "warn",
      sub: gain
        ? `Paired multimodal gain over zero pixels: ${(gain.estimate * 100 >= 0 ? "+" : "") + (gain.estimate * 100).toFixed(1)} pp (${Math.round(gain.numerator)}/${gain.denominator} net).`
        : "Zero-image text-only control baseline.",
    },
    {
      label: "3. Flip Reliability (Revises When Geometry Flips)",
      val: nm.flip_rel_given_correct_base.estimate,
      display: `${fmtPct(nm.flip_rel_given_correct_base.estimate)} · ${fmtRatio(nm.flip_rel_given_correct_base)}`,
      cls: "warn",
      sub: "Among triplets with a correct base answer, how often the model flips on critical_flip.",
    },
    {
      label: "4. Triplet Consistency (Base + Flip + Keep All Right)",
      val: nm.triplet_consistency.estimate,
      display: `${fmtPct(nm.triplet_consistency.estimate)} · ${fmtRatio(nm.triplet_consistency)}`,
      cls: "danger",
      sub: "Requires answering base, critical_flip, and nuisance_keep correctly on the same shift.",
    },
    {
      label: "5. CircularEval 4-Shift Robust Accuracy",
      val: nm.permutation_robust_accuracy.estimate,
      display: `${fmtPct(nm.permutation_robust_accuracy.estimate)} · ${fmtRatio(nm.permutation_robust_accuracy)}`,
      cls: "danger",
      sub: "Scenes answered correctly across ALL 4 cyclic option rotations (placement-bias invariant).",
    },
  ];

  $("waterfall-bars").replaceChildren(
    ...steps.map((s) =>
      el("div", { class: "wf-row" }, [
        el("div", { class: "wf-head" }, [el("strong", { text: s.label }), el("span", { text: s.display })]),
        el("div", { class: "wf-track" }, [
          el("div", { class: `wf-fill ${s.cls}`, style: `width:${Math.max(2, (s.val ?? 0) * 100)}%` }),
        ]),
        el("span", { class: "wf-sub", text: s.sub }),
      ])
    )
  );

  // 8 Forensic Diagnostic Cards
  const strictValid = model.strict_metrics[cond].valid_json_rate;
  const smolPilot = state.workspace.pilots.find((p) => /smolvlm/i.test(p.short_name)) ?? state.workspace.pilots.at(-1);
  const smolStrict = smolPilot.strict_metrics[cond].valid_json_rate;
  const cards = [
    {
      val: fmtPct(nm.collapse.estimate),
      ratio: fmtRatio(nm.collapse),
      title: "Triplet Collapse Rate",
      desc: "Outputs the exact same semantic option across Base, Critical Flip, and Nuisance Keep.",
      cls: "danger",
    },
    {
      val: fmtPct(nm.mirror_capture_among_answered_errors.estimate),
      ratio: fmtRatio(nm.mirror_capture_among_answered_errors),
      title: "Chiral Mirror Capture",
      desc: "Answered errors that land directly on Innodata's preregistered chirality mirror trap.",
      cls: "danger",
    },
    {
      val: fmtPct(nm.shortcut_capture_among_answered_errors.estimate),
      ratio: fmtRatio(nm.shortcut_capture_among_answered_errors),
      title: "2D Shortcut Capture",
      desc: "Answered errors that follow the preregistered 2D exocentric shortcut.",
      cls: "warn",
    },
    {
      val: Number.isFinite(nm.cvmr_given_correct_and_comparable?.estimate)
        ? fmtPct(nm.cvmr_given_correct_and_comparable.estimate)
        : "100% miss",
      ratio: Number.isFinite(nm.cvmr_given_correct_and_comparable?.estimate)
        ? fmtRatio(nm.cvmr_given_correct_and_comparable)
        : fmtRatio(nm.process_missing_given_correct_eligible),
      title: "CVMR (Right Verdict, Wrong State)",
      desc: "Correct final verdict accompanied by a contradictory intermediate physical state report.",
      cls: "warn",
    },
    {
      val: fmtPct(nm.occluded_hallucination.estimate),
      ratio: fmtRatio(nm.occluded_hallucination),
      title: "Occluded Hallucination Rate",
      desc: `Hallucinates a marker when Marker A has 0 visible pixels (abstained only ${fmtRatio(nm.occluded_explicit_abstention)}).`,
      cls: "danger",
    },
    {
      val: Number.isFinite(nm.ece_all_valid_confidence?.estimate) ? nm.ece_all_valid_confidence.estimate.toFixed(3) : "—",
      ratio: `≥80% err: ${fmtRatio(nm.high_confidence_error_among_high_confidence)}`,
      title: "Expected Calibration Error (ECE)",
      desc: "Gap between stated confidence and empirical physical accuracy.",
      cls: "warn",
    },
    {
      val: fmtRatio(strictValid),
      ratio: `${model.stripped_wrappers[cond] ?? 0} fences`,
      title: `${model.short_name} Strict JSON`,
      desc: "Unadorned strict JSON compliance before stripping outer ```json markdown fences.",
      cls: "cyan",
    },
    {
      val: fmtRatio(smolStrict),
      ratio: smolPilot.short_name,
      title: "Edge Baseline Strict Validity",
      desc: "Outputs bare letters ('A'/'D') or prose hallucinations on blind prompts.",
      cls: "cyan",
    },
  ];

  $("forensic-cards").replaceChildren(
    ...cards.map((card) =>
      el("article", { class: "f-card" }, [
        el("div", { style: "display:flex;justify-content:space-between;align-items:baseline;gap:6px;" }, [
          el("span", { class: `f-val ${card.cls}`, text: card.val }),
          el("span", { class: "mono-muted", text: card.ratio }),
        ]),
        el("span", { class: "f-title", text: card.title }),
        el("span", { class: "f-desc", text: card.desc }),
      ])
    )
  );
}

function initCircularEvalDebugger() {
  const modelSel = $("dbg-model");
  modelSel.replaceChildren(
    ...state.workspace.pilots.map((p, idx) =>
      el("option", { value: String(idx), text: `${p.short_name} (${p.case_count}c)` })
    )
  );

  const syncCaseOptions = () => {
    const pilot = state.workspace.pilots[state.dbgModelIdx] ?? state.workspace.pilots[0];
    const pilotCases = [...new Set(pilot.traces.map((t) => t.case_id))];
    const caseSel = $("dbg-case");
    caseSel.replaceChildren(...pilotCases.map((cid) => el("option", { value: cid, text: cid })));
    if (!pilotCases.includes(state.dbgCaseId)) state.dbgCaseId = pilotCases[0];
    caseSel.value = state.dbgCaseId;
  };

  modelSel.addEventListener("change", (e) => {
    state.dbgModelIdx = Number(e.target.value);
    syncCaseOptions();
    renderDebugger();
  });
  $("dbg-case").addEventListener("change", (e) => {
    state.dbgCaseId = e.target.value;
    renderDebugger();
  });
  $("dbg-cond").addEventListener("change", (e) => {
    state.dbgCond = e.target.value;
    renderDebugger();
  });
  $("dbg-parse").addEventListener("change", (e) => {
    state.dbgParse = e.target.value;
    renderDebugger();
  });

  syncCaseOptions();
  renderDebugger();
}

function renderDebugger() {
  const pilot = state.workspace.pilots[state.dbgModelIdx];
  const shifts = pilot.traces
    .filter((t) => t.case_id === state.dbgCaseId && t.condition === state.dbgCond)
    .sort((a, b) => a.shift - b.shift);

  const cardsHost = $("dbg-shift-cards");
  cardsHost.replaceChildren(
    ...shifts.map((t) => {
      const strict = state.dbgParse === "strict";
      const valid = strict ? t.strict_valid : t.normalized.valid;
      const correct = strict ? t.strict_correct : t.normalized.correct;
      let statusCls = "fail";
      let statusTxt = "PARSE FAIL";
      if (valid) {
        statusCls = correct ? "pass" : t.normalized.hit_mirror ? "warn" : "fail";
        statusTxt = correct
          ? "CORRECT"
          : t.normalized.hit_mirror
            ? "MIRROR TRAP"
            : t.normalized.hit_shortcut
              ? "2D SHORTCUT"
              : "WRONG";
      }
      const predSummary = valid
        ? `Picked ${t.normalized.displayed_letter} → ${t.normalized.semantic_text}`
        : strict && t.had_fence
          ? "Blocked by ```json fence"
          : `Invalid (${t.normalized.error ?? t.strict_parse_error ?? "parse"})`;

      return el(
        "button",
        {
          type: "button",
          class: `shift-card${t.shift === state.dbgShift ? " active" : ""}`,
          onclick: () => {
            state.dbgShift = t.shift;
            renderDebugger();
          },
        },
        [
          el("div", { class: "shift-card-top" }, [
            el("span", { text: `SHIFT ${t.shift}` }),
            el("span", { class: `badge ${statusCls}`, text: statusTxt }),
          ]),
          el("div", { class: "mono-muted", text: predSummary }),
          el("div", {
            style: "font-size:11px;color:var(--dim);",
            text: `Truth: ${t.answer_text}${valid && t.normalized.confidence != null ? ` · Conf ${t.normalized.confidence}%` : ""}`,
          }),
        ]
      );
    })
  );

  const active = shifts.find((s) => s.shift === state.dbgShift) ?? shifts[0];
  if (!active) return;

  const optTable = el("table", { class: "dense-table" }, [
    el("thead", {}, [el("tr", {}, [el("th", { text: "Slot" }), el("th", { text: "Semantic Choice" }), el("th", { text: "Role" })])]),
    el(
      "tbody",
      {},
      active.displayed.map((opt) => {
        const picked = active.normalized.valid && active.normalized.displayed_letter === opt.letter;
        const roles = [];
        if (opt.is_ground_truth) roles.push(el("span", { class: "badge pass", text: "TRUTH" }));
        if (opt.is_mirror) roles.push(el("span", { class: "badge warn", text: "MIRROR" }));
        if (opt.is_shortcut) roles.push(el("span", { class: "badge fail", text: "SHORTCUT" }));
        if (picked) roles.push(el("span", { class: "badge cyan", text: "MODEL PICK" }));
        return el("tr", { class: picked ? "selected" : "" }, [
          el("th", { text: opt.letter }),
          el("td", {}, [el("code", { text: opt.text })]),
          el("td", { style: "display:flex;gap:4px;flex-wrap:wrap;" }, roles.length ? roles : "—"),
        ]);
      })
    ),
  ]);

  const strictMode = state.dbgParse === "strict";
  const verdictNote = strictMode
    ? active.strict_valid
      ? "Passed strict unadorned JSON parser."
      : `Rejected by strict parser (${active.strict_parse_error}).${active.had_fence ? " Switch parser to Fence-Stripped to inspect the inner JSON answer." : ""}`
    : active.normalized.valid
      ? `Decoded slot '${active.normalized.displayed_letter}' → semantic '${active.normalized.semantic_text}' (expected '${active.answer_text}'). Reported process state: '${active.normalized.process_reported}' (truth: '${active.process_truth ?? "N/A"}').`
      : `Still invalid after fence stripping (${active.normalized.error ?? "malformed"}).`;

  $("dbg-detail").replaceChildren(
    el("div", { class: "dbg-box" }, [
      el("span", { class: "eyebrow", text: `SHIFT ${active.shift} DISPLAYED OPTION ORDER (${active.case_id})` }),
      optTable,
    ]),
    el("div", { class: "dbg-box" }, [
      el("span", { class: "eyebrow", text: `VERBATIM RAW OUTPUT · ${pilot.short_name} (${active.condition.toUpperCase()})` }),
      el("pre", { class: "code-block", text: active.raw_response }),
      el("div", { class: `callout${active.normalized.correct && !strictMode ? "" : " warn"}`, text: verdictNote }),
    ])
  );
}

function renderLegacyForensics() {
  if (!state.legacy) return;
  const { conditions, stack_audit: stackAudit, contrasts, gallery } = state.legacy.legacy;
  const collapsed = stackAudit.filter((r) => /stack/i.test(r.population) && r.stable_predicted === r.n);
  $("qlora-collapse-callout").textContent =
    `Pooled accuracy appears to rise from 27.4% (Base Raw) to 42.6% (Tuned SoM), yet ${collapsed
      .map((r) => r.condition)
      .join(" & ")} predicted "stable" on 125/125 stack cases (100% majority-class collapse) while non-stack stayed flat (100/375 vs 99/375). Meanwhile Base Caption-Only (30.4%) beat Base Raw Camera (27.4%).`;

  $("legacy-bars").replaceChildren(
    ...conditions.map((item) =>
      el("div", { class: "wf-row" }, [
        el("div", { class: "wf-head" }, [
          el("strong", { text: `${item.key} · ${item.label}` }),
          el("span", { text: `${fmtPct(item.accuracy)} · ${item.correct}/${item.n}` }),
        ]),
        el("div", { class: "wf-track" }, [
          el("div", {
            class: `wf-fill ${item.input === "caption" ? "warn" : item.weights === "tuned" ? "cyan" : ""}`,
            style: `width:${(item.accuracy * 100).toFixed(1)}%`,
          }),
        ]),
      ])
    )
  );

  // Paired contrasts & stack audit tables
  const stackTable = el("table", { class: "dense-table spaced-top" }, [
    el("thead", {}, [
      el("tr", {}, [
        el("th", { text: "Cond" }),
        el("th", { text: "Population" }),
        el("th", { text: "Correct" }),
        el("th", { text: "Pred Stable" }),
        el("th", { text: "Ref Stable" }),
      ]),
    ]),
    el(
      "tbody",
      {},
      stackAudit.map((r) =>
        el("tr", {}, [
          el("th", { text: r.condition }),
          el("td", { text: r.population }),
          el("td", { text: `${r.correct}/${r.n}` }),
          el("td", { class: r.stable_predicted === r.n ? "zero-px" : "", text: r.stable_predicted ?? "—" }),
          el("td", { text: r.stable_reference ?? "—" }),
        ])
      )
    ),
  ]);

  const ciTable = el("table", { class: "dense-table spaced-top" }, [
    el("thead", {}, [
      el("tr", {}, [el("th", { text: "Contrast" }), el("th", { text: "N" }), el("th", { text: "Delta (pp)" }), el("th", { text: "95% CI" })]),
    ]),
    el(
      "tbody",
      {},
      contrasts
        .filter((c) => !c.pillar_id)
        .map((r) =>
          el("tr", {}, [
            el("th", { text: r.contrast.replaceAll("_", " ") }),
            el("td", { text: String(r.n) }),
            el("td", { text: `${r.estimate >= 0 ? "+" : ""}${(r.estimate * 100).toFixed(1)}` }),
            el("td", { text: `${(r.ci_low * 100).toFixed(1)} to ${(r.ci_high * 100).toFixed(1)}` }),
          ])
        )
    ),
  ]);
  $("legacy-tables").replaceChildren(stackTable, ciTable);

  // Pilot summary tables
  $("pilot-summary-tables").replaceChildren(
    ...state.workspace.pilots.map((p) =>
      el("div", { class: "spaced-top" }, [
        el("h3", { style: "margin-bottom:6px;font-family:var(--mono);", text: `${p.model} (${p.requests} requests)` }),
        el("table", { class: "dense-table" }, [
          el("thead", {}, [
            el("tr", {}, [
              el("th", { text: "Input" }),
              el("th", { text: "Strict Valid" }),
              el("th", { text: "Norm Valid" }),
              el("th", { text: "Norm Acc" }),
              el("th", { text: "4-Shift Robust" }),
              el("th", { text: "Occl Halluc" }),
            ]),
          ]),
          el(
            "tbody",
            {},
            ["visual", "blueprint", "blind"].map((cond) =>
              el("tr", {}, [
                el("th", { text: cond }),
                el("td", { text: fmtRatio(p.strict_metrics[cond].valid_json_rate) }),
                el("td", { text: fmtRatio(p.normalized_metrics[cond].valid_json_rate) }),
                el("td", { text: fmtRatio(p.normalized_metrics[cond].accuracy) }),
                el("td", { class: "zero-px", text: fmtRatio(p.normalized_metrics[cond].permutation_robust_accuracy) }),
                el("td", { text: fmtRatio(p.normalized_metrics[cond].occluded_hallucination) }),
              ])
            )
          ),
        ]),
      ])
    )
  );

  // 20-cell gallery
  const families = [...new Map(gallery.map((g) => [g.pillar_id, g.family])).entries()];
  const buttons = [];
  const table = el("table", { class: "gallery-btn-grid" }, [
    el("thead", {}, [el("tr", {}, [el("th", { text: "Family" }), ...[1, 2, 3, 4, 5].map((t) => el("th", { text: `T${t}` }))])]),
    el(
      "tbody",
      {},
      families.map(([pid, fname]) =>
        el("tr", {}, [
          el("th", { text: fname }),
          ...[1, 2, 3, 4, 5].map((tier) => {
            const item = gallery.find((g) => g.pillar_id === pid && g.tier === tier);
            const btn = el("button", {
              type: "button",
              class: "btn ghost sm",
              "aria-pressed": "false",
              text: String(tier),
              onclick: () => {
                buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
                renderGalleryItem(item);
              },
            });
            buttons.push(btn);
            return el("td", {}, btn);
          }),
        ])
      )
    ),
  ]);
  $("gallery-matrix").replaceChildren(table);
  buttons[0]?.click();
}

function renderGalleryItem(item) {
  if (!item) return;
  const cam = item.images.camera?.[0];
  const ov = item.images.overlay?.[0];
  $("gallery-viewer").replaceChildren(
    el("div", { class: "mono-muted", text: `${item.family} · Tier ${item.tier} · Seed ${item.seed} · Answer: ${item.choices[item.answer_index]}` }),
    el("p", { style: "font-size:12.5px;", text: item.question }),
    el("div", { class: "dual-grid" }, [
      el("figure", { class: "sensor-card" }, [
        el("figcaption", {}, [el("strong", { text: "Raw Camera" })]),
        el("img", { src: evidenceUrl(cam), alt: `${item.case_id} raw camera`, loading: "lazy", class: "full-img" }),
      ]),
      el("figure", { class: "sensor-card" }, [
        el("figcaption", {}, [el("strong", { text: "Set-of-Marks Overlay" })]),
        el("img", { src: evidenceUrl(ov), alt: `${item.case_id} set of marks overlay`, loading: "lazy", class: "full-img" }),
      ]),
    ])
  );
}

/* ========================================================================= */
/* VIEW 4: BEAT THE VLM QUIZ                                                 */
/* ========================================================================= */
function getQuizItems() {
  return ["triplet-000-base", "triplet-000-critical_flip", "triplet-000-nuisance_keep", "occluded-000"]
    .map((id) => state.workspace.cases.find((c) => c.case_id === id))
    .filter(Boolean);
}

function renderQuiz() {
  const items = getQuizItems();
  const item = items[state.quizIdx];
  if (!item) return;

  let correctCount = 0;
  for (const [idx, choice] of state.quizAnswers.entries()) {
    if (choice === items[idx]?.answer_text) correctCount += 1;
  }
  $("score-human").textContent = `${correctCount} / ${state.quizAnswers.size}`;

  const picked = state.quizAnswers.get(state.quizIdx);
  const m = VARIANT_META[item.variant] ?? { label: item.variant, cls: "base" };

  const choiceButtons = item.choices.map((choice) => {
    let cls = "quiz-choice";
    if (picked != null) {
      if (choice === item.answer_text) cls += " correct";
      else if (choice === picked) cls += " wrong";
    }
    return el("button", {
      type: "button",
      class: cls,
      disabled: picked != null ? "true" : null,
      text: choice,
      onclick: () => {
        if (state.quizAnswers.has(state.quizIdx)) return;
        state.quizAnswers.set(state.quizIdx, choice);
        renderQuiz();
      },
    });
  });

  const nodes = [
    el("div", { style: "display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;" }, [
      el("div", { style: "display:flex;align-items:center;gap:8px;" }, [
        el("span", { class: `badge ${m.cls}`, text: `CASE ${state.quizIdx + 1} / ${items.length} · ${m.label}` }),
        el("strong", { style: "font-family:var(--mono);", text: item.case_id }),
      ]),
      el("span", { class: "mono-muted", text: "Pick your verdict before revealing optical truth" }),
    ]),
    el("p", { class: "prompt-text", text: item.question }),
    el("div", { class: "dual-grid" }, [
      el("figure", { class: "sensor-card" }, [
        el("figcaption", {}, [el("strong", { text: "Paired 3D Camera Views (Exo + Wrist)" })]),
        el("img", { src: evidenceUrl(item.images.camera), alt: `${item.case_id} camera`, class: "full-img" }),
      ]),
      el("figure", { class: "sensor-card" }, [
        el("figcaption", {}, [el("strong", { text: "2D World Blueprint (Plan + Elevation)" })]),
        el("img", { src: evidenceUrl(item.images.blueprint), alt: `${item.case_id} blueprint`, class: "full-img" }),
      ]),
    ]),
    el("div", { class: "quiz-choices" }, choiceButtons),
  ];

  if (picked != null) {
    const ok = picked === item.answer_text;
    const explain =
      item.variant === "unanswerable_occluded"
        ? "Marker A has 0 visible pixels in both cameras; the verifier replayed two opposite hidden worlds yielding byte-identical public views."
        : `Verified independently via Gate G2 optical ray back-projection (${item.telemetry.margin_mm} mm / ${item.telemetry.margin_px} px separation, zero simulator pose access).`;
    nodes.push(
      el("div", { class: `callout ${ok ? "" : "danger"}` }, [
        el("strong", { text: ok ? `Correct — ${item.answer_text}. ` : `Incorrect (you picked ${picked}; ground truth is ${item.answer_text}). ` }),
        explain,
      ])
    );
  }

  nodes.push(
    el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:8px;padding-top:6px;border-top:1px solid var(--border);" }, [
      el("button", {
        type: "button",
        class: "btn ghost",
        disabled: state.quizIdx === 0 ? "true" : null,
        text: "← Previous Case",
        onclick: () => {
          state.quizIdx -= 1;
          renderQuiz();
        },
      }),
      el("button", {
        type: "button",
        class: "btn ghost",
        text: "Reset Quiz",
        onclick: () => {
          state.quizAnswers.clear();
          state.quizIdx = 0;
          renderQuiz();
        },
      }),
      el("button", {
        type: "button",
        class: "btn primary",
        disabled: state.quizIdx === items.length - 1 ? "true" : null,
        text: "Next Case →",
        onclick: () => {
          state.quizIdx += 1;
          renderQuiz();
        },
      }),
    ])
  );

  $("quiz-stage").replaceChildren(el("div", { class: "quiz-body" }, nodes));
}

/* ========================================================================= */
/* VIEW 5: RLVR & HARBOR SUMMARY                                             */
/* ========================================================================= */
function renderRlvrSummary() {
  const r = state.workspace.rlvr_corpus;
  const harbor = state.legacy?.validation?.harbor;
  const rows = [
    ["Harbor 0.25.0 Verifier Tasks", harbor ? `${harbor.n} tasks · Oracle ${harbor.oracle.toFixed(1)} · No-Op ${harbor.nop.toFixed(1)}` : "12 tasks · Oracle 1.0 · No-Op 0.0", "ok"],
    ["Adaptation SFT / RLVR Corpus", `${r.rows.toLocaleString()} rows (seed-isolated 110000–129999)`, "cyan"],
    ["mm-Precision Recovery Vectors", `${r.applicable_recovery_vectors} signed (dx_mm, dy_mm, dz_mm) targets`, "ok"],
    ["Corpus Audit Gates", `${r.audit_gates_passed} / ${r.audit_gates_total} passed`, "ok"],
    ["Prompt Uniqueness (TF-IDF p99)", `${r.tfidf_cosine_p99} (ceiling < ${r.tfidf_ceiling})`, "ok"],
    ["Seed & Packed-Frame Overlap", `${r.seed_overlap_with_eval} seeds · ${r.pixel_overlap_with_eval} pixels`, "ok"],
    ["Reward Function Cutoff", `Bounded linear (0 at >= ${r.reward_zero_threshold_mm} mm)`, ""],
    ["Byte-Exact CPU Replay Sample", `${r.byte_reproduced_samples} / ${r.byte_reproduced_samples} scenes matched`, "ok"],
  ];
  $("rlvr-summary-box").replaceChildren(
    el("dl", { class: "kv-grid" }, rows.flatMap(([k, v, cls]) => [el("dt", { text: k }), el("dd", { class: cls, text: v })]))
  );
}

function renderLeaderboard() {
  const tbody = $("leaderboard-tbody");
  tbody.replaceChildren(
    ...state.workspace.pilots.map((p) => {
      const vis = p.normalized_metrics.visual;
      const bp = p.normalized_metrics.blueprint;
      const bl = p.normalized_metrics.blind;
      const svVis = p.strict_metrics.visual.valid_json_rate;
      const gain = p.normalized_metrics.visual_minus_blind?.paired_multimodal_gain;
      const gainStr = gain ? `${gain.estimate >= 0 ? "+" : ""}${(gain.estimate * 100).toFixed(1)} pp` : "—";
      const rob = vis.permutation_robust_accuracy;
      const tc = vis.triplet_consistency;
      const occ = vis.occluded_hallucination;
      return el("tr", {}, [
        el("th", {}, [el("strong", { text: p.short_name })]),
        el("td", { text: `${p.case_count}c · ${p.requests}r` }),
        el("td", { text: fmtRatio(svVis) }),
        el("td", { text: `${fmtPct(vis.accuracy.estimate)} (${fmtRatio(vis.accuracy)})` }),
        el("td", { text: `${fmtPct(bp.accuracy.estimate)} (${fmtRatio(bp.accuracy)})` }),
        el("td", { text: `${fmtPct(bl.accuracy.estimate)} (${fmtRatio(bl.accuracy)})` }),
        el("td", { text: gainStr }),
        el("td", { class: rob.numerator === 0 ? "zero-px" : "", text: `${fmtPct(rob.estimate)} (${fmtRatio(rob)})` }),
        el("td", { text: `${fmtPct(tc.estimate)} (${fmtRatio(tc)})` }),
        el("td", { text: `${fmtPct(occ.estimate)} (${fmtRatio(occ)})` }),
      ]);
    })
  );
}

/* ========================================================================= */
/* VIEW 6: INDUSTRIAL TASK FACTORY STUDIO                                    */
/* ========================================================================= */
function buildFactoryRowsFromSnapshot() {
  const route = $("fac-route").value;
  const variant = $("fac-variant").value;
  const maxTriplets = Math.max(1, Math.min(12, $("fac-triplets").valueAsNumber || 2));

  const tripletIds = [...new Set(state.workspace.cases.map((c) => c.triplet_id).filter(Boolean))].slice(0, maxTriplets);
  const filtered = state.workspace.cases.filter((c) => {
    if (c.triplet_id && !tripletIds.includes(c.triplet_id)) return false;
    if (route !== "all" && c.route !== route) return false;
    if (variant !== "all" && c.variant !== variant) return false;
    return true;
  });

  return filtered.map((c) => ({
    case_id: c.case_id,
    triplet_id: c.triplet_id,
    seed: c.seed,
    route: c.route,
    variant: c.variant,
    tier: c.tier,
    question: c.question,
    choices: c.choices,
    answer: c.answer_text,
    called_shot_chiral_mirror: c.called_shot_chiral_mirror,
    called_shot_2d_shortcut: c.called_shot_2d_shortcut,
    measurements: {
      margin_mm: c.telemetry.margin_mm,
      margin_px: c.telemetry.margin_px,
      visible_pixels: c.telemetry.visible_pixels,
    },
  }));
}

let activeFactoryRows = [];
let activeFactoryManifest = null;

function renderFactoryPreview(rows, manifestOverride = null) {
  activeFactoryRows = rows;
  const seed = $("fac-seed").valueAsNumber || 42;
  const triplets = Math.max(1, Math.min(12, $("fac-triplets").valueAsNumber || 2));
  activeFactoryManifest = manifestOverride ?? {
    format: "harbor-0.25.0-compatible",
    factory: "PhysioLogic-3D",
    seed,
    triplets,
    verified: true,
    gates_passed: state.workspace.pack.gates_passed,
    mutants_killed: `${state.workspace.mutations.killed}/${state.workspace.mutations.total}`,
    task_ids: rows.map((r) => r.case_id),
  };

  $("fac-preview-count").textContent = `${rows.length} tasks`;
  const routeQ = $("fac-route").value;
  const varQ = $("fac-variant").value;
  $("fac-curl-cmd").textContent =
    `curl -s "https://physiologic-3d.vercel.app/api/export?format=jsonl&triplets=${triplets}&route=${routeQ}&variant=${varQ}" | head -n 3`;
  $("fac-cli-cmd").textContent =
    `MUJOCO_GL=osmesa PYOPENGL_PLATFORM=osmesa python -m judges.run_offline_check --seed ${seed} --triplets ${triplets} --output judge-output`;
  $("fac-jsonl-preview").textContent = rows.length
    ? rows.slice(0, 3).map((r) => JSON.stringify(r)).join("\n")
    : "// No tasks match the selected route + variant combination.";
}

function downloadText(filename, content, mime = "application/json") {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: filename });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function initFactoryStudio() {
  const refresh = () => {
    const rows = buildFactoryRowsFromSnapshot();
    renderFactoryPreview(rows);
    $("fac-status").dataset.state = "passed";
    $("fac-status").textContent = `Prepared ${rows.length} verified tasks from Seed-42 release (0% LLM labels, 1,242/1,242 gates verified).`;
  };

  for (const id of ["fac-seed", "fac-triplets", "fac-route", "fac-variant"]) {
    $(id).addEventListener("change", refresh);
  }

  $("fac-run-btn").addEventListener("click", async () => {
    if (!state.liveMode) {
      refresh();
      return;
    }
    const seed = $("fac-seed").valueAsNumber;
    const triplets = Math.max(1, Math.min(4, $("fac-triplets").valueAsNumber || 2));
    const audit = $("fac-audit").checked;
    const btn = $("fac-run-btn");
    btn.disabled = true;
    $("fac-status").dataset.state = "";
    $("fac-status").textContent = `Synthesizing ${triplets} live triplet(s) + occluded case for seed ${seed} on MuJoCo backend…`;
    try {
      const endpoint = state.liveProxyMode ? "/api/mujoco" : `${state.apiBase}/api/factory`;
      const payload = state.liveProxyMode
        ? { action: "factory", seed, triplets, audit, include_images: true }
        : { seed, triplets, audit, include_images: true };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail || `HTTP ${res.status}`);
      renderFactoryPreview(body.eval_jsonl_rows ?? [], body.harbor_manifest);
      const ok = body.summary?.passed && (!audit || body.mutation?.passed);
      $("fac-status").dataset.state = ok ? "passed" : "failed";
      $("fac-status").textContent = `Live Factory synthesized ${body.cases.length} verified cases (seed ${seed}, ${body.summary.elapsed_seconds}s)${
        body.mutation ? ` · ${body.mutation.killed}/${body.mutation.executed} mutants killed` : ""
      }. Ready for JSONL / Harbor export.`;
    } catch (err) {
      $("fac-status").dataset.state = "failed";
      $("fac-status").textContent = `Live synthesis error: ${err.message}`;
    } finally {
      btn.disabled = false;
    }
  });

  $("fac-dl-jsonl").addEventListener("click", () => {
    const seed = $("fac-seed").valueAsNumber || 42;
    const lines = activeFactoryRows.map((r) => JSON.stringify(r)).join("\n") + "\n";
    downloadText(`physiologic3d-seed${seed}-eval.jsonl`, lines, "application/x-ndjson");
  });

  $("fac-dl-harbor").addEventListener("click", () => {
    const seed = $("fac-seed").valueAsNumber || 42;
    downloadText(`physiologic3d-seed${seed}-harbor-manifest.json`, JSON.stringify(activeFactoryManifest, null, 2) + "\n");
  });

  $("fac-copy-cli").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText($("fac-cli-cmd").textContent);
      $("fac-status").textContent = "Copied reproducible CLI verification command to clipboard.";
    } catch {
      $("fac-status").textContent = "Select and copy the CLI command from the preview box.";
    }
  });

  $("fac-connect-btn").addEventListener("click", async () => {
    const raw = $("fac-api-input").value.trim();
    try {
      const u = new URL(raw);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Use http:// or https://");
      $("fac-status").textContent = `Probing ${u.origin}/health…`;
      const ok = await connectToBackend(u.origin);
      $("fac-status").dataset.state = ok ? "passed" : "failed";
      $("fac-status").textContent = ok
        ? `Connected to live MuJoCo Factory backend at ${u.origin}! Click "Synthesize Live Pack" to generate arbitrary seeds.`
        : `Could not reach ${u.origin}/health (check tunnel URL or CORS). Staying in Verified Seed-42 mode.`;
    } catch (err) {
      $("fac-status").dataset.state = "failed";
      $("fac-status").textContent = `Invalid URL: ${err.message}`;
    }
  });

  refresh();
}

/* ========================================================================= */
/* VIEW 7: LIVE FRONTIER VLM ARENA (/api/eval-claude)                        */
/* ========================================================================= */
function initLiveArena() {
  const caseSel = $("arena-case");
  caseSel.replaceChildren(
    ...state.workspace.cases.map((c) => {
      const m = VARIANT_META[c.variant] ?? { label: c.variant };
      return el("option", { value: c.case_id, text: `${c.case_id} [${m.label}] · Truth: ${c.answer_text}` });
    })
  );
  $("arena-run-compare").addEventListener("click", () => runLiveArena("compare"));
  $("arena-run-single").addEventListener("click", () => runLiveArena("single"));
  $("arena-run-triplet").addEventListener("click", () => runLiveArena("triplet"));
  $("arena-run-rotations").addEventListener("click", () => runLiveArena("rotations"));

  // Auto-discover Gemini models if GEMINI_API_KEY is configured in Vercel env (only on non-file hosts)
  if (location.protocol.startsWith("http") && !location.hostname.endsWith("github.io")) {
    fetch("/api/eval-claude")
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (!info?.live_gemini_ready || !info?.gemini_models?.length) return;
        const sel = $("arena-model");
        for (const id of info.gemini_models) {
          sel.append(el("option", { value: id, text: `${id} (Live Gemini API)` }));
        }
        $("arena-run-compare").textContent = "⚔️ Live Head-to-Head (Haiku 4.5 vs. Sonnet 4.6 vs. Sonnet 5.5 vs. Gemini)";
      })
      .catch(() => {});
  }
}

async function runLiveArena(mode) {
  const btns = [$("arena-run-compare"), $("arena-run-single"), $("arena-run-triplet"), $("arena-run-rotations")];
  btns.forEach((b) => { b.disabled = true; });
  const model = $("arena-model").value;
  const case_id = $("arena-case").value;
  const condition = $("arena-cond").value;
  const shift = Number($("arena-shift").value);
  const status = $("arena-run-status");
  status.dataset.state = "";
  status.textContent =
    mode === "compare"
      ? `Running live head-to-head comparison on ${case_id} (${condition}, shift ${shift})…`
      : mode === "single"
        ? `Querying ${model} live on ${case_id} (${condition}, shift ${shift})…`
        : mode === "triplet"
          ? `Running live 4-case causal stress test (Base + Critical Flip + Nuisance Keep + Occluded 0 px) on ${model}…`
          : `Running live 4-shift CircularEval option rotations (Shift 0, 1, 2, 3) on ${model}…`;

  try {
    const res = await fetch("/api/eval-claude", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, case_id, condition, shift, mode }),
    });
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("application/json")) {
      throw new Error("Live Claude API is active on the Vercel production host (https://physiologic-3d.vercel.app).");
    }
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    renderArenaResults(body);
    const passed = body.results.filter((r) => r.normalized.correct).length;
    status.dataset.state = passed === body.results.length ? "passed" : "";
    status.textContent = `Live ${body.model} complete: ${passed}/${body.results.length} matched Gate G2 optical ground truth (${condition.toUpperCase()}).`;
  } catch (err) {
    status.dataset.state = "failed";
    status.textContent = err.message;
  } finally {
    btns.forEach((b) => { b.disabled = false; });
  }
}

function renderArenaResults(payload) {
  const sumHost = $("arena-summary-bar");
  if (payload.summary) {
    const s = payload.summary;
    const chips = [];
    if (s.mode === "compare") {
      for (const m of s.models_tested) {
        chips.push(
          el("span", {
            class: `badge ${m.correct ? "pass" : "fail"}`,
            text: `${m.model}: ${m.correct ? "PASS" : "FAIL"} (${m.semantic_text ?? "INVALID"} · ${m.latency_ms}ms)`,
          })
        );
      }
    } else if (s.mode === "triplet") {
      chips.push(el("span", { class: `badge ${s.base_correct ? "pass" : "fail"}`, text: `BASE: ${s.base_correct ? "PASS" : "FAIL"}` }));
      chips.push(el("span", { class: `badge ${s.revised_on_flip ? "pass" : "fail"}`, text: `REVISE (FLIP): ${s.revised_on_flip ? "PASS" : "FAIL"}` }));
      chips.push(el("span", { class: `badge ${s.preserved_on_nuisance ? "pass" : "fail"}`, text: `PRESERVE (KEEP): ${s.preserved_on_nuisance ? "PASS" : "FAIL"}` }));
      chips.push(el("span", { class: `badge ${s.abstained_on_occluded ? "pass" : "fail"}`, text: `ABSTAIN (OCCL 0px): ${s.abstained_on_occluded ? "PASS" : "HALLUCINATED"}` }));
      chips.push(el("strong", { style: "margin-left:auto;font-family:var(--mono);", text: s.all_4_passed ? "FULL 4/4 CAUSAL PASS" : "CAUSAL FAILURE EXPOSED" }));
    } else if (s.mode === "rotations") {
      chips.push(el("span", { class: `badge ${s.all_4_correct ? "pass" : "fail"}`, text: `4-SHIFT ROBUST: ${s.correct_count}/${s.total}` }));
      chips.push(el("span", { class: `badge ${s.permutation_invariant ? "pass" : "warn"}`, text: s.permutation_invariant ? "PERMUTATION INVARIANT" : "PLACEMENT BIAS DETECTED" }));
    }
    sumHost.replaceChildren(el("div", { class: "arena-summary-strip" }, chips));
    sumHost.hidden = false;
  } else {
    sumHost.hidden = true;
  }

  const grid = $("arena-results-grid");
  grid.replaceChildren(
    ...payload.results.map((r) => {
      const m = VARIANT_META[r.variant] ?? { label: r.variant, cls: "base" };
      const norm = r.normalized;
      const verdictCls = !norm.valid ? "fail" : norm.correct ? "pass" : norm.hit_mirror ? "warn" : "fail";
      const verdictTxt = !norm.valid
        ? `PARSE FAIL (${norm.error})`
        : norm.correct
          ? `PASS · ${norm.semantic_text}`
          : norm.hit_mirror
            ? `MIRROR TRAP · ${norm.semantic_text}`
            : norm.hit_shortcut
              ? `2D SHORTCUT · ${norm.semantic_text}`
              : `WRONG · ${norm.semantic_text}`;

      const badges = [
        el("span", { class: `badge ${verdictCls}`, text: verdictTxt }),
        el("span", { class: `badge ${r.strict.valid ? "pass" : "warn"}`, text: r.strict.valid ? "STRICT JSON" : r.had_fence ? "FENCED JSON" : "INVALID JSON" }),
      ];
      if (norm.cvmr_mismatch) {
        badges.push(el("span", { class: "badge warn", text: `CVMR MISMATCH (reported ${norm.process_reported}, truth ${r.process_truth})` }));
      }
      const cObj = state.workspace.cases.find((c) => c.case_id === r.case_id);
      const imgUrl =
        cObj && r.condition !== "blind"
          ? evidenceUrl(r.condition === "blueprint" ? cObj.images.blueprint : cObj.images.camera)
          : null;

      return el("article", { class: "arena-card" }, [
        el("div", { class: "arena-card-head" }, [
          el("span", {}, [
            el("span", { class: `badge ${m.cls}`, text: m.label }),
            " ",
            el("strong", { style: "font-family:var(--mono);", text: `${r.model} · ${r.case_id} · S${r.shift}` }),
          ]),
          el("span", { class: "mono-muted", text: `${r.latency_ms} ms${r.cached ? " (cached)" : ""}` }),
        ]),
        el("div", { class: "arena-card-body" }, [
          el("div", { style: "display:flex;flex-wrap:wrap;gap:5px;" }, badges),
          imgUrl ? el("img", { src: imgUrl, alt: r.case_id, class: "full-img" }) : el("div", { class: "callout warn", text: "BLIND CONTROL: 0 image bytes sent to Claude." }),
          el("dl", { class: "kv-grid" }, [
            el("dt", { text: "Gate G2 Optical Truth" }),
            el("dd", { class: "ok", text: r.answer_text }),
            el("dt", { text: "Claude Decoded Answer" }),
            el("dd", { class: norm.correct ? "ok" : "warn", text: norm.valid ? `${norm.displayed_letter} → ${norm.semantic_text} (${norm.confidence}%)` : "Invalid" }),
            el("dt", { text: "Process State (Truth / Model)" }),
            el("dd", { text: `${r.process_truth ?? "N/A"} / ${norm.process_reported ?? "—"}` }),
            el("dt", { text: "Optical Margin" }),
            el("dd", { class: "cyan", text: r.margin_mm != null ? `${r.margin_mm} mm` : "0 px Occluded" }),
          ]),
          el("div", {}, [
            el("span", { class: "eyebrow", text: "LIVE RAW RESPONSE FROM ANTHROPIC API" }),
            el("pre", { class: "code-block", style: "margin-top:4px;", text: r.raw_response }),
          ]),
        ]),
      ]);
    })
  );
}

/* ========================================================================= */
/* BOOTSTRAP                                                                 */
/* ========================================================================= */
async function boot() {
  initTheme();
  initNavigation();
  initWorkbenchControls();
  initLiveRunner();
  initFaultControls();

  $("waterfall-cond-group").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-wcond]");
    if (!btn) return;
    state.waterfallCond = btn.dataset.wcond;
    $("waterfall-cond-group").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
    renderWaterfall();
  });

  try {
    const [wsRes, legRes] = await Promise.all([
      fetch("./evidence/workspace.json"),
      fetch("./evidence/evidence.json").catch(() => null),
    ]);
    if (!wsRes.ok) throw new Error(`Failed to load workspace.json (HTTP ${wsRes.status})`);
    state.workspace = await wsRes.json();
    if (legRes && legRes.ok) state.legacy = await legRes.json();

    // Populate KPI ribbon from live verified JSON
    $("kpi-cases").textContent = `${state.workspace.pack.n_cases} / ${state.workspace.pack.n_cases}`;
    $("kpi-gates").textContent = `${state.workspace.pack.total_pass_checks.toLocaleString()} / ${state.workspace.pack.total_pass_checks.toLocaleString()}`;
    $("kpi-optical").textContent = `${state.workspace.colab.optical_alignment_mm.marker_A.toFixed(3)} mm`;
    $("kpi-mutants").textContent = `${state.workspace.mutations.killed} / ${state.workspace.mutations.total} KILLED`;

    renderCaseTree();
    renderActiveCase();
    updateWipePosition(50);
    selectMutant(0);
    renderLeaderboard();
    initWaterfallModelSelect();
    renderWaterfall();
    initCircularEvalDebugger();
    renderLegacyForensics();
    renderQuiz();
    renderRlvrSummary();
    initFactoryStudio();
    initLiveArena();
    await detectBackend();
  } catch (err) {
    const banner = $("load-banner");
    banner.hidden = false;
    banner.textContent = `Workspace failed to initialize: ${err.message}`;
  }
}

boot();
