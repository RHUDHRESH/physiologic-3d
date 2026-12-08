"use strict";
// Data Lab module: the open view of a batch's data, rendered into #datalab-mount on pl3d:batch.
// Contract: listen for "pl3d:batch" (detail = batch); read helpers from window.PL3D; never edit factory.js.
// Example batch: files in site/evidence/datalab/, written by scripts/build_data_lab.py.
// Live batches: the engine's response (cases[].parameters, cases[].sensors, sensor_summary, generation).

(() => {
  const ROOT = "evidence/datalab/";
  const P = () => window.PL3D;
  const ui = { tab: "pictures", view: "exo", caseId: null, setId: null, filters: { variant: "", skill: "", tier: "" },
    sort: { key: null, dir: 1 }, groups: new Set(["Puzzle", "Answer", "Recipe", "Scene", "Objects", "Check", "Traps"]) };
  let ctx = null;
  let token = 0;
  const cache = new Map();

  const getJSON = (url) => {
    if (!cache.has(url)) cache.set(url, fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${url}: HTTP ${r.status}`)))));
    return cache.get(url);
  };

  const TABS = [["pictures", "Pictures"], ["table", "Table"], ["seed", "What the seed means"], ["code", "Use it in code"]];
  const VIEW_LABEL = { exo: "Room camera", wrist: "Wrist camera" };
  const VARIANT_LABEL = { base: "Original", critical_flip: "One thing changed", nuisance_keep: "Only the lights changed", unanswerable_occluded: "Ball hidden" };
  const SKILL_LABEL = { wrist_horizontal_order: "Left or right", world_height_order: "Higher or lower" };
  const REASON = {
    physical_label_or_margin_failed: "too close to call in the physics run",
    unstable_settle: "a ball did not settle on its stand",
    native_optical_verdict_or_margin_failed: "the camera check disagreed or was too close to call",
    native_visibility_floor_failed: "a ball was not visible enough",
    native_process_state_disagreement: "the depth reading disagreed with the physics",
    occluded_alternative_not_observationally_equivalent: "the hidden ball was not fully hidden",
    occluded_blueprint_leaks: "the blueprint gave the hidden ball away",
    matched_triplet_label_failed: "the edit did not flip the answer",
    nuisance_edit_changed_native_geometry: "the lighting edit moved something",
    nuisance_edit_not_rgb_only: "the lighting edit was not a pure lighting change",
    critical_edit_not_visible_in_both_modalities: "the flip edit was not visible in both pictures",
  };
  const answerText = (a) => (a === "CANNOT_DETERMINE" ? "Cannot tell" : a === "SAME_WITHIN_25_MM" ? "About the same" : `Ball ${a}`);
  const isHidden = (c) => c.variant === "unanswerable_occluded";
  const num = (v, d = 0) => P().fmt(v, d);
  const round = (v, d) => (v === null || v === undefined ? null : Math.round(v * 10 ** d) / 10 ** d);

  /* ---------- Data: one shape for the example batch and live batches ---------- */

  function liveRow(c) {
    const p = c.parameters || {};
    const m = c.measurements || {};
    const vp = m.visible_pixels || {};
    const mm = (v) => (v === null || v === undefined ? null : round(v * 1000, 2));
    return {
      case_id: c.id, triplet_id: c.triplet_id, variant: c.variant,
      skill: isHidden(c) ? "world_height_order" : c.route || p.route || null, tier: c.tier ?? p.tier ?? null,
      question: c.question, choices: c.choices.join(" | "), answer: c.answer, answer_index: c.choices.indexOf(c.answer),
      scene_seed: c.seed ?? p.attempt_seed ?? null, attempt: p.attempt ?? null, ordinal: p.ordinal ?? null,
      ball_a_x_mm: mm(p.xy_m?.A?.[0]), ball_a_y_mm: mm(p.xy_m?.A?.[1]), ball_b_x_mm: mm(p.xy_m?.B?.[0]), ball_b_y_mm: mm(p.xy_m?.B?.[1]),
      stand_a_height_mm: mm(p.pedestal_height_m?.A), stand_b_height_mm: mm(p.pedestal_height_m?.B), height_gap_mm: mm(p.height_gap_m),
      wrist_turn_deg: p.wrist_azimuth_deg ?? null,
      light_x_m: p.light_position_m?.[0] ?? null, light_y_m: p.light_position_m?.[1] ?? null, light_z_m: p.light_position_m?.[2] ?? null,
      // Classic scenes carry no objects block and use the classic look.
      ...objectColumns(p.objects),
      // The live engine reports the separation measured from the cameras, not the physics one.
      margin_mm: null, margin_px: m.margin_px ?? null, camera_margin_mm: m.margin_mm ?? null, fit_error_mm: null,
      visible_a_room_px: vp.exo?.A ?? null, visible_b_room_px: vp.exo?.B ?? null,
      visible_a_wrist_px: vp.wrist?.A ?? null, visible_b_wrist_px: vp.wrist?.B ?? null,
      same_at_two_timesteps: null, shortcut_gives_wrong_answer: null, mirror_answer: null,
    };
  }

  function objectColumns(o) {
    const radiusM = o?.ball_radius_m ?? (o?.ball_radius_mm !== undefined ? o.ball_radius_mm / 1000 : 0.032);
    return {
      ball_radius_mm: round(radiusM * 1000, 2), ball_a_colour: o?.ball_colors?.A ?? "orange", ball_b_colour: o?.ball_colors?.B ?? "teal",
      stand_shape: o?.pillar_shape ?? "round", stand_colour: o?.pillar_color ?? "slate",
    };
  }

  async function contextFor(batch) {
    const dictionary = await getJSON(ROOT + "table.json").catch(() => null);
    const columns = dictionary?.columns || [];
    if (batch.kind === "reference") {
      const [generation, index] = await Promise.all([getJSON(ROOT + "generation.json"), getJSON(ROOT + "index.json").catch(() => null)]);
      return { batch, kind: "reference", columns, rows: dictionary.rows, generation, index };
    }
    return { batch, kind: "live", columns, rows: batch.cases.map(liveRow), generation: batch.generation, index: null };
  }

  const caseById = (id) => ctx.batch.cases.find((c) => c.id === id);
  const rowById = (id) => ctx.rows.find((r) => r.case_id === id);

  /* ---------- Small building blocks ---------- */

  function badge(seen) {
    return P().el("span", { class: `dl-badge ${seen ? "seen" : "hidden"}`, text: seen ? "The model sees this" : "Only the checker sees this" });
  }

  function seg(options, value, onPick, label) {
    const { el } = P();
    return el("div", { class: "dl-seg", role: "group", "aria-label": label }, options.map(([v, text]) =>
      el("button", { type: "button", class: v === value ? "on" : null, "aria-pressed": String(v === value), text, onclick: () => onPick(v) })));
  }

  function copyButton(text, label = "Copy") {
    const { el, toast } = P();
    return el("button", { type: "button", class: "btn-quiet dl-copy", text: label, onclick: async () => {
      try { await navigator.clipboard.writeText(typeof text === "function" ? text() : text); toast("Copied"); }
      catch { toast("Couldn’t copy. Select the text instead."); }
    } });
  }

  function codeBlock(text, caption) {
    const { el } = P();
    return el("figure", { class: "dl-code" }, [
      el("figcaption", {}, [el("span", { text: caption }), copyButton(text)]),
      el("pre", {}, [el("code", { text })]),
    ]);
  }

  // A photo of one camera. Example batch: its own file. Live batch: the left or right half of the two-camera image.
  function photo(c, view) {
    const { el } = P();
    if (ctx.kind === "reference") return el("img", { src: `${ROOT}cases/${c.id}/${view}-rgb.webp`, alt: `${VIEW_LABEL[view]} photo of ${c.id}` });
    return el("div", { class: "dl-half", role: "img", "aria-label": `${VIEW_LABEL[view]} photo of ${c.id}`,
      style: `background-image:url("${c.camera}");background-position:${view === "exo" ? "0" : "100%"} 0` });
  }

  function sensorSrc(c, view, kind) {
    if (ctx.kind === "reference") return `${ROOT}cases/${c.id}/${view}-${kind}.webp`;
    return c.sensors?.[view]?.[kind] || null;
  }

  async function statsFor(c, view) {
    if (ctx.kind === "reference") {
      const sheet = await getJSON(`${ROOT}cases/${c.id}/sheet.json`);
      return { stats: sheet.views[view].stats, camera: sheet.views[view].camera, hiddenWorld: sheet.hidden_world || null };
    }
    const s = c.sensors?.[view];
    const counts = ctx.batch.sensorSummary?.hidden_world_differing_pixels?.[c.id];
    return { stats: s?.stats || null, camera: s?.camera || null, hiddenWorld: counts ? { differing_pixels: counts } : null };
  }

  /* ---------- Pictures ---------- */

  function puzzlePicker() {
    const { el } = P();
    const cases = ctx.batch.cases;
    const groups = new Map();
    for (const c of cases) {
      const g = c.triplet_id ? `Question set ${Number(c.triplet_id.split("-")[1]) + 1}, ${SKILL_LABEL[c.route] || ""}` : "Ball hidden";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(c);
    }
    const select = el("select", { class: "dl-select", "aria-label": "Puzzle", onchange: (e) => { ui.caseId = e.target.value; render(); } },
      [...groups].map(([g, list]) => el("optgroup", { label: g }, list.map((c) =>
        el("option", { value: c.id, selected: c.id === ui.caseId ? true : null, text: `${VARIANT_LABEL[c.variant]}, ${c.id}` })))));
    const step = (d) => {
      const i = cases.findIndex((c) => c.id === ui.caseId);
      ui.caseId = cases[(i + d + cases.length) % cases.length].id;
      render();
    };
    return el("div", { class: "dl-picker" }, [
      el("button", { type: "button", class: "btn-secondary dl-step", "aria-label": "Previous puzzle", text: "‹", onclick: () => step(-1) }),
      select,
      el("button", { type: "button", class: "btn-secondary dl-step", "aria-label": "Next puzzle", text: "›", onclick: () => step(1) }),
      el("button", { type: "button", class: "btn-quiet", text: "Open this puzzle", onclick: () => P().openTask(caseById(ui.caseId)) }),
    ]);
  }

  function depthLegend(range) {
    const { el } = P();
    if (!range) return null;
    return el("div", { class: "dl-ramp" }, [
      el("span", { text: `${num(range.near_m * 1000)} mm` }), el("i", { "aria-hidden": "true" }), el("span", { text: `${num(range.far_m * 1000)} mm` }),
    ]);
  }

  function segLegend(segments) {
    const { el } = P();
    if (!segments) return null;
    return el("ul", { class: "dl-legend" }, segments.map((s) =>
      el("li", {}, [el("i", { style: `background:${s.colour}`, "aria-hidden": "true" }), el("span", { text: s.name }), el("strong", { text: num(s.pixels) })])));
  }

  function fitLines(stats, trueRadiusMm) {
    const { el } = P();
    const fits = stats?.sphere_fits || {};
    const lines = Object.entries(fits).map(([tag, f]) => el("li", {}, [
      el("strong", { text: `Ball ${tag}` }),
      ` ${num(stats.visible_pixels[tag])} px seen; sphere radius ${num(f.radius_mm, 2)} mm (true ${num(trueRadiusMm, 0)} mm), surface fit within ${num(f.surface_residual_mm, 3)} mm; centre at (${f.centre_world_mm.map((v) => num(v, 1)).join(", ")}) mm`,
    ]));
    for (const tag of ["A", "B"]) {
      if (!fits[tag] && stats?.visible_pixels && stats.visible_pixels[tag] === 0) lines.push(el("li", {}, [el("strong", { text: `Ball ${tag}` }), " 0 px seen, so nothing to measure."]));
    }
    return el("ul", { class: "dl-facts" }, lines);
  }

  function card({ title, seen, image, meaning, extra }) {
    const { el } = P();
    return el("figure", { class: "dl-card" }, [
      el("div", { class: "dl-frame" }, [image || el("div", { class: "dl-missing", text: "Not in this batch. Build with the updated engine to get it." })]),
      el("figcaption", {}, [el("div", { class: "dl-card-head" }, [el("h4", { text: title }), badge(seen)]), el("p", { text: meaning }), extra || null]),
    ]);
  }

  const img = (src, alt) => (src ? P().el("img", { src, alt }) : null);

  async function picturesTab(my) {
    const { el } = P();
    const c = caseById(ui.caseId);
    const view = ui.view;
    const { stats, hiddenWorld } = await statsFor(c, view).catch(() => ({}));
    if (my !== token) return null;
    const viewName = VIEW_LABEL[view].toLowerCase();
    const cards = el("div", { class: "dl-cards" }, [
      card({ title: `Photo, ${viewName}`, seen: true, image: photo(c, view),
        meaning: view === "exo" ? "What a camera in the room sees. This, the wrist photo and the question are all a model gets." : "What the camera on the robot's wrist sees. Left-right questions are asked in this camera's frame." }),
      card({ title: "Depth", seen: false, image: img(sensorSrc(c, view, "depth"), `Depth image, ${viewName}`),
        meaning: "Distance from the camera to every surface, bright near and dark far. The checker turns these pixels back into 3D points.", extra: depthLegend(stats?.depth_range) }),
      card({ title: "Objects", seen: false, image: img(sensorSrc(c, view, "segmentation"), `Object map, ${viewName}`),
        meaning: "Which object every pixel belongs to. Counting a ball's pixels is how the checker knows it is visible enough.", extra: segLegend(stats?.segments) }),
      card({ title: "What the checker measured", seen: false, image: img(sensorSrc(c, view, "checker"), `Checker overlay, ${viewName}`),
        meaning: "Outline: the ball's pixels. White ring and cross: the sphere fitted to its depth pixels, drawn back onto the photo. The answer comes from these centres, not from the physics engine.", extra: stats ? fitLines(stats, rowById(c.id)?.ball_radius_mm ?? 32) : null }),
      card({ title: "Blueprint", seen: true, image: ctx.kind === "reference" ? img(`${ROOT}cases/${c.id}/blueprint.webp`, "Blueprint") : img(c.blueprint, "Blueprint"),
        meaning: "A plan and side drawing of the same scene with the wrist camera marked, given to models as an alternative to photos." }),
    ]);
    const parts = [el("div", { class: "dl-toolbar" }, [puzzlePicker(), seg(Object.entries(VIEW_LABEL), view, (v) => { ui.view = v; render(); }, "Camera")]),
      puzzleLine(c), cards];
    if (c.triplet_id) parts.push(await changesBlock(c, view, my));
    if (isHidden(c)) parts.push(hiddenBlock(c, hiddenWorld));
    return el("div", {}, parts);
  }

  function puzzleLine(c) {
    const { el } = P();
    const r = rowById(c.id) || {};
    const bits = [`${VARIANT_LABEL[c.variant]}.`, `Verified answer: ${answerText(c.answer)}.`];
    if (r.tier) bits.push(`Difficulty ${r.tier}.`);
    if (r.scene_seed !== null && r.scene_seed !== undefined) bits.push(`Scene seed ${r.scene_seed}${r.attempt ? `, kept on try ${r.attempt}` : ""}.`);
    return el("p", { class: "dl-line" }, [el("strong", { text: c.question.split(". ").slice(1).join(". ") || c.question }), " ", bits.join(" ")]);
  }

  async function changesBlock(c, view, my) {
    const { el } = P();
    const tid = c.triplet_id;
    let counts = null;
    if (ctx.kind === "reference") counts = (await getJSON(`${ROOT}triplets/${tid}/changes.json`).catch(() => null))?.changed_pixels || null;
    else counts = ctx.batch.sensorSummary?.triplet_changes?.[tid] || null;
    if (my !== token) return el("div");
    const total = 512 * 512;
    const kinds = [["rgb", "Photo"], ["depth", "Depth"], ["segmentation", "Objects"]];
    const rows = ["critical_flip", "nuisance_keep"].map((variant) => {
      const cells = kinds.map(([kind, label]) => {
        const n = counts?.[variant]?.[view]?.[kind];
        let image = null;
        if (ctx.kind === "reference") image = img(`${ROOT}triplets/${tid}/${variant}-${view}-${kind}.webp`, `${label} changes`);
        else if (kind === "rgb") image = liveDiff(`${tid}-base`, `${tid}-${variant}`, view);
        return el("figure", { class: "dl-diff" }, [
          el("div", { class: "dl-frame" }, [image || el("div", { class: "dl-missing", text: n === undefined ? "Not sent by this engine" : n === 0 ? "No pixel changed" : "Changed; see the count" })]),
          el("figcaption", {}, [el("strong", { text: label }), el("span", { text: n === undefined ? "n/a" : `${num(n)} of ${num(total)} pixels changed` })]),
        ]);
      });
      const rule = variant === "nuisance_keep"
        ? "Rule: only the light moved, so depth and objects must not change at all, and the answer stays the same."
        : "Rule: one physical change, visible in the pictures, so the answer must reverse.";
      // The verdict reads the measured counts; it never assumes the rule held.
      const moved = (v) => { const k = counts?.[variant]?.[v]; return k ? (k.rgb || 0) + (k.depth || 0) + (k.segmentation || 0) : 0; };
      const other = view === "exo" ? "wrist" : "exo";
      let verdict = null;
      if (counts?.[variant]?.[view]) {
        if (variant === "nuisance_keep") {
          const k = counts[variant][view];
          verdict = k.depth === 0 && k.segmentation === 0
            ? ["pass", "Holds: 0 depth and 0 object pixels changed."]
            : ["fail", `Broken: ${num(k.depth)} depth and ${num(k.segmentation)} object pixels changed.`];
        } else if (moved(view) > 0) verdict = ["pass", "The edit shows up in these pictures."];
        else if (moved(other) > 0) verdict = ["pass", `Nothing moved for this camera: the edit turned the ${VIEW_LABEL[other].toLowerCase()}, so switch to it to see the change.`];
        else verdict = ["fail", "Broken: no camera saw the edit."];
      }
      return el("div", { class: "dl-change-row" }, [
        el("div", { class: "dl-change-head" }, [el("h4", { text: `${VARIANT_LABEL[variant]} vs the original` }), el("p", { class: "hint", text: rule }),
          verdict ? el("p", { class: `dl-verdict ${verdict[0]}`, text: verdict[1] }) : null]),
        el("div", { class: "dl-diffs" }, cells),
      ]);
    });
    return el("section", { class: "dl-block" }, [
      el("h3", { text: `What each edit changed, ${VIEW_LABEL[view].toLowerCase()}` }),
      el("p", { class: "hint", text: "Magenta marks pixels that differ from the original. On photos, stronger magenta means a bigger change. The checker compares depth and object maps exactly, pixel for pixel." }),
      ...rows,
    ]);
  }

  // Live batches: compute the photo difference in the browser from the two-camera images the engine sent.
  function liveDiff(baseId, otherId, view) {
    const { el } = P();
    const a = caseById(baseId)?.camera;
    const b = caseById(otherId)?.camera;
    if (!a || !b) return null;
    const canvas = el("canvas", { width: 256, height: 256, class: "dl-canvas", role: "img", "aria-label": "Photo changes" });
    const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
    Promise.all([load(a), load(b)]).then(([ia, ib]) => {
      const sx = view === "exo" ? 0 : ia.naturalWidth / 2;
      const w = ia.naturalWidth / 2, h = ia.naturalHeight;
      const g = canvas.getContext("2d", { willReadFrequently: true });
      g.drawImage(ib, sx, 0, w, h, 0, 0, 256, 256);
      const B = g.getImageData(0, 0, 256, 256).data;
      g.drawImage(ia, sx, 0, w, h, 0, 0, 256, 256);
      const out = g.getImageData(0, 0, 256, 256);
      const A = out.data;
      for (let i = 0; i < A.length; i += 4) {
        const size = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]));
        const wgt = Math.min(1, size / 48);
        const grey = ((A[i] + A[i + 1] + A[i + 2]) / 3) * 0.35 + 150;
        A[i] = grey * (1 - wgt) + 200 * wgt; A[i + 1] = grey * (1 - wgt) + 40 * wgt; A[i + 2] = grey * (1 - wgt) + 140 * wgt;
      }
      g.putImageData(out, 0, 0);
    }).catch(() => {});
    return canvas;
  }

  function hiddenBlock(c, hidden) {
    const { el } = P();
    const d = hidden?.differing_pixels;
    const total = d ? Object.values(d).reduce((s, v) => s + v.rgb + v.depth + v.segmentation, 0) : null;
    const world = (label, w) => el("div", { class: "dl-world" }, [el("h4", { text: label }),
      el("p", { text: w ? `Stand A is ${num(w.stand_a_height_mm)} mm tall, so if you could see it the answer would be ${answerText(w.answer_if_visible)}.` : "Stand A has the other height, so the answer would be the opposite." })]);
    return el("section", { class: "dl-block" }, [
      el("h3", { text: "Two worlds, one set of pictures" }),
      el("p", { class: "hint", text: "To prove a hidden-ball puzzle can't be answered, the factory builds a second scene where the hidden ball's stand has the opposite height, photographs it with the same cameras, and requires every picture to come out identical." }),
      el("div", { class: "dl-worlds" }, [
        world("This world", hidden?.this_world), el("div", { class: "dl-equals", text: "=" }), world("The other world", hidden?.other_world),
      ]),
      d ? el("table", { class: "dl-mini" }, [
        el("thead", {}, el("tr", {}, ["Differing pixels", "Photo", "Depth", "Objects"].map((t, i) => el("th", { class: i ? "num-col" : null, text: t })))),
        el("tbody", {}, Object.entries(d).map(([view, v]) => el("tr", {}, [el("td", { text: VIEW_LABEL[view] }),
          ...["rgb", "depth", "segmentation"].map((k) => el("td", { class: "num-col", text: num(v[k]) }))]))),
      ]) : el("p", { class: "hint", text: "This engine did not send the comparison counts." }),
      total === 0 ? el("p", { class: "dl-verdict pass", text: "Every camera sees exactly the same pixels in both worlds, so the only honest answer is “cannot tell”." }) : null,
    ]);
  }

  /* ---------- Table ---------- */

  function visibleColumns() {
    return ctx.columns.filter((col) => ui.groups.has(col.group) && ctx.rows.some((r) => r[col.key] !== null && r[col.key] !== undefined));
  }

  function filteredRows() {
    const f = ui.filters;
    let rows = ctx.rows.filter((r) => (!f.variant || r.variant === f.variant) && (!f.skill || r.skill === f.skill) && (!f.tier || String(r.tier) === f.tier));
    if (ui.sort.key) {
      const k = ui.sort.key, d = ui.sort.dir;
      rows = rows.slice().sort((a, b) => {
        const x = a[k], y = b[k];
        if (x === y) return 0;
        if (x === null || x === undefined) return 1;
        if (y === null || y === undefined) return -1;
        return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * d;
      });
    }
    return rows;
  }

  function cellText(col, v) {
    if (v === null || v === undefined) return "—";
    if (typeof v === "boolean") return v ? "yes" : "no";
    if (typeof v === "number") {
      if (col.unit === "m") return num(v, 2);
      if (col.unit === "mm") return num(v, col.key === "fit_error_mm" ? 3 : 1);
      if (col.key === "margin_px") return num(v, 1);
      return col.key === "scene_seed" ? String(v) : num(v);
    }
    if (col.key === "variant") return VARIANT_LABEL[v] || v;
    if (col.key === "skill") return SKILL_LABEL[v] || v;
    return String(v);
  }

  const csvCell = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  function toCSV(rows, cols) {
    return [cols.map((c) => c.key).join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c.key])).join(","))].join("\n") + "\n";
  }

  function batchName() {
    const r = ctx.batch.recipe || {};
    return ctx.kind === "reference" ? "physiologic3d-seed42-example" : `physiologic3d-seed${r.seed}`;
  }

  function tableTab() {
    const { el, download } = P();
    const cols = visibleColumns();
    const rows = filteredRows();
    const options = (key, labels) => {
      const values = [...new Set(ctx.rows.map((r) => r[key]).filter((v) => v !== null && v !== undefined))].sort();
      return [el("option", { value: "", text: "All" }), ...values.map((v) => el("option", { value: String(v), selected: String(v) === ui.filters[key] ? true : null, text: labels ? labels[v] || v : String(v) }))];
    };
    const filter = (key, label, labels) => el("label", { class: "dl-filter" }, [el("span", { text: label }),
      el("select", { onchange: (e) => { ui.filters[key] = e.target.value; render(); } }, options(key, labels))]);
    const groups = [...new Set(ctx.columns.map((c) => c.group))];
    const groupToggles = el("div", { class: "dl-groups", role: "group", "aria-label": "Column groups" }, groups.map((g) =>
      el("label", { class: "dl-chip" }, [el("input", { type: "checkbox", checked: ui.groups.has(g) ? true : null,
        onchange: (e) => { e.target.checked ? ui.groups.add(g) : ui.groups.delete(g); render(); } }), el("span", { text: g })])));
    const head = el("tr", {}, [el("th", { scope: "col", class: "dl-thumb-col", text: "" }), ...cols.map((col) => {
      const sorted = ui.sort.key === col.key;
      return el("th", { scope: "col", class: col.unit && col.unit !== "1-5" ? "num-col" : null, title: col.meaning,
        "aria-sort": sorted ? (ui.sort.dir > 0 ? "ascending" : "descending") : "none" }, [
        el("button", { type: "button", onclick: () => { ui.sort = { key: col.key, dir: sorted ? -ui.sort.dir : 1 }; render(); } }, [
          el("span", { text: col.label }), col.unit ? el("small", { text: col.unit }) : null, sorted ? el("i", { text: ui.sort.dir > 0 ? "▲" : "▼", "aria-hidden": "true" }) : null]),
      ]);
    })]);
    const body = rows.map((r) => {
      const c = caseById(r.case_id);
      return el("tr", { class: r.case_id === ui.caseId ? "on" : null }, [
        el("td", { class: "dl-thumb-col" }, [el("button", { type: "button", class: "dl-thumb", title: "See every picture of this puzzle",
          onclick: () => { ui.caseId = r.case_id; ui.tab = "pictures"; render(true); } }, [photo(c, "exo")])]),
        ...cols.map((col) => el("td", { class: typeof r[col.key] === "number" && col.key !== "scene_seed" ? "num-col" : null, text: cellText(col, r[col.key]) })),
      ]);
    });
    const origin = location.origin;
    const pandas = ctx.kind === "reference"
      ? `import pandas as pd\n\ndf = pd.read_csv("${origin}/${ROOT}table.csv")\nprint(df.groupby(["variant", "tier"])["margin_mm"].describe())`
      : `import pandas as pd\n\ndf = pd.read_csv("${batchName()}.csv")  # the file from "Download CSV"\nprint(df.groupby(["variant", "tier"])["camera_margin_mm"].describe())`;
    return el("div", {}, [
      el("div", { class: "dl-toolbar" }, [
        filter("variant", "Version", VARIANT_LABEL), filter("skill", "Skill", SKILL_LABEL), filter("tier", "Difficulty"),
        el("div", { class: "dl-actions" }, [
          el("button", { type: "button", class: "btn-secondary", text: `Download CSV (${rows.length} rows)`,
            onclick: () => download(`${batchName()}.csv`, toCSV(rows, ctx.columns), "text/csv") }),
          el("button", { type: "button", class: "btn-secondary", text: "Download JSON",
            onclick: () => download(`${batchName()}.json`, JSON.stringify({ columns: ctx.columns, rows }, null, 1), "application/json") }),
          el("button", { type: "button", class: "btn-quiet", text: "Data dictionary (.csv)",
            onclick: () => download("physiologic3d-data-dictionary.csv", toCSV(ctx.columns.map((c) => ({ ...c, model_sees: c.model_sees ? "yes" : "no" })), ["key", "label", "unit", "group", "model_sees", "meaning"].map((key) => ({ key }))), "text/csv") }),
          copyButton(pandas, "Copy pandas code"),
        ]),
      ]),
      groupToggles,
      el("p", { class: "hint", text: `${rows.length} of ${ctx.rows.length} puzzles, ${cols.length} columns shown (${ctx.columns.length} in the download). Hover a column name for what it means; click it to sort; click a picture to see every image of that puzzle.${ctx.kind === "live" ? " Live builds report the separation from the cameras; the physics-only columns are filled for the example batch." : ""}` }),
      el("div", { class: "dl-table-wrap", tabindex: "0", role: "region", "aria-label": "Puzzle table" }, [
        el("table", { class: "dl-table" }, [el("thead", {}, head), el("tbody", {}, body)]),
      ]),
    ]);
  }

  /* ---------- Seed ---------- */

  function sets() {
    const g = ctx.generation;
    if (!g) return [];
    const out = (g.attempts?.triplets || []).map((t, i) => ({ id: t.triplet_id, index: i, kind: "set", route: t.route, attempts: t.attempts, tier: t.tier,
      rejected: t.rejected || [], caseId: `${t.triplet_id}-base` }));
    (g.attempts?.occluded || []).forEach((o, i) => out.push({ id: o.case_id, index: i, kind: "hidden", route: o.route, attempts: o.attempts, tier: o.tier,
      rejected: o.rejected || [], caseId: o.case_id }));
    return out;
  }

  function seedStep(title, formula, result, note) {
    const { el } = P();
    return el("li", { class: "dl-seed-step" }, [el("h4", { text: title }), formula ? el("code", { text: formula }) : null,
      el("p", { class: "dl-seed-result" }, result), note ? el("p", { class: "hint", text: note }) : null]);
  }

  async function seedTab(my) {
    const { el } = P();
    const all = sets();
    if (!all.length) return el("p", { class: "hint", text: "This batch did not come with a generation log, so its seed can't be traced here. Rebuild it to get one." });
    if (!all.some((s) => s.id === ui.setId)) ui.setId = all[0].id;
    const set = all.find((s) => s.id === ui.setId);
    const g = ctx.generation;
    const S = g.recipe.seed;
    const p = g.parameters[set.caseId];
    const c = caseById(set.caseId);
    const tryN = set.attempts;
    const offset = set.kind === "set" ? 200000 : 400000;
    const sceneSeed = S + set.index + offset + 4001 * (tryN - 1);
    const slot = set.index + 10 * (tryN - 1);
    const skillIndex = set.route === "world_height_order" ? 1 : 0;
    const salt = set.kind === "set" ? 1231 : 3021;
    const mm = (v) => num(v * 1000, 1);
    const fixedTier = g.recipe.tier;
    const scale = await getJSON("evidence/scale.json").catch(() => null);
    if (my !== token) return null;
    const det = scale?.determinism;

    const picker = el("label", { class: "dl-filter" }, [el("span", { text: "Trace" }), el("select", { onchange: (e) => { ui.setId = e.target.value; render(); } },
      all.map((s) => el("option", { value: s.id, selected: s.id === ui.setId ? true : null,
        text: s.kind === "set" ? `Question set ${s.index + 1} (${SKILL_LABEL[s.route]})` : `Hidden-ball puzzle ${s.index + 1}` })))]);

    const steps = el("ol", { class: "dl-seed-steps" }, [
      seedStep("1. The batch seed", null, [el("strong", { text: String(S) }), ` is the only random input. Everything below follows from it and from the settings (${g.recipe.triplets} question sets, ${g.recipe.occluded} hidden-ball puzzles${fixedTier ? `, difficulty fixed at ${fixedTier}` : ""}).`]),
      seedStep("2. A seed for this scene", `${S} + ${set.index} (${set.kind === "set" ? "set" : "puzzle"} number) + ${offset} + 4001 × (try ${tryN} − 1) = ${sceneSeed}`,
        [el("strong", { text: String(p?.attempt_seed ?? sceneSeed) }), p && p.attempt_seed !== sceneSeed ? " (the log disagrees with the formula; trust the log)" : ". Every question set and every retry gets its own number, so no two scenes share random values."]),
      seedStep("3. Shuffle the answer order", `random stream (${sceneSeed}, slot ${slot}, ${salt})`, [`Choices in the order a model sees them: `, el("strong", { text: c.choices.join(" · ").replace(/_/g, " ") }),
        `. The right one is in position ${c.choices.indexOf(c.answer) + 1}.`], "The slot is the set number + 10 × (try − 1). Shuffling per set stops a model from learning that the answer is usually in one place."),
      seedStep("4. Place the stands", `random stream (${sceneSeed}, slot ${slot}, skill ${skillIndex})`, p ? [
        `Stand A at x ${mm(p.xy_m.A[0])}, y ${mm(p.xy_m.A[1])} mm; stand B at x ${mm(p.xy_m.B[0])}, y ${mm(p.xy_m.B[1])} mm. `,
        `Drawn from fixed ranges: each stand 110 to 145 mm either side of the centre in x, and 7 to 31 mm off the centre line in y.`] : ["No parameters in the log."]),
      seedStep("5. Set the difficulty and which ball is higher", fixedTier ? `difficulty fixed at ${fixedTier}` : `difficulty = slot ${slot} mod 5 + 1 = ${slot % 5 + 1}`, p ? [
        `Difficulty ${p.tier}: stands ${mm(p.pedestal_height_m.A)} and ${mm(p.pedestal_height_m.B)} mm tall (gap ${mm(p.height_gap_m)} mm)`,
        set.route === "wrist_horizontal_order" ? `, wrist camera turned ${num(p.wrist_azimuth_deg)}°.` : ", wrist camera at −56°.",
      ] : [], "Not random on purpose: which ball is higher and which side it stands on alternate with the slot, so the answers come out balanced instead of by luck."),
      set.kind === "set" ? seedStep("6. Make the other two versions", null, [
        set.route === "wrist_horizontal_order" ? "One thing changed: the wrist camera turns the other way, so left and right swap. " : "One thing changed: stand A is mirrored around stand B's height, so the higher ball swaps. ",
        "Only the lights changed: the lamp moves from (−0.33, −0.28, 0.72) m to (0.31, 0.25, 0.67) m.",
      ]) : seedStep("6. Hide ball A, then build the other world", null, ["A box is placed over ball A, and a second scene with the opposite stand height is built and photographed to prove the pictures can't tell them apart."]),
      seedStep("7. Simulate, photograph, check, keep or retry", null, [
        tryN === 1 ? "Accepted on the first try." : `Accepted on try ${tryN}. Earlier tries were thrown out: `,
        ...(set.rejected.length ? [el("span", { text: set.rejected.map((r) => `try ${r.attempt}, ${REASON[r.reason] || r.reason}`).join("; ") + "." })] : []),
      ], "A rejected try is not patched; the factory moves on to the next scene seed."),
    ]);

    const rows = all.map((s) => {
      const pp = g.parameters[s.caseId];
      return el("tr", { class: s.id === ui.setId ? "on" : null }, [
        el("td", {}, el("button", { type: "button", class: "btn-tiny", text: s.kind === "set" ? `Set ${s.index + 1}` : `Hidden ${s.index + 1}`, onclick: () => { ui.setId = s.id; render(); } })),
        el("td", { text: s.kind === "set" ? SKILL_LABEL[s.route] : "Hidden ball" }),
        el("td", { class: "num-col", text: String(s.tier) }),
        el("td", { class: "num-col", text: String(pp?.attempt_seed ?? "") }),
        el("td", { class: "num-col", text: String(s.attempts) }),
        el("td", { text: s.rejected.length ? s.rejected.map((r) => REASON[r.reason] || r.reason).join("; ") : "none" }),
      ]);
    });
    const totals = g.attempts;
    return el("div", {}, [
      el("p", { class: "dl-lede", text: "A seed is a recipe number, not a lookup. It starts the random draws that place the stands and shuffle the answers. The same seed with the same settings rebuilds the same files." }),
      det ? el("p", { class: "dl-verdict pass", text: `Checked: the scale study built ${det.builds.length} seeds twice and compared every file. ${num(det.identical)} of ${num(det.files)} were byte-identical, including ${num(det.by_type.npy.identical)} of ${num(det.by_type.npy.files)} raw depth and object arrays.` }) : null,
      el("div", { class: "dl-toolbar" }, [picker]),
      steps,
      el("section", { class: "dl-block" }, [
        el("h3", { text: "Every scene in this batch" }),
        el("p", { class: "hint", text: `${totals.accepted} scenes kept from ${totals.total} tries. ${g.rejections?.total ? `${g.rejections.total} tries were rejected by a check.` : "No try was rejected."}` }),
        el("div", { class: "dl-table-wrap" }, el("table", { class: "dl-table compact" }, [
          el("thead", {}, el("tr", {}, ["Scene", "Skill", "Difficulty", "Scene seed", "Tries", "Rejected because"].map((t, i) => el("th", { class: [2, 3, 4].includes(i) ? "num-col" : null, text: t })))),
          el("tbody", {}, rows),
        ])),
      ]),
    ]);
  }

  /* ---------- Use it in code ---------- */

  function codeTab() {
    const { el, requestBody } = P();
    const r = ctx.batch.recipe || { seed: 42, triplets: 12 };
    const origin = location.origin;
    const recipe = ctx.kind === "reference" ? { seed: 42, triplets: 4, audit: false } : r;
    const body = { ...requestBody(recipe), include_sensors: true };
    const gen = ctx.generation?.recipe || { seed: r.seed, triplets: r.triplets };
    const flags = [`--seed ${gen.seed}`, `--triplets ${gen.triplets}`];
    if (gen.routes && gen.routes.length === 1) flags.push(`--routes ${gen.routes[0]}`);
    if (gen.tier) flags.push(`--tier ${gen.tier}`);
    if (ctx.kind === "live" && gen.occluded !== undefined && gen.occluded !== null) flags.push(`--occluded ${gen.occluded}`);
    const caseId = ui.caseId && !ui.caseId.startsWith("occluded") ? ui.caseId : "triplet-000-base";
    const files = ctx.kind === "reference" ? [
      ["table.csv", "one row per puzzle, every column"], ["table.json", "the same rows plus the data dictionary"],
      ["dictionary.csv", "what every column means"], ["generation.json", "scene seeds, tries and rejections"],
      ["index.json", "provenance and sha256 of every file"],
    ] : [];
    const dict = el("table", { class: "dl-table compact dl-dict" }, [
      el("thead", {}, el("tr", {}, ["Column", "Unit", "Model sees it", "Meaning"].map((t) => el("th", { text: t })))),
      el("tbody", {}, ctx.columns.map((c) => el("tr", {}, [el("td", {}, el("code", { text: c.key })), el("td", { text: c.unit || "" }),
        el("td", { text: c.model_sees ? "yes" : "no" }), el("td", { text: c.meaning })]))),
    ]);
    return el("div", { class: "dl-code-tab" }, [
      el("p", { class: "dl-lede", text: "Nothing here is locked in the page. Take the table, call the factory from your own code, or rebuild any batch on your machine and get the raw arrays." }),
      el("section", { class: "dl-block" }, [
        el("h3", { text: "1. Load the table" }),
        files.length ? el("ul", { class: "dl-files" }, files.map(([f, what]) => el("li", {}, [el("a", { href: ROOT + f, download: f, text: f }), ` ${what}`]))) : el("p", { class: "hint", text: "Use Download CSV in the Table tab for this batch." }),
        codeBlock(ctx.kind === "reference"
          ? `import pandas as pd\n\ndf = pd.read_csv("${origin}/${ROOT}table.csv")\nhard = df[df.tier == 5]\nprint(hard[["case_id", "variant", "answer", "margin_mm", "visible_a_room_px"]])`
          : `import pandas as pd\n\ndf = pd.read_csv("${batchName()}.csv")\nprint(df[["case_id", "variant", "answer", "camera_margin_mm", "visible_a_room_px"]])`, "Python, pandas"),
      ]),
      el("section", { class: "dl-block" }, [
        el("h3", { text: "2. Call the factory" }),
        el("p", { class: "hint", text: "The same engine this page uses. Up to 4 question sets per call; the response has every puzzle with its images, answers, measurements, scene parameters, the check report and, with include_sensors, the depth, object and checker pictures plus the pixel-change counts." }),
        codeBlock(`curl -s ${origin}/api/mujoco \\\n  -H "content-type: application/json" \\\n  -d '${JSON.stringify(body)}' \\\n  -o batch.json`, "HTTP"),
        codeBlock(`import json\n\nbatch = json.load(open("batch.json"))\nfor case in batch["cases"]:\n    p = case["parameters"]\n    print(case["id"], case["answer"], p["attempt_seed"], p["height_gap_m"], case["measurements"]["margin_mm"])`, "Python, read the response"),
      ]),
      el("section", { class: "dl-block" }, [
        el("h3", { text: "3. Rebuild it yourself and get the raw arrays" }),
        el("p", { class: "hint", text: "Every puzzle folder then holds the photo, depth in metres and an object ID for every pixel, as NumPy arrays, with the camera calibration next to them." }),
        codeBlock(`git clone https://github.com/RHUDHRESH/physiologic-3d && cd physiologic-3d\npip install -r requirements.txt\nMUJOCO_GL=egl python -m proof.generate --output out ${flags.join(" ")} --generation-log out/generation.json`, "Shell"),
        el("pre", { class: "dl-tree", text: `out/${caseId}/\n  task.json                 question, choices, answer, every measurement\n  view_3d_multiview.png     the two photos side by side (what models get)\n  view_2d_blueprint.png     the blueprint\n  sensor/exo/  sensor/wrist/\n    rgb.png                 photo, 512 × 512\n    depth.npy               metres to the surface, float32, 512 × 512\n    seg_id.npy              object ID per pixel, int32, -1 = empty space\n    camera.json             K (intrinsics) and world_from_optical (4 × 4 pose)\nout/occluded-000/verification/alternative_sensor/   the second world's sensors` }),
        codeBlock(`import json\nimport numpy as np\nfrom pathlib import Path\n\ncase = Path("out/${caseId}")\ntask = json.loads((case / "task.json").read_text())\ncam = json.loads((case / "sensor/exo/camera.json").read_text())\ndepth = np.load(case / "sensor/exo/depth.npy")   # metres\nseg = np.load(case / "sensor/exo/seg_id.npy")    # object ID per pixel\n\n# Every pixel of ball A, turned back into a 3D point\nv, u = np.nonzero(seg == task["proof"]["target_ids"]["A"])\nK, T = np.array(cam["K"]), np.array(cam["world_from_optical"])\nrays = np.linalg.inv(K) @ np.vstack([u + 0.5, v + 0.5, np.ones_like(u)])\npts = (rays * depth[v, u]).T\n\n# Fit a sphere: |p|^2 = 2 p.c + (r^2 - |c|^2) is linear in c\nsol, *_ = np.linalg.lstsq(np.c_[2 * pts, np.ones(len(pts))], (pts ** 2).sum(1), rcond=None)\ncentre = (T @ np.r_[sol[:3], 1])[:3]\nradius = np.sqrt(sol[3] + sol[:3] @ sol[:3])\nprint(len(u), "pixels, centre (mm):", (centre * 1000).round(1), "radius (mm):", round(radius * 1000, 1))`, "Python, measure ball A yourself from the raw arrays"),
        el("p", { class: "hint", text: "This is the checker's method (proof/optical.py) in a few lines. It never reads the physics engine, which is why it counts as an independent check." }),
      ]),
      el("section", { class: "dl-block" }, [
        el("h3", { text: "4. Turn it into a dataset or score a model" }),
        codeBlock(`python scripts/to_hf_dataset.py --pack out --output hf_out       # Parquet, triplet-safe splits\npython scripts/score_answers.py --key out --predictions preds.jsonl  # accuracy by version, set and skill`, "Shell"),
        el("p", { class: "hint" }, ["More in ", el("a", { href: "https://github.com/RHUDHRESH/physiologic-3d/blob/main/docs/DATA_SCIENTIST_GUIDE.md", text: "the data scientist guide" }), "."]),
      ]),
      el("section", { class: "dl-block" }, [el("h3", { text: "Data dictionary" }), el("div", { class: "dl-table-wrap" }, dict)]),
    ]);
  }

  /* ---------- Shell ---------- */

  async function render(scroll = false) {
    const mount = document.getElementById("datalab-mount");
    if (!mount || !ctx) return;
    const my = ++token;
    const { el } = P();
    let panel;
    try {
      panel = ui.tab === "pictures" ? await picturesTab(my) : ui.tab === "table" ? tableTab() : ui.tab === "seed" ? await seedTab(my) : codeTab();
    } catch (err) {
      panel = el("p", { class: "hint", text: `This part of the data couldn't load (${err.message}).` });
    }
    if (my !== token || !panel) return;
    const tabs = el("div", { class: "dl-tabs", role: "tablist", "aria-label": "Data views" }, TABS.map(([id, label]) =>
      el("button", { type: "button", role: "tab", id: `dl-tab-${id}`, "aria-selected": String(ui.tab === id), "aria-controls": "dl-panel", tabindex: ui.tab === id ? "0" : "-1",
        text: label, onclick: () => { ui.tab = id; render(); } })));
    tabs.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const i = TABS.findIndex(([id]) => id === ui.tab);
      ui.tab = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length][0];
      render().then(() => document.getElementById(`dl-tab-${ui.tab}`)?.focus());
    });
    const source = ctx.kind === "reference" && ctx.index
      ? `Pictures rebuilt from seed 42 on MuJoCo ${ctx.index.rebuilt_with.mujoco} and checked against the published pack: ${ctx.index.comparison_with_published.puzzles_compared} puzzles with identical answers, parameters and margins; at most ${num(ctx.index.comparison_with_published.photo_pixels_differing_max_fraction * 100, 2)}% of photo pixels differ (renderer). Table numbers are copied from the published files.`
      : ctx.kind === "live" ? `Built live from seed ${ctx.batch.recipe.seed}. ${ctx.batch.sensorSummary ? "Depth, object and checker pictures came from the engine." : "This engine sent photos and blueprints only; the updated engine adds depth, object and checker pictures."}` : "";
    mount.replaceChildren(
      el("div", { class: "section-head" }, [
        el("h2", { text: "The data behind this batch" }),
        el("p", { class: "hint", text: "Every picture the factory makes, what each one is for, every number behind the answers, and how the seed produced them. Filter it, download it, or call it from your own code." }),
      ]),
      el("div", { class: "dl-card-shell" }, [tabs, el("div", { class: "dl-panel", id: "dl-panel", role: "tabpanel", "aria-labelledby": `dl-tab-${ui.tab}` }, panel)]),
      source ? el("p", { class: "dl-source", text: source }) : null,
    );
    if (scroll) mount.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  document.addEventListener("pl3d:batch", async (e) => {
    const batch = e.detail;
    const mount = document.getElementById("datalab-mount");
    if (!mount) return;
    const my = ++token;
    mount.replaceChildren();
    try {
      const next = await contextFor(batch);
      if (my !== token) return;
      ctx = next;
      if (!batch.cases.some((c) => c.id === ui.caseId)) ui.caseId = batch.cases[0]?.id || null;
      ui.setId = null;
      ui.filters = { variant: "", skill: "", tier: "" };
      render();
    } catch {
      mount.replaceChildren();
    }
  });
})();
