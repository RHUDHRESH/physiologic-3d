"use strict";
// Model insights module: renders "Where AI models get it wrong" into #insights-mount on pl3d:batch.
// Contract: listen for document events "pl3d:batch" (detail = batch) and "pl3d:task" (detail = { task, batch }).
// Read helpers from window.PL3D; never edit site/factory.js.
// Every number shown comes from evidence/model_insights.json, built by scripts/build_model_insights.py.
(() => {
  const SRC = "evidence/model_insights.json";
  const FRONTIER = ["sonnet46", "haiku45"];
  const CONDS = ["visual", "blueprint", "blind"];
  // Series colours validated with the dataviz palette checker (CVD and normal-vision separation, 3:1 contrast).
  // Shape is a second cue so identity never rests on colour alone.
  const SERIES = { sonnet46: { color: "#257de0", shape: "circle" }, haiku45: { color: "#c2408a", shape: "square" } };
  // Answer kinds. Right is light, every other kind is dark and carries its letter, so colour is never the only cue.
  const CODE = {
    R: { fill: "#A8D5B9", ink: "#18222D", label: "Right" },
    W: { fill: "#B83232", ink: "#FFFFFF", label: "Wrong ball" },
    S: { fill: "#E3A03A", ink: "#18222D", label: "Said the balls are level" },
    C: { fill: "#8A96A0", ink: "#FFFFFF", label: "Said cannot tell" },
    H: { fill: "#6E2C8C", ink: "#FFFFFF", label: "Named a ball although it was hidden" },
    X: { fill: "#FFFFFF", ink: "#5B6874", label: "Reply could not be read" },
  };
  const ERR_KEYS = [["wrong_ball", "W"], ["said_same", "S"], ["said_cannot_tell", "C"], ["guessed_when_hidden", "H"], ["unreadable", "X"]];
  const VARIANT_ORDER = ["base", "critical_flip", "nuisance_keep", "unanswerable_occluded"];
  const ROUTE_ORDER = ["wrist_horizontal_order", "world_height_order", "occluded_world_height_order"];
  const FACTORS = ["shortcut_trap", "margin_px", "margin_mm", "min_visible_px", "tier", "wrist_yaw_sign", "wrist_yaw_abs"];
  const SHORT_VARIANT = { base: "original", critical_flip: "changed", nuisance_keep: "new light", unanswerable_occluded: "hidden" };
  const TABS = [
    ["overview", "Overview"], ["answers", "Every answer"], ["confidence", "Confidence"],
    ["mistakes", "Mistakes and bias"], ["settings", "Scene settings"], ["stats", "Statistics"],
  ];
  const STEADY = [
    ["triplet_consistency", "All three versions of a question set right", "Each question set asked in the same choice order counts once."],
    ["flip_sensitivity", "Changes its answer when the scene changes", "Only sets where the model gave a direct answer to both versions."],
    ["nuisance_stability", "Keeps its answer when only the lights change", "Only sets where the model gave a direct answer to both versions."],
    ["rotation_consistency", "Same answer whichever order the choices come in", "Puzzles where all 4 replies were readable."],
    ["abstains_when_hidden", "Says “cannot tell” when a ball is hidden", "The 4 hidden-ball puzzles, 4 orders each."],
    ["false_abstention", "Says “cannot tell” when it could answer", "The 36 answerable puzzles, 4 orders each. Lower is better."],
  ];

  let dataPromise = null;
  let token = 0;
  let condition = "visual";
  let tab = "overview";

  const P = () => window.PL3D;
  const load = () => (dataPromise ||= fetch(SRC).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }));
  // Round half up like the Python builder's half_up(): 0.575 * 100 is 57.4999... in floating
  // point, so a plain Math.round would print 57% where the generated prose says 58%.
  const p100 = (x) => Math.round(Math.round(x * 1e6) / 1e4);
  const pct = (x) => (x === null || x === undefined ? "n/a" : `${p100(x)}%`);
  const range = (lo, hi) => (lo === null || lo === undefined ? "n/a" : `${p100(lo)} to ${p100(hi)}%`);
  const model = (d, key) => d.models.find((m) => m.key === key);
  const short = (d, key) => model(d, key).name.replace("Claude ", "");
  const SHOWN = { visual: "with camera pictures", blueprint: "with the blueprint", blind: "with no picture" };
  const TK = (d, key) => d.takeaways.by_condition[condition][key];
  const signed = (v) => { const n = Math.round(v * 100); return `${n > 0 ? "+" : ""}${n}`; };
  const pval = (p) => (p === null || p === undefined ? "n/a" : p < 0.001 ? "below 0.001" : p.toFixed(p < 0.01 ? 4 : 3));
  const puzzleName = (p) => p.variant === "unanswerable_occluded"
    ? `Hidden ${Number(p.case_id.split("-")[1])}`
    : `Set ${Number(p.question_set.split("-")[1])}, ${SHORT_VARIANT[p.variant]}`;

  function tipFor(name, what, c) {
    if (!c || !c.n) return `${name}\n${what}\nNo attempts in this cell`;
    const lines = [name, what, `${c.k} of ${c.n} (${pct(c.rate)})`, `95% range ${range(c.ci_low, c.ci_high)}`];
    if (c.cluster_ci && c.cluster_ci[0] !== null) lines.push(`Resampling whole question sets: ${range(c.cluster_ci[0], c.cluster_ci[1])}`);
    if (c.n_question_sets !== undefined) lines.push(`${P().plural(c.n_question_sets, "question set")}`);
    if (c.low_sample) lines.push("Fewer than 10 attempts: treat as a hint, not a result");
    return lines.join("\n");
  }

  /* ---------- shared pieces ---------- */

  const chart = (W, H, aria, cls = "") => P().s("svg", { viewBox: `0 0 ${W} ${H}`, class: `ins-chart ${cls}`.trim(), role: "img", "aria-label": aria });
  const txt = (x, y, text, cls, more = {}) => P().s("text", { x, y, class: cls, ...more, text });
  const line = (x1, y1, x2, y2, stroke, more = {}) => P().s("line", { x1, y1, x2, y2, stroke, ...more });

  function marker(key, x, y, tip, r = 5) {
    const { s } = P();
    const sp = SERIES[key];
    const ring = { stroke: "#FFFFFF", "stroke-width": 2, fill: sp.color, "data-tip": tip };
    return sp.shape === "circle"
      ? s("circle", { cx: x, cy: y, r, ...ring })
      : s("rect", { x: x - r + 0.5, y: y - r + 0.5, width: 2 * r - 1, height: 2 * r - 1, rx: 1.5, ...ring });
  }

  function legend(d, keys = FRONTIER) {
    const { el, s } = P();
    return el("div", { class: "ins-legend", "aria-hidden": "true" }, keys.map((key) => {
      const g = s("svg", { viewBox: "0 0 14 14", width: 14, height: 14 });
      g.append(marker(key, 7, 7, null));
      return el("span", {}, [g, model(d, key).name]);
    }));
  }

  function codeLegend(codes = Object.keys(CODE)) {
    const { el } = P();
    return el("div", { class: "ins-legend" }, codes.map((c) => el("span", {}, [
      el("i", { class: "ins-swatch", style: `background:${CODE[c].fill};color:${CODE[c].ink}`, text: c === "R" ? "" : c }),
      CODE[c].label,
    ])));
  }

  // Horizontal 0..100% gridlines with labels, for vertical-value charts.
  function yGrid(svg, L, R, y, ticks = [0, 0.5, 1]) {
    const C = P().C;
    for (const v of ticks) {
      svg.append(line(L, y(v), R, y(v), C.faint));
      svg.append(txt(L - 6, y(v) + 3, `${Math.round(v * 100)}%`, "ins-tick", { "text-anchor": "end" }));
    }
  }

  // Horizontal dot-with-whisker rows on a 0 to 100% scale. rows: [{label, sub, cells: {key: cell}, tips}]
  function dotChart(rows, opts = {}) {
    const { s, C } = P();
    const W = 820, L = opts.labelWidth ?? 220, R = 50, rowH = 30, T = 18;
    const H = T + rows.length * rowH + 4;
    const x = (v) => L + v * (W - L - R);
    const svg = chart(W, H, opts.aria || "Accuracy by setting", "ins-wide");
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      svg.append(line(x(t), T - 4, x(t), H - 4, C.faint));
      svg.append(txt(x(t), T - 8, `${t * 100}%`, "ins-tick", { "text-anchor": "middle" }));
    }
    rows.forEach((row, i) => {
      const yMid = T + i * rowH + rowH / 2;
      if (row.group) { svg.append(txt(0, yMid + 4, row.group, "ins-group")); return; }
      svg.append(txt(8, yMid + (row.sub ? -1 : 4), row.label, "ins-rowlabel"));
      if (row.sub) svg.append(txt(8, yMid + 11, row.sub, "ins-rowsub"));
      const keys = FRONTIER.filter((k) => row.cells[k] && row.cells[k].n);
      keys.forEach((key, j) => {
        const c = row.cells[key];
        const y = yMid + (j - (keys.length - 1) / 2) * 8;
        svg.append(line(x(c.ci_low), y, x(c.ci_high), y, SERIES[key].color, { "stroke-width": 2, "stroke-linecap": "round", opacity: c.low_sample ? 0.45 : 0.8 }));
        svg.append(s("rect", { x: x(c.ci_low) - 4, y: y - 5, width: Math.max(10, x(c.ci_high) - x(c.ci_low) + 8), height: 10, fill: "transparent", "data-tip": row.tips[key] }));
        svg.append(marker(key, x(c.rate), y, row.tips[key]));
      });
      if (row.note) svg.append(txt(W - R + 6, yMid + 4, row.note, "ins-rowsub"));
    });
    return P().el("div", { class: "ins-scroll" }, svg);
  }

  function panel(title, takeaway, body, foot, cls = "") {
    const { el } = P();
    return el("figure", { class: `ins-panel ${cls}`.trim() }, [
      el("figcaption", {}, [el("h3", { text: title }), takeaway ? el("p", { class: "ins-takeaway", text: takeaway }) : null]),
      ...[].concat(body).filter(Boolean),
      foot ? el("p", { class: "ins-foot", text: foot }) : null,
    ]);
  }

  const grid = (children, cls = "ins-grid") => P().el("div", { class: cls }, children);

  // One hue (ink), light to dark: more of something, darker cell.
  function shade(rate) {
    if (rate === null || rate === undefined) return "#FFFFFF";
    const lo = [238, 241, 243], hi = [24, 34, 45];
    const t = Math.max(0, Math.min(1, rate));
    return `rgb(${lo.map((a, i) => Math.round(a + (hi[i] - a) * t)).join(",")})`;
  }

  function heatCell(svg, x, y, w, h, rate, big, small, tip) {
    const { s, C } = P();
    svg.append(s("rect", { x, y, width: w, height: h, rx: 4, fill: shade(rate), "data-tip": tip }));
    const dark = rate !== null && rate !== undefined && rate >= 0.45;
    svg.append(txt(x + w / 2, y + h / 2 + (small ? -1 : 5), big, "ins-cellval", { "text-anchor": "middle", fill: dark ? "#FFFFFF" : C.ink, "pointer-events": "none" }));
    if (small) svg.append(txt(x + w / 2, y + h / 2 + 14, small, "ins-cellsub", { "text-anchor": "middle", fill: dark ? "#E9EDF0" : C.muted, "pointer-events": "none" }));
  }

  /* ================= OVERVIEW ================= */

  function heatmap(d) {
    const W = 620, L = 118, T = 40, cellH = 46, gap = 2;
    const cw = (W - L) / VARIANT_ORDER.length;
    const svg = chart(W, T + FRONTIER.length * (cellH + gap), "Accuracy by model and puzzle type");
    VARIANT_ORDER.forEach((v, j) => {
      const words = d.labels.variants[v].split(" ");
      const cut = Math.ceil(words.length / 2);
      const lines = words.length > 2 ? [words.slice(0, cut).join(" "), words.slice(cut).join(" ")] : [words.join(" ")];
      lines.forEach((ln, k) => svg.append(txt(L + j * cw + cw / 2, (lines.length === 1 ? 28 : 14) + k * 14, ln, "ins-colhead",
        { "text-anchor": "middle", "data-tip": `${d.labels.variants[v]}\n${P().VARIANTS[v]?.sub || ""}` })));
    });
    FRONTIER.forEach((key, i) => {
      const m = model(d, key);
      const y = T + i * (cellH + gap);
      svg.append(txt(0, y + cellH / 2 + 4, short(d, key), "ins-rowlabel"));
      VARIANT_ORDER.forEach((v, j) => {
        const c = m.conditions[condition].by_variant[v];
        heatCell(svg, L + j * cw + gap / 2, y, cw - gap, cellH, c.rate, pct(c.rate), `${c.k} of ${c.n}${c.low_sample ? ", few" : ""}`,
          tipFor(m.name, `${d.labels.variants[v]}, ${SHOWN[condition]}`, c));
      });
    });
    return svg;
  }

  function steadinessTable(d) {
    const { el } = P();
    return el("table", { class: "ins-table" }, [
      el("thead", {}, el("tr", {}, [el("th", { text: "" }), ...FRONTIER.map((k) => el("th", { class: "num-col", text: model(d, k).name }))])),
      el("tbody", {}, STEADY.map(([key, label, help]) => el("tr", {}, [
        el("td", { "data-tip": help, text: label }),
        ...FRONTIER.map((k) => {
          const c = model(d, k).conditions[condition][key];
          return el("td", { class: "num-col", "data-tip": tipFor(model(d, k).name, `${label}, ${SHOWN[condition]}`, c) }, c.n
            ? [el("strong", { text: pct(c.rate) }), el("span", { class: "ins-kn", text: ` ${c.k}/${c.n}` })]
            : [el("span", { class: "ins-kn", text: "no direct answers" })]);
        }),
      ]))),
    ]);
  }

  function smallMultiples(d) {
    const { el, s, C } = P();
    return el("div", { class: "ins-minis" }, ROUTE_ORDER.map((route) => {
      const W = 250, H = 150, L = 34, R = 8, T = 10, B = 26;
      const x = (t) => L + 14 + ((t - 1) / 4) * (W - L - R - 28);
      const y = (v) => T + (1 - v) * (H - T - B);
      const svg = chart(W, H, `${d.labels.routes[route]}: accuracy by difficulty tier`);
      yGrid(svg, L, W - R, y);
      [1, 2, 3, 4, 5].forEach((t) => svg.append(txt(x(t), H - 8, `Tier ${t}`, "ins-tick", { "text-anchor": "middle" })));
      FRONTIER.forEach((key, j) => {
        const m = model(d, key);
        const cells = m.conditions[condition].by_route_tier[route] || {};
        const dx = (j - 0.5) * 9;
        for (const t of [1, 2, 3, 4, 5]) {
          const c = cells[String(t)];
          if (!c || !c.n) continue;
          const tip = tipFor(m.name, `${d.labels.routes[route]}, tier ${t}, ${SHOWN[condition]}`, c);
          svg.append(line(x(t) + dx, y(c.ci_low), x(t) + dx, y(c.ci_high), SERIES[key].color, { "stroke-width": 2, "stroke-linecap": "round", opacity: c.low_sample ? 0.45 : 0.8 }));
          svg.append(s("rect", { x: x(t) + dx - 6, y: y(c.ci_high) - 4, width: 12, height: Math.max(12, y(c.ci_low) - y(c.ci_high) + 8), fill: "transparent", "data-tip": tip }));
          svg.append(marker(key, x(t) + dx, y(c.rate), tip));
        }
      });
      const overall = FRONTIER.map((key) => {
        const c = model(d, key).conditions[condition].by_route[route];
        return c ? `${short(d, key)} ${pct(c.rate)}` : null;
      }).filter(Boolean).join(", ");
      return el("div", { class: "ins-mini" }, [el("h4", { text: d.labels.routes[route] }), el("p", { class: "ins-foot", text: `All tiers: ${overall}` }), svg]);
    }));
  }

  function picturesPanel(d) {
    const { el } = P();
    const rows = [];
    FRONTIER.forEach((key) => {
      const m = model(d, key);
      rows.push({ group: m.name });
      for (const cond of CONDS) {
        const c = m.conditions[cond].accuracy;
        rows.push({ label: d.labels.conditions[cond], cells: { [key]: c }, tips: { [key]: tipFor(m.name, `All puzzles, ${SHOWN[cond]}`, c) }, note: pct(c.rate) });
      }
    });
    const tests = el("table", { class: "ins-table" }, [
      el("thead", {}, el("tr", {}, ["", "Right only with pictures", "Right only without", "Gap", "McNemar p", "Grouped by scene p"].map((t, i) => el("th", { class: i ? "num-col" : null, text: t })))),
      el("tbody", {}, FRONTIER.flatMap((key) => {
        const m = model(d, key);
        return m.paired_tests.filter((t) => t.a === "visual").map((t) => el("tr", {}, [
          el("td", { text: `${m.name}, pictures vs ${t.b === "blind" ? "no picture" : "blueprint"}` }),
          el("td", { class: "num-col", text: P().fmt(t.only_a_right) }),
          el("td", { class: "num-col", text: P().fmt(t.only_b_right) }),
          el("td", { class: "num-col", "data-tip": `Difference in accuracy over ${t.n_pairs} matched questions\n95% range from resampling question sets: ${signed(t.difference_cluster_bootstrap_ci[0])} to ${signed(t.difference_cluster_bootstrap_ci[1])} points`, text: `${signed(t.difference)} pts` }),
          el("td", { class: "num-col", text: pval(t.mcnemar_exact_p) }),
          el("td", { class: "num-col", text: pval(t.cluster_permutation_p) }),
        ]));
      })),
    ]);
    return panel("With pictures and without", d.takeaways.pictures,
      [legend(d), dotChart(rows, { aria: "Accuracy with camera pictures, blueprint and no picture", labelWidth: 170 }),
        el("p", { class: "ins-plain", text: d.takeaways.pictures_p }),
        el("p", { class: "ins-plain", text: d.takeaways.blueprint }),
        el("div", { class: "ins-scroll" }, tests)],
      "Each puzzle and choice order is asked once with each kind of picture, so the comparison is pair by pair. McNemar treats every pair as separate; the grouped test reshuffles whole question sets, which is stricter because the 4 orders and 3 versions of one scene are related.");
  }

  function headlineTiles(d) {
    const { el } = P();
    const tiles = [];
    for (const key of FRONTIER) {
      const m = model(d, key);
      const c = m.conditions[condition];
      tiles.push(
        [m.name, "Right answers", c.accuracy, pct(c.accuracy.rate)],
        [m.name, "All 3 versions right", c.triplet_consistency, pct(c.triplet_consistency.rate)],
        [m.name, "Right in every choice order", c.right_in_every_rotation, pct(c.right_in_every_rotation.rate)],
      );
    }
    return el("div", { class: "ins-tiles" }, tiles.map(([who, what, cellv, val]) => el("div", { class: "ins-tile", "data-tip": tipFor(who, `${what}, ${SHOWN[condition]}`, cellv) }, [
      el("span", { class: "ins-tile-who", text: who }),
      el("strong", { text: val }),
      el("span", { class: "ins-tile-what", text: `${what}, ${cellv.k} of ${cellv.n}` }),
    ])));
  }

  function overviewTab(d) {
    return [
      headlineTiles(d),
      grid([
        panel("Right answers by puzzle type", TK(d, "heatmap"), heatmap(d), "Darker means more right answers. Each cell counts every puzzle of that type, asked in 4 choice orders."),
        panel("How steady the answers are", TK(d, "steadiness"), steadinessTable(d), "Every question set has 3 versions: the original, one physical change that flips the answer, and a lighting change that must not."),
      ]),
      panel("Right answers by skill and difficulty", TK(d, "skills"), [legend(d), smallMultiples(d)],
        "Lines are 95% ranges. A tier holds one question set per skill, so these are thin; faded marks have fewer than 10 attempts."),
      picturesPanel(d),
    ];
  }

  /* ================= EVERY ANSWER ================= */

  function attemptGrid(d) {
    const { s, C } = P();
    const puzzles = d.puzzles;
    const cell = 15, gapG = 10, gapC = 5, L = 150, T = 58;
    const groups = FRONTIER.flatMap((key) => CONDS.map((cond) => ({ key, cond })));
    const colX = [];
    let x = L;
    groups.forEach((g, gi) => {
      if (gi && gi % 3 === 0) x += gapG;
      colX.push(x);
      x += 4 * cell + gapC;
    });
    const W = x;
    let y = T;
    const rowY = puzzles.map((p, i) => {
      if (i && puzzles[i - 1].question_set !== p.question_set) y += 5;
      const out = y;
      y += cell;
      return out;
    });
    const H = y + 4;
    const svg = chart(W, H, "Every answer: one cell per puzzle, model, picture type and choice order", "ins-grid-chart");
    FRONTIER.forEach((key, mi) => {
      const x0 = colX[mi * 3], x1 = colX[mi * 3 + 2] + 4 * cell;
      svg.append(txt((x0 + x1) / 2, 12, model(d, key).name, "ins-colhead", { "text-anchor": "middle" }));
      svg.append(line(x0, 18, x1, 18, SERIES[key].color, { "stroke-width": 3 }));
    });
    groups.forEach((g, gi) => {
      svg.append(txt(colX[gi] + 2 * cell, 34, d.labels.conditions[g.cond].replace(" pictures", "").replace(" drawing", ""), "ins-rowsub", { "text-anchor": "middle" }));
      for (let k = 0; k < 4; k++) svg.append(txt(colX[gi] + k * cell + cell / 2, 50, String(k + 1), "ins-tick", { "text-anchor": "middle" }));
    });
    puzzles.forEach((p, i) => {
      svg.append(txt(L - 8, rowY[i] + cell - 4, puzzleName(p), "ins-gridlabel", { "text-anchor": "end", "data-tip": `${p.case_id}\nRight answer: ${p.answer}\n${d.labels.routes[p.route]}, tier ${p.tier}` }));
      groups.forEach((g, gi) => {
        const codes = model(d, g.key).conditions[g.cond].attempts[p.case_id] || "----";
        [...codes].forEach((code, k) => {
          const spec = CODE[code];
          if (!spec) return;
          const cx = colX[gi] + k * cell;
          const tip = `${p.case_id}, ${model(d, g.key).name}\n${d.labels.conditions[g.cond]}, choice order ${k + 1}\n${spec.label}${code === "R" ? "" : ` (right answer: ${p.answer})`}`;
          svg.append(s("rect", { x: cx + 1, y: rowY[i] + 1, width: cell - 2, height: cell - 2, rx: 2, fill: spec.fill, stroke: code === "X" ? C.rule : "none", "data-tip": tip }));
          if (code !== "R") svg.append(txt(cx + cell / 2, rowY[i] + cell - 4, code, "ins-gridcode", { "text-anchor": "middle", fill: spec.ink, "pointer-events": "none" }));
        });
      });
    });
    return P().el("div", { class: "ins-scroll" }, svg);
  }

  function rankingChart(d) {
    const { s } = P();
    const rows = d.difficulty_ranking;
    const byId = Object.fromEntries(d.puzzles.map((p) => [p.case_id, p]));
    const W = 820, L = 170, R = 70, rowH = 16, T = 20;
    const H = T + rows.length * rowH + 6;
    const x = (v) => L + v * (W - L - R);
    const svg = chart(W, H, "Puzzles ranked from hardest to easiest", "ins-wide");
    const segs = FRONTIER.flatMap((key) => CONDS.map((cond) => ({ key, cond })));
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      svg.append(line(x(t), T - 4, x(t), H - 4, P().C.faint));
      svg.append(txt(x(t), T - 8, `${t * 100}%`, "ins-tick", { "text-anchor": "middle" }));
    }
    rows.forEach((r, i) => {
      const y = T + i * rowH;
      const p = byId[r.case_id];
      svg.append(txt(L - 8, y + rowH - 4, puzzleName(p), "ins-gridlabel", { "text-anchor": "end" }));
      let acc = 0;
      segs.forEach((g) => {
        const k = r.by[`${g.key}:${g.cond}`] || 0;
        if (!k) return;
        const w = (x(1) - x(0)) * (k / r.n);
        svg.append(s("rect", {
          x: x(0) + acc, y: y + 3, width: Math.max(1, w - 1), height: rowH - 6, fill: SERIES[g.key].color,
          opacity: g.cond === "visual" ? 1 : g.cond === "blueprint" ? 0.65 : 0.35,
          "data-tip": `${r.case_id}\n${model(d, g.key).name}, ${SHOWN[g.cond]}: ${k} of 4 right`,
        }));
        acc += w;
      });
      svg.append(txt(x(r.rate) + 6, y + rowH - 4, `${r.right}/${r.n}`, "ins-rowsub"));
    });
    return P().el("div", { class: "ins-scroll" }, svg);
  }

  function patternsChart(d) {
    const { s, C } = P();
    const pats = ["RRR", "RRW", "RWR", "RWW", "WRR", "WRW", "WWR", "WWW"];
    const W = 560, H = 210, L = 34, R = 8, T = 12, B = 64;
    const bw = (W - L - R) / pats.length;
    const max = Math.max(1, ...FRONTIER.map((k) => Math.max(...pats.map((p) => model(d, k).conditions[condition].triplet_patterns.counts[p]))));
    const y = (v) => T + (1 - v / max) * (H - T - B);
    const svg = chart(W, H, "How often each right/wrong pattern over the three versions occurs");
    for (const v of [0, Math.round(max / 2), max]) {
      svg.append(line(L, y(v), W - R, y(v), C.faint));
      svg.append(txt(L - 6, y(v) + 3, String(v), "ins-tick", { "text-anchor": "end" }));
    }
    pats.forEach((p, i) => {
      const x0 = L + i * bw;
      FRONTIER.forEach((key, j) => {
        const tp = model(d, key).conditions[condition].triplet_patterns;
        const v = tp.counts[p];
        const bx = x0 + 6 + j * ((bw - 12) / 2);
        const w = (bw - 12) / 2 - 2;
        svg.append(s("rect", { x: bx, y: y(v), width: w, height: Math.max(0, y(0) - y(v)), rx: 3, fill: SERIES[key].color,
          "data-tip": `${model(d, key).name}\nOriginal ${p[0] === "R" ? "right" : "wrong"}, changed ${p[1] === "R" ? "right" : "wrong"}, new light ${p[2] === "R" ? "right" : "wrong"}\n${v} of ${tp.n} question set and order pairs` }));
      });
      [...p].forEach((ch, k) => {
        const spec = CODE[ch === "R" ? "R" : "W"];
        svg.append(s("rect", { x: x0 + bw / 2 - 7, y: H - B + 8 + k * 16, width: 14, height: 14, rx: 2, fill: spec.fill }));
        if (ch !== "R") svg.append(txt(x0 + bw / 2, H - B + 19 + k * 16, "W", "ins-gridcode", { "text-anchor": "middle", fill: spec.ink }));
      });
    });
    ["Original", "Changed", "New light"].forEach((lab, k) => svg.append(txt(L - 6, H - B + 19 + k * 16, lab, "ins-rowsub", { "text-anchor": "end" })));
    return svg;
  }

  function agreementMatrix(d) {
    const ag = d.agreement.by_condition[condition];
    const W = 420, L = 150, T = 44, cw = 130, ch = 56;
    const svg = chart(W, T + 2 * ch + 8, "Where the two models are right and wrong together");
    const a = short(d, d.agreement.first), b = short(d, d.agreement.second);
    svg.append(txt(L + cw, 14, b, "ins-colhead", { "text-anchor": "middle" }));
    svg.append(txt(L + cw / 2, 34, "Right", "ins-rowsub", { "text-anchor": "middle" }));
    svg.append(txt(L + cw * 1.5, 34, "Wrong", "ins-rowsub", { "text-anchor": "middle" }));
    svg.append(txt(0, T + ch / 2 + 4, `${a} right`, "ins-rowlabel"));
    svg.append(txt(0, T + ch * 1.5 + 4, `${a} wrong`, "ins-rowlabel"));
    const cells = [[ag.both_right, ag.only_first_right], [ag.only_second_right, ag.both_wrong]];
    const names = [["Both right", `Only ${a} right`], [`Only ${b} right`, "Both wrong"]];
    cells.forEach((row, i) => row.forEach((v, j) => heatCell(svg, L + j * cw + 1, T + i * ch + 1, cw - 2, ch - 2, v / ag.n_pairs, String(v), pct(v / ag.n_pairs),
      `${names[i][j]}, ${SHOWN[condition]}\n${v} of ${ag.n_pairs} matched attempts`)));
    return svg;
  }

  function answersTab(d) {
    const { el } = P();
    return [
      panel("Every answer, one square each", TK(d, "every_answer"),
        [codeLegend(), attemptGrid(d)],
        `${d.puzzles.length} puzzles down the side; across, each model, picture type and choice order. ${FRONTIER.length * CONDS.length * 4 * d.puzzles.length} answers in all. Hover any square for the puzzle and what was said.`),
      panel("Hardest to easiest puzzles", d.takeaways.ranking, [legend(d), rankingChart(d)],
        "Bar length is the share of 24 attempts answered right (2 models, 3 picture types, 4 choice orders). Solid segments are camera pictures, lighter ones blueprint, palest no picture."),
      grid([
        panel("Right and wrong across the three versions", TK(d, "patterns"), [legend(d), patternsChart(d)],
          "A model that really looks should mostly show all three right. One count per question set and choice order."),
        panel("Do the two models fail on the same questions?", TK(d, "agreement"), [agreementMatrix(d),
          el("p", { class: "ins-foot", text: `Same exact answer on ${d.agreement.by_condition[condition].same_answer.k} of ${d.agreement.by_condition[condition].same_answer.n} attempts. Difference between the models: McNemar p ${pval(d.agreement.by_condition[condition].mcnemar_exact_p)}, grouped by scene p ${pval(d.agreement.by_condition[condition].cluster_permutation_p)}.` })],
          "Kappa near 0 means their right answers overlap no more than chance would give."),
      ]),
    ];
  }

  /* ================= CONFIDENCE ================= */

  function reliability(d) {
    const { s, C } = P();
    const W = 380, H = 300, L = 40, R = 12, T = 12, B = 36;
    const x = (v) => L + v * (W - L - R);
    const y = (v) => T + (1 - v) * (H - T - B);
    const svg = chart(W, H, "Stated confidence against how often the answer was right");
    yGrid(svg, L, W - R, y, [0, 0.25, 0.5, 0.75, 1]);
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => svg.append(txt(x(v), H - 20, `${v * 100}%`, "ins-tick", { "text-anchor": "middle" })));
    svg.append(txt((L + W - R) / 2, H - 4, "Stated confidence", "ins-rowsub", { "text-anchor": "middle" }));
    svg.append(line(x(0), y(0), x(1), y(1), C.muted, { "stroke-dasharray": "3 3" }));
    svg.append(txt(x(0.62), y(0.7), "perfectly honest", "ins-rowsub", { transform: `rotate(-38 ${x(0.62)} ${y(0.7)})` }));
    for (const key of FRONTIER) {
      const bins = model(d, key).conditions[condition].calibration.bins.filter((b) => b.n);
      if (bins.length > 1) svg.append(s("polyline", { points: bins.map((b) => `${x(b.mean_confidence)},${y(b.accuracy)}`).join(" "), fill: "none", stroke: SERIES[key].color, "stroke-width": 2, opacity: 0.7 }));
      bins.forEach((b) => {
        const tip = `${model(d, key).name}, ${SHOWN[condition]}\nConfidence ${Math.round(b.low * 100)} to ${Math.round(b.high * 100)}%: ${b.n} answers\nMean stated ${pct(b.mean_confidence)}, actually right ${pct(b.accuracy)} (${b.right} of ${b.n})${b.low_sample ? "\nFewer than 10 answers" : ""}`;
        svg.append(marker(key, x(b.mean_confidence), y(b.accuracy), tip, Math.min(9, 3 + Math.sqrt(b.n))));
      });
    }
    return svg;
  }

  function confHist(d, key) {
    const { s, C } = P();
    const cal = model(d, key).conditions[condition].calibration;
    const W = 380, H = 210, L = 30, R = 8, T = 16, B = 30;
    const mid = T + (H - T - B) / 2;
    const max = Math.max(1, ...cal.hist_right, ...cal.hist_wrong);
    const h = (v) => (v / max) * ((H - T - B) / 2 - 2);
    const bw = (W - L - R) / 10;
    const svg = chart(W, H, `${model(d, key).name}: confidence of right and wrong answers`);
    svg.append(line(L, mid, W - R, mid, C.muted));
    svg.append(txt(L - 4, T + 8, "right", "ins-rowsub", { "text-anchor": "end" }));
    svg.append(txt(L - 4, H - B - 2, "wrong", "ins-rowsub", { "text-anchor": "end" }));
    for (let i = 0; i < 10; i++) {
      const bx = L + i * bw + 2;
      const r = cal.hist_right[i], w = cal.hist_wrong[i];
      const range10 = `${i * 10} to ${(i + 1) * 10}% confidence`;
      if (r) svg.append(s("rect", { x: bx, y: mid - h(r), width: bw - 4, height: h(r), rx: 2, fill: CODE.R.fill, stroke: "#23794A", "data-tip": `${model(d, key).name}\n${range10}\n${r} right answers` }));
      if (w) svg.append(s("rect", { x: bx, y: mid, width: bw - 4, height: h(w), rx: 2, fill: CODE.W.fill, "data-tip": `${model(d, key).name}\n${range10}\n${w} wrong answers` }));
      if (i % 2 === 0) svg.append(txt(L + i * bw, H - 10, `${i * 10}%`, "ins-tick", { "text-anchor": "middle" }));
    }
    svg.append(txt(W - R, H - 10, "100%", "ins-tick", { "text-anchor": "end" }));
    return P().el("div", { class: "ins-mini" }, [P().el("h4", { text: model(d, key).name }), svg]);
  }

  function riskCoverage(d) {
    const { s } = P();
    const W = 380, H = 280, L = 40, R = 12, T = 12, B = 36;
    const x = (v) => L + v * (W - L - R);
    const y = (v) => T + (1 - v) * (H - T - B);
    const svg = chart(W, H, "Accuracy if each model answered only when confident enough");
    yGrid(svg, L, W - R, y, [0, 0.25, 0.5, 0.75, 1]);
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => svg.append(txt(x(v), H - 20, `${v * 100}%`, "ins-tick", { "text-anchor": "middle" })));
    svg.append(txt((L + W - R) / 2, H - 4, "Share of questions answered", "ins-rowsub", { "text-anchor": "middle" }));
    for (const key of FRONTIER) {
      const curve = model(d, key).conditions[condition].risk_coverage;
      if (!curve.length) continue;
      svg.append(s("polyline", { points: curve.map((p) => `${x(p.coverage)},${y(p.accuracy)}`).join(" "), fill: "none", stroke: SERIES[key].color, "stroke-width": 2 }));
      curve.forEach((p) => svg.append(marker(key, x(p.coverage), y(p.accuracy),
        `${model(d, key).name}, ${SHOWN[condition]}\nAnswer only at ${pct(p.threshold)} confidence or more\nAnswers ${p.kept} questions (${pct(p.coverage)}), right on ${p.right} (${pct(p.accuracy)})`, 4)));
    }
    return svg;
  }

  function confidenceTiles(d) {
    const { el } = P();
    return el("table", { class: "ins-table" }, [
      el("thead", {}, el("tr", {}, [el("th", { text: "" }), ...FRONTIER.map((k) => el("th", { class: "num-col", text: model(d, k).name }))])),
      el("tbody", {}, [
        ["Calibration error (0 is perfect)", (c) => c.calibration.ece.rate?.toFixed(3), "Average gap between stated confidence and how often it was right, over 10 confidence bands. Same definition as the repo's ece_all_valid_confidence."],
        ["Brier score (0 is perfect)", (c) => c.calibration.brier?.toFixed(3), "Mean squared gap between confidence and the 0/1 outcome."],
        ["AUROC (0.5 is no signal)", (c) => c.calibration.auroc?.toFixed(2), "Chance that a random right answer carries higher confidence than a random wrong one."],
        ["Mean confidence when right", (c) => pct(c.calibration.mean_confidence_right), null],
        ["Mean confidence when wrong", (c) => pct(c.calibration.mean_confidence_wrong), null],
        ["Wrong when 80% sure or more", (c) => (c.high_confidence_error.n ? `${pct(c.high_confidence_error.rate)} (${c.high_confidence_error.k}/${c.high_confidence_error.n})` : "never that sure"), "Same as the repo's high_confidence_error_among_high_confidence."],
      ].map(([label, f, help]) => el("tr", {}, [el("td", { text: label, "data-tip": help }), ...FRONTIER.map((k) => el("td", { class: "num-col", text: f(model(d, k).conditions[condition]) ?? "n/a" }))]))),
    ]);
  }

  function confidenceTab(d) {
    const { el } = P();
    return [
      grid([
        panel("Does stated confidence match reality?", TK(d, "calibration"), [legend(d), reliability(d)],
          "Each mark is a confidence band; bigger marks hold more answers. Below the dashed line the model is overconfident."),
        el("div", { class: "ins-stack" }, [
          panel("Confidence in numbers", null, confidenceTiles(d), "All valid replies, including “cannot tell” answers, as in the repo's own calibration metric."),
          panel("Answer only when sure", TK(d, "risk_coverage"), [legend(d), riskCoverage(d)],
            "Starting from the most confident answers and adding less confident ones. A curve that falls to the right means confidence is useful."),
        ]),
      ]),
      panel("How sure it was when right and when wrong", TK(d, "confidence_hist"),
        [codeLegend(["R", "W"]), el("div", { class: "ins-minis" }, FRONTIER.map((k) => confHist(d, k)))],
        "Bars above the line are right answers, below are wrong ones, by stated confidence. Wrong answers piled up on the right mean confident mistakes."),
    ];
  }

  /* ================= MISTAKES AND BIAS ================= */

  function confusion(d, key) {
    const conf = model(d, key).conditions[condition].confusion;
    const label = { A: "Ball A", B: "Ball B", SAME_WITHIN_25_MM: "Level", CANNOT_DETERMINE: "Cannot tell", UNREADABLE: "Unreadable" };
    const truthLabel = { A: "Truth: A", B: "Truth: B", CANNOT_DETERMINE: "Truth: hidden" };
    const W = 470, L = 92, T = 30, cw = (W - L) / conf.cols.length, ch = 40;
    const svg = chart(W, T + conf.rows.length * ch + 4, `${model(d, key).name}: answers given against the truth`);
    conf.cols.forEach((c, j) => svg.append(txt(L + j * cw + cw / 2, 20, label[c], "ins-colhead", { "text-anchor": "middle" })));
    conf.rows.forEach((t, i) => {
      const total = Object.values(conf.counts[t]).reduce((a, b) => a + b, 0);
      svg.append(txt(0, T + i * ch + ch / 2 + 4, truthLabel[t], "ins-rowlabel"));
      conf.cols.forEach((c, j) => {
        const v = conf.counts[t][c];
        const right = c === t;
        heatCell(svg, L + j * cw + 1, T + i * ch + 1, cw - 2, ch - 2, total ? v / total : 0, String(v), null,
          `${model(d, key).name}, ${SHOWN[condition]}\n${truthLabel[t]}, answered ${label[c]}\n${v} of ${total}${right ? "\nThis is the right answer" : ""}`);
        if (right && v) svg.append(P().s("rect", { x: L + j * cw + 2, y: T + i * ch + 2, width: cw - 4, height: ch - 4, rx: 3, fill: "none", stroke: "#23794A", "stroke-width": 2.5, "pointer-events": "none" }));
      });
    });
    return P().el("div", { class: "ins-mini" }, [P().el("h4", { text: model(d, key).name }), svg]);
  }

  function errorBars(d) {
    const { s } = P();
    const W = 820, L = 230, R = 60, rowH = 28, T = 20;
    const rows = FRONTIER.flatMap((key) => CONDS.map((cond) => ({ key, cond })));
    const H = T + rows.length * rowH + 4;
    const x = (v) => L + v * (W - L - R);
    const svg = chart(W, H, "What kind of mistakes each model makes", "ins-wide");
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      svg.append(line(x(t), T - 4, x(t), H - 4, P().C.faint));
      svg.append(txt(x(t), T - 8, `${t * 100}%`, "ins-tick", { "text-anchor": "middle" }));
    }
    rows.forEach((r, i) => {
      const e = model(d, r.key).conditions[r.cond].error_types;
      const y = T + i * rowH;
      svg.append(txt(8, y + rowH / 2 + 4, `${short(d, r.key)}, ${SHOWN[r.cond]}`, "ins-rowlabel", { "font-weight": r.cond === condition ? 700 : 400 }));
      let acc = 0;
      for (const [k, code] of ERR_KEYS) {
        const v = e.counts[k];
        if (!v) continue;
        const w = (x(1) - x(0)) * (v / e.n);
        svg.append(s("rect", { x: x(0) + acc, y: y + 5, width: Math.max(1, w - 2), height: rowH - 10, rx: 3, fill: CODE[code].fill, stroke: code === "X" ? P().C.rule : "none",
          "data-tip": `${model(d, r.key).name}, ${SHOWN[r.cond]}\n${CODE[code].label}: ${v} of ${e.n} answers` }));
        acc += w;
      }
      svg.append(txt(x(0) + acc + 6, y + rowH / 2 + 4, `${e.n_wrong} wrong`, "ins-rowsub"));
    });
    return P().el("div", { class: "ins-scroll" }, svg);
  }

  function letterCharts(d) {
    const { el, s, C } = P();
    const W = 380, H = 220, L = 36, R = 8, T = 14, B = 34;
    const letters = ["A", "B", "C", "D"];
    const bw = (W - L - R) / 4;
    const y = (v) => T + (1 - v) * (H - T - B);
    const picks = chart(W, H, "Which displayed answer slot each model picks");
    yGrid(picks, L, W - R, (v) => T + (1 - v / 0.5) * (H - T - B), [0, 0.25, 0.5]);
    const y2 = (v) => T + (1 - Math.min(v, 0.5) / 0.5) * (H - T - B);
    picks.append(line(L, y2(0.25), W - R, y2(0.25), C.muted, { "stroke-dasharray": "3 3" }));
    letters.forEach((Lt, i) => {
      FRONTIER.forEach((key, j) => {
        const lc = model(d, key).conditions[condition].letter_choice;
        if (!lc.n) return;
        const v = lc.counts[Lt] / lc.n;
        const bx = L + i * bw + 8 + j * ((bw - 16) / 2);
        picks.append(s("rect", { x: bx, y: y2(v), width: (bw - 16) / 2 - 2, height: y2(0) - y2(v), rx: 3, fill: SERIES[key].color,
          "data-tip": `${model(d, key).name}, ${SHOWN[condition]}\nPicked slot ${Lt} ${lc.counts[Lt]} of ${lc.n} times (${pct(v)})\nEven use would be 25%` }));
      });
      picks.append(txt(L + i * bw + bw / 2, H - 14, `Slot ${Lt}`, "ins-tick", { "text-anchor": "middle" }));
    });
    const acc = chart(W, H, "Accuracy by the slot where the right answer was shown");
    yGrid(acc, L, W - R, y, [0, 0.5, 1]);
    letters.forEach((Lt, i) => {
      FRONTIER.forEach((key, j) => {
        const c = model(d, key).conditions[condition].by_truth_letter[Lt];
        if (!c || !c.n) return;
        const cx = L + i * bw + bw / 2 + (j - 0.5) * 12;
        const tip = tipFor(model(d, key).name, `Right answer shown in slot ${Lt}, ${SHOWN[condition]}`, c);
        acc.append(line(cx, y(c.ci_low), cx, y(c.ci_high), SERIES[key].color, { "stroke-width": 2, opacity: 0.8 }));
        acc.append(marker(key, cx, y(c.rate), tip));
      });
      acc.append(txt(L + i * bw + bw / 2, H - 14, `Slot ${Lt}`, "ins-tick", { "text-anchor": "middle" }));
    });
    return el("div", { class: "ins-minis" }, [
      el("div", { class: "ins-mini" }, [el("h4", { text: "Which slot it picks" }), el("p", { class: "ins-foot", text: FRONTIER.map((k) => { const lc = model(d, k).conditions[condition].letter_choice; return `${short(d, k)}: chi-square ${lc.chi2 ?? "n/a"}, p ${pval(lc.p_uniform)}`; }).join(". ") }), picks]),
      el("div", { class: "ins-mini" }, [el("h4", { text: "Right, by where the answer sat" }), el("p", { class: "ins-foot", text: "Every puzzle is asked once with the answer in each slot, so these four groups hold the same puzzles." }), acc]),
    ]);
  }

  function processGrid(d, key) {
    const g = model(d, key).conditions[condition].process_grid;
    const W = 420, L = 110, T = 34, cw = (W - L) / 3, ch = 46;
    const svg = chart(W, T + 2 * ch + 4, `${model(d, key).name}: final answer against its own intermediate check`);
    ["Check right", "Check wrong", "No usable check"].forEach((c, j) => svg.append(txt(L + j * cw + cw / 2, 22, c, "ins-colhead", { "text-anchor": "middle" })));
    [["right", "Answer right"], ["wrong", "Answer wrong"]].forEach(([a, lab], i) => {
      svg.append(txt(0, T + i * ch + ch / 2 + 4, lab, "ins-rowlabel"));
      ["right", "wrong", "missing"].forEach((b, j) => {
        const v = g.counts[`${a}_${b}`];
        heatCell(svg, L + j * cw + 1, T + i * ch + 1, cw - 2, ch - 2, g.n ? v / g.n : 0, String(v), g.n ? pct(v / g.n) : null,
          `${model(d, key).name}, ${SHOWN[condition]}\n${lab}, check ${b === "missing" ? "missing or not one of A, B, unobservable" : b}\n${v} of ${g.n} answerable attempts`);
      });
    });
    return P().el("div", { class: "ins-mini" }, [P().el("h4", { text: model(d, key).name }), svg]);
  }

  function rotationChart(d) {
    const W = 380, H = 210, L = 36, R = 8, T = 12, B = 34;
    const x = (k) => L + 30 + (k / 3) * (W - L - R - 60);
    const y = (v) => T + (1 - v) * (H - T - B);
    const svg = chart(W, H, "Accuracy by choice order");
    yGrid(svg, L, W - R, y);
    [0, 1, 2, 3].forEach((k) => svg.append(txt(x(k), H - 14, `Order ${k + 1}`, "ins-tick", { "text-anchor": "middle" })));
    FRONTIER.forEach((key, j) => {
      const cells = model(d, key).conditions[condition].by_rotation;
      [0, 1, 2, 3].forEach((k) => {
        const c = cells[String(k)];
        if (!c) return;
        const cx = x(k) + (j - 0.5) * 10;
        svg.append(line(cx, y(c.ci_low), cx, y(c.ci_high), SERIES[key].color, { "stroke-width": 2, opacity: 0.8 }));
        svg.append(marker(key, cx, y(c.rate), tipFor(model(d, key).name, `Choice order ${k + 1}, ${SHOWN[condition]}`, c)));
      });
    });
    return svg;
  }

  function trapTable(d) {
    const { el } = P();
    return el("table", { class: "ins-table" }, [
      el("thead", {}, el("tr", {}, [el("th", { text: "Among direct wrong answers" }), ...FRONTIER.map((k) => el("th", { class: "num-col", text: model(d, k).name }))])),
      el("tbody", {}, [
        ["shortcut_capture", "Picked the flat-reading trap answer", "Puzzles with a preregistered 2D-shortcut answer. Same as the repo's shortcut_capture_among_answered_errors."],
        ["mirror_capture", "Picked the left/right mirror answer", "Puzzles with a preregistered mirror answer. Same as the repo's mirror_capture_among_answered_errors."],
      ].map(([key, label, help]) => el("tr", {}, [el("td", { text: label, "data-tip": help }), ...FRONTIER.map((k) => {
        const c = model(d, k).conditions[condition][key];
        return el("td", { class: "num-col", "data-tip": tipFor(model(d, k).name, label, c), text: c.n ? `${pct(c.rate)} (${c.k}/${c.n})` : "no such errors" });
      })]))),
    ]);
  }

  function mistakesTab(d) {
    const { el } = P();
    return [
      panel("What it answered against what was true", TK(d, "errors"),
        el("div", { class: "ins-minis ins-minis-wide" }, FRONTIER.map((k) => confusion(d, k))),
        "Rows are the true answer, columns what the model said. Green outlines mark the right answers. Shading is the share of the row."),
      panel("Kinds of mistake", TK(d, "errors"), [codeLegend(["W", "S", "C", "H", "X"]), errorBars(d)],
        "Bar length is the share of all 160 attempts that were wrong, split by kind. The bold rows match the picture type chosen above."),
      panel("Does the answer slot matter?", TK(d, "letters"), [legend(d), letterCharts(d)],
        "The dashed line is even use of the four slots. The chi-square test treats attempts as separate, so read the p-value as a guide."),
      grid([
        panel("Right answer, right reason?", TK(d, "process"), el("div", { class: "ins-minis ins-minis-wide" }, FRONTIER.map((k) => processGrid(d, k))),
          "Alongside every answer the model also had to say which ball sits higher in the world. Same definitions as the repo's cvmr and process_missing metrics."),
        el("div", { class: "ins-stack" }, [
          panel("Falling for the planted trap answers", null, trapTable(d),
            "Most questions have only two balls to choose from, so a wrong ball is often also the trap answer; compare with the share of trap puzzles in Scene settings."),
          panel("Does the choice order matter?", TK(d, "rotation"), [legend(d), rotationChart(d)], "Each puzzle is asked once in each of the 4 orders, so every order holds the same puzzles."),
        ]),
      ]),
    ];
  }

  /* ================= SCENE SETTINGS ================= */

  function settingsChart(d) {
    const rows = [];
    const first = model(d, FRONTIER[0]).factors[condition];
    for (const f of FACTORS) {
      const factor = first[f];
      if (!factor || !factor.bins.length) continue;
      rows.push({ group: factor.label + (factor.confounded_with_tier ? " (each angle is one tier)" : "") });
      factor.bins.forEach((b, i) => {
        const cells = {}, tips = {};
        for (const key of FRONTIER) {
          const mb = model(d, key).factors[condition][f].bins[i];
          cells[key] = mb;
          const made = Object.entries(mb.made_of.variants).map(([v, n]) => `${n} ${d.labels.variants[v].toLowerCase()}`).join(", ");
          tips[key] = `${tipFor(model(d, key).name, `${b.label}, ${SHOWN[condition]}`, mb)}\n${P().plural(mb.n_puzzles, "puzzle")}: ${made}`;
        }
        rows.push({ label: b.label, sub: `${P().plural(b.n_puzzles, "puzzle")}`, cells, tips });
      });
    }
    return dotChart(rows, { aria: "Accuracy by scene setting", labelWidth: 210 });
  }

  function scatter(d, key, label, unit) {
    const W = 380, H = 230, L = 40, R = 10, T = 12, B = 36;
    const pts = FRONTIER.flatMap((k) => (model(d, k).spearman[condition][key].points || []).map((p) => ({ ...p, k })));
    if (!pts.length) return null;
    const xs = pts.map((p) => p.x);
    const lo = Math.min(...xs), hi = Math.max(...xs);
    const pad = (hi - lo) * 0.05 || 1;
    const x = (v) => L + ((v - lo + pad) / (hi - lo + 2 * pad)) * (W - L - R);
    const y = (v) => T + (1 - v) * (H - T - B);
    const svg = chart(W, H, `Per-puzzle accuracy against ${label}`);
    yGrid(svg, L, W - R, y, [0, 0.25, 0.5, 0.75, 1]);
    const ticks = [lo, (lo + hi) / 2, hi];
    ticks.forEach((t) => svg.append(txt(x(t), H - 20, `${Math.round(t)}`, "ins-tick", { "text-anchor": "middle" })));
    svg.append(txt((L + W - R) / 2, H - 4, `${label} (${unit})`, "ins-rowsub", { "text-anchor": "middle" }));
    for (const p of pts) {
      const j = FRONTIER.indexOf(p.k);
      svg.append(marker(p.k, x(p.x) + (j - 0.5) * 4, y(p.y) + (j - 0.5) * 4,
        `${model(d, p.k).name}, ${SHOWN[condition]}\n${label}: ${p.x} ${unit}\nRight on ${Math.round(p.y * 4)} of 4 choice orders`, 4));
    }
    const notes = FRONTIER.map((k) => { const sp = model(d, k).spearman[condition][key]; return sp.rho === null ? `${short(d, k)}: no variation` : `${short(d, k)} rho ${sp.rho.toFixed(2)}, p ${pval(sp.p_value)}`; }).join(". ");
    return P().el("div", { class: "ins-mini" }, [P().el("h4", { text: label }), P().el("p", { class: "ins-foot", text: notes }), svg]);
  }

  function fullHeatmap(d) {
    const cols = [
      ["wrist_horizontal_order", "base"], ["wrist_horizontal_order", "critical_flip"], ["wrist_horizontal_order", "nuisance_keep"],
      ["world_height_order", "base"], ["world_height_order", "critical_flip"], ["world_height_order", "nuisance_keep"],
      ["occluded_world_height_order", "unanswerable_occluded"],
    ];
    const W = 820, L = 220, T = 48, ch = 38, gap = 2;
    const cw = (W - L) / cols.length;
    const rows = FRONTIER.flatMap((key) => CONDS.map((cond) => ({ key, cond })));
    const svg = chart(W, T + rows.length * (ch + gap), "Accuracy for every skill, puzzle type, model and picture type", "ins-wide");
    const groupHead = [["Left or right, wrist camera", 0, 3], ["Which ball is higher", 3, 6], ["Hidden ball", 6, 7]];
    groupHead.forEach(([lab, a, b]) => {
      svg.append(txt(L + ((a + b) / 2) * cw, 14, lab, "ins-colhead", { "text-anchor": "middle" }));
      svg.append(line(L + a * cw + 4, 20, L + b * cw - 4, 20, P().C.rule));
    });
    cols.forEach(([, v], j) => svg.append(txt(L + j * cw + cw / 2, 36, SHORT_VARIANT[v], "ins-rowsub", { "text-anchor": "middle" })));
    rows.forEach((r, i) => {
      const y = T + i * (ch + gap);
      svg.append(txt(0, y + ch / 2 + 4, `${short(d, r.key)}, ${SHOWN[r.cond]}`, "ins-rowlabel", { "font-weight": r.cond === condition ? 700 : 400 }));
      cols.forEach(([route, v], j) => {
        const c = model(d, r.key).conditions[r.cond].by_route_variant[route]?.[v];
        if (!c) return;
        heatCell(svg, L + j * cw + 1, y, cw - 2, ch, c.rate, pct(c.rate), null, tipFor(model(d, r.key).name, `${d.labels.routes[route]}, ${d.labels.variants[v].toLowerCase()}, ${SHOWN[r.cond]}`, c));
      });
    });
    return P().el("div", { class: "ins-scroll" }, svg);
  }

  function lightingChart(d) {
    const rows = [];
    const sets = model(d, FRONTIER[0]).lighting[condition].map((r) => r.question_set);
    sets.forEach((set) => {
      const cells = {}, tips = {};
      for (const key of FRONTIER) {
        const r = model(d, key).lighting[condition].find((x) => x.question_set === set);
        if (!r || !r.comparable) continue;
        const lo = (() => { const k = r.kept, n = r.comparable, z = 1.96, p = k / n, e = 1 + z * z / n, c = (p + z * z / (2 * n)) / e, w = z * Math.sqrt((p * (1 - p) + z * z / (4 * n)) / n) / e; return [Math.max(0, c - w), Math.min(1, c + w)]; })();
        cells[key] = { k: r.kept, n: r.comparable, rate: r.kept / r.comparable, ci_low: lo[0], ci_high: lo[1], low_sample: true };
        tips[key] = `${model(d, key).name}, ${SHOWN[condition]}\n${set}: kept its answer under new light ${r.kept} of ${r.comparable} times\nLight moved ${r.light_move_m.toFixed(2)} m`;
      }
      rows.push({ label: `Set ${Number(set.split("-")[1])}`, cells, tips });
    });
    return dotChart(rows, { aria: "How often each question set kept its answer under new lighting", labelWidth: 120 });
  }

  function logisticTable(d) {
    const { el } = P();
    return el("table", { class: "ins-table" }, [
      el("thead", {}, el("tr", {}, ["", "Puzzles", "Attempts", "Odds ratio per 10 mm", "95% range", "p"].map((t, i) => el("th", { class: i ? "num-col" : null, text: t })))),
      el("tbody", {}, FRONTIER.flatMap((k) => CONDS.map((cond) => {
        const lg = model(d, k).margin_logistic[cond];
        const f = lg.fit;
        return el("tr", {}, [
          el("td", { text: `${short(d, k)}, ${SHOWN[cond]}` }),
          el("td", { class: "num-col", text: lg.n_puzzles }),
          el("td", { class: "num-col", text: `${lg.n_right} right, ${lg.n_wrong} wrong` }),
          el("td", { class: "num-col", text: f ? f.odds_ratio_per_10mm.toFixed(2) : "skipped", "data-tip": f ? f.note : lg.skipped }),
          el("td", { class: "num-col", text: f ? `${f.ci_low.toFixed(2)} to ${f.ci_high.toFixed(2)}` : "" }),
          el("td", { class: "num-col", text: f ? pval(f.p_value) : "" }),
        ]);
      }))),
    ]);
  }

  function settingsTab(d) {
    const { el } = P();
    return [
      panel("Which setting breaks models", TK(d, "settings"), [legend(d), settingsChart(d)],
        "Answerable puzzles only. Bars are 95% ranges on attempts; hover for the range from resampling whole question sets and for which puzzle types sit in each group. Settings were not varied one at a time, so a low group can reflect the puzzle types inside it."),
      panel("Every puzzle against its settings", TK(d, "scatter"),
        [legend(d), el("div", { class: "ins-minis" }, [
          scatter(d, "margin_px", "Gap in the picture", "px"), scatter(d, "margin_mm", "Gap between the balls", "mm"), scatter(d, "min_visible_px", "Less visible ball", "px"),
        ].filter(Boolean))],
        "One mark per answerable puzzle and model: the share of its 4 choice orders answered right. Rho is Spearman's rank correlation, p from 10,000 seeded shuffles."),
      panel("Every skill and puzzle type at once", null, fullHeatmap(d), "Rows cover both models and all three picture types; the bold rows match the picture type chosen above. Each cell holds 6 question sets in 4 orders (24 attempts), or 16 for the hidden ball."),
      panel("Lighting, set by set", TK(d, "lighting"), [legend(d), lightingChart(d)], "Only attempts where both the original and the new-light version got a direct answer. Every cell is small, so the ranges are wide."),
      panel("Does a bigger gap help? A simple fit", null, logisticTable(d), "Logistic fit of right-out-of-4 per puzzle on the gap in mm, one predictor, standard error widened for overdispersion. Run only with at least 20 puzzles and 10 right and 10 wrong."),
    ];
  }

  /* ================= STATISTICS ================= */

  function nullChart(d, key, test) {
    const { s, C } = P();
    const t = model(d, key).paired_tests.find((x) => x.a === "visual" && x.b === test);
    const nh = t.null_histogram, bh = t.bootstrap_histogram;
    const W = 380, H = 190, L = 12, R = 12, T = 12, B = 34;
    const all = nh.counts.map((c, i) => [c, bh ? bh.counts[i] : 0]);
    const used = all.map(([a, b], i) => (a || b ? i : null)).filter((i) => i !== null);
    const obsIdx = Math.floor((t.difference - nh.start) / nh.step);
    const i0 = Math.max(0, Math.min(...used, obsIdx) - 2), i1 = Math.min(all.length - 1, Math.max(...used, obsIdx) + 2);
    const nBins = i1 - i0 + 1;
    const bw = (W - L - R) / nBins;
    const sumN = nh.counts.reduce((a, b) => a + b, 0), sumB = bh ? bh.counts.reduce((a, b) => a + b, 0) : 1;
    const max = Math.max(...all.slice(i0, i1 + 1).map(([a, b]) => Math.max(a / sumN, b / sumB)));
    const h = (v) => (v / max) * (H - T - B);
    const svg = chart(W, H, `${model(d, key).name}: chance distribution of the gap, pictures vs ${test === "blind" ? "no picture" : "blueprint"}`);
    for (let i = i0; i <= i1; i++) {
      const x0 = L + (i - i0) * bw;
      const v = nh.start + i * nh.step;
      const nv = nh.counts[i] / sumN;
      if (nv) svg.append(s("rect", { x: x0 + 1, y: H - B - h(nv), width: Math.max(1, bw - 2), height: h(nv), fill: C.rule,
        "data-tip": `If pictures made no difference\nGap ${signed(v)} to ${signed(v + nh.step)} points: ${(nv * 100).toFixed(1)}% of ${sumN.toLocaleString("en-US")} reshuffles` }));
      if (bh && bh.counts[i]) {
        const bv = bh.counts[i] / sumB;
        svg.append(s("rect", { x: x0 + bw * 0.25, y: H - B - h(bv), width: Math.max(1, bw * 0.5), height: h(bv), fill: SERIES[key].color, opacity: 0.75,
          "data-tip": `Bootstrap of the observed gap\n${signed(v)} to ${signed(v + nh.step)} points: ${(bv * 100).toFixed(1)}% of ${sumB.toLocaleString("en-US")} resamples` }));
      }
    }
    const xv = (v) => L + ((v - (nh.start + i0 * nh.step)) / (nBins * nh.step)) * (W - L - R);
    svg.append(line(xv(0), T, xv(0), H - B, C.muted, { "stroke-dasharray": "3 3" }));
    svg.append(line(xv(t.difference), T, xv(t.difference), H - B, C.ink, { "stroke-width": 2 }));
    svg.append(txt(xv(t.difference) + 4, T + 10, `observed ${signed(t.difference)} pts`, "ins-rowsub"));
    [nh.start + i0 * nh.step, 0, nh.start + (i1 + 1) * nh.step].forEach((v) => svg.append(txt(xv(v), H - 18, `${signed(v)}`, "ins-tick", { "text-anchor": "middle" })));
    svg.append(txt((L + W - R) / 2, H - 4, "Gap in accuracy, points", "ins-rowsub", { "text-anchor": "middle" }));
    return P().el("div", { class: "ins-mini" }, [
      P().el("h4", { text: `${model(d, key).name}, pictures vs ${test === "blind" ? "no picture" : "blueprint"}` }),
      P().el("p", { class: "ins-foot", text: `Grouped-by-scene p ${pval(t.cluster_permutation_p)} from all ${t.cluster_permutation_assignments.toLocaleString("en-US")} sign flips; McNemar p ${pval(t.mcnemar_exact_p)}.` }),
      svg,
    ]);
  }

  function intervalCompare(d) {
    const rows = [];
    for (const key of FRONTIER) {
      rows.push({ group: model(d, key).name });
      for (const cond of CONDS) {
        const c = model(d, key).conditions[cond].accuracy;
        const boot = { ...c, ci_low: c.cluster_ci[0], ci_high: c.cluster_ci[1] };
        rows.push({ label: `${d.labels.conditions[cond]}`, sub: "attempts / question sets", cells: { [key]: c, [key === "sonnet46" ? "haiku45" : "sonnet46"]: null }, tips: { [key]: tipFor(model(d, key).name, SHOWN[cond], c) }, _boot: boot, _key: key });
      }
    }
    // Draw with dotChart, then add the question-set range as a second, thicker band per row.
    const wrap = dotChart(rows.map((r) => r.group ? r : { ...r, cells: { [r._key]: r.cells[r._key] } }), { aria: "Two kinds of 95% range for each accuracy", labelWidth: 220 });
    const svg = wrap.querySelector("svg");
    const W = 820, L = 220, R = 50, rowH = 30, T = 18;
    const x = (v) => L + v * (W - L - R);
    rows.forEach((r, i) => {
      if (r.group || r._boot.ci_low === null) return;
      const yMid = T + i * rowH + rowH / 2 + 7;
      svg.append(line(x(r._boot.ci_low), yMid, x(r._boot.ci_high), yMid, SERIES[r._key].color, { "stroke-width": 5, opacity: 0.35, "stroke-linecap": "round", "data-tip": `Range from resampling whole question sets: ${range(r._boot.ci_low, r._boot.ci_high)}` }));
    });
    return wrap;
  }

  function pilotsPanel(d) {
    const { el } = P();
    const pilots = d.models.filter((m) => m.group === "pilot");
    if (!pilots.length) return null;
    const table = el("table", { class: "ins-table" }, [
      el("thead", {}, el("tr", {}, [el("th", { text: "" }), ...CONDS.map((c) => el("th", { class: "num-col", text: d.labels.conditions[c] })), el("th", { class: "num-col", text: "Readable replies" })])),
      el("tbody", {}, pilots.map((m) => el("tr", {}, [
        el("td", { text: m.name }),
        ...CONDS.map((c) => { const a = m.conditions[c].accuracy; return el("td", { class: "num-col", "data-tip": tipFor(m.name, d.labels.conditions[c], a), text: `${a.k}/${a.n}` }); }),
        el("td", { class: "num-col", text: `${CONDS.reduce((n, c) => n + m.conditions[c].valid_reply.k, 0)}/${CONDS.reduce((n, c) => n + m.conditions[c].valid_reply.n, 0)}` }),
      ]))),
    ]);
    return el("details", { class: "ins-details" }, [
      el("summary", { text: `Small open models: a ${pilots[0].n_puzzles}-puzzle trial, too small to conclude anything` }),
      el("div", { class: "ins-details-body" }, [
        el("p", { class: "ins-plain", text: `These ${pilots.length} models answered only ${pilots[0].n_puzzles} puzzles (${pilots[0].n_question_sets} question sets), 4 choice orders each, so they are kept out of every chart. A reply counts as readable when it is one JSON object in the requested shape.` }),
        table,
      ]),
    ]);
  }

  function methodPanel(d) {
    const { el } = P();
    const nRows = [];
    for (const m of d.models) {
      for (const cond of CONDS) {
        const c = m.conditions[cond];
        nRows.push(el("tr", {}, [
          el("td", { text: `${m.name}, ${SHOWN[cond]}` }),
          ...["accuracy", "triplet_consistency", "flip_sensitivity", "nuisance_stability", "abstains_when_hidden", "rotation_consistency", "high_confidence_error"]
            .map((k) => el("td", { class: `num-col${c[k].low_sample ? " ins-low" : ""}`, text: P().fmt(c[k].n) })),
        ]));
      }
    }
    const checks = d.models.map((m) => `${m.name}: ${m.stored_checks.filter((x) => x.match).length} of ${m.stored_checks.length}`).join(", ");
    const fenced = model(d, "haiku45")?.fenced_replies;
    return el("details", { class: "ins-details" }, [
      el("summary", { text: "How this was computed" }),
      el("div", { class: "ins-details-body" }, [
        el("p", { class: "ins-plain", text: "Rebuild every number in this section from the saved model replies:" }),
        el("pre", { class: "ins-code" }, el("code", { text: `${d.command}\n${d.test_command}` })),
        el("p", { class: "ins-plain" }, ["Scoring: if a whole reply is wrapped in one Markdown code fence, the fence is removed, then the strict JSON parser is applied. Same rule as ", el("code", { text: "evaluator/audit_proof_format.py" }), `, which wrote each run's fence_sensitivity.json. ${d.scoring.why}${fenced ? ` Fenced replies stripped for Haiku: ${fenced.visual + fenced.blueprint + fenced.blind}.` : ""}`]),
        el("p", { class: "ins-plain", text: `Checked against the repo's own stored metrics (accuracy, consistency, flips, lighting, abstention, choice order, calibration error, high-confidence errors, intermediate checks and trap answers). Stored counts that match: ${checks}.` }),
        el("ul", { class: "ins-notes" }, d.settings.notes.map((n) => el("li", { text: n }))),
        el("p", { class: "ins-plain", text: "Attempts behind each headline number (cells under 10 are shaded and treated as hints):" }),
        el("div", { class: "ins-scroll" }, el("table", { class: "ins-table" }, [
          el("thead", {}, el("tr", {}, ["", "Accuracy", "All 3 versions", "Flip", "Lighting", "Hidden ball", "Choice order", "80% sure"].map((t, i) => el("th", { class: i ? "num-col" : null, text: t })))),
          el("tbody", {}, nRows),
        ])),
        el("p", { class: "ins-foot", text: `Inputs: ${d.inputs.map((x) => `${x.path} (sha256 ${x.sha256.slice(0, 12)})`).join(", ")}.` }),
      ]),
    ]);
  }

  function statsTab(d) {
    const { el } = P();
    return [
      panel("What chance alone would give", d.takeaways.pictures_p,
        [el("div", { class: "ins-legend" }, [el("span", {}, [el("i", { class: "ins-swatch", style: `background:${P().C.rule}` }), "If pictures made no difference (every sign flip of whole question sets)"]),
          el("span", {}, [el("i", { class: "ins-swatch", style: `background:${SERIES.sonnet46.color}` }), "Bootstrap of the observed gap, Sonnet"]),
          el("span", {}, [el("i", { class: "ins-swatch", style: `background:${SERIES.haiku45.color}` }), "Bootstrap of the observed gap, Haiku"])]),
          el("div", { class: "ins-minis ins-minis-wide" }, FRONTIER.flatMap((k) => ["blind", "blueprint"].map((t) => nullChart(d, k, t))))],
        "Grey bars: the gap you would see if the picture labels were shuffled within each question set. The black line is the real gap. Coloured bars: 2,000 resamples of whole question sets, showing how much the real gap could wobble."),
      panel("Why we resample whole question sets", null, [legend(d), intervalCompare(d)],
        "Thin line: 95% range treating all 160 attempts as separate (Wilson). Thick pale band: 95% range from resampling the 16 question sets. The band is wider because the 4 orders and 3 versions of one scene are related."),
      pilotsPanel(d),
      methodPanel(d),
    ];
  }

  /* ---------- assembly ---------- */

  function conditionToggle(d, onChange) {
    const { el } = P();
    return el("div", { class: "ins-toggle", role: "radiogroup", "aria-label": "What the models were shown" }, [
      el("span", { text: "Models were shown" }),
      ...CONDS.map((c) => el("label", {}, [
        el("input", { type: "radio", name: "ins-cond", value: c, checked: c === condition, onchange: () => { condition = c; onChange(); } }),
        el("span", { text: d.labels.conditions[c] }),
      ])),
    ]);
  }

  function tabBar(onChange) {
    const { el } = P();
    return el("div", { class: "ins-tabs", role: "tablist", "aria-label": "Model analysis views" }, TABS.map(([key, label]) => el("button", {
      type: "button", role: "tab", id: `ins-tab-${key}`, "aria-selected": String(key === tab), "aria-controls": "ins-tabpanel",
      onclick: () => { tab = key; onChange(); },
      text: label,
    })));
  }

  const VIEWS = { overview: overviewTab, answers: answersTab, confidence: confidenceTab, mistakes: mistakesTab, settings: settingsTab, stats: statsTab };

  function render(mount, d) {
    const { el } = P();
    const body = el("div", { class: "ins-body", id: "ins-tabpanel", role: "tabpanel" });
    const tabs = el("div");
    const draw = () => {
      tabs.replaceChildren(tabBar(draw));
      body.setAttribute("aria-labelledby", `ins-tab-${tab}`);
      body.replaceChildren(...VIEWS[tab](d).filter(Boolean));
    };
    draw();
    mount.hidden = false;
    mount.replaceChildren(
      el("div", { class: "section-head" }, [
        el("h2", { text: "Where AI models get it wrong" }),
        el("p", { class: "hint", text: `We gave every puzzle in this batch to ${FRONTIER.map((k) => model(d, k).name).join(" and ")}, 4 times each with the choices in a different order, with camera pictures, a blueprint, or no picture. Every number here is recomputed from their ${FRONTIER.length * CONDS.length * 4 * d.puzzles.length} saved replies. Hover any mark for the exact count and its 95% range.` }),
      ]),
      el("div", { class: "ins-controls" }, [tabs, conditionToggle(d, draw)]),
      body,
    );
  }

  document.addEventListener("pl3d:batch", async (e) => {
    const mount = document.getElementById("insights-mount");
    if (!mount) return;
    const mine = ++token;
    if (e.detail?.kind !== "reference") { mount.replaceChildren(); mount.hidden = true; return; }
    try {
      const d = await load();
      if (mine === token) render(mount, d);
    } catch (err) {
      dataPromise = null;
      if (mine === token) mount.replaceChildren(P().el("p", { class: "ins-error", text: `The model analysis could not be loaded (${err.message}). Rebuild it with python3 scripts/build_model_insights.py.` }));
    }
  });
})();
