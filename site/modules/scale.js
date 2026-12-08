"use strict";
// Scale study module: renders the factory-at-scale proof into #scale-mount on pl3d:batch. Owned by the scale-study session.
// Contract: listen for document events "pl3d:batch" (detail = batch) and "pl3d:task" (detail = { task, batch }).
// Read helpers from window.PL3D; never edit site/factory.js.
// Every number shown comes from site/evidence/scale.json, written by scripts/scale_study.py analyze.

(() => {
  let evidence = null;
  let loading = null;

  const load = () =>
    (loading ||= fetch("evidence/scale.json", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => (evidence = d))
      .catch(() => (evidence = false)));

  const pct = (x, digits = 0) => `${window.PL3D.fmt(100 * x, digits)}%`;

  const GATE_NAMES = () => Object.fromEntries((window.PL3D.GATES || []).map(([id, name]) => [id, name]));

  const ROUTE_LABEL = {
    wrist_horizontal_order: "Left or right (wrist camera)",
    world_height_order: "Higher or lower",
    occluded_world_height_order: "Hidden ball",
  };
  const VARIANT_LABEL = {
    base: "Original",
    critical_flip: "One thing changed",
    nuisance_keep: "Only the lights changed",
    unanswerable_occluded: "Ball hidden",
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

  /* ---------- small chart helpers (inline SVG, recessive axes) ---------- */

  function svg(W, H, label) {
    return window.PL3D.s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": label });
  }

  // Horizontal bars: rows = [{ label, value, max, color, tip, note }]
  function hbars(rows, label, { labelW = 132, W = 320 } = {}) {
    const { s, C } = window.PL3D;
    const rowH = 22, T = 4;
    const H = T + rows.length * rowH + 4;
    const g = svg(W, H, label);
    const x0 = labelW, x1 = W - 44;
    rows.forEach((r, i) => {
      const y = T + i * rowH;
      g.append(s("text", { x: 0, y: y + 14, class: "lane-sm", text: r.label }));
      g.append(s("rect", { x: x0, y: y + 5, width: x1 - x0, height: 11, fill: C.faint, rx: 2 }));
      if (r.max > 0 && r.value > 0) {
        g.append(s("rect", { x: x0, y: y + 5, width: Math.max(2, ((x1 - x0) * r.value) / r.max), height: 11, fill: r.color || C.ink, rx: 2, "data-tip": r.tip }));
      }
      g.append(s("text", { x: x1 + 6, y: y + 14, class: "val", text: r.note ?? String(r.value) }));
    });
    return g;
  }

  // Histogram as share of cases, with an optional reference outline (also as share).
  function histogram(h, ref, { unit = "", label = "", floor = null, W = 320, H = 120 } = {}) {
    const { s, C, fmt } = window.PL3D;
    const L = 8, R = 8, T = 10, B = 24;
    const edges = h.edges, n = Math.max(1, h.n);
    const shares = h.counts.map((c) => c / n);
    const refShares = ref ? ref.counts.map((c) => c / Math.max(1, ref.n)) : [];
    const top = Math.max(...shares, ...refShares, 1e-9);
    const lo = edges[0], hi = edges[edges.length - 1];
    const x = (v) => L + ((v - lo) / (hi - lo)) * (W - L - R);
    const y = (v) => T + (1 - v / top) * (H - T - B);
    const g = svg(W, H, label);
    g.append(s("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: C.rule }));
    if (floor !== null && floor > lo && floor < hi) {
      g.append(s("rect", { x: L, y: T, width: x(floor) - L, height: H - B - T, fill: C.fail, opacity: 0.07 }));
      g.append(s("line", { x1: x(floor), x2: x(floor), y1: T, y2: H - B, stroke: C.fail, "stroke-dasharray": "3 3" }));
    }
    shares.forEach((v, i) => {
      if (!h.counts[i]) return;
      const x0 = x(edges[i]) + 0.5, x1 = x(edges[i + 1]) - 0.5;
      g.append(s("rect", {
        x: x0, y: y(v), width: Math.max(1, x1 - x0), height: H - B - y(v), fill: C.b, opacity: 0.85,
        "data-tip": `${fmt(edges[i], 2)} to ${fmt(edges[i + 1], 2)} ${unit}\n${h.counts[i]} of ${h.n} cases (${pct(v)})` +
          (ref ? `\nReference seed 42: ${ref.counts[i]} of ${ref.n}` : ""),
      }));
    });
    if (ref) {
      let d = "";
      refShares.forEach((v, i) => {
        const x0 = x(edges[i]), x1 = x(edges[i + 1]);
        d += `${i ? "L" : "M"}${x0},${y(v)}L${x1},${y(v)}`;
      });
      g.append(s("path", { d, fill: "none", stroke: C.ink, "stroke-width": 1.4 }));
    }
    const ticks = [lo, (lo + hi) / 2, hi];
    ticks.forEach((t, i) => g.append(s("text", { x: x(t), y: H - B + 15, "text-anchor": i === 0 ? "start" : i === 2 ? "end" : "middle", class: "tick", text: `${fmt(t, Math.abs(hi - lo) < 5 ? 1 : 0)}${unit ? " " + unit : ""}` })));
    return g;
  }

  // Discrete values as columns: values = { label: count }
  function columns(values, { label = "", color, fmtKey = (k) => k, W = 320, H = 110 } = {}) {
    const { s, C } = window.PL3D;
    const keys = Object.keys(values);
    const n = keys.reduce((a, k) => a + values[k], 0);
    const L = 4, R = 4, T = 14, B = 22;
    const bw = (W - L - R) / keys.length;
    const top = Math.max(...Object.values(values));
    const g = svg(W, H, label);
    g.append(s("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: C.rule }));
    keys.forEach((k, i) => {
      const v = values[k];
      const h = ((H - B - T) * v) / top;
      const x0 = L + i * bw + bw * 0.18;
      g.append(s("rect", { x: x0, y: H - B - h, width: bw * 0.64, height: h, fill: color || C.b, rx: 1.5,
        "data-tip": `${fmtKey(k)}\n${v} of ${n} cases (${pct(v / n)})` }));
      g.append(s("text", { x: x0 + bw * 0.32, y: H - B - h - 3, "text-anchor": "middle", class: "tick", text: String(v) }));
      g.append(s("text", { x: x0 + bw * 0.32, y: H - B + 14, "text-anchor": "middle", class: "tick", text: fmtKey(k) }));
    });
    return g;
  }

  function panel(title, headline, sub, chart, foot) {
    const { el } = window.PL3D;
    return el("figure", { class: "panel" }, [
      el("figcaption", {}, [el("h3", { text: title }), headline ? el("p", { class: "headline", text: headline }) : null, sub ? el("p", { class: "panel-sub", text: sub }) : null]),
      chart,
      foot ? el("p", { class: "panel-foot", text: foot }) : null,
    ]);
  }

  /* ---------- panels ---------- */

  function seedsPanel(d) {
    const { fmt, C } = window.PL3D;
    const names = GATE_NAMES();
    const tried = d.seeds.tried;
    const rows = Object.entries(d.gates)
      .sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }))
      .map(([gate, v]) => {
        const applicable = v.seeds_pass + v.seeds_fail;
        if (gate === "G7") {
          return { label: `${gate} ${names[gate] || ""}`.trim(), value: d.mutation_audit.passed, max: d.mutation_audit.runs, color: C.pass,
            note: `${d.mutation_audit.passed}/${d.mutation_audit.runs}`,
            tip: `Planted-mistake audit ran on ${d.mutation_audit.runs} seeds (every fifth). ${d.mutation_audit.killed} of ${d.mutation_audit.total} planted mistakes caught.` };
        }
        if (!applicable) {
          return { label: `${gate} ${names[gate] || ""}`.trim(), value: 0, max: 1, note: "not scored",
            tip: "This gate is descriptive only: it needs a separate blind model run, so the validator marks it not applicable." };
        }
        return { label: `${gate} ${names[gate] || ""}`.trim(), value: v.seeds_pass, max: applicable,
          color: v.seeds_fail ? C.fail : C.pass, note: `${v.seeds_pass}/${applicable}`,
          tip: `${v.seeds_pass} of ${applicable} seeds passed every ${gate} check\n${fmt(v.checks_pass)} checks passed, ${fmt(v.checks_fail)} failed` };
      });
    const sub = `${fmt(d.cases.total)} puzzles from ${tried} fresh seeds (${d.seeds.list[0]} to ${d.seeds.list[d.seeds.list.length - 1]}, picked in advance, not after the fact). ` +
      `${fmt(d.checks.passed)} checks passed and ${fmt(d.checks.failed)} failed. Another ${fmt(d.checks.not_applicable)} do not apply, for example a distance check on a puzzle whose ball is hidden.`;
    return panel("Seeds that passed every check", `${d.seeds.passed} of ${tried}`, sub,
      hbars(rows, "Share of seeds passing each gate", { labelW: 150 }), "Seeds passing each gate. Hover a bar for check counts.");
  }

  function auditPanel(d) {
    const { fmt, C } = window.PL3D;
    const m = d.mutation_audit;
    const g = hbars([{ label: "Mistakes caught", value: m.killed, max: m.total, color: m.killed === m.total ? C.pass : C.fail, note: `${m.killed}/${m.total}`,
      tip: `20 planted mistakes per audited seed, ${m.runs} seeds: ${d.seeds.audited.join(", ")}` }], "Planted mistakes caught", { labelW: 110 });
    return panel("Planted mistakes caught", `${fmt(m.killed)} of ${fmt(m.total)}`,
      `The same 20 deliberate corruptions as the example batch, planted into ${m.runs} of the seeds (every fifth one). The checker had to reject each one at the gate built for it.`, g, null);
  }

  function determinismPanel(d) {
    const { fmt, el, C } = window.PL3D;
    const det = d.determinism;
    if (!det || !det.files) return null;
    const same = det.identical === det.files;
    const head = same ? "Identical" : `${fmt(det.identical)} of ${fmt(det.files)}`;
    const sentence = `Built ${det.seeds.length} seeds twice, each time in a fresh folder and a fresh process: ` +
      (same ? `all ${fmt(det.files)} files identical, byte for byte.` : `${fmt(det.identical)} of ${fmt(det.files)} files identical.`);
    const rows = Object.entries(det.by_type).map(([k, v]) => ({
      label: `.${k} files`, value: v.identical, max: v.files, color: v.identical === v.files ? C.pass : C.fail,
      note: `${v.identical}/${v.files}`, tip: `${v.identical} of ${v.files} .${k} files have the same SHA-256 in both builds`,
    }));
    const ref = det.reference_seed42;
    let foot = null;
    if (ref) {
      const refRows = Object.entries(ref.by_type).map(([k, v]) => `${v.identical} of ${v.files} .${k}`).join(", ");
      foot = `Against the seed-42 files saved with the project (built on another machine): ${refRows} identical.` +
        (ref.identical < ref.files && ref.max_abs_numeric_diff !== null
          ? ` The JSON files that differ do so only in sphere-fit decimals, at most ${ref.max_abs_numeric_diff.toExponential(1)} m, from floating-point rounding; every picture is identical.`
          : "");
    }
    return panel("Same seed, same files?", head, sentence, hbars(rows, "Identical files by type", { labelW: 90 }), foot);
  }

  function throughputPanel(d) {
    const { fmt, s, C } = window.PL3D;
    const t = d.throughput;
    const stages = [
      ["Build", t.generate.wall_s, C.b],
      ["Check", t.validate.wall_s, C.a],
      ["Planted-mistake audit", t.audit.wall_s, C.other],
    ];
    const total = stages.reduce((a, [, v]) => a + v, 0);
    const W = 320, H = 54;
    const g = svg(W, H, "Time split by stage");
    let x = 0;
    for (const [name, v, color] of stages) {
      const w = (W * v) / total;
      g.append(s("rect", { x, y: 4, width: Math.max(0, w - 1), height: 14, fill: color, "data-tip": `${name}: ${fmt(v, 0)} s of ${fmt(total, 0)} s (${pct(v / total)})` }));
      x += w;
    }
    let lx = 0;
    for (const [name, v, color] of stages) {
      g.append(s("rect", { x: lx, y: 30, width: 9, height: 9, fill: color, rx: 1.5 }));
      const label = `${name} ${pct(v / total)}`;
      g.append(s("text", { x: lx + 13, y: 38.5, class: "tick", text: label }));
      lx += 22 + label.length * 5.2;
    }
    return panel("How fast is it?", `${fmt(t.cases_per_minute_generate_and_validate, 0)} puzzles a minute`,
      `Built and checked on one process of a ${t.machine.split(",")[0]}. About ${fmt(t.cpu_hours_per_1000_verified, 2)} CPU-hours per 1,000 checked puzzles, measured, not projected from a smaller run.`,
      g, `${fmt(t.cases_timed)} puzzles timed across ${t.seeds_timed} seeds. The audit runs once per batch, not per puzzle.`);
  }

  function rejectionsPanel(d) {
    const { fmt, C } = window.PL3D;
    const a = d.generation.attempts;
    const attempts = (a.triplet_attempts || 0) + (a.occluded_attempts || 0);
    const accepted = (a.accepted_triplets || 0) + (a.accepted_occluded || 0);
    const entries = Object.entries(d.generation.rejections);
    const byReason = {};
    for (const [key, n] of entries) {
      const [route, reason] = key.split(":");
      (byReason[reason] ||= { n: 0, routes: {} }).n += n;
      byReason[reason].routes[route] = n;
    }
    const rows = Object.entries(byReason).sort((p, q) => q[1].n - p[1].n).map(([reason, v]) => ({
      label: REASON_LABEL[reason] || reason.replace(/_/g, " "), value: v.n, max: Math.max(...Object.values(byReason).map((r) => r.n)), color: C.fail,
      tip: `${reason}\n` + Object.entries(v.routes).map(([r, n]) => `${ROUTE_LABEL[r] || r}: ${n}`).join("\n"),
    }));
    const rejected = attempts - accepted;
    const head = `${fmt(accepted)} of ${fmt(attempts)}`;
    const sub = rejected
      ? `scene drafts were kept. The factory threw out ${fmt(rejected)} and drew a new scene; the reasons are below.`
      : "scene drafts were kept on the first try. No draft had to be thrown out, so there are no rejection reasons to show.";
    return panel("Drafts thrown out before checking", head, sub,
      rows.length ? hbars(rows, "Rejected drafts by reason", { labelW: 196 }) : null,
      rejected
        ? "A draft is one question set or hidden-ball scene. The factory retries up to 24 times per slot."
        : "A draft is one question set or hidden-ball scene. The factory can retry up to 24 times per slot, but in this run the retry path was never needed, so it is not tested here.");
  }

  function coveragePanels(d) {
    const { fmt, C } = window.PL3D;
    const p = d.parameters;
    const out = [];
    const xA = p.ball_x_mm.A, xB = p.ball_x_mm.B;
    const merged = { edges: xA.edges, counts: xA.counts.map((c, i) => c + xB.counts[i]), n: xA.n + xB.n };
    out.push(panel("Ball positions, left to right", `${fmt(p.ball_x_unique_values)} distinct`,
      "Each ball is placed at a random spot within a band on its side of the table. Every case gets its own draw.",
      histogram(merged, null, { unit: "mm", label: "Ball x position histogram" }), `x position of balls A and B across ${fmt(p.n_cases)} puzzles (${fmt(merged.n)} balls).`));
    const gaps = p.height_gap_mm.values;
    out.push(panel("Height difference between the balls", `${Object.keys(gaps).length} settings`,
      "The pedestal heights come from the difficulty tier, not from the seed, so this is a fixed menu rather than a continuous range.",
      columns(gaps, { label: "Height gap values", fmtKey: (k) => `${Math.round(Number(k))}` }), "Pedestal height of A minus B, in mm, one bar per setting."));
    const yaw = p.wrist_yaw_deg.values;
    out.push(panel("Wrist camera angle", `${Object.keys(yaw).length} settings`,
      "Also set by tier and slot. The camera angle is what the left-or-right questions turn on.",
      columns(yaw, { label: "Wrist yaw values", fmtKey: (k) => `${Math.round(Number(k))}°` }), "Wrist camera yaw in degrees, one bar per setting."));
    out.push(panel("Difficulty tier", null, `Tiers 1 to 5 shrink the height gap and the camera angle. The tier follows the slot number, so with 4 question sets per seed tier 5 is never drawn.`,
      columns(p.tier.values, { label: "Tier counts", fmtKey: (k) => `Tier ${k}` }), null));
    const routes = Object.fromEntries(Object.entries(p.route.values).map(([k, v]) => [ROUTE_LABEL[k] || k, v]));
    out.push(panel("Question type", null, null, hbars(Object.entries(routes).map(([k, v]) => ({ label: k, value: v, max: p.n_cases, color: C.b, note: fmt(v) })), "Question types", { labelW: 170 }), null));
    out.push(panel("What varies and what does not", null,
      "Ball positions are drawn fresh for every puzzle. Pedestal heights, camera angle and tier are a fixed menu chosen by slot number, so more seeds add new positions, not new heights or angles.",
      null, null));
    const ans = d.answers;
    const ansRows = Object.entries(ans.pooled).map(([k, v]) => ({ label: k === "CANNOT_DETERMINE" ? "Cannot tell" : k === "SAME_WITHIN_25_MM" ? "About the same" : `Ball ${k}`,
      value: v, max: ans.n_cases, color: k === "A" ? C.a : k === "B" ? C.b : C.other, note: pct(v / ans.n_cases), tip: `${v} of ${ans.n_cases} puzzles` }));
    out.push(panel("Correct answers, all seeds pooled", `${pct(ans.pooled_max_share)} max`,
      `The most common answer covers ${pct(ans.pooled_max_share)} of all puzzles. ` + (ans.per_seed_max_share.min === ans.per_seed_max_share.max
        ? `Every one of the ${ans.n_seeds} seeds has the same split, by construction: the answer alternates with the slot number.`
        : `Within a single seed it ranges from ${pct(ans.per_seed_max_share.min)} to ${pct(ans.per_seed_max_share.max)}.`),
      hbars(ansRows, "Answer balance"), `“About the same” is offered but never correct, since near-ties are rejected. The right choice sits in each of the 4 positions ${Object.values(ans.pooled_answer_position).join(", ")} times.`));
    return out;
  }

  function qualityPanels(d) {
    const { fmt } = window.PL3D;
    const q = d.quality;
    const out = [];
    const m = q.margin_mm.scale_study, mr = q.margin_mm.reference_seed42;
    out.push(panel("Distance from a tie, all seeds", `${fmt(m.min, 1)} mm`,
      `The closest call across ${fmt(m.n)} answerable puzzles. Seed 42 goes down to ${fmt(mr.min, 1)} mm because its 12 sets reach tier 5; these seeds stop at tier 4. Median ${fmt(m.p50, 0)} mm versus ${fmt(mr.p50, 0)} mm.`,
      histogram(q.histograms.margin_mm.scale_study, q.histograms.margin_mm.reference_seed42, { unit: "mm", floor: 25, label: "Margin histogram" }),
      "Bars: all seeds, as a share of puzzles. Line: reference seed 42. Below 25 mm (red) is rejected."));
    const f = q.fit_center_error_mm_max.scale_study, fr = q.fit_center_error_mm_max.reference_seed42;
    out.push(panel("Picture check versus the simulator", `${fmt(f.max, 2)} mm worst`,
      `How far the ball centre found from the depth image lands from the simulator's true centre. Median ${fmt(f.p50, 2)} mm across ${fmt(f.n)} puzzles (reference: ${fmt(fr.p50, 2)} mm median, ${fmt(fr.max, 2)} mm worst).`,
      histogram(q.histograms.fit_center_error_mm_max.scale_study, q.histograms.fit_center_error_mm_max.reference_seed42, { unit: "mm", label: "Fit error histogram" }),
      "Largest error over both balls and both cameras per puzzle. Bars: all seeds. Line: seed 42."));
    const im = d.image_diversity;
    if (im && im.available) {
      const rows = [
        ["Different seeds", im.cross_seed_base_pairs],
        ["Same slot, other seed", im.cross_seed_same_slot_base_pairs],
        ["Same seed, other set", im.within_seed_base_pairs],
        ["Answer-flipping edit", im.within_triplet_base_vs_critical_flip],
        ["Lighting-only edit", im.within_triplet_base_vs_nuisance_keep],
      ];
      const max = Math.max(...rows.map(([, v]) => v.mean || 0));
      const nd = im.near_duplicates;
      out.push(panel("How different do the pictures look?", `${pct(nd.near_duplicate_pairs / nd.pairs_checked)} look alike`,
        `${fmt(nd.near_duplicate_pairs)} of ${fmt(nd.pairs_checked)} pairs of original pictures from different seeds count as near-duplicates by a whole-image hash; ${nd.pixel_identical_pairs} are pixel-identical. Table, cameras and lights are shared, so what changes between seeds is mostly where the balls sit. ` +
        `The same slot in two seeds differs by ${fmt(im.cross_seed_same_slot_base_pairs.mean, 1)} levels on average, less than the answer-flipping edit (${fmt(im.within_triplet_base_vs_critical_flip.mean, 1)}).`,
        hbars(rows.map(([label, v]) => ({ label, value: v.mean, max, note: fmt(v.mean, 1), tip: `Mean ${fmt(v.mean, 2)}, min ${fmt(v.min, 2)}, max ${fmt(v.max, 2)} levels (0 to 255) over ${fmt(v.n)} pairs` })),
          "Mean pixel difference by pair type", { labelW: 150 }),
        `Mean absolute difference per pixel, 0 to 255. Near-duplicate rule, set in advance: ${im.near_duplicates.rule}.`));
    }
    return out;
  }

  function methodDisclosure(d) {
    const { el, fmt } = window.PL3D;
    const e = d.env;
    const det = d.determinism || {};
    const items = [
      ["Seeds", `${d.rule}. Audited: ${d.seeds.audited.join(", ")}.`],
      ["Sample size", `${d.seeds.tried} seeds, ${fmt(d.cases.total)} puzzles, ${fmt(d.checks.total)} checks, ${d.mutation_audit.runs} audits of 20 planted mistakes.`],
      ["Determinism", `${det.rule || "not run"}.`],
      ["Machine", `${e.cpu_model}, ${e.logical_cpus} logical CPUs, ${e.platform}. Rendering: ${e.mujoco_gl} (libosmesa6 ${e.libosmesa6}).`],
      ["Versions", `Python ${e.python}, MuJoCo ${e.mujoco}, NumPy ${e.numpy}, Pillow ${e.pillow}. Commit ${String(e.git_commit || "").slice(0, 10)}.`],
      ["Cost estimate", d.throughput.derivation + "."],
    ];
    return el("details", { class: "scale-method" }, [
      el("summary", { text: "How this was measured" }),
      el("dl", {}, items.flatMap(([k, v]) => [el("dt", { text: k }), el("dd", { text: v })])),
      el("p", { class: "hint", text: "Rerun it from the project root:" }),
      el("pre", {}, el("code", { text: d.commands.join("\n") })),
      el("p", { class: "hint", text: "Raw per-seed records: results/scale_study/runs.jsonl. Full numbers: results/scale_study/summary.json." }),
    ]);
  }

  function render() {
    const mount = document.getElementById("scale-mount");
    if (!mount || !window.PL3D) return;
    const { el } = window.PL3D;
    mount.replaceChildren();
    if (evidence === false) {
      mount.append(el("p", { class: "hint scale-missing", text: "The scale study results could not be loaded (site/evidence/scale.json)." }));
      return;
    }
    if (!evidence) return;
    const d = evidence;
    const head = el("div", { class: "section-head" }, [
      el("h2", { text: "Does it hold up beyond one example?" }),
      el("p", { class: "hint", text: `The example batch is a single seed. We ran the same factory on ${d.seeds.tried} fresh seeds and checked every puzzle the same way. These numbers come from that run, not from this batch.` }),
    ]);
    const top = el("section", { class: "stats scale-stats", "aria-label": "Scale study results" },
      [seedsPanel(d), auditPanel(d), determinismPanel(d), throughputPanel(d), rejectionsPanel(d)].filter(Boolean));
    const more = el("details", { class: "scale-more" }, [
      el("summary", { text: "Coverage and quality across all seeds" }),
      el("section", { class: "stats scale-stats" }, [...coveragePanels(d), ...qualityPanels(d)].filter(Boolean)),
    ]);
    mount.append(head, top, more, methodDisclosure(d));
  }

  document.addEventListener("pl3d:batch", () => {
    if (evidence !== null) render();
    else load().then(render);
  });
  document.addEventListener("DOMContentLoaded", () => { load(); });
})();
