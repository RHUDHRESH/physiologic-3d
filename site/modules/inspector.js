"use strict";
// Scene inspector module: renders extra angles, depth, masks and fit overlays into #inspector-mount on pl3d:task. Owned by the scene-inspector session.
// Contract: listen for document events "pl3d:batch" (detail = batch) and "pl3d:task" (detail = { task, batch }).
// Read helpers from window.PL3D; never edit site/factory.js.
// Images and numbers come from site/evidence/angles/, written by scripts/render_angles.py.

(() => {
  const BASE = "evidence/angles/";
  const ORBIT = Array.from({ length: 12 }, (_, i) => `orbit_${String(i).padStart(2, "0")}`);
  const CAMERAS = [
    ["exo", "Room camera"],
    ["wrist", "Wrist camera"],
  ];
  const LAYERS = [
    ["rgb", "What the camera sees", "What the camera sees: the same picture the AI model is given."],
    ["depth", "Depth", "Depth: brighter is closer. The checker measures the balls from this image, without asking the physics engine."],
    ["seg", "Object outlines", "Object outlines: each colour is one object. The checker counts these pixels to make sure every ball it needs is clearly in view."],
    ["fit", "Pictures vs physics", "Pictures vs physics: the coloured circle is the ball as measured from the pictures, the black cross is where the physics engine put it."],
  ];
  const STRIP = [
    ["exo_rgb", "Room camera"],
    ["wrist_rgb", "Wrist camera"],
    ["orbit_03", "From the side"],
  ];
  const ROWS = [
    ["base", "Original"],
    ["critical_flip", "One thing changed"],
    ["nuisance_keep", "Only the lights changed"],
  ];
  const CHANGE = {
    wrist_horizontal_order: "Here the one change is the direction the wrist camera looks from. The balls did not move, so only the wrist view differs.",
    world_height_order: "Here the one change is the height of ball A's post, so ball A sits at a different height, and every view shows it.",
  };

  let indexPromise = null;
  let token = 0;

  const loadIndex = () => {
    if (!indexPromise) {
      indexPromise = fetch(BASE + "index.json")
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    }
    return indexPromise;
  };

  const src = (caseId, entry, name) => (entry.files[name] ? BASE + entry.files[name].path : null);
  const OBJECTS = [["A", "Ball A"], ["B", "Ball B"], ["pedestal", "Posts"], ["sleeve", "Hiding block"], ["table", "Table and grid"], ["background", "Empty background"]];
  const PARAMS = {
    wrist_azimuth_deg: ["Wrist camera direction", (v) => `${fmt(v, 0)}°`],
    "height.A": ["Height of ball A's post", (v) => `${fmt(v * 1000, 0)} mm`],
    "height.B": ["Height of ball B's post", (v) => `${fmt(v * 1000, 0)} mm`],
    light_position: ["Light position", (v) => xyz(v, 2, " m")],
    "xy.A": ["Ball A position on the table", (v) => xyz(v.map((x) => x * 1000), 0, " mm")],
    "xy.B": ["Ball B position on the table", (v) => xyz(v.map((x) => x * 1000), 0, " mm")],
    occluded: ["Ball A hidden", (v) => (v ? "Yes" : "No")],
  };

  function fmt(n, digits) { return window.PL3D.fmt(n, digits); }
  function xyz(v, digits, unit = "") {
    return v ? `(${v.map((x) => fmt(x, digits)).join(", ")})${unit}` : "n/a";
  }
  const pct = (v) => (v === null || v === undefined ? "n/a" : v === 0 ? "0%" : `${fmt(v, v > 0 && v < 1 ? 2 : 1)}%`);

  // A small definition list of numbers. rows = [[label, value, tip?], ...]
  function dataList(rows) {
    const { el } = window.PL3D;
    return el("dl", { class: "insp-data" }, rows.filter(Boolean).flatMap(([k, v, tip]) => [
      el("dt", { text: k }), el("dd", { text: v, "data-tip": tip || null }),
    ]));
  }
  function fileRow(entry, name) {
    const f = entry.files[name];
    return f ? ["Image file", `${f.path.split("/").pop()}, ${fmt(f.bytes / 1024, 1)} KB, sha256 ${f.sha256.slice(0, 12)}`, `Full sha256: ${f.sha256}`] : null;
  }

  function note(text) {
    const { el } = window.PL3D;
    return el("p", { class: "insp-note", text });
  }

  function orbitViewer(caseId, entry, index) {
    const { el } = window.PL3D;
    const views = index.orbit?.views || [];
    const label = (id) => views.find((v) => v.id === id)?.label || id;
    let frame = 0;
    let top = false;

    const img = el("img", {
      class: "insp-img", loading: "lazy", decoding: "async", draggable: "false",
      alt: "The scene rendered from an extra angle around the table", width: "384", height: "384",
    });
    const where = el("span", { class: "insp-where" });
    const numbers = el("div", { class: "insp-numbers" });
    const slider = el("input", {
      type: "range", min: "0", max: String(ORBIT.length - 1), step: "1", value: "0",
      "aria-label": "Angle around the table",
    });
    const above = el("button", { type: "button", class: "btn-secondary insp-above", "aria-pressed": "false", text: "View from above" });
    const stage = el("div", {
      class: "insp-stage", tabindex: "0", role: "group",
      "aria-label": "Scene viewer. Use the left and right arrow keys or drag to turn around the table.",
      "data-tip": "Drag or use the arrow keys to walk around the table",
    }, [img]);

    const preloaded = new Set();
    const preload = (i) => {
      const name = ORBIT[(i + ORBIT.length) % ORBIT.length];
      if (preloaded.has(name)) return;
      preloaded.add(name);
      const url = src(caseId, entry, name);
      if (url) new Image().src = url;
    };

    function show() {
      const name = top ? "top" : ORBIT[frame];
      const url = src(caseId, entry, name);
      if (url) img.src = url;
      where.textContent = top ? label("top") : `${label(name)}, view ${frame + 1} of ${ORBIT.length}`;
      slider.value = String(frame);
      slider.disabled = top;
      above.setAttribute("aria-pressed", String(top));
      above.textContent = top ? "Back to the side views" : "View from above";
      const spec = views.find((v) => v.id === name) || {};
      const pose = index.orbit?.gl_poses?.[name];
      numbers.replaceChildren(dataList([
        ["Turn around the table", spec.turn_deg === null || spec.turn_deg === undefined ? "Above" : `${fmt(spec.turn_deg, 0)}°`, "0° is the room camera's side of the table"],
        ["Looking down by", `${fmt(-spec.elevation_deg, 1)}°`],
        ["Distance to the table centre", `${fmt(spec.distance_m, 2)} m`, `Aimed at ${xyz(index.orbit?.lookat_m, 2, " m")}`],
        ["Camera position (x, y, z)", pose ? xyz(pose.pos, 3, " m") : "n/a"],
        ["Field of view", `${fmt(index.orbit?.fovy_deg, 0)}°`],
        fileRow(entry, name),
      ]));
    }
    function turn(step) {
      top = false;
      frame = (frame + step + ORBIT.length) % ORBIT.length;
      show();
      preload(frame + step);
    }

    slider.addEventListener("input", () => { top = false; frame = Number(slider.value); show(); });
    above.addEventListener("click", () => { top = !top; show(); });
    stage.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") turn(1);
      else if (e.key === "ArrowLeft") turn(-1);
      else if (e.key === "ArrowUp") { top = true; show(); }
      else if (e.key === "ArrowDown") { top = false; show(); }
      else return;
      e.preventDefault();
    });
    let dragX = null;
    stage.addEventListener("pointerdown", (e) => {
      dragX = e.clientX;
      stage.setPointerCapture(e.pointerId);
      preload(frame + 1);
      preload(frame - 1);
    });
    stage.addEventListener("pointermove", (e) => {
      if (dragX === null) return;
      const stepPx = Math.max(18, stage.clientWidth / 16);
      const steps = Math.trunc((e.clientX - dragX) / stepPx);
      if (steps) { dragX += steps * stepPx; turn(-steps); }
    });
    const endDrag = () => { dragX = null; };
    stage.addEventListener("pointerup", endDrag);
    stage.addEventListener("pointercancel", endDrag);

    show();
    return el("section", { class: "insp-block" }, [
      el("h3", { text: "Walk around the scene" }),
      stage,
      el("div", { class: "insp-controls" }, [slider, above]),
      el("p", { class: "insp-caption" }, [where, ". Extra views of the same settled scene. The AI model never sees these, they are here so you can check the scene yourself."]),
      numbers,
    ]);
  }

  function gapTable(entry) {
    const { el, fmt } = window.PL3D;
    const cell = (view, tag) => {
      const f = entry.fit?.[view]?.[tag];
      if (!f) return "n/a";
      if (!f.visible) return "Hidden";
      return `${fmt(f.error_mm, 3)} mm`;
    };
    const tip = (view, tag) => {
      const f = entry.fit?.[view]?.[tag];
      return f?.visible
        ? `Measured from ${fmt(f.visible_pixels)} pixels. Fitted radius ${fmt(f.fitted_radius_mm, 2)} mm, true radius ${fmt(f.true_radius_mm, 0)} mm. In the picture the two centres are ${fmt(f.gap_px, 2)} pixels apart.`
        : "This ball is hidden from this camera, so it can't be measured.";
    };
    const rows = [["A", "Ball A"], ["B", "Ball B"]].map(([tag, name]) =>
      el("tr", {}, [
        el("th", { scope: "row" }, [el("i", { class: `insp-dot insp-dot-${tag.toLowerCase()}`, "aria-hidden": "true" }), name]),
        ...CAMERAS.map(([view]) => el("td", { "data-tip": tip(view, tag), text: cell(view, tag) })),
      ]));
    const gaps = Object.values(entry.fit || {}).flatMap((v) => Object.values(v)).filter((f) => f.visible);
    const maxPx = gaps.length ? Math.max(...gaps.map((f) => f.gap_px)) : null;
    return el("div", { class: "insp-gaps" }, [
      el("table", { class: "insp-table" }, [
        el("caption", { text: "Gap between the ball measured from the pictures and the physics engine" }),
        el("thead", {}, el("tr", {}, [el("td"), ...CAMERAS.map(([, name]) => el("th", { scope: "col", text: name }))])),
        el("tbody", {}, rows),
      ]),
      maxPx === null ? null : el("p", { class: "insp-caption", text: `Each ball is 64 mm wide. The largest gap is ${fmt(maxPx, 2)} pixels in the picture, far too small to see.` }),
    ]);
  }

  function layerRows(entry, camera, layer) {
    const st = entry.picture_stats?.[camera];
    const fit = entry.fit?.[camera] || {};
    const cam = entry.cameras?.[camera];
    if (!st) return [];
    const balls = [["A", "Ball A"], ["B", "Ball B"]];
    const hidden = (tag) => !fit[tag]?.visible;
    let rows = [];
    if (layer === "rgb") {
      rows = [
        ["Picture size", `${st.resolution_px.join(" × ")} px, shown at 384`],
        ["Average brightness", `${fmt(st.mean_luminance, 1)} of 255`, `Average red, green, blue: ${st.mean_rgb.map((x) => fmt(x, 1)).join(", ")}`],
        ...balls.map(([t, n]) => [`${n} brightness`, hidden(t) ? "Hidden" : `${fmt(st.ball_mean_luminance[t], 1)} of 255`]),
        ["Light position (x, y, z)", entry.scene ? xyz(entry.scene.parameters.light_position, 2, " m") : "n/a"],
        ["Camera position (x, y, z)", xyz(st.camera_position_m, 3, " m")],
        ["Focal length", `${fmt(st.focal_px, 1)} px`],
      ];
    } else if (layer === "depth") {
      rows = [
        ["Colour scale, nearest", `${fmt(st.depth_colour_range_m.near_m, 3)} m`, "Brightest yellow"],
        ["Colour scale, farthest", `${fmt(st.depth_colour_range_m.far_m, 3)} m`, "Darkest blue"],
        ...balls.map(([t, n]) => [`${n} surface, median distance`, hidden(t) ? "Hidden" : `${fmt(st.ball_surface_depth_median_m[t], 4)} m`]),
        ...balls.map(([t, n]) => [`${n} centre, fitted distance`, hidden(t) ? "Hidden" : `${fmt(fit[t].fitted_distance_from_camera_m, 4)} m`,
          "From the sphere fitted to the depth pixels. About one radius (32 mm) farther than the surface."]),
      ];
    } else if (layer === "seg") {
      rows = OBJECTS.filter(([k]) => st.pixels_by_object[k] > 0 || k === "A" || k === "B").map(([k, n]) =>
        [n, `${fmt(st.pixels_by_object[k])} px, ${pct(st.share_by_object_pct[k])}`]);
      rows.push(...balls.map(([t, n]) => [`${n} centre of its pixels`, hidden(t) ? "Hidden" : xyz(st.ball_centroid_px[t], 1, " px"), "Column, row in the 512 px picture"]));
    } else {
      rows = balls.flatMap(([t, n]) => hidden(t) ? [[n, "Hidden, not measured"]] : [
        [`${n} from the pictures (x, y, z)`, xyz(fit[t].fitted_world_m.map((x) => x * 1000), 2, " mm")],
        [`${n} from physics (x, y, z)`, xyz(fit[t].physics_world_m.map((x) => x * 1000), 2, " mm")],
        [`${n} gap`, `${fmt(fit[t].error_mm, 4)} mm, ${fmt(fit[t].gap_px, 3)} px`, `Against the 1 ms physics re-run: ${fmt(fit[t].error_vs_1ms_replay_mm, 4)} mm`],
        [`${n} fitted radius`, `${fmt(fit[t].fitted_radius_mm, 3)} mm, true ${fmt(fit[t].true_radius_mm, 0)} mm`, `Typical distance of a surface point from the fitted sphere: ${fmt(fit[t].surface_residual_mm, 4)} mm`],
      ]);
    }
    return [...rows, fileRow(entry, `${camera}_${layer}`)];
  }

  function differences(index, rows) {
    const { el } = window.PL3D;
    const changed = (e) => {
      const list = e.vs_original?.changed_parameters || [];
      if (!e.vs_original) return "Nothing, this is the original";
      return list.map((c) => {
        const [label, f] = PARAMS[c.name] || [c.name, (v) => String(v)];
        return `${label}: from ${f(c.original)} to ${f(c.this)}`;
      }).join("; ") || "Nothing";
    };
    const cell = (e, view, key) => {
      if (!e.vs_original) return "0%";
      return pct(e.vs_original.pictures[view][`${key}_changed_pct`]);
    };
    const tip = (e, view, key) => {
      const d = e.vs_original?.pictures?.[view];
      if (!d) return null;
      const extra = key === "depth" ? `, largest change ${fmt(d.depth_max_change_mm, 1)} mm` : key === "rgb" ? `, average change ${fmt(d.rgb_mean_abs_diff, 2)} of 255` : "";
      return `${fmt(d[`${key}_changed_px`])} of ${fmt(512 * 512)} pixels changed${extra}`;
    };
    const head = el("tr", {}, [
      el("th", { scope: "col", text: "Version" }),
      el("th", { scope: "col", text: "What changed" }),
      el("th", { scope: "col", text: "Answer" }),
      ...[["Colour", "rgb"], ["Depth", "depth"], ["Outlines", "outline"]].map(([what]) =>
        el("th", { scope: "col", class: "num", text: `${what} changed, room / wrist` })),
    ]);
    const body = rows.map(([cid, label]) => {
      const e = index.cases[cid];
      return el("tr", {}, [
        el("th", { scope: "row", text: label }),
        el("td", { class: "insp-what", text: changed(e) }),
        el("td", { text: e.scene?.answer?.replace(/_/g, " ") ?? "n/a" }),
        ...["rgb", "depth", "outline"].map((key) => el("td", { class: "num" }, CAMERAS.flatMap(([view], i) => [
          i ? " / " : null, el("span", { text: cell(e, view, key), "data-tip": tip(e, view, key) }),
        ]))),
      ]);
    });
    return el("div", { class: "insp-scroll" }, el("table", { class: "insp-table insp-diff" }, [
      el("caption", { text: "The three versions in numbers: share of pixels that differ from the original" }),
      el("thead", {}, head),
      el("tbody", {}, body),
    ]));
  }

  function downloads(task, entry, index) {
    const { el, download, toast } = window.PL3D;
    const save = () => {
      const data = {
        case_id: task.id, ...entry,
        orbit: index.orbit, image: index.image, match_method: index.match_method, fit_method: index.fit_method, reproduce: index.reproduce,
      };
      download(`physiologic3d-${task.id}-scene-data.json`, JSON.stringify(data, null, 2), "application/json");
      if (toast) toast("Downloaded this puzzle's data");
    };
    return el("div", { class: "insp-downloads" }, [
      el("button", { type: "button", class: "btn-secondary", onclick: save, "data-tip": "Every number on this panel, plus camera matrices, file hashes and the reproduce command" }, "Download this puzzle's data"),
      el("a", { class: "btn-quiet", href: BASE + "measurements.csv", download: "physiologic3d-seed42-measurements.csv", "data-tip": "One row per puzzle, camera and ball: 160 rows, ready for a dataframe" }, "All 40 puzzles as CSV"),
    ]);
  }

  function layerViewer(caseId, entry) {
    const { el } = window.PL3D;
    let camera = "exo";
    let layer = "rgb";
    const img = el("img", { class: "insp-img", loading: "lazy", decoding: "async", width: "384", height: "384" });
    const caption = el("p", { class: "insp-caption" });
    const numbers = el("div", { class: "insp-numbers" });
    const name = `insp-layer-${caseId}`;
    const camName = `insp-cam-${caseId}`;

    function show() {
      const url = src(caseId, entry, `${camera}_${layer}`);
      if (url) img.src = url;
      const camLabel = CAMERAS.find(([v]) => v === camera)[1].toLowerCase();
      const [, short, text] = LAYERS.find(([k]) => k === layer);
      img.alt = `${short}, ${camLabel}`;
      caption.textContent = text;
      numbers.replaceChildren(dataList(layerRows(entry, camera, layer)));
    }
    const radios = (group, options, current, onPick) =>
      el("div", { class: "insp-seg", role: "radiogroup" }, options.map(([value, text]) =>
        el("label", {}, [
          el("input", { type: "radio", name: group, value, checked: value === current, onchange: () => onPick(value) }),
          el("span", { text }),
        ])));

    show();
    return el("section", { class: "insp-block" }, [
      el("h3", { text: "How the checker measures it" }),
      radios(camName, CAMERAS, camera, (v) => { camera = v; show(); }),
      radios(name, LAYERS.map(([k, t]) => [k, t]), layer, (v) => { layer = v; show(); }),
      img,
      caption,
      numbers,
      gapTable(entry),
    ]);
  }

  function strip(index, task) {
    const { el, VARIANTS } = window.PL3D;
    const tripletId = task.triplet_id || "triplet-000";
    const rows = ROWS.map(([variant, label]) => [`${tripletId}-${variant}`, label, variant]);
    const entries = rows.map(([cid]) => index.cases[cid]);
    if (entries.some((e) => !e || !Object.keys(e.files).length)) return null;
    const route = entries[0].route;
    const figure = (cid, entry, name, alt) =>
      el("img", { class: "insp-thumb", loading: "lazy", decoding: "async", width: "384", height: "384", src: src(cid, entry, name), alt });
    const grid = el("div", { class: "insp-strip", role: "table", "aria-label": "Three versions of one puzzle, each from three angles" }, [
      el("div", { class: "insp-strip-row", role: "row" }, [
        el("span", { role: "columnheader" }),
        ...STRIP.map(([, label]) => el("span", { class: "insp-strip-head", role: "columnheader", text: label })),
      ]),
      ...rows.map(([cid, label, variant], i) =>
        el("div", { class: `insp-strip-row${cid === task.id ? " is-current" : ""}`, role: "row" }, [
          el("span", { class: "insp-strip-label", role: "rowheader", "data-tip": (VARIANTS?.[variant]?.sub) || "" }, [
            label, cid === task.id ? el("small", { text: "This puzzle" }) : null,
          ]),
          ...STRIP.map(([name, angle]) => el("span", { role: "cell" }, figure(cid, entries[i], name, `${label}, ${angle.toLowerCase()}`))),
        ])),
    ]);
    return el("details", { class: "insp-block insp-same", open: true }, [
      el("summary", {}, el("h3", { text: "Same scene, many angles" })),
      el("p", { class: "insp-caption", text: `The three versions of set ${Number(tripletId.slice(8)) + 1}, each from three angles. ${CHANGE[route] || ""} In the lighting-only version nothing moved, so the answer stays the same.` }),
      grid,
      differences(index, rows),
      el("p", { class: "insp-caption", text: "Colour can change while depth and outlines stay at 0%: that means the lights changed and nothing moved. Hover a number for the exact pixel count." }),
    ]);
  }

  async function render(detail) {
    const mount = document.getElementById("inspector-mount");
    if (!mount || !window.PL3D) return;
    const { el } = window.PL3D;
    const { task, batch } = detail || {};
    const mine = ++token;
    mount.replaceChildren();
    mount.className = "insp";
    if (!task) return;
    if (batch?.kind !== "reference") {
      mount.append(note("Extra angles, depth images and object outlines are available for the example batch (seed 42). Open a puzzle there to explore them."));
      return;
    }
    mount.append(note("Loading extra angles..."));
    const index = await loadIndex();
    if (mine !== token) return;
    const entry = index?.cases?.[task.id];
    if (!entry || !Object.keys(entry.files || {}).length) {
      mount.replaceChildren(note("Extra angles are not available for this puzzle."));
      return;
    }
    const proof = entry.match?.exact
      ? el("p", { class: "insp-proof", "data-tip": `Rebuilt from seed ${entry.seed} and compared with the published picture: ${entry.match.differing_pixels} pixels differ.` },
        [el("span", { class: "pill ok", text: "Matches" }), " This scene was rebuilt from its recipe and its camera pictures match the published ones pixel for pixel."])
      : null;
    mount.replaceChildren(...[
      proof,
      orbitViewer(task.id, entry, index),
      layerViewer(task.id, entry),
      strip(index, task),
      downloads(task, entry, index),
      el("p", { class: "insp-repro", "data-tip": "Run from the repository root. Add --check to compare against the published files without writing." }, [
        "Rebuild these images: ", el("code", { text: index.reproduce }),
      ]),
    ].filter(Boolean));
  }

  document.addEventListener("pl3d:task", (e) => { render(e.detail); });
})();
