"use strict";
// Scale study module: renders the factory-at-scale proof into #scale-mount on pl3d:batch. Owned by the scale-study session.
// Contract: listen for document events "pl3d:batch" (detail = batch) and "pl3d:task" (detail = { task, batch }).
// Read helpers from window.PL3D; never edit site/factory.js.
// Every number shown comes from site/evidence/scale.json, written by scripts/scale_study.py analyze.

(() => {
  let evidence = null;
  let loading = null;
  const ui = { tab: "seeds", view: "all", seed: null, shade: "result", compare: true };

  const load = () =>
    (loading ||= fetch("evidence/scale.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => (evidence = d))
      .catch(() => (evidence = false)));

  const P = () => window.PL3D;
  const pct = (x, digits = 0) => `${P().fmt(100 * x, digits)}%`;
  const range = (c) => `${c.first} to ${c.last}`;

  const TABS = [
    ["seeds", "Seeds"],
    ["checks", "Checks"],
    ["coverage", "Coverage"],
    ["quality", "Quality"],
    ["speed", "Speed"],
    ["repeat", "Repeatability"],
    ["method", "How it was measured"],
  ];
  const VIEW_TABS = new Set(["checks", "coverage", "quality"]);
  const ROUTE_LABEL = {
    wrist_horizontal_order: "Left or right (wrist camera)",
    world_height_order: "Higher or lower",
    occluded_world_height_order: "Hidden ball",
  };
  const REASON_LABEL = {
    physical_label_or_margin_failed: "Too close to call in the physics run",
    unstable_settle: "Ball did not settle",
    native_optical_verdict_or_margin_failed: "Picture check disagreed or was too close",
    native_visibility_floor_failed: "A ball was not visible enough",
    occluded_alternative_not_observationally_equivalent: "Hidden-ball twin did not look identical",
    occluded_blueprint_leaks: "Blueprint gave the hidden ball away",
    native_process_state_disagreement: "Depth check disagreed",
    matched_triplet_label_failed: "Edited versions did not flip or keep the answer",
    nuisance_edit_changed_native_geometry: "Lighting edit moved something",
    nuisance_edit_not_rgb_only: "Lighting edit was not visible",
    critical_edit_not_visible_in_both_modalities: "Answer-flipping edit was not visible",
  };
  const answerLabel = (k) => (k === "CANNOT_DETERMINE" ? "Cannot tell" : k === "SAME_WITHIN_25_MM" ? "About the same" : `Ball ${k}`);
  const configLabel = (t) => `${t} question sets per seed`;

  /* ---------- chart helpers (inline SVG, recessive axes) ---------- */

  const svg = (W, H, label) => P().s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": label });

  // Horizontal bars: rows = [{ label, value, max, color, tip, note }]
  function hbars(rows, label, { labelW = 132, W = 320 } = {}) {
    const { s, C } = P();
    const rowH = 22, T = 4;
    const g = svg(W, T + rows.length * rowH + 4, label);
    const x0 = labelW, x1 = W - 52;
    rows.forEach((r, i) => {
      const y = T + i * rowH;
      g.append(s("text", { x: 0, y: y + 14, class: "lane-sm", text: r.label }));
      g.append(s("rect", { x: x0, y: y + 5, width: x1 - x0, height: 11, fill: C.faint, rx: 2, "data-tip": r.tip }));
      if (r.max > 0 && r.value > 0) {
        g.append(s("rect", { x: x0, y: y + 5, width: Math.max(2, ((x1 - x0) * r.value) / r.max), height: 11, fill: r.color || C.ink, rx: 2, "data-tip": r.tip }));
      }
      g.append(s("text", { x: x1 + 6, y: y + 14, class: "val", text: r.note ?? String(r.value) }));
    });
    return g;
  }

  // Histogram as a share of cases. layers = [{ h, color, name }]; ref = optional outline histogram.
  function histogram(layers, ref, { unit = "", label = "", floor = null, W = 320, H = 124, digits = 0 } = {}) {
    const { s, C, fmt } = P();
    const L = 8, R = 8, T = 10, B = 24;
    const edges = layers[0].h.edges;
    const n = Math.max(1, layers.reduce((a, l) => a + l.h.n, 0));
    const stacked = edges.slice(1).map((_, i) => layers.reduce((a, l) => a + l.h.counts[i], 0) / n);
    const refShares = ref ? ref.counts.map((c) => c / Math.max(1, ref.n)) : [];
    const top = Math.max(...stacked, ...refShares, 1e-9);
    const lo = edges[0], hi = edges[edges.length - 1];
    const x = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R);
    const y = (v) => T + (1 - v / top) * (H - T - B);
    const g = svg(W, H, label);
    g.append(s("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: C.rule }));
    if (floor !== null && floor > lo && floor < hi) {
      g.append(s("rect", { x: L, y: T, width: x(floor) - L, height: H - B - T, fill: C.fail, opacity: 0.07 }));
      g.append(s("line", { x1: x(floor), x2: x(floor), y1: T, y2: H - B, stroke: C.fail, "stroke-dasharray": "3 3" }));
      g.append(s("text", { x: x(floor) + 4, y: T + 8, class: "tick", fill: C.fail, text: `rejected below ${floor}` }));
    }
    edges.slice(1).forEach((_, i) => {
      let base = 0;
      const x0 = x(edges[i]) + 0.5, x1 = x(edges[i + 1]) - 0.5;
      const parts = layers.map((l) => `${l.name ? l.name + ": " : ""}${l.h.counts[i]}`).join(", ");
      const total = layers.reduce((a, l) => a + l.h.counts[i], 0);
      for (const l of layers) {
        const v = l.h.counts[i] / n;
        if (!v) continue;
        g.append(s("rect", {
          x: x0, y: y(base + v), width: Math.max(1, x1 - x0), height: y(base) - y(base + v), fill: l.color || C.b, opacity: 0.9,
          "data-tip": `${fmt(edges[i], digits)} to ${fmt(edges[i + 1], digits)} ${unit}\n${total} of ${n} (${pct(total / n)})` +
            (layers.length > 1 ? `\n${parts}` : "") + (ref ? `\nSeed 42: ${ref.counts[i]} of ${ref.n}` : ""),
        }));
        base += v;
      }
    });
    if (ref) {
      const d = refShares.map((v, i) => `${i ? "L" : "M"}${x(edges[i])},${y(v)}L${x(edges[i + 1])},${y(v)}`).join("");
      g.append(s("path", { d, fill: "none", stroke: C.ink, "stroke-width": 1.4 }));
    }
    [lo, (lo + hi) / 2, hi].forEach((t, i) => g.append(s("text", {
      x: x(t), y: H - B + 15, "text-anchor": ["start", "middle", "end"][i], class: "tick", text: `${fmt(t, digits)}${unit ? " " + unit : ""}`,
    })));
    return g;
  }

  // Discrete values as columns: values = { key: count }
  function columns(values, { label = "", color, fmtKey = (k) => k, W = 320, H = 112, order } = {}) {
    const { s, C } = P();
    const keys = order || Object.keys(values);
    const n = keys.reduce((a, k) => a + (values[k] || 0), 0);
    const L = 4, R = 4, T = 14, B = 22;
    const bw = (W - L - R) / keys.length;
    const top = Math.max(1, ...keys.map((k) => values[k] || 0));
    const g = svg(W, H, label);
    g.append(s("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: C.rule }));
    keys.forEach((k, i) => {
      const v = values[k] || 0;
      const h = ((H - B - T) * v) / top;
      const x0 = L + i * bw + bw * 0.18;
      g.append(s("rect", { x: x0, y: H - B - h, width: bw * 0.64, height: Math.max(v ? 1 : 0, h), fill: color || C.b, rx: 1.5,
        "data-tip": `${fmtKey(k)}\n${v} of ${n} puzzles (${pct(v / Math.max(1, n))})` }));
      g.append(s("text", { x: x0 + bw * 0.32, y: H - B - h - 3, "text-anchor": "middle", class: "tick", text: String(v) }));
      g.append(s("text", { x: x0 + bw * 0.32, y: H - B + 14, "text-anchor": "middle", class: "tick", text: fmtKey(k) }));
    });
    return g;
  }

  function panel(title, headline, sub, chart, foot, extra) {
    const { el } = P();
    return el("figure", { class: "panel" }, [
      el("figcaption", {}, [el("h3", { text: title }), headline ? el("p", { class: "headline", text: headline }) : null, sub ? el("p", { class: "panel-sub", text: sub }) : null]),
      extra || null,
      chart || null,
      foot ? el("p", { class: "panel-foot", text: foot }) : null,
    ]);
  }

  const grid = (children, cls = "") => P().el("section", { class: `stats scale-stats ${cls}`.trim() }, children.filter(Boolean));

  function segmented(options, value, onChange, label) {
    const { el } = P();
    return el("div", { class: "scale-seg", role: "radiogroup", "aria-label": label }, options.map(([v, text]) =>
      el("button", { type: "button", role: "radio", "aria-checked": String(v === value), class: v === value ? "on" : null,
        onclick: () => onChange(v), text })));
  }

  /* ---------- summary tiles ---------- */

  function kpis(d) {
    const { el, fmt } = P();
    const v = d.views.all;
    const det = d.determinism;
    const tp = d.throughput;
    const tile = (label, value, sub, ok) => el("div", { class: "scale-kpi" }, [
      el("span", { class: "scale-kpi-label", text: label }),
      el("strong", { class: ok === false ? "bad" : null, text: value }),
      el("span", { class: "scale-kpi-sub", text: sub }),
    ]);
    const fastest = tp ? Object.entries(tp.levels).sort((a, b) => Number(b[0]) - Number(a[0]))[0] : null;
    const single = tp ? tp.levels["1"] : null;
    return el("div", { class: "scale-kpis" }, [
      tile("Seeds that passed every check", `${v.seeds.passed} of ${v.seeds.tried}`, `${fmt(v.cases.total)} puzzles`, v.seeds.passed === v.seeds.tried),
      tile("Checks failed", fmt(v.checks.failed), `of ${fmt(v.checks.total)} run`, v.checks.failed === 0),
      tile("Planted mistakes caught", `${fmt(v.mutation_audit.killed)} of ${fmt(v.mutation_audit.total)}`, `${v.mutation_audit.runs} audited seeds`, v.mutation_audit.killed === v.mutation_audit.total),
      det && det.files ? tile("Rebuilt files identical", `${fmt(det.identical)} of ${fmt(det.files)}`, `${det.builds.length} seeds built twice`, det.identical === det.files) : null,
      fastest && single ? tile("Puzzles per minute", fmt(fastest[1].mean_cases_per_minute, 0), `with ${fastest[0]} processes; ${fmt(single.mean_cases_per_minute, 0)} with 1`) : null,
    ].filter(Boolean));
  }

  /* ---------- seeds tab ---------- */

  const SHADES = {
    result: { label: "Result", get: null },
    margin: { label: "Closest call", get: (r) => r.margin_min_mm, unit: "mm", low: "close", high: "clear" },
    time: { label: "Time per puzzle", get: (r) => (r.generate_s ?? 0) + (r.validate_s ?? 0), unit: "s", perCase: true, low: "fast", high: "slow" },
  };

  function shadeValue(r, shade) {
    const v = shade.get(r);
    return v === null || v === undefined ? null : v / (shade.perCase ? r.cases : 1);
  }

  function shadeOf(r, scale) {
    const { C } = P();
    if (r.status !== "ok") return C.fail;
    if (!scale) return C.pass;
    const v = shadeValue(r, scale);
    const t = scale.max > scale.min ? (v - scale.min) / (scale.max - scale.min) : 0.5;
    const mix = (a, b) => Math.round(a + (b - a) * t);
    return `rgb(${mix(214, 11)},${mix(238, 95)},${mix(238, 95)})`; // light teal to deep teal
  }

  function seedDetail(r) {
    const { el, fmt } = P();
    if (!r) return el("div", { class: "scale-seed-detail" }, el("p", { class: "hint", text: "Pick a seed to see its record." }));
    const ans = r.answers ? Object.entries(r.answers).map(([k, n]) => `${answerLabel(k)} ${n}`).join(", ") : "n/a";
    const rows = [
      ["Result", r.status === "ok" ? "Passed every check" : `${r.status.replace(/_/g, " ")}${r.error ? `: ${r.error}` : ""}`],
      ["Question sets", configLabel(r.triplets)],
      ["Puzzles", fmt(r.cases)],
      ["Checks", `${fmt(r.checks_pass)} passed, ${fmt(r.checks_fail)} failed`],
      ["Planted mistakes", r.audit ? `${r.audit} caught` : "Not audited (only every fifth seed is)"],
      ["Answers", ans],
      ["Closest call", r.margin_min_mm === null ? "n/a" : `${fmt(r.margin_min_mm, 1)} mm (floor 25 mm)`],
      ["Worst picture-check error", r.fit_max_mm === null ? "n/a" : `${fmt(r.fit_max_mm, 3)} mm`],
      ["Drafts tried", r.attempts === null ? "n/a" : `${r.attempts} for ${r.triplets + Math.ceil(r.triplets / 3)} slots`],
      ["Time", `build ${fmt(r.generate_s, 1)} s, check ${fmt(r.validate_s, 1)} s` + (r.audit_s ? `, audit ${fmt(r.audit_s, 1)} s` : "") +
        (r.jobs > 1 ? ` (while ${r.jobs} seeds ran at once)` : " (one seed at a time)")],
    ];
    return el("div", { class: "scale-seed-detail", "aria-live": "polite" }, [
      el("h3", { text: `Seed ${r.seed}` }),
      el("dl", {}, rows.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])),
      el("p", { class: "hint", text: "Full record: results/scale_study/runs.jsonl" }),
    ]);
  }

  function seedsTab(d) {
    const { el, fmt, C } = P();
    const rows = d.seeds;
    const key = (r) => `${r.triplets}:${r.seed}`;
    const selected = rows.find((r) => key(r) === ui.seed) || rows[0];
    const shade = SHADES[ui.shade];
    const digits = shade.unit === "s" ? 2 : 1;
    let scale = null;
    if (shade.get) {
      const vals = rows.filter((r) => r.status === "ok").map((r) => shadeValue(r, shade)).filter((x) => x !== null);
      scale = { ...shade, min: Math.min(...vals), max: Math.max(...vals) };
    }
    const groups = Object.values(d.configs).sort((a, b) => a.triplets - b.triplets).map((c) => {
      const members = rows.filter((r) => r.triplets === c.triplets);
      const passed = members.filter((r) => r.status === "ok").length;
      return el("div", { class: "scale-seed-group" }, [
        el("p", { class: "scale-seed-head" }, [el("strong", { text: configLabel(c.triplets) }), ` Seeds ${range(c)}. ${passed} of ${members.length} passed.`]),
        el("div", { class: "scale-seed-grid" }, members.map((r) => {
          const v = shade.get ? shadeValue(r, shade) : null;
          return el("button", {
            type: "button", class: `scale-seed${r.audit ? " audited" : ""}`, "aria-pressed": String(r === selected),
            "aria-label": `Seed ${r.seed}, ${r.status === "ok" ? "passed" : "failed"}`, style: `--seed:${shadeOf(r, scale)}`,
            "data-tip": `Seed ${r.seed}: ${r.status === "ok" ? "passed" : r.status.replace(/_/g, " ")}\n${fmt(r.checks_pass)} checks passed` +
              (r.audit ? `\nPlanted mistakes caught ${r.audit}` : "") + (v !== null ? `\n${shade.label}: ${fmt(v, digits)} ${shade.unit}` : ""),
            onclick: () => { ui.seed = key(r); render(); },
          });
        })),
      ]);
    });
    const legend = el("div", { class: "scale-legend" }, scale
      ? [el("span", { class: "scale-ramp" }), `${shade.low} (${fmt(scale.min, digits)} ${shade.unit}) to ${shade.high} (${fmt(scale.max, digits)} ${shade.unit})`]
      : [el("i", { style: `background:${C.pass}` }), "passed", el("i", { style: `background:${C.fail}` }), "failed", el("i", { class: "ring" }), "audited with planted mistakes"]);
    const note = ui.shade === "time"
      ? el("p", { class: "hint", text: "Seeds 1000 to 1029 ran one at a time; the rest ran 4 at once, so their times include waiting for a shared CPU. The Speed tab measures throughput properly." })
      : ui.shade === "margin" ? el("p", { class: "hint", text: "Closest call is the smallest gap, in the direction asked about, of any answerable puzzle in that seed. Anything under 25 mm is rejected." }) : null;
    return el("div", { class: "scale-seeds" }, [
      el("div", { class: "scale-seeds-main" }, [
        el("div", { class: "scale-toolbar" }, [el("span", { class: "hint", text: "Shade by" }),
          segmented(Object.entries(SHADES).map(([k, v]) => [k, v.label]), ui.shade, (v) => { ui.shade = v; render(); }, "Shade seeds by")]),
        ...groups, legend, note,
      ]),
      seedDetail(selected),
    ]);
  }

  /* ---------- checks tab ---------- */

  function checksTab(v) {
    const { fmt, C } = P();
    const names = Object.fromEntries((P().GATES || []).map(([id, name]) => [id, name]));
    const rows = Object.entries(v.gates).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([gate, x]) => {
      const label = `${gate} ${names[gate] || ""}`.trim();
      if (gate === "G7") {
        const m = v.mutation_audit;
        return { label, value: m.passed, max: m.runs, color: C.pass, note: `${m.passed}/${m.runs}`,
          tip: `Planted-mistake audit on ${m.runs} seeds (every fifth).\n${fmt(m.killed)} of ${fmt(m.total)} planted mistakes caught.` };
      }
      const applicable = x.seeds_pass + x.seeds_fail;
      if (!applicable) return { label, value: 0, max: 1, note: "not scored", tip: "Descriptive only: it needs a separate blind model run, so the checker marks it not applicable." };
      return { label, value: x.seeds_pass, max: applicable, color: x.seeds_fail ? C.fail : C.pass, note: `${x.seeds_pass}/${applicable}`,
        tip: `${x.seeds_pass} of ${applicable} seeds passed every ${gate} check\n${fmt(x.checks_pass)} passed, ${fmt(x.checks_fail)} failed, ${fmt(x.checks_na)} not applicable` };
    });
    const gatePanel = panel("Seeds passing each gate", `${v.seeds.passed} of ${v.seeds.tried}`,
      `${fmt(v.checks.passed)} checks passed and ${fmt(v.checks.failed)} failed. Another ${fmt(v.checks.not_applicable)} do not apply, for example a distance check on a puzzle whose ball is hidden.`,
      hbars(rows, "Seeds passing each gate", { labelW: 150 }), "Hover a bar for check counts.");

    const m = v.mutation_audit;
    const auditPanel = panel("Planted mistakes caught", `${fmt(m.killed)} of ${fmt(m.total)}`,
      `The same 20 deliberate corruptions as the example batch, planted into ${m.runs} seeds (every fifth one). Each had to be rejected by the gate built for it.`,
      hbars([{ label: "Caught", value: m.killed, max: m.total, color: m.killed === m.total ? C.pass : C.fail, note: `${m.killed}/${m.total}`,
        tip: `Audited seeds: ${v.seeds.audited.join(", ")}` }], "Planted mistakes caught", { labelW: 70 }), null);

    const a = v.generation.attempts;
    const tried = (a.triplet_attempts || 0) + (a.occluded_attempts || 0);
    const kept = (a.accepted_triplets || 0) + (a.accepted_occluded || 0);
    const byReason = {};
    for (const [k, n] of Object.entries(v.generation.rejections)) {
      const [route, reason] = k.split(":");
      (byReason[reason] ||= { n: 0, routes: {} }).n += n;
      byReason[reason].routes[route] = n;
    }
    const rRows = Object.entries(byReason).sort((p, q) => q[1].n - p[1].n).map(([reason, x], _, all) => ({
      label: REASON_LABEL[reason] || reason.replace(/_/g, " "), value: x.n, max: all[0][1].n, color: C.fail,
      tip: `${reason}\n${Object.entries(x.routes).map(([r, n]) => `${ROUTE_LABEL[r] || r}: ${n}`).join("\n")}`,
    }));
    const draftPanel = panel("Drafts thrown out before checking", `${fmt(kept)} of ${fmt(tried)} kept`,
      kept === tried
        ? "Every draft was kept on the first try, so there are no rejection reasons to show. The factory can retry up to 24 times per slot, but this run never needed to, so that path is not tested here."
        : `The factory threw out ${fmt(tried - kept)} drafts and drew new scenes. Reasons below.`,
      rRows.length ? hbars(rRows, "Rejected drafts by reason", { labelW: 196 }) : null,
      "A draft is one question set or one hidden-ball scene.");
    const fails = v.failures.length
      ? panel("Seeds that failed", String(v.failures.length), v.failures.map((f) => `Seed ${f.seed}: ${f.status.replace(/_/g, " ")}${f.error ? ` (${f.error})` : ""}`).join(". "), null, null)
      : null;
    return grid([gatePanel, auditPanel, draftPanel, fails]);
  }

  /* ---------- coverage tab ---------- */

  function coverageTab(v) {
    const { el, fmt, C } = P();
    const p = v.parameters;
    const ans = v.answers;
    const xs = p.ball_x_mm;
    const sortNum = (o) => Object.keys(o).sort((a, b) => Number(a) - Number(b));
    const panels = [
      panel("Ball positions, left to right", `${fmt(p.ball_x_unique_values)} distinct`,
        "Each ball gets a random spot inside a band on its side of the table, drawn fresh for every puzzle.",
        histogram([{ h: xs.A, color: C.a, name: "Ball A" }, { h: xs.B, color: C.b, name: "Ball B" }], null, { unit: "mm", label: "Ball x position histogram" }),
        `x position of ball A (orange) and ball B (teal), ${fmt(xs.A.n + xs.B.n)} balls.`),
      panel("Height difference", `${Object.keys(p.height_gap_mm.values).length} settings`,
        "Set by the difficulty tier: a fixed menu, not a continuous range.",
        columns(p.height_gap_mm.values, { label: "Height gap values", fmtKey: (k) => `${Math.round(Number(k))}`, order: sortNum(p.height_gap_mm.values) }),
        "Pedestal height of A minus B, in mm."),
      panel("Wrist camera angle", `${Object.keys(p.wrist_yaw_deg.values).length} settings`,
        "Also set by tier and slot. Left-or-right questions turn on this angle.",
        columns(p.wrist_yaw_deg.values, { label: "Wrist yaw values", fmtKey: (k) => `${Math.round(Number(k))}°`, order: sortNum(p.wrist_yaw_deg.values) }), null),
      panel("Difficulty tier", null, "The tier follows the slot number. Only seeds with 12 question sets reach tier 5.",
        columns(p.tier.values, { label: "Tier counts", fmtKey: (k) => `Tier ${k}`, order: ["1", "2", "3", "4", "5"] }), null),
      panel("Question type", null, null,
        hbars(Object.entries(p.route.values).map(([k, n]) => ({ label: ROUTE_LABEL[k] || k, value: n, max: p.n_cases, color: C.b, note: fmt(n), tip: `${fmt(n)} of ${fmt(p.n_cases)} puzzles` })),
          "Question types", { labelW: 170 }), null),
      panel("Correct answers", `${pct(ans.pooled_max_share)} max`,
        `The most common answer covers ${pct(ans.pooled_max_share)} of puzzles. ` + (ans.per_seed_max_share.min === ans.per_seed_max_share.max
          ? "Every seed has the same split, by design: the answer alternates with the slot number."
          : `Per seed it ranges from ${pct(ans.per_seed_max_share.min)} to ${pct(ans.per_seed_max_share.max)}.`),
        hbars(Object.entries(ans.pooled).map(([k, n]) => ({ label: answerLabel(k), value: n, max: ans.n_cases,
          color: k === "A" ? C.a : k === "B" ? C.b : C.other, note: pct(n / ans.n_cases), tip: `${fmt(n)} of ${fmt(ans.n_cases)} puzzles` })), "Answer balance"),
        `The right choice sits in positions 1 to 4 this often: ${Object.values(ans.pooled_answer_position).map((n) => fmt(n)).join(", ")}.`),
    ];
    return el("div", {}, [
      el("p", { class: "scale-callout", text: "What varies: ball positions are drawn fresh for every puzzle. What does not: pedestal heights, camera angle and tier come from a fixed menu chosen by slot number, so more seeds add new positions, not new heights or angles." }),
      grid(panels),
    ]);
  }

  /* ---------- quality tab ---------- */

  function tierRanges(v) {
    const { s, C, fmt } = P();
    const tiers = Object.entries(v.quality.margin_mm_by_tier);
    const W = 320, rowH = 24, L = 44, R = 10, T = 6, B = 22;
    const H = T + tiers.length * rowH + B;
    const max = 240;
    const x = (val) => L + (val / max) * (W - L - R);
    const g = svg(W, H, "Distance from a tie by tier");
    g.append(s("rect", { x: L, y: T, width: x(25) - L, height: H - B - T, fill: C.fail, opacity: 0.07 }));
    tiers.forEach(([tier, q], i) => {
      const y = T + i * rowH + rowH / 2;
      g.append(s("text", { x: 0, y: y + 4, class: "lane-sm", text: `Tier ${tier}` }));
      const st = q.scale_study;
      const rf = q.reference_seed42;
      if (st.n) {
        g.append(s("line", { x1: x(st.min), x2: x(st.max), y1: y, y2: y, stroke: C.b, "stroke-width": 1.5 }));
        g.append(s("rect", { x: x(st.p25), y: y - 5, width: Math.max(2, x(st.p75) - x(st.p25)), height: 10, fill: C.b, rx: 2,
          "data-tip": `Tier ${tier}, ${st.n} puzzles\nmin ${fmt(st.min, 1)}, median ${fmt(st.p50, 1)}, max ${fmt(st.max, 1)} mm` +
            (rf.n ? `\nSeed 42: min ${fmt(rf.min, 1)} mm over ${rf.n}` : "") }));
        g.append(s("line", { x1: x(st.p50), x2: x(st.p50), y1: y - 6, y2: y + 6, stroke: "#fff", "stroke-width": 2 }));
      }
      if (ui.compare && rf.n) g.append(s("circle", { cx: x(rf.min), cy: y, r: 3, fill: "#fff", stroke: C.ink, "stroke-width": 1.4 }));
    });
    [0, 120, 240].forEach((t, i) => g.append(s("text", { x: x(t), y: H - 6, "text-anchor": ["start", "middle", "end"][i], class: "tick", text: `${t} mm` })));
    return g;
  }

  function imagePanel(d) {
    const { s, C, fmt } = P();
    const sets = Object.entries(d.image_diversity).filter(([, x]) => x && x.available).sort((a, b) => a[1].triplets - b[1].triplets);
    if (!sets.length) return null;
    const kinds = [
      ["cross_seed_base_pairs", "Different seeds"],
      ["cross_seed_same_slot_base_pairs", "Same slot, other seed"],
      ["within_seed_base_pairs", "Same seed, other set"],
      ["within_triplet_base_vs_critical_flip", "Answer-flipping edit"],
      ["within_triplet_base_vs_nuisance_keep", "Lighting-only edit"],
    ];
    const colors = [C.b, C.a];
    const W = 320, rowH = 26, L = 140, R = 34, T = 4;
    const H = T + kinds.length * rowH + 18;
    const max = Math.max(...sets.flatMap(([, x]) => kinds.map(([k]) => x[k].mean || 0)));
    const g = svg(W, H, "Mean pixel difference by pair type");
    kinds.forEach(([k, label], i) => {
      const y = T + i * rowH;
      g.append(s("text", { x: 0, y: y + 14, class: "lane-sm", text: label }));
      sets.forEach(([, x], j) => {
        const v = x[k];
        const w = ((W - L - R) * (v.mean || 0)) / max;
        g.append(s("rect", { x: L, y: y + 3 + j * 9, width: Math.max(1, w), height: 8, fill: colors[j % 2], rx: 1.5,
          "data-tip": `${label}, ${configLabel(x.triplets)}\nmean ${fmt(v.mean, 2)}, min ${fmt(v.min, 2)}, max ${fmt(v.max, 2)} levels\n${fmt(v.n)} pairs` }));
        g.append(s("text", { x: L + w + 4, y: y + 10 + j * 9, class: "tick", text: fmt(v.mean, 1) }));
      });
    });
    let lx = L;
    sets.forEach(([, x], j) => {
      const t = `${x.triplets} sets per seed`;
      g.append(s("rect", { x: lx, y: H - 12, width: 9, height: 9, fill: colors[j % 2], rx: 1.5 }));
      g.append(s("text", { x: lx + 13, y: H - 4, class: "tick", text: t }));
      lx += 22 + t.length * 5;
    });
    const nd = sets.map(([, x]) => x.near_duplicates);
    const pairs = nd.reduce((a, x) => a + x.pairs_checked, 0), near = nd.reduce((a, x) => a + x.near_duplicate_pairs, 0);
    const ident = nd.reduce((a, x) => a + x.pixel_identical_pairs, 0);
    return panel("How different do the pictures look?", `${pct(near / pairs)} look alike`,
      `${fmt(near)} of ${fmt(pairs)} pairs of original pictures from different seeds count as near-duplicates by a whole-image hash; ${fmt(ident)} are pixel-identical. Table, cameras and lights are shared, so seeds mostly differ in where the balls sit.`,
      g, `Mean absolute pixel difference, 0 to 255, within each seed size. Near-duplicate rule, set in advance: ${nd[0].rule}.`);
  }

  function qualityTab(v, d) {
    const { el, fmt, C } = P();
    const q = v.quality;
    const m = q.margin_mm.scale_study, mr = q.margin_mm.reference_seed42;
    const f = q.fit_center_error_mm_max.scale_study, fr = q.fit_center_error_mm_max.reference_seed42;
    const toggle = el("label", { class: "scale-check" }, [
      el("input", { type: "checkbox", checked: ui.compare, onchange: (e) => { ui.compare = e.target.checked; render(); } }),
      "Compare with the seed-42 example",
    ]);
    const panels = [
      panel("Distance from a tie", `${fmt(m.min, 1)} mm`,
        `The closest call among ${fmt(m.n)} answerable puzzles. Median ${fmt(m.p50, 0)} mm` + (ui.compare ? ` (seed 42: closest ${fmt(mr.min, 1)}, median ${fmt(mr.p50, 0)}).` : "."),
        histogram([{ h: q.histograms.margin_mm.scale_study, color: C.b }], ui.compare ? q.histograms.margin_mm.reference_seed42 : null, { unit: "mm", floor: 25, label: "Margin histogram" }),
        ui.compare ? "Bars: these seeds, as a share of puzzles. Line: seed 42." : "Share of puzzles in each 10 mm band."),
      panel("Distance from a tie, by tier", null, "Higher tiers are meant to be harder, so their gaps shrink. Every tier stays clear of the 25 mm floor.",
        tierRanges(v), ui.compare ? "Bar: middle half. Line: full range. White tick: median. Circle: closest call in seed 42." : "Bar: middle half. Line: full range. White tick: median."),
      panel("Picture check against the simulator", `${fmt(f.max, 3)} mm worst`,
        `How far the ball centre found from the depth image lands from the simulator's true centre. Median ${fmt(f.p50, 3)} mm over ${fmt(f.n)} puzzles` + (ui.compare ? ` (seed 42: ${fmt(fr.p50, 3)} median, ${fmt(fr.max, 3)} worst).` : "."),
        histogram([{ h: q.histograms.fit_center_error_mm_max.scale_study, color: C.b }], ui.compare ? q.histograms.fit_center_error_mm_max.reference_seed42 : null, { unit: "mm", digits: 3, label: "Fit error histogram" }),
        "Largest error over both balls and both cameras, per puzzle."),
      imagePanel(d),
    ];
    return el("div", {}, [el("div", { class: "scale-toolbar" }, [toggle]), grid(panels, "two")]);
  }

  /* ---------- speed tab ---------- */

  function scalingChart(tp) {
    const { s, C, fmt } = P();
    const levels = Object.entries(tp.levels).map(([k, v]) => [Number(k), v]).sort((a, b) => a[0] - b[0]);
    const W = 320, H = 150, L = 34, R = 10, T = 14, B = 26;
    const one = levels[0][1].mean_cases_per_minute;
    const top = Math.max(...levels.flatMap(([, v]) => v.cases_per_minute), one * levels[levels.length - 1][0]);
    const max = Math.ceil(top / 100) * 100;
    const bw = (W - L - R) / levels.length;
    const y = (v) => T + (1 - v / max) * (H - T - B);
    const g = svg(W, H, "Puzzles per minute by number of processes");
    for (let t = 0; t <= max; t += max / 4) {
      g.append(s("line", { x1: L, x2: W - R, y1: y(t), y2: y(t), stroke: C.faint }));
      g.append(s("text", { x: L - 6, y: y(t) + 3, "text-anchor": "end", class: "tick", text: fmt(t) }));
    }
    levels.forEach(([jobs, v], i) => {
      const cx = L + i * bw + bw / 2;
      const ideal = one * jobs;
      g.append(s("rect", { x: cx - bw * 0.28, y: y(v.mean_cases_per_minute), width: bw * 0.56, height: y(0) - y(v.mean_cases_per_minute), fill: C.b, rx: 2,
        "data-tip": `${jobs} ${jobs === 1 ? "process" : "processes"}\n${fmt(v.mean_cases_per_minute, 1)} puzzles a minute (runs: ${v.cases_per_minute.map((c) => fmt(c, 1)).join(", ")})\n${fmt(v.speedup, 2)}× one process, ${pct(v.efficiency)} of perfect scaling` }));
      v.cases_per_minute.forEach((c) => g.append(s("circle", { cx, cy: y(c), r: 2.5, fill: "#fff", stroke: C.ink, "stroke-width": 1 })));
      if (jobs > 1) g.append(s("line", { x1: cx - bw * 0.36, x2: cx + bw * 0.36, y1: y(ideal), y2: y(ideal), stroke: C.muted, "stroke-dasharray": "3 3" }));
      g.append(s("text", { x: cx, y: Math.min(y(v.mean_cases_per_minute), y(ideal)) - 5, "text-anchor": "middle", class: "val", text: `${fmt(v.speedup, 1)}×` }));
      g.append(s("text", { x: cx, y: H - B + 15, "text-anchor": "middle", class: "tick", text: `${jobs} ${jobs === 1 ? "process" : "processes"}` }));
    });
    return g;
  }

  function speedTab(d) {
    const { el, fmt, C, s } = P();
    const tp = d.throughput;
    if (!tp) return el("p", { class: "hint", text: "The throughput benchmark has not been run yet." });
    const lv = tp.levels;
    const jobs = Object.keys(lv).map(Number).sort((a, b) => a - b);
    const best = lv[String(jobs[jobs.length - 1])];
    const single = tp.runs.filter((r) => r.jobs === 1);
    const sum = (k) => single.reduce((a, r) => a + r[k], 0);
    const stages = [["Build", sum("generate_wall_s"), C.b], ["Check", sum("validate_wall_s"), C.a], ["Process start-up", sum("startup_and_io_wall_s"), C.other]];
    const total = stages.reduce((a, [, v]) => a + v, 0);
    const W = 320, g = svg(W, 46, "Time split by stage, one process");
    let x = 0;
    for (const [name, v, color] of stages) {
      const w = (W * v) / total;
      g.append(s("rect", { x, y: 2, width: Math.max(0, w - 1), height: 14, fill: color, "data-tip": `${name}: ${fmt(v, 1)} s of ${fmt(total, 1)} s (${pct(v / total)})` }));
      x += w;
    }
    let lx = 0;
    for (const [name, v, color] of stages) {
      const t = `${name} ${pct(v / total)}`;
      g.append(s("rect", { x: lx, y: 28, width: 9, height: 9, fill: color, rx: 1.5 }));
      g.append(s("text", { x: lx + 13, y: 36.5, class: "tick", text: t }));
      lx += 20 + t.length * 5.1;
    }
    const table = el("table", { class: "scale-table" }, [
      el("thead", {}, el("tr", {}, ["Processes", "Puzzles a minute", "Speed-up", "CPU-seconds per puzzle", "CPU-hours per 1,000", "Hours per 1,000"].map((h, i) => el("th", { class: i ? "num-col" : null, text: h })))),
      el("tbody", {}, jobs.map((j) => {
        const v = lv[String(j)];
        return el("tr", {}, [String(j), fmt(v.mean_cases_per_minute, 1), `${fmt(v.speedup, 2)}×`, fmt(v.cpu_s_per_case, 3), fmt(v.cpu_hours_per_1000, 3), fmt(v.wall_hours_per_1000, 3)]
          .map((t, i) => el("td", { class: i ? "num-col" : null, text: t })));
      })),
    ]);
    const audit = d.audit_cost_serial_wall_s;
    return el("div", {}, [
      grid([
        panel("Puzzles per minute", `${fmt(best.mean_cases_per_minute, 0)} with ${jobs[jobs.length - 1]} processes`,
          `${fmt(best.speedup, 2)}× one process, on a ${d.env.logical_cpus}-CPU ${d.env.cpu_model}. Each bar is the mean of ${tp.repeats} timed runs (dots). Dashed lines show perfect scaling.`,
          scalingChart(tp), `Seeds ${tp.seeds[0]} to ${tp.seeds[1]}, ${tp.triplets} question sets each, built and checked from scratch at every level.`),
        panel("Where one process spends its time", null,
          "Build includes rendering and writing every picture and sensor array to disk. Start-up is launching a fresh Python process and loading MuJoCo, once per seed.", g,
          audit && audit.n ? `The planted-mistake audit adds ${fmt(audit.p50, 1)} s per batch (median of ${audit.n} single-process runs), whatever the batch size.` : null),
      ]),
      el("div", { class: "scale-table-wrap" }, table),
      el("p", { class: "hint", text: "CPU-hours count user and system time across all threads, measured, not projected. Hours per 1,000 is wall-clock time on this machine at that level of parallelism." }),
    ]);
  }

  /* ---------- repeatability tab ---------- */

  function repeatTab(d) {
    const { el, fmt, C } = P();
    const det = d.determinism;
    if (!det || !det.files) return el("p", { class: "hint", text: "The determinism check has not been run yet." });
    const rows = det.builds.map((b) => ({
      label: `Seed ${b.seed}, ${b.triplets} sets`, value: b.identical, max: b.files, color: b.identical === b.files ? C.pass : C.fail,
      note: `${b.identical}/${b.files}`, tip: `Two fresh builds of seed ${b.seed}: ${b.identical} of ${b.files} files have the same SHA-256` +
        (b.scale_run_files ? `\nAgainst the scale-run copy (a third build): ${b.scale_run_identical} of ${b.scale_run_files} identical` : ""),
    }));
    const types = Object.entries(det.by_type).map(([k, v]) => ({ label: `.${k} files`, value: v.identical, max: v.files,
      color: v.identical === v.files ? C.pass : C.fail, note: `${v.identical}/${v.files}`, tip: `${v.identical} of ${v.files} .${k} files identical` }));
    const ref = det.reference_seed42;
    const same = det.identical === det.files;
    return grid([
      panel("Same seed, same files?", same ? "Identical" : `${fmt(det.identical)} of ${fmt(det.files)}`,
        `Built ${det.builds.length} seeds twice, each time in a fresh folder and a fresh process: ` + (same ? `all ${fmt(det.files)} files identical, byte for byte.` : `${fmt(det.identical)} of ${fmt(det.files)} files identical.`),
        hbars(rows, "Identical files per seed", { labelW: 120 }), "Hover a bar for the comparison with a third build."),
      panel("By file type", null, null, hbars(types, "Identical files by type", { labelW: 90 }), null),
      ref ? panel("Against the saved seed-42 example", `${fmt(ref.identical)} of ${fmt(ref.files)}`,
        `The seed-42 files saved with the project were built on another machine. ${Object.entries(ref.by_type).map(([k, v]) => `${v.identical} of ${v.files} .${k}`).join(", ")} files are identical.` +
          (ref.identical < ref.files && ref.max_abs_numeric_diff ? ` The JSON files that differ do so only in sphere-fit decimals, at most ${ref.max_abs_numeric_diff.toExponential(1)} m: floating-point rounding, not a different answer. Every picture matches.` : ""),
        null, "Sensor arrays (.npy) are not stored in the repository, so they are not part of this comparison.") : null,
    ]);
  }

  /* ---------- method tab ---------- */

  function methodTab(d) {
    const { el, fmt } = P();
    const e = d.env;
    const v = d.views.all;
    const items = [
      ["Seeds", `${d.rule}. Nothing was dropped or re-run after seeing a result.`],
      ["Sample size", `${v.seeds.tried} seeds, ${fmt(v.cases.total)} puzzles, ${fmt(v.checks.total)} checks, ${v.mutation_audit.runs} audits of 20 planted mistakes.`],
      ["Repeatability", `${d.determinism?.rule || "not run"}.`],
      ["Speed", d.throughput ? `${d.throughput.rule}.` : "not run"],
      ["Machine", `${e.cpu_model}, ${e.logical_cpus} logical CPUs, ${e.platform}. Rendering: ${e.mujoco_gl} (libosmesa6 ${e.libosmesa6}).`],
      ["Versions", `Python ${e.python}, MuJoCo ${e.mujoco}, NumPy ${e.numpy}, Pillow ${e.pillow}.`],
    ];
    return el("div", { class: "scale-method" }, [
      el("dl", {}, items.flatMap(([k, x]) => [el("dt", { text: k }), el("dd", { text: x })])),
      el("p", { class: "hint", text: "Rerun it from the project root:" }),
      el("pre", {}, el("code", { text: d.commands.join("\n") })),
      el("p", { class: "hint", text: "Per-seed records: results/scale_study/runs.jsonl. All numbers: results/scale_study/summary.json." }),
    ]);
  }

  /* ---------- shell ---------- */

  const focusTab = () => document.getElementById(`scale-tab-${ui.tab}`)?.focus();

  function render() {
    const mount = document.getElementById("scale-mount");
    if (!mount || !window.PL3D) return;
    const { el, fmt } = P();
    if (evidence === false) {
      mount.replaceChildren(el("p", { class: "hint scale-missing", text: "The scale study results could not be loaded (site/evidence/scale.json)." }));
      return;
    }
    if (!evidence) return;
    const d = evidence;
    const views = [["all", "All seeds"], ...Object.entries(d.configs).sort((a, b) => a[1].triplets - b[1].triplets).map(([k, c]) => [k, `${c.triplets} sets per seed`])];
    if (!d.views[ui.view]) ui.view = "all";
    const v = d.views[ui.view];
    const tabs = el("div", { class: "scale-tabs", role: "tablist", "aria-label": "Scale study views" }, TABS.map(([id, label]) =>
      el("button", { type: "button", role: "tab", id: `scale-tab-${id}`, "aria-selected": String(ui.tab === id), "aria-controls": "scale-tabpanel",
        tabindex: ui.tab === id ? "0" : "-1", text: label, onclick: () => { ui.tab = id; render(); focusTab(); } })));
    tabs.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const i = TABS.findIndex(([id]) => id === ui.tab);
      ui.tab = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length][0];
      render();
      focusTab();
    });
    const body = {
      seeds: () => seedsTab(d), checks: () => checksTab(v), coverage: () => coverageTab(v),
      quality: () => qualityTab(v, d), speed: () => speedTab(d), repeat: () => repeatTab(d), method: () => methodTab(d),
    }[ui.tab]();
    const viewBar = VIEW_TABS.has(ui.tab)
      ? el("div", { class: "scale-toolbar" }, [el("span", { class: "hint", text: "Show" }),
          segmented(views, ui.view, (x) => { ui.view = x; render(); }, "Which seeds to show"),
          el("span", { class: "hint", text: `${v.seeds.tried} seeds, ${fmt(v.cases.total)} puzzles` })])
      : null;
    const all = d.views.all;
    mount.replaceChildren(
      el("div", { class: "section-head" }, [
        el("h2", { text: "Does it hold up beyond one example?" }),
        el("p", { class: "hint", text: `The example batch is one seed. We ran the same factory on ${all.seeds.tried} fresh seeds, picked in advance, and checked every puzzle the same way. These numbers come from that run, not from the batch above.` }),
      ]),
      kpis(d),
      el("div", { class: "scale-card" }, [tabs, el("div", { class: "scale-tabpanel", id: "scale-tabpanel", role: "tabpanel", "aria-labelledby": `scale-tab-${ui.tab}` }, [viewBar, body])]),
    );
  }

  document.addEventListener("pl3d:batch", () => {
    if (evidence !== null) render();
    else load().then(render);
  });
  document.addEventListener("DOMContentLoaded", () => { load().then(render); });
})();
