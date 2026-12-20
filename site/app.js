"use strict";
// App shell: sidebar pages, full-page Generate studio, batch switcher, and balls-and-stands controls.
// It arranges what factory.js and the modules draw and never changes their data; window.PL3D is read-only here.
(() => {
  const $ = (id) => document.getElementById(id);
  const P = () => window.PL3D;
  const PAGES = ["build", "puzzles", "overview", "data", "models", "scale", "robotics", "export"];
  const ALWAYS_OPEN = new Set(["build", "scale", "robotics"]);
  const body = document.body;
  // Three destinations keep every original deep link and its batch context.
  const sections = {
    build: { build: "Recipe", robotics: "Robotics" },
    puzzles: { puzzles: "Tasks", scale: "Scale" },
    data: { data: "Dataset", overview: "Verification", models: "Models", export: "Export" }
  };
  function sectionLinks(page) {
    const parent = Object.keys(sections).find(key => page in sections[key]);
    const links = Object.entries(sections[parent]).map(([key, title]) => {
      const link = document.createElement("a");
      link.textContent = title;
      link.href = "#" + key;
      if (page === key) link.setAttribute("aria-current", "page");
      return link;
    });
    $("section-nav").replaceChildren(...links);
    return parent;
  }

  /* ---------- Balls and stands controls (built before factory.js reads the form) ---------- */

  function swatches(mount, name, palette, checked) {
    const { el, toHex } = P();
    mount.replaceChildren(...Object.entries(palette).map(([colour, rgb]) =>
      el("label", {}, [
        el("input", { type: "radio", name, value: colour, checked: colour === checked ? true : null }),
        el("span", {}, [el("i", { style: `background:${toHex(rgb)}` }), colour]),
      ])));
  }
  const { OBJECTS } = P();
  swatches($("obj-ball-a"), "obj-ball-a", OBJECTS.balls, OBJECTS.classic.ball_a);
  swatches($("obj-ball-b"), "obj-ball-b", OBJECTS.balls, OBJECTS.classic.ball_b);
  swatches($("obj-pillar"), "obj-pillar", OBJECTS.pillars, OBJECTS.classic.pillar_color);

  // Side view of two stands and balls, drawn to scale (1 px = 1 mm), so a choice can be seen before building.
  function sceneSvg(spec, w = 380, h = 156) {
    const { toHex } = P();
    const r = spec.ball_radius_mm, pillar = toHex(OBJECTS.pillars[spec.pillar_color]);
    const ground = h - 22, half = 59 * 0.62;
    const stands = [["A", w * 0.33, 140], ["B", w * 0.67, 110]];
    const parts = stands.map(([tag, x, height]) => {
      const sh = height * 0.62, top = ground - sh, cy = top - r * 0.62;
      const ball = toHex(OBJECTS.balls[tag === "A" ? spec.ball_a : spec.ball_b]);
      const stand = spec.pillar_shape === "square"
        ? `<rect x="${x - half}" y="${top}" width="${half * 2}" height="${sh}" fill="${pillar}"/>`
        : `<rect x="${x - half}" y="${top}" width="${half * 2}" height="${sh}" fill="${pillar}"/><ellipse cx="${x}" cy="${top}" rx="${half}" ry="6" fill="${pillar}" stroke="rgba(255,255,255,.35)"/>`;
      return `${stand}<circle cx="${x}" cy="${cy}" r="${r * 0.62}" fill="${ball}"/><text x="${x}" y="${ground + 16}" fill="#C9D2DA" font-size="12" text-anchor="middle">${tag}</text>`;
    }).join("");
    return `<svg viewBox="0 0 ${w} ${h}" role="img"><rect width="${w}" height="${h}" fill="#1E252D"/><line x1="12" x2="${w - 12}" y1="${ground}" y2="${ground}" stroke="#56626F"/>${parts}</svg>`;
  }

  const VARIED_EXAMPLES = [
    { ball_radius_mm: 28, ball_a: "yellow", ball_b: "blue", pillar_shape: "square", pillar_color: "clay" },
    { ball_radius_mm: 35, ball_a: "magenta", ball_b: "green", pillar_shape: "round", pillar_color: "sand" },
    { ball_radius_mm: 31, ball_a: "white", ball_b: "red", pillar_shape: "square", pillar_color: "slate" },
  ];

  const TIER_SPEC = {
    1: { h: 105, lr: "122–210", yaw: 43, label: "Tier 1 · Easiest (wide separation)" },
    2: { h: 91, lr: "106–198", yaw: 39, label: "Tier 2 · Moderate" },
    3: { h: 77, lr: "90–187", yaw: 35, label: "Tier 3 · Intermediate" },
    4: { h: 63, lr: "74–176", yaw: 31, label: "Tier 4 · Tight margins" },
    5: { h: 49, lr: "57–163", yaw: 27, label: "Tier 5 · Hardest (2× rejection floor)" },
  };

  function renderTierGauge() {
    const mount = $("tier-gauge");
    if (!mount) return;
    const { el } = P();
    const t = $("tier").value;
    if (!t) {
      mount.replaceChildren(
        el("div", { class: "eng-gauge-row" }, [
          el("span", { text: "Mixed Tiers 1–5" }),
          el("strong", { text: "Height gap 105 → 49 mm · Wrist yaw 43° → 27° · Hard floor 25.0 mm" }),
        ])
      );
      return;
    }
    const spec = TIER_SPEC[Number(t)];
    const pct = Math.min(100, Math.round((spec.h / 120) * 100));
    mount.replaceChildren(
      el("div", { class: "eng-gauge-row" }, [
        el("span", { text: spec.label }),
        el("strong", { text: `Height ${spec.h} mm (${(spec.h / 25).toFixed(1)}× floor) · L/R ${spec.lr} mm · Wrist ±${spec.yaw}°` }),
      ]),
      el("div", { class: "eng-bar" }, [
        el("div", { class: "eng-bar-floor", style: "width:21%", title: "25 mm ambiguity rejection floor" }),
        el("div", { class: "eng-bar-val", style: `width:${pct}%` }),
      ])
    );
  }

  function renderContrastTelemetry(style, spec) {
    const mount = $("contrast-telemetry");
    if (!mount) return;
    const { el, rgbDistance } = P();
    if (style === "varied") {
      mount.replaceChildren(
        el("span", { class: "ct-chip ok", text: "Ball A↔B RGB ≥ 0.45 enforced per set" }),
        el("span", { class: "ct-chip ok", text: "Ball↔Stand RGB ≥ 0.30 enforced" }),
        el("span", { class: "ct-chip", text: "Radius 26–36 mm · 8 ball × 4 stand × 2 shapes" }),
        el("span", { class: "ct-chip", text: "Occluder auto-scales with ball radius" })
      );
      return;
    }
    const s = style === "custom" ? spec : OBJECTS.classic;
    const a = OBJECTS.balls[s.ball_a], b = OBJECTS.balls[s.ball_b], p = OBJECTS.pillars[s.pillar_color];
    const dAB = rgbDistance(a, b), dAP = rgbDistance(a, p), dBP = rgbDistance(b, p);
    const occMm = Math.round(s.ball_radius_mm * 2.5 + 32);
    const chip = (label, val, min) => el("span", {
      class: `ct-chip ${val >= min ? "ok" : "bad"}`,
      text: `${label}: ${val.toFixed(2)} ${val >= min ? "≥" : "<"} ${min.toFixed(2)} ${val >= min ? "PASS" : "FAIL"}`,
    });
    mount.replaceChildren(
      chip("Ball A↔B RGB", dAB, OBJECTS.rules.ballBall),
      chip("Ball A↔Stand", dAP, OBJECTS.rules.ballPillar),
      chip("Ball B↔Stand", dBP, OBJECTS.rules.ballPillar),
      el("span", { class: "ct-chip", text: `Ball Ø ${s.ball_radius_mm * 2} mm · Occluder ${occMm} mm` })
    );
  }

  function renderBuildPreview() {
    const stats = $("build-preview-stats");
    const eta = $("build-eta");
    if (!stats) return;
    const { el } = P();
    const triplets = Number(document.querySelector('input[name="triplets"]:checked')?.value || 2);
    const occRaw = $("occluded").value;
    const occluded = occRaw === "" ? Math.ceil(triplets / 3) : Number(occRaw);
    const tasks = triplets * 3 + occluded;
    const primaryImages = tasks * 2;
    const sensorMaps = tasks * 6;
    const dataPoints = tasks * 26;
    const audit = $("audit").checked;
    const style = document.querySelector('input[name="objects-style"]:checked')?.value || "varied";
    const skillVal = $("skill").value;
    const tierVal = $("tier").value;

    const estSecLow = Math.max(8, Math.round(tasks * 1.4 + (audit ? 10 : 0)));
    const estSecHigh = Math.round(estSecLow * 1.6);

    const rows = [
      ["Visual tasks", `${tasks} (${triplets} triplets × 3 + ${occluded} hidden-ball)`],
      ["Total images & sensor maps", `${primaryImages} RGB/BP + ${sensorMaps} Depth/Seg/Fit = ${primaryImages + sensorMaps} visuals`],
      ["Structured telemetry points", `${dataPoints.toLocaleString("en-US")} verified fields (${tasks} × 26 per item)`],
      ["Balls & stands", style === "varied" ? "Varied per set (26–36 mm, 8 colors)" : style === "custom" ? "Custom engineered spec" : "Classic (32 mm orange/teal, round slate)"],
      ["Skill & difficulty", `${skillVal === "both" ? "Both skills" : skillVal === "wrist_horizontal_order" ? "Wrist Left/Right" : "World Height"} · ${tierVal ? `Tier ${tierVal}` : "Mixed 1–5"}`],
      ["Verifier self-test", audit ? "20/20 planted mistakes audited live" : "Off (faster build)"],
    ];
    stats.replaceChildren(...rows.map(([k, v]) => el("div", {}, [el("dt", { text: k }), el("dd", { text: v })])));
    if (eta) eta.textContent = `~${estSecLow}–${estSecHigh} s on Cloud Run MuJoCo`;
    renderTierGauge();
  }

  function renderObjects() {
    const style = document.querySelector('input[name="objects-style"]:checked')?.value || "varied";
    $("objects-custom").hidden = style !== "custom";
    $("obj-radius-out").textContent = `${$("obj-radius").value} mm`;
    const hint = $("objects-hint");
    const preview = $("objects-preview");
    hint.classList.remove("error");
    let currentSpec = OBJECTS.classic;
    if (style === "classic") {
      hint.textContent = "Orange ball A and teal ball B on round slate stands (matches the Seed-42 reference batch).";
      preview.innerHTML = sceneSvg(OBJECTS.classic);
    } else if (style === "varied") {
      hint.textContent = "Each question set draws its own ball size, color pair, and stand shape from the seed. All three variants of a set share one look.";
      preview.innerHTML = `<div class="varied-row">${VARIED_EXAMPLES.map((x) => sceneSvg(x, 240, 140)).join("")}</div><p>Examples of the range. Your seed decides every draw.</p>`;
    } else {
      const pick = (name) => document.querySelector(`input[name="${name}"]:checked`)?.value;
      const spec = {
        ball_radius_mm: Number($("obj-radius").value),
        ball_a: pick("obj-ball-a"),
        ball_b: pick("obj-ball-b"),
        pillar_shape: pick("obj-shape"),
        pillar_color: pick("obj-pillar"),
      };
      currentSpec = spec;
      const problem = P().objectsProblem({ style: "custom", ...spec });
      hint.textContent = problem || "Every task in this batch uses this geometry and color pair.";
      hint.classList.toggle("error", Boolean(problem));
      preview.innerHTML = sceneSvg(spec);
    }
    renderContrastTelemetry(style, currentSpec);
    renderBuildPreview();
  }

  const PRESETS = {
    stress: { seed: 777001, triplets: 3, skill: "both", tier: "5", occluded: "2", style: "varied", audit: true },
    diversity: { seed: 921732, triplets: 4, skill: "both", tier: "", occluded: "4", style: "varied", audit: false },
    chirality: { seed: 404040, triplets: 2, skill: "wrist_horizontal_order", tier: "4", occluded: "1", style: "custom", radius: 36, a: "yellow", b: "blue", shape: "square", pillar: "clay", audit: true },
    occlusion: { seed: 808808, triplets: 1, skill: "world_height_order", tier: "3", occluded: "4", style: "custom", radius: 28, a: "magenta", b: "green", shape: "square", pillar: "stone", audit: false },
    fast: { seed: 31415, triplets: 1, skill: "both", tier: "", occluded: "1", style: "classic", audit: false },
  };

  function applyPreset(name) {
    const p = PRESETS[name];
    if (!p) return;
    $("seed").value = String(p.seed);
    const tr = document.querySelector(`input[name="triplets"][value="${p.triplets}"]`);
    if (tr) tr.checked = true;
    $("skill").value = p.skill;
    $("tier").value = p.tier;
    $("occluded").value = p.occluded;
    $("audit").checked = p.audit;
    const st = document.querySelector(`input[name="objects-style"][value="${p.style}"]`);
    if (st) st.checked = true;
    if (p.style === "custom") {
      $("obj-radius").value = String(p.radius);
      document.querySelector(`input[name="obj-ball-a"][value="${p.a}"]`)?.click();
      document.querySelector(`input[name="obj-ball-b"][value="${p.b}"]`)?.click();
      document.querySelector(`input[name="obj-shape"][value="${p.shape}"]`)?.click();
      document.querySelector(`input[name="obj-pillar"][value="${p.pillar}"]`)?.click();
    }
    $("batch-form").dispatchEvent(new Event("input", { bubbles: true }));
    $("batch-form").dispatchEvent(new Event("change", { bubbles: true }));
    document.querySelectorAll("#recipe-presets .preset-btn").forEach((b) => b.classList.toggle("is-on", b.dataset.preset === name));
    P().toast(`Loaded preset: ${name}`);
  }
  document.querySelectorAll("#recipe-presets .preset-btn").forEach((b) =>
    b.addEventListener("click", () => applyPreset(b.dataset.preset))
  );
  document.addEventListener("pl3d:form", renderObjects);
  $("batch-form").addEventListener("input", renderObjects);
  $("batch-form").addEventListener("change", renderObjects);

  /* ---------- Pages ---------- */

  function route() {
    let page = location.hash.replace("#", "");
    if (!PAGES.includes(page)) page = ("hasBatch" in body.dataset) ? "puzzles" : "build";
    if (!("hasBatch" in body.dataset) && !ALWAYS_OPEN.has(page)) page = "build";
    const parent = sectionLinks(page);
    body.dataset.page = page;
    document.querySelectorAll(".work .page").forEach((p) => p.classList.toggle("is-active", p.dataset.page === page));
    document.querySelectorAll(".sidenav a").forEach((a) => {
      if (a.dataset.page === parent) {
        a.setAttribute("aria-current", "page");
        a.scrollIntoView({ block: "nearest", inline: "nearest" });
      } else {
        a.removeAttribute("aria-current");
      }
    });
    if (page === "models") {
      $("models-empty").hidden = !($("models").hidden && !$("insights-mount").childElementCount);
    }
    return page;
  }

  function go(page) {
    if (location.hash === `#${page}`) { route(); return; }
    location.hash = page;
  }

  window.addEventListener("hashchange", () => {
    const requested = location.hash.slice(1);
    if (!("hasBatch" in body.dataset) && PAGES.includes(requested) && !ALWAYS_OPEN.has(requested)) {
      $("open-example-btn").click();
    }
    route();
    window.scrollTo({ top: 0 });
    $("work").focus({ preventScroll: true });
  });

  /* ---------- New batch & Batch switcher ---------- */

  const batches = $("batches-dialog");
  function openNew() {
    if (batches.open) batches.close();
    renderObjects();
    go("build");
    window.scrollTo({ top: 0 });
    setTimeout(() => $("seed")?.focus(), 40);
  }
  $("open-new").addEventListener("click", openNew);
  $("batches-new").addEventListener("click", openNew);

  $("switcher").addEventListener("click", () => {
    const box = $("switcher").getBoundingClientRect();
    batches.style.left = `${Math.max(12, Math.min(box.left, innerWidth - 372))}px`;
    batches.style.top = `${box.bottom + 6}px`;
    batches.showModal();
  });
  batches.addEventListener("click", (e) => {
    if (e.target === batches || e.target.closest("#recent button")) batches.close();
  });

  /* ---------- Building and opening batches ---------- */

  document.addEventListener("pl3d:building", () => {
    body.dataset.running = "";
    if (batches.open) batches.close();
    const qcBtn = $("qc-go");
    if (qcBtn) { qcBtn.disabled = true; qcBtn.textContent = "Generating…"; }
    window.scrollTo({ top: 0 });
  });

  // factory.js disables the Build button while it works; when it is enabled again the build is over.
  new MutationObserver(() => {
    if (!$("generate").disabled) {
      delete body.dataset.running;
      const qcBtn = $("qc-go");
      if (qcBtn) { qcBtn.disabled = false; qcBtn.textContent = "Generate batch"; }
    }
  }).observe($("generate"), { attributes: true, attributeFilter: ["disabled"] });

  // The moment ANY batch is ready (newly built or opened), land directly on Factory Floor (unless user explicitly asked for another hash on initial load).
  let initialBatchLoaded = false;
  document.addEventListener("pl3d:batch", (e) => {
    const batch = e.detail;
    body.dataset.hasBatch = "";
    $("switcher-label").textContent = batch.title;
    document.querySelector('[data-count="puzzles"]').textContent = String(batch.cases.length);
    const currentHash = location.hash.replace("#", "");
    if (!initialBatchLoaded && PAGES.includes(currentHash) && currentHash !== "build") {
      initialBatchLoaded = true;
      route();
      return;
    }
    initialBatchLoaded = true;
    go("puzzles");
  });

  /* ---------- Export page: one row per file, saying what it holds ---------- */

  function exportRows() {
    const list = $("batch-actions");
    const copy = $("copy-api");
    [...list.querySelectorAll("button.btn-secondary")].forEach((button) => {
      const { el } = P();
      const row = el("div", { class: "export-row" }, [
        el("div", {}, [el("strong", { text: button.textContent }), el("p", { text: button.title })]),
      ]);
      button.replaceWith(row);
      button.setAttribute("aria-label", `Download ${button.textContent}`);
      button.textContent = "Download";
      row.append(button);
    });
    list.append(copy);
  }

  document.addEventListener("DOMContentLoaded", () => {
    exportRows();
    renderObjects();
    route();
  });

  window.PL3D_NAV = { go, openNew };
})();
