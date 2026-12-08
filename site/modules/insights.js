"use strict";
// Model insights module: renders "Where AI models get it wrong" into #insights-mount on pl3d:batch.
// Contract: listen for document events "pl3d:batch" (detail = batch) and "pl3d:task" (detail = { task, batch }).
// Read helpers from window.PL3D; never edit site/factory.js.
// Every number shown comes from evidence/model_insights.json, built by scripts/build_model_insights.py.
(() => {
  const SRC = "evidence/model_insights.json";
  const FRONTIER = ["sonnet46", "haiku45"];
  // Series colours validated with the dataviz palette checker (CVD and normal-vision separation, 3:1 contrast).
  // Shape is a second cue so identity never rests on colour alone.
  const SERIES = { sonnet46: { color: "#257de0", shape: "circle" }, haiku45: { color: "#c2408a", shape: "square" } };
  const VARIANT_ORDER = ["base", "critical_flip", "nuisance_keep", "unanswerable_occluded"];
  const ROUTE_ORDER = ["wrist_horizontal_order", "world_height_order", "occluded_world_height_order"];
  const FACTORS = ["shortcut_trap", "margin_px", "margin_mm", "min_visible_px", "tier", "wrist_yaw_sign", "wrist_yaw_abs"];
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

  const P = () => window.PL3D;
  const load = () => (dataPromise ||= fetch(SRC).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }));
  const pct = (x) => (x === null || x === undefined ? "n/a" : `${Math.round(x * 100)}%`);
  const range = (lo, hi) => (lo === null || lo === undefined ? "n/a" : `${Math.round(lo * 100)} to ${Math.round(hi * 100)}%`);
  const model = (d, key) => d.models.find((m) => m.key === key);
  const SHOWN = { visual: "with camera pictures", blueprint: "with the blueprint", blind: "with no picture" };

  function tipFor(name, what, c) {
    if (!c || !c.n) return `${name}\n${what}\nNo attempts in this cell`;
    const lines = [name, what, `${c.k} of ${c.n} (${pct(c.rate)})`, `95% range ${range(c.ci_low, c.ci_high)}`];
    if (c.cluster_ci && c.cluster_ci[0] !== null) lines.push(`Resampling whole question sets: ${range(c.cluster_ci[0], c.cluster_ci[1])}`);
    if (c.n_question_sets !== undefined) lines.push(`${P().plural(c.n_question_sets, "question set")}`);
    if (c.low_sample) lines.push("Fewer than 10 attempts: treat as a hint, not a result");
    return lines.join("\n");
  }

  /* ---------- shared marks ---------- */

  function marker(key, x, y, tip) {
    const { s } = P();
    const sp = SERIES[key];
    const ring = { stroke: "#FFFFFF", "stroke-width": 2, fill: sp.color, "data-tip": tip };
    return sp.shape === "circle"
      ? s("circle", { cx: x, cy: y, r: 5, ...ring })
      : s("rect", { x: x - 4.5, y: y - 4.5, width: 9, height: 9, rx: 1.5, ...ring });
  }

  function legend(d) {
    const { el, s } = P();
    return el("div", { class: "ins-legend", "aria-hidden": "true" }, FRONTIER.map((key) => {
      const g = s("svg", { viewBox: "0 0 14 14", width: 14, height: 14 });
      g.append(marker(key, 7, 7, null));
      return el("span", {}, [g, model(d, key).name]);
    }));
  }

  // Horizontal dot-with-whisker row on a 0 to 100% scale. rows: [{label, sub, cells: {key: cell}}]
  function dotChart(rows, opts = {}) {
    const { s } = P();
    const C = P().C;
    const W = 820, L = opts.labelWidth ?? 220, R = 50, rowH = 30, T = 18;
    const H = T + rows.length * rowH + 4;
    const x = (v) => L + v * (W - L - R);
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "ins-chart ins-wide", role: "img", "aria-label": opts.aria || "Accuracy by setting" });
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      svg.append(s("line", { x1: x(t), x2: x(t), y1: T - 4, y2: H - 4, stroke: C.faint, "stroke-width": 1 }));
      svg.append(s("text", { x: x(t), y: T - 8, "text-anchor": "middle", class: "ins-tick", text: `${t * 100}%` }));
    }
    rows.forEach((row, i) => {
      const yMid = T + i * rowH + rowH / 2;
      if (row.group) {
        svg.append(s("text", { x: 0, y: yMid + 4, class: "ins-group", text: row.group }));
        return;
      }
      svg.append(s("text", { x: 8, y: yMid + (row.sub ? -1 : 4), class: "ins-rowlabel", text: row.label }));
      if (row.sub) svg.append(s("text", { x: 8, y: yMid + 11, class: "ins-rowsub", text: row.sub }));
      const keys = FRONTIER.filter((k) => row.cells[k] && row.cells[k].n);
      keys.forEach((key, j) => {
        const c = row.cells[key];
        const y = yMid + (j - (keys.length - 1) / 2) * 8;
        svg.append(s("line", { x1: x(c.ci_low), x2: x(c.ci_high), y1: y, y2: y, stroke: SERIES[key].color, "stroke-width": 2, "stroke-linecap": "round", opacity: c.low_sample ? 0.45 : 0.8 }));
        // Wide invisible hit target, then the mark.
        svg.append(s("rect", { x: x(c.ci_low) - 4, y: y - 5, width: Math.max(10, x(c.ci_high) - x(c.ci_low) + 8), height: 10, fill: "transparent", "data-tip": row.tips[key] }));
        svg.append(marker(key, x(c.rate), y, row.tips[key]));
      });
      if (row.note) svg.append(s("text", { x: W - R + 6, y: yMid + 4, class: "ins-rowsub", text: row.note }));
    });
    return P().el("div", { class: "ins-scroll" }, svg);
  }

  function panel(title, takeaway, body, foot) {
    const { el } = P();
    return el("figure", { class: "ins-panel" }, [
      el("figcaption", {}, [el("h3", { text: title }), takeaway ? el("p", { class: "ins-takeaway", text: takeaway }) : null]),
      ...[].concat(body),
      foot ? el("p", { class: "ins-foot", text: foot }) : null,
    ]);
  }

  /* ---------- 1. heatmap: model x puzzle type ---------- */

  function heatmap(d) {
    const { s, C } = P();
    const W = 620, L = 118, T = 40, cellH = 46, gap = 2;
    const cols = VARIANT_ORDER;
    const cw = (W - L) / cols.length;
    const H = T + FRONTIER.length * (cellH + gap);
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "ins-chart", role: "img", "aria-label": "Accuracy by model and puzzle type" });
    cols.forEach((v, j) => {
      const cx = L + j * cw + cw / 2;
      const words = d.labels.variants[v].split(" ");
      const cut = Math.ceil(words.length / 2);
      const lines = words.length > 2 ? [words.slice(0, cut).join(" "), words.slice(cut).join(" ")] : [words.join(" ")];
      lines.forEach((line, k) => svg.append(s("text", { x: cx, y: (lines.length === 1 ? 28 : 14) + k * 14, "text-anchor": "middle", class: "ins-colhead", "data-tip": `${d.labels.variants[v]}\n${P().VARIANTS[v]?.sub || ""}`, text: line })));
    });
    FRONTIER.forEach((key, i) => {
      const m = model(d, key);
      const y = T + i * (cellH + gap);
      svg.append(s("text", { x: 0, y: y + cellH / 2 + 4, class: "ins-rowlabel", text: m.name.replace("Claude ", "") }));
      cols.forEach((v, j) => {
        const c = m.conditions[condition].by_variant[v];
        const x = L + j * cw;
        const fill = shade(c.rate);
        const tip = tipFor(m.name, `${d.labels.variants[v]}, ${SHOWN[condition]}`, c);
        svg.append(s("rect", { x: x + gap / 2, y, width: cw - gap, height: cellH, rx: 4, fill, "data-tip": tip }));
        const dark = c.rate !== null && c.rate >= 0.45;
        svg.append(s("text", { x: x + cw / 2, y: y + 21, "text-anchor": "middle", class: "ins-cellval", fill: dark ? "#FFFFFF" : C.ink, "pointer-events": "none", text: pct(c.rate) }));
        svg.append(s("text", { x: x + cw / 2, y: y + 36, "text-anchor": "middle", class: "ins-cellsub", fill: dark ? "#E9EDF0" : C.muted, "pointer-events": "none", text: `${c.k} of ${c.n}${c.low_sample ? ", few" : ""}` }));
      });
    });
    return svg;
  }

  // One hue (ink), light to dark: more right answers, darker cell.
  function shade(rate) {
    if (rate === null || rate === undefined) return "#FFFFFF";
    const lo = [238, 241, 243], hi = [24, 34, 45];
    const t = Math.max(0, Math.min(1, rate));
    const c = lo.map((a, i) => Math.round(a + (hi[i] - a) * t));
    return `rgb(${c.join(",")})`;
  }

  /* ---------- 2. small multiples: skill x difficulty tier ---------- */

  function smallMultiples(d) {
    const { el, s, C } = P();
    const panels = ROUTE_ORDER.map((route) => {
      const W = 250, H = 150, L = 34, R = 8, T = 10, B = 26;
      const tiers = [1, 2, 3, 4, 5];
      const x = (t) => L + 14 + ((t - 1) / (tiers.length - 1)) * (W - L - R - 28);
      const y = (v) => T + (1 - v) * (H - T - B);
      const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "ins-chart", role: "img", "aria-label": `${d.labels.routes[route]}: accuracy by difficulty tier` });
      for (const v of [0, 0.5, 1]) {
        svg.append(s("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: C.faint }));
        svg.append(s("text", { x: L - 6, y: y(v) + 3, "text-anchor": "end", class: "ins-tick", text: `${v * 100}%` }));
      }
      tiers.forEach((t) => svg.append(s("text", { x: x(t), y: H - 8, "text-anchor": "middle", class: "ins-tick", text: `Tier ${t}` })));
      FRONTIER.forEach((key, j) => {
        const m = model(d, key);
        const cells = m.conditions[condition].by_route_tier[route] || {};
        const dx = (j - 0.5) * 9;
        for (const t of tiers) {
          const c = cells[String(t)];
          if (!c || !c.n) continue;
          const tip = tipFor(m.name, `${d.labels.routes[route]}, tier ${t}, ${SHOWN[condition]}`, c);
          svg.append(s("line", { x1: x(t) + dx, x2: x(t) + dx, y1: y(c.ci_low), y2: y(c.ci_high), stroke: SERIES[key].color, "stroke-width": 2, "stroke-linecap": "round", opacity: c.low_sample ? 0.45 : 0.8 }));
          svg.append(s("rect", { x: x(t) + dx - 6, y: y(c.ci_high) - 4, width: 12, height: Math.max(12, y(c.ci_low) - y(c.ci_high) + 8), fill: "transparent", "data-tip": tip }));
          svg.append(marker(key, x(t) + dx, y(c.rate), tip));
        }
      });
      const overall = FRONTIER.map((key) => {
        const c = model(d, key).conditions[condition].by_route[route];
        return c ? `${model(d, key).name.replace("Claude ", "")} ${pct(c.rate)}` : null;
      }).filter(Boolean).join(", ");
      return el("div", { class: "ins-mini" }, [el("h4", { text: d.labels.routes[route] }), el("p", { class: "ins-foot", text: `All tiers: ${overall}` }), svg]);
    });
    return el("div", { class: "ins-minis" }, panels);
  }

  /* ---------- 3. with pictures vs without ---------- */

  function picturesPanel(d) {
    const { el } = P();
    const rows = [];
    FRONTIER.forEach((key) => {
      const m = model(d, key);
      rows.push({ group: m.name });
      for (const cond of ["visual", "blueprint", "blind"]) {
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
    return panel("With pictures and without",
      d.takeaways.pictures,
      [legend(d), dotChart(rows, { aria: "Accuracy with camera pictures, blueprint and no picture", labelWidth: 170 }),
        el("p", { class: "ins-plain", text: d.takeaways.pictures_p }),
        el("p", { class: "ins-plain", text: d.takeaways.blueprint }),
        el("div", { class: "ins-scroll" }, tests)],
      "Each puzzle and choice order is asked once with each kind of picture, so the comparison is pair by pair. McNemar treats every pair as separate; the grouped test reshuffles whole question sets, which is stricter because the 4 orders and 3 versions of one scene are related.");
  }

  const signed = (v) => { const n = Math.round(v * 100); return `${n > 0 ? "+" : ""}${n}`; };
  const pval = (p) => (p < 0.001 ? "below 0.001" : p.toFixed(p < 0.01 ? 4 : 3));

  /* ---------- 4. which setting breaks models ---------- */

  function settingsPanel(d) {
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
    return panel("Which setting breaks models", d.takeaways.by_condition[condition].settings,
      [legend(d), dotChart(rows, { aria: "Accuracy by scene setting", labelWidth: 210 })],
      "Answerable puzzles only. Bars are 95% ranges on attempts; hover for the range from resampling whole question sets and for which puzzle types sit in each group. Settings were not varied one at a time, so a low group can reflect the puzzle types inside it.");
  }

  /* ---------- 5. steadiness table ---------- */

  function steadinessPanel(d) {
    const { el } = P();
    const table = el("table", { class: "ins-table" }, [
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
    return panel("How steady the answers are", d.takeaways.by_condition[condition].steadiness, table,
      "Every question set has 3 versions: the original, one physical change that flips the answer, and a lighting change that must not.");
  }

  /* ---------- 6. pilots, kept apart ---------- */

  function pilotsPanel(d) {
    const { el } = P();
    const pilots = d.models.filter((m) => m.group === "pilot");
    if (!pilots.length) return null;
    const conds = ["visual", "blueprint", "blind"];
    const table = el("table", { class: "ins-table" }, [
      el("thead", {}, el("tr", {}, [el("th", { text: "" }), ...conds.map((c) => el("th", { class: "num-col", text: d.labels.conditions[c] })), el("th", { class: "num-col", text: "Readable replies" })])),
      el("tbody", {}, pilots.map((m) => el("tr", {}, [
        el("td", { text: m.name }),
        ...conds.map((c) => {
          const a = m.conditions[c].accuracy;
          return el("td", { class: "num-col", "data-tip": tipFor(m.name, d.labels.conditions[c], a), text: `${a.k}/${a.n}` });
        }),
        el("td", { class: "num-col", text: `${conds.reduce((n, c) => n + m.conditions[c].valid_reply.k, 0)}/${conds.reduce((n, c) => n + m.conditions[c].valid_reply.n, 0)}` }),
      ]))),
    ]);
    return el("details", { class: "ins-details" }, [
      el("summary", { text: `Small open models: a ${pilots[0].n_puzzles}-puzzle trial, too small to conclude anything` }),
      el("div", { class: "ins-details-body" }, [
        el("p", { class: "ins-plain", text: `These ${pilots.length} models answered only ${pilots[0].n_puzzles} puzzles (${pilots[0].n_question_sets} question sets), 4 choice orders each, so they are kept out of every chart above. A reply counts as readable when it is one JSON object in the requested shape.` }),
        table,
      ]),
    ]);
  }

  /* ---------- 7. how this was computed ---------- */

  function methodPanel(d) {
    const { el } = P();
    const front = FRONTIER.map((k) => model(d, k));
    const nRows = [];
    for (const m of [...front, ...d.models.filter((x) => x.group === "pilot")]) {
      for (const cond of ["visual", "blueprint", "blind"]) {
        const c = m.conditions[cond];
        nRows.push(el("tr", {}, [
          el("td", { text: `${m.name}, ${SHOWN[cond]}` }),
          ...["accuracy", "triplet_consistency", "flip_sensitivity", "nuisance_stability", "abstains_when_hidden", "rotation_consistency"]
            .map((k) => el("td", { class: `num-col${c[k].low_sample ? " ins-low" : ""}`, text: P().fmt(c[k].n) })),
        ]));
      }
    }
    const checks = d.models.map((m) => `${m.name}: ${m.stored_checks.filter((x) => x.match).length} of ${m.stored_checks.length} stored counts match`).join(". ");
    const fenced = model(d, "haiku45")?.fenced_replies;
    return el("details", { class: "ins-details" }, [
      el("summary", { text: "How this was computed" }),
      el("div", { class: "ins-details-body" }, [
        el("p", { class: "ins-plain", text: "Rebuild every number on this section from the saved model replies:" }),
        el("pre", { class: "ins-code", text: `${d.command}\n${d.test_command}` }),
        el("p", { class: "ins-plain", text: `Scoring: ${d.scoring.rule} ${d.scoring.why}${fenced ? ` Fenced replies stripped for Haiku: ${fenced.visual + fenced.blueprint + fenced.blind}.` : ""}` }),
        el("p", { class: "ins-plain", text: `Checked against the repo's own stored metrics: ${checks}.` }),
        el("ul", { class: "ins-notes" }, d.settings.notes.map((n) => el("li", { text: n }))),
        el("p", { class: "ins-plain", text: "Attempts behind each headline number (cells under 10 are shaded and treated as hints):" }),
        el("div", { class: "ins-scroll" }, el("table", { class: "ins-table" }, [
          el("thead", {}, el("tr", {}, ["", "Accuracy", "All 3 versions", "Flip", "Lighting", "Hidden ball", "Choice order"].map((t, i) => el("th", { class: i ? "num-col" : null, text: t })))),
          el("tbody", {}, nRows),
        ])),
        el("p", { class: "ins-foot", text: `Inputs: ${d.inputs.map((x) => `${x.path} (sha256 ${x.sha256.slice(0, 12)})`).join(", ")}.` }),
      ]),
    ]);
  }

  /* ---------- assembly ---------- */

  function conditionToggle(d, onChange) {
    const { el } = P();
    return el("div", { class: "ins-toggle", role: "radiogroup", "aria-label": "What the models were shown" }, [
      el("span", { text: "Models were shown" }),
      ...["visual", "blueprint", "blind"].map((c) => el("label", {}, [
        el("input", { type: "radio", name: "ins-cond", value: c, checked: c === condition, onchange: () => { condition = c; onChange(); } }),
        el("span", { text: d.labels.conditions[c] }),
      ])),
    ]);
  }

  function render(mount, d) {
    const { el } = P();
    const body = el("div", { class: "ins-body" });
    const draw = () => body.replaceChildren(
      el("div", { class: "ins-grid" }, [
        panel("Right answers by puzzle type", d.takeaways.by_condition[condition].heatmap, heatmap(d),
          "Darker means more right answers. Each cell counts every puzzle of that type, asked in 4 choice orders."),
        steadinessPanel(d),
      ]),
      panel("Right answers by skill and difficulty", d.takeaways.by_condition[condition].skills, [legend(d), smallMultiples(d)],
        "Lines are 95% ranges. A tier holds one question set per skill, so these are thin; faded marks have fewer than 10 attempts."),
      settingsPanel(d),
    );
    draw();
    mount.hidden = false;
    mount.replaceChildren(
      el("div", { class: "section-head" }, [
        el("h2", { text: "Where AI models get it wrong" }),
        el("p", { class: "hint", text: `We gave every puzzle in this batch to ${FRONTIER.map((k) => model(d, k).name).join(" and ")}, 4 times each with the choices in a different order. Every number here is recomputed from their saved replies. Hover any mark for the exact count and its 95% range.` }),
      ]),
      conditionToggle(d, draw),
      body,
      picturesPanel(d),
      pilotsPanel(d),
      methodPanel(d),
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
