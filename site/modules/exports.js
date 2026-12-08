"use strict";
// Exports module: owns the download buttons (#dl-jsonl, #dl-manifest, #copy-api), the extra download buttons it adds
// beside them, and #recipe-mount. Reads the shown batch from window.PL3D.current and never mutates it.
//
// Downloads
//   Test file (no answers)   case_id, question, choices, images. IDs are opaque, rows are shuffled, images are embedded.
//   Answer key               case_id, answer, answer_index, variant, triplet_id (+ route, source_case_id).
//   Full training file       everything, measurements and parameters included when present.
//   Harbor task bundle       store-only zip in the layout of judges/export_harbor.py, images included.
//   Summary (.json)          recipe, gate results, audit, image sha256, export file sha256 and the leak check.
// The pure builders are exposed on window.PL3DExports so tests/test_exports_js.mjs can run them under Node.

(() => {
  const enc = new TextEncoder();

  /* ---------- Bytes, hashing, images ---------- */

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const toBytes = (data) => (typeof data === "string" ? enc.encode(data) : data);

  // Minimal store-only (no compression) zip writer. Entries keep Unix modes so test.sh and solve.sh stay executable.
  // Timestamps are fixed at 1980-01-01 so the same batch always gives the same bytes.
  function zipStore(files) {
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const data = toBytes(f.data);
      const crc = crc32(data);
      const mode = f.mode || 0o644;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true); // version needed
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(8, 0, true); // stored
      local.setUint16(10, 0, true); // time
      local.setUint16(12, 0x0021, true); // date 1980-01-01
      local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      chunks.push(new Uint8Array(local.buffer), name, data);

      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true);
      cen.setUint16(4, (3 << 8) | 20, true); // made by Unix, spec 2.0
      cen.setUint16(6, 20, true);
      cen.setUint16(8, 0x0800, true);
      cen.setUint16(10, 0, true);
      cen.setUint16(12, 0, true);
      cen.setUint16(14, 0x0021, true);
      cen.setUint32(16, crc, true);
      cen.setUint32(20, data.length, true);
      cen.setUint32(24, data.length, true);
      cen.setUint16(28, name.length, true);
      cen.setUint16(30, 0, true);
      cen.setUint16(32, 0, true);
      cen.setUint16(34, 0, true);
      cen.setUint16(36, 0, true);
      cen.setUint32(38, ((0o100000 | mode) << 16) >>> 0, true); // regular file + permissions
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), name);
      offset += 30 + name.length + data.length;
    }
    const centralSize = central.reduce((n, c) => n + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, centralSize, true);
    end.setUint32(16, offset, true);
    const parts = [...chunks, ...central, new Uint8Array(end.buffer)];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }

  async function sha256Hex(data) {
    const digest = await crypto.subtle.digest("SHA-256", toBytes(data));
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function dataUriToBytes(uri) {
    const comma = uri.indexOf(",");
    const header = uri.slice(0, comma);
    const payload = uri.slice(comma + 1);
    if (!/;base64/i.test(header)) return enc.encode(decodeURIComponent(payload));
    const bin = atob(payload);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function bytesToDataUri(bytes, mime = "image/png") {
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return `data:${mime};base64,${btoa(bin)}`;
  }

  async function imageBytes(src) {
    if (!src) throw new Error("A puzzle has no image.");
    if (src.startsWith("data:")) return dataUriToBytes(src);
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Could not fetch ${src} (${res.status}).`);
    return new Uint8Array(await res.arrayBuffer());
  }

  /* ---------- Rows ---------- */

  const HIDDEN = "unanswerable_occluded";
  const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const answerIndex = (c) => (Array.isArray(c.choices) ? c.choices.indexOf(c.answer) : -1);
  const TEST_KEYS = ["case_id", "question", "choices", "images"];
  const IMAGE_KEYS = ["camera", "blueprint"];
  // Any of these anywhere in a test row is a leak: the answer itself, or a field that implies it.
  const FORBIDDEN_KEYS = new Set([
    "answer", "answer_index", "answer_text", "correct", "expected", "final_answer", "label",
    "measurements", "parameters", "telemetry", "proof", "margin_mm", "margin_px",
    "variant", "triplet_id", "route", "tier", "seed", "source_case_id", "id",
    "process_state", "called_shot_2d_shortcut", "called_shot_chiral_mirror",
  ]);
  const TELLTALE = ["critical_flip", "nuisance_keep", "unanswerable", "occluded"];

  // Opaque, deterministic per batch: the same seed and recipe give the same IDs, but the ID says nothing about the variant.
  async function publicIds(batch) {
    const r = batch.recipe || {};
    const ids = {};
    for (const c of batch.cases) {
      ids[c.id] = "q" + (await sha256Hex(`physiologic-3d|${r.seed}|${r.triplets}|${c.id}`)).slice(0, 12);
    }
    return ids;
  }

  function buildTestRows(batch, ids, images) {
    return batch.cases
      .map((c) => ({
        case_id: ids[c.id],
        question: c.question,
        choices: [...c.choices],
        images: { camera: images[c.id].camera, blueprint: images[c.id].blueprint },
      }))
      .sort((a, b) => (a.case_id < b.case_id ? -1 : 1));
  }

  // Fails loudly: returns every problem found; callers refuse to write the file if there is any.
  function leakCheck(rows, batch) {
    const problems = [];
    const sourceIds = new Set(batch.cases.map((c) => c.id));
    const tripletIds = new Set(batch.cases.map((c) => c.triplet_id).filter(Boolean));
    const walk = (value, path) => {
      if (Array.isArray(value)) return value.forEach((v, i) => walk(v, `${path}[${i}]`));
      if (value && typeof value === "object") {
        for (const [k, v] of Object.entries(value)) {
          if (FORBIDDEN_KEYS.has(k)) problems.push(`${path}.${k} is an answer or answer-revealing field`);
          walk(v, `${path}.${k}`);
        }
        return;
      }
      if (typeof value !== "string" || path.includes(".images.")) return;
      for (const id of [...sourceIds, ...tripletIds]) if (value.includes(id)) problems.push(`${path} contains the source ID ${id}`);
      for (const word of TELLTALE) if (value.toLowerCase().includes(word)) problems.push(`${path} contains "${word}"`);
    };
    rows.forEach((row, i) => {
      const at = `row ${i + 1}`;
      const extra = Object.keys(row).filter((k) => !TEST_KEYS.includes(k));
      if (extra.length) problems.push(`${at} has fields outside the test schema: ${extra.join(", ")}`);
      for (const k of TEST_KEYS) if (!(k in row)) problems.push(`${at} is missing ${k}`);
      if (sourceIds.has(row.case_id)) problems.push(`${at} uses a source case ID`);
      const imgs = row.images || {};
      const extraImg = Object.keys(imgs).filter((k) => !IMAGE_KEYS.includes(k));
      if (extraImg.length) problems.push(`${at}.images has unexpected keys: ${extraImg.join(", ")}`);
      for (const k of IMAGE_KEYS) {
        if (typeof imgs[k] !== "string" || !imgs[k].startsWith("data:image/")) {
          problems.push(`${at}.images.${k} must be an embedded image, not a link (file names reveal the variant)`);
        }
      }
      walk(row, at);
    });
    const ids = rows.map((r) => r.case_id);
    if (new Set(ids).size !== ids.length) problems.push("test IDs are not unique");
    if (rows.length !== batch.cases.length) problems.push(`expected ${batch.cases.length} rows, built ${rows.length}`);
    return { ok: problems.length === 0, rows: rows.length, problems };
  }

  function buildAnswerKey(batch, ids) {
    return batch.cases
      .map((c) => ({
        case_id: ids[c.id], answer: c.answer, answer_index: answerIndex(c),
        variant: c.variant, triplet_id: c.triplet_id ?? null, route: c.route ?? null, source_case_id: c.id,
      }))
      .sort((a, b) => (a.case_id < b.case_id ? -1 : 1));
  }

  const KNOWN = new Set(["id", "camera", "blueprint"]);

  function buildFullRows(batch, ids, extras = {}) {
    const linked = new Map((batch.jsonl || []).map((r) => [r.case_id, r.images]));
    return batch.cases.map((c) => {
      const more = extras[c.id] || {};
      const rest = Object.fromEntries(Object.entries(c).filter(([k]) => !KNOWN.has(k)));
      return {
        case_id: c.id, test_id: ids[c.id], triplet_id: c.triplet_id ?? null, seed: c.seed ?? null,
        route: c.route ?? null, variant: c.variant, tier: c.tier ?? null,
        question: c.question, choices: c.choices, answer: c.answer, answer_index: answerIndex(c),
        ...rest, ...more,
        measurements: c.measurements ?? more.measurements ?? null,
        parameters: c.parameters ?? more.parameters ?? null,
        images: linked.get(c.id) || { camera: c.camera, blueprint: c.blueprint },
      };
    });
  }

  /* ---------- Harbor bundle (mirrors judges/export_harbor.py) ---------- */

  const TASK_TOML = (caseId, variant) => `schema_version = "1.4"

[metadata]
category = "visual-reasoning"
tags = ["physics", "visual", "multiple-choice"]
source_case_id = ${JSON.stringify(caseId)}
source_variant = ${JSON.stringify(variant)}

[verifier]
timeout_sec = 30.0
environment_mode = "shared"

[agent]
timeout_sec = 120.0

[environment]
build_timeout_sec = 120.0
cpus = 1
memory_mb = 512
storage_mb = 1024
`;
  const DOCKERFILE = "FROM python:3.12-slim-bookworm\nWORKDIR /app\nCOPY assets/ /app/assets/\n";
  const TEST_SH = "#!/bin/sh\nset -eu\nmkdir -p /logs/verifier\npython /tests/check_answer.py /app/answer.json /tests/expected_answer.json /logs/verifier/reward.txt\n";
  const CHECK_ANSWER = `"""Read the submitted option and write Harbor's scalar verifier reward."""
import json
from pathlib import Path
import sys

answer_path, expected_path, reward_path = map(Path, sys.argv[1:])
expected = json.loads(expected_path.read_text(encoding="utf-8"))["final_answer"]
answer = None
try:
    if answer_path.is_file() and answer_path.stat().st_size <= 4096:
        payload = json.loads(answer_path.read_text(encoding="utf-8"))
        if isinstance(payload, dict) and set(payload) == {"final_answer"}:
            answer = payload["final_answer"]
except (OSError, UnicodeDecodeError, json.JSONDecodeError):
    pass
reward_path.write_text("1\\n" if isinstance(answer, str) and answer == expected else "0\\n", encoding="utf-8")
`;

  function harborTaskName(caseId) {
    if (!/^[A-Za-z0-9_-]+$/.test(caseId)) throw new Error(`Invalid case ID for Harbor: ${caseId}`);
    return "physiologic-" + caseId.toLowerCase().replaceAll("_", "-");
  }

  function harborFiles(batch, bytes, root) {
    const files = [];
    for (const c of batch.cases) {
      const idx = answerIndex(c);
      if (idx < 0) throw new Error(`Puzzle ${c.id} has no answer among its choices.`);
      const task = `${root}/${harborTaskName(c.id)}`;
      const options = c.choices.map((choice, i) => `- ${LETTERS[i]}. ${choice}`).join("\n");
      const expected = `{"final_answer": ${JSON.stringify(LETTERS[idx])}}`;
      files.push(
        { name: `${task}/instruction.md`, data: `# Visual physical reasoning

${c.question.trim()}

${options}

Inspect \`/app/assets/view_3d_multiview.png\` or \`/app/assets/view_2d_blueprint.png\`.
Both depict the same case. Use the supplied image evidence to choose one option.

Write a JSON object with exactly one key, \`final_answer\`, to \`/app/answer.json\`.
The value must be the uppercase multiple-choice option letter, not the marker's own name.
For example, \`{"final_answer": "C"}\` selects the third option regardless of its text.
` },
        { name: `${task}/task.toml`, data: TASK_TOML(c.id, c.variant) },
        { name: `${task}/environment/Dockerfile`, data: DOCKERFILE },
        { name: `${task}/environment/assets/view_3d_multiview.png`, data: bytes[c.id].camera },
        { name: `${task}/environment/assets/view_2d_blueprint.png`, data: bytes[c.id].blueprint },
        { name: `${task}/tests/test.sh`, data: TEST_SH, mode: 0o755 },
        { name: `${task}/tests/check_answer.py`, data: CHECK_ANSWER },
        { name: `${task}/tests/expected_answer.json`, data: expected + "\n" },
        { name: `${task}/solution/solve.sh`, data: `#!/bin/sh\nset -eu\nprintf '%s\\n' '${expected}' > /app/answer.json\n`, mode: 0o755 },
      );
    }
    const r = batch.recipe || {};
    files.push({
      name: `${root}/manifest.json`,
      data: JSON.stringify({
        format: "harbor-0.25.0-compatible", factory: "PhysioLogic-3D", seed: r.seed, triplets: r.triplets,
        verified: Boolean(batch.gatesPassed), task_ids: batch.cases.map((c) => harborTaskName(c.id)),
      }, null, 2) + "\n",
    });
    return files;
  }

  const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";

  window.PL3DExports = {
    crc32, zipStore, sha256Hex, dataUriToBytes, bytesToDataUri, publicIds, buildTestRows, leakCheck,
    buildAnswerKey, buildFullRows, harborFiles, harborTaskName, jsonl,
  };

  if (typeof document === "undefined" || !document.addEventListener) return; // loaded by the Node test

  /* ---------- Browser side ---------- */

  const $ = (id) => document.getElementById(id);
  const cache = new Map(); // batch.key -> { ids, bytes, dataUris, extras }
  let lastLeak = null;

  const prefix = (b) => `physiologic3d-seed${b.recipe.seed}${b.kind === "reference" ? "-example" : `-${b.recipe.triplets}sets`}`;

  function entry(b) {
    if (!cache.has(b.key)) cache.set(b.key, {});
    return cache.get(b.key);
  }

  async function ids(b) {
    const e = entry(b);
    e.ids ||= await publicIds(b);
    return e.ids;
  }

  async function bytes(b) {
    const e = entry(b);
    if (!e.bytes) {
      const out = {};
      await Promise.all(b.cases.map(async (c) => {
        out[c.id] = { camera: await imageBytes(c.camera), blueprint: await imageBytes(c.blueprint) };
      }));
      e.bytes = out;
    }
    return e.bytes;
  }

  async function dataUris(b) {
    const e = entry(b);
    if (!e.dataUris) {
      const raw = await bytes(b);
      e.dataUris = Object.fromEntries(Object.entries(raw).map(([id, v]) => [id, {
        camera: bytesToDataUri(v.camera), blueprint: bytesToDataUri(v.blueprint),
      }]));
    }
    return e.dataUris;
  }

  // The reference batch drops scene parameters when factory.js loads it; read them back from the same file.
  async function extras(b) {
    const e = entry(b);
    if (e.extras) return e.extras;
    e.extras = {};
    if (b.kind === "reference") {
      try {
        const w = await (await fetch("evidence/workspace.json")).json();
        for (const c of w.cases || []) {
          e.extras[c.case_id] = {
            parameters: c.parameters ?? null, telemetry: c.telemetry ?? null, cluster_id: c.cluster_id ?? null,
            process_state: c.process_state ?? null, process_state_query: c.process_state_query ?? null,
            called_shot_2d_shortcut: c.called_shot_2d_shortcut ?? null, called_shot_chiral_mirror: c.called_shot_chiral_mirror ?? null,
            gates: c.gates ?? null, checks_passed: c.checks_passed ?? null, checks_total: c.checks_total ?? null,
          };
        }
      } catch { /* parameters stay null */ }
    }
    return e.extras;
  }

  async function testFileText(b) {
    const rows = buildTestRows(b, await ids(b), await dataUris(b));
    const result = leakCheck(rows, b);
    lastLeak = { ...result, at: new Date().toISOString(), batch: b.key };
    renderLeak();
    if (!result.ok) {
      console.error("Leak check failed; the test file was not written.", result.problems);
      throw new Error(`Leak check failed (${result.problems.length} problems). The test file was not written; see the console.`);
    }
    return jsonl(rows);
  }

  async function answerKeyText(b) { return jsonl(buildAnswerKey(b, await ids(b))); }
  async function fullText(b) { return jsonl(buildFullRows(b, await ids(b), await extras(b))); }

  async function harborZip(b) {
    return zipStore(harborFiles(b, await bytes(b), `${prefix(b)}-harbor`));
  }

  async function summary(b) {
    const { sumGates } = window.PL3D;
    const raw = await bytes(b);
    const images = {};
    for (const c of b.cases) {
      images[c.id] = { camera_sha256: await sha256Hex(raw[c.id].camera), blueprint_sha256: await sha256Hex(raw[c.id].blueprint) };
    }
    const [test, key, full] = await Promise.all([testFileText(b), answerKeyText(b), fullText(b)]);
    const g = sumGates(b.gates);
    const count = (field) => b.cases.reduce((m, c) => ((m[c[field] ?? "none"] = (m[c[field] ?? "none"] || 0) + 1), m), {});
    return {
      factory: "PhysioLogic-3D",
      kind: b.kind,
      recipe: b.recipe,
      puzzles: b.cases.length,
      counts: { variant: count("variant"), route: count("route"), answer: count("answer") },
      gates: { passed: Boolean(b.gatesPassed), checks_passed: g.pass, checks_failed: g.fail, not_applicable: g.na, by_gate: b.gates },
      audit: b.mutation
        ? { caught: b.mutation.killed, total: b.mutation.total, planted_mistakes: b.mutation.items }
        : null,
      harbor_manifest: b.manifest || null,
      images_sha256: images,
      exports: {
        test_file_sha256: await sha256Hex(test),
        answer_key_sha256: await sha256Hex(key),
        full_training_file_sha256: await sha256Hex(full),
      },
      leak_check: lastLeak && { ok: lastLeak.ok, rows: lastLeak.rows, problems: lastLeak.problems },
    };
  }

  const DOWNLOADS = [
    { id: "dl-jsonl", label: "Test file (no answers)", file: (b) => `${prefix(b)}-test.jsonl`, type: "application/x-ndjson",
      tip: "Question, choices and embedded images only. No answers, measurements or parameters. IDs are opaque and rows are shuffled.",
      make: testFileText, done: (b) => `Test file saved. Leak check passed on ${b.cases.length} rows.` },
    { id: "dl-key", label: "Answer key", file: (b) => `${prefix(b)}-answer-key.jsonl`, type: "application/x-ndjson",
      tip: "Answer, answer index, variant and question set for each test ID. Keep it away from the model.",
      make: answerKeyText, done: () => "Answer key saved" },
    { id: "dl-full", label: "Full training file", file: (b) => `${prefix(b)}-full.jsonl`, type: "application/x-ndjson",
      tip: "Everything: question, choices, answer, variant, measurements, scene parameters when present, and image links.",
      make: fullText, done: () => "Full training file saved" },
    { id: "dl-harbor", label: "Harbor task bundle (.zip)", file: (b) => `${prefix(b)}-harbor.zip`, type: "application/zip",
      tip: "One Harbor task folder per puzzle, with images, verifier and reference solution, in the layout of judges/export_harbor.py.",
      make: harborZip, done: (b) => `Harbor bundle saved with ${b.cases.length} tasks` },
    { id: "dl-manifest", label: "Summary (.json)", file: (b) => `${prefix(b)}-summary.json`, type: "application/json",
      tip: "Recipe, every check result, the planted-mistake audit, image sha256 hashes and file hashes.",
      make: async (b) => JSON.stringify(await summary(b), null, 2) + "\n", done: () => "Summary saved" },
  ];

  function save(name, data, type) {
    if (typeof data === "string") return window.PL3D.download(name, data, type);
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function run(spec, button) {
    const { current: b, toast } = window.PL3D;
    if (!b) return;
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    try {
      save(spec.file(b), await spec.make(b), spec.type);
      toast(spec.done(b));
    } catch (err) {
      toast(err.message || "Download failed");
    } finally {
      button.disabled = false;
      button.removeAttribute("aria-busy");
    }
  }

  function setupButtons() {
    const anchor = $("dl-jsonl");
    let after = anchor;
    for (const spec of DOWNLOADS) {
      let button = $(spec.id);
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = "btn-secondary";
        button.id = spec.id;
        if (spec.id !== "dl-manifest") after.after(button);
      }
      if (spec.id !== "dl-manifest") after = button;
      button.textContent = spec.label;
      button.title = spec.tip;
      button.addEventListener("click", () => run(spec, button));
    }
    anchor.parentElement.classList.add("exports-actions");
  }

  /* ---------- Recipe card ---------- */

  // Thresholds copied from the code that enforces them; the file is named next to each.
  const RULES = [
    ["At least 25 mm apart", "The two balls must differ by 25 mm or more along the axis the question asks about, in the physics state at both step sizes and in the optical re-measurement, and their mask centres by at least 12 px in the image.",
      "Closer than this the scene is a near tie, so a wrong answer would not show that the model misread the picture.", "validator/gates.py MIN_METRES = 0.025, MIN_PIXEL_MARGIN = 12; proof/generate.py margin < .025"],
    ["Balls must be visible", "Every ball the question needs shows at least 250 pixels and at least 25% of its unblocked outline in both cameras. In hidden-ball puzzles ball A shows 0 pixels in both.",
      "A wrong answer should mean the model misjudged, not that it could not see.", "validator/gates.py MIN_PIXELS = 250, MIN_FRACTION = 0.25"],
    ["Physics replay at 2 ms and 1 ms", "The scene is settled for 0.2 s twice, with 2 ms steps (100 steps) and 1 ms steps (200 steps). Both runs must give the same answer, at least 2 contacts and every joint velocity under 0.003.",
      "An answer that changes with the step size is a simulation artefact, not a fact about the scene.", "proof/generate.py physical(); validator/gates.py G1"],
    ["Optical re-measurement", "The answer is worked out again from the saved depth and segmentation images alone: at least 32 surface points per ball, a sphere fit with 95th-percentile error at most 1.5 mm, and centres from the two cameras within 3 mm. It must match the physics answer.",
      "This is an independent second witness, so the label is not graded by the code that made it.", "validator/sensor_geometry.py fit_sphere; validator/gates.py G2"],
    ["Hidden means truly unknowable", "For hidden-ball puzzles a second scene with the opposite answer is built and must give identical pictures, so the only correct reply is cannot tell.",
      "It proves CANNOT_DETERMINE is right, rather than assuming it.", "proof/generate.py occlusion_equivalence; validator/gates.py G2/G3"],
  ];

  const pythonSnippet = (p) => `import json, subprocess

def read_jsonl(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]

tests = read_jsonl("${p}-test.jsonl")        # case_id, question, choices, images
key = {r["case_id"]: r for r in read_jsonl("${p}-answer-key.jsonl")}

predictions = []
for t in tests:
    # images["camera"] and images["blueprint"] are PNG data URIs
    answer = my_model(t["question"], t["choices"], t["images"]["camera"])  # must return one of t["choices"]
    predictions.append({"case_id": t["case_id"], "answer": answer})

with open("predictions.jsonl", "w", encoding="utf-8") as f:
    f.writelines(json.dumps(p) + "\\n" for p in predictions)

# Accuracy with Wilson interval, per variant and route, triplet consistency, abstention, invalid answers
subprocess.run(["python", "scripts/score_answers.py", "--key", "${p}-answer-key.jsonl",
                "--predictions", "predictions.jsonl"], check=True)

# Or as a Hugging Face dataset with triplet-safe splits:
#   python scripts/to_hf_dataset.py --jsonl ${p}-full.jsonl --output hf_dataset
`;

  function code(text) {
    const { el, toast } = window.PL3D;
    const pre = el("pre", { class: "exports-code" }, el("code", { text }));
    const copy = el("button", {
      type: "button", class: "btn-tiny exports-copy", text: "Copy",
      onclick: async () => {
        try { await navigator.clipboard.writeText(text); toast("Copied"); } catch { window.prompt("Copy this:", text); }
      },
    });
    return el("div", { class: "exports-code-wrap" }, [copy, pre]);
  }

  function engineOrigin() {
    return /^https?:/.test(location.origin) ? location.origin : "https://physiologic-3d.vercel.app";
  }

  function curlFor(recipe) {
    const { API } = window.PL3D;
    const body = JSON.stringify({ action: "factory", ...recipe, include_images: true });
    return `curl -s -X POST ${engineOrigin()}${API.engine} -H "content-type: application/json" -d '${body}' > batch.json`;
  }

  function cliFor(recipe) {
    const out = `packs/seed${recipe.seed}`;
    return [
      `MUJOCO_GL=egl python -m proof.generate --output ${out} --seed ${recipe.seed} --triplets ${recipe.triplets}`,
      `python -m validator.gates --input ${out} --output ${out}-gates.json`,
      recipe.audit ? `python -m validator.mutation_audit --input ${out} --output ${out}-audit.json` : null,
      `python scripts/to_hf_dataset.py --pack ${out} --output ${out}-hf`,
    ].filter(Boolean).join("\n");
  }

  function settingRows(b) {
    const r = b.recipe || {};
    const labels = { seed: "Seed", triplets: "Question sets", audit: "Planted-mistake audit" };
    const show = (v) => (typeof v === "boolean" ? (v ? "on" : "off") : Array.isArray(v) ? v.join(", ") : typeof v === "object" && v ? JSON.stringify(v) : String(v));
    const rows = Object.entries(r).map(([k, v]) => [labels[k] || window.PL3D.humanise(k), show(v)]);
    const hidden = b.cases.filter((c) => c.variant === HIDDEN).length;
    rows.push(["Puzzles", `${b.cases.length} (${b.cases.length - hidden} in question sets, ${hidden} hidden-ball)`]);
    const routes = [...new Set(b.cases.map((c) => c.route).filter(Boolean))];
    if (routes.length) rows.push(["Question families", routes.join(", ")]);
    const tiers = [...new Set(b.cases.map((c) => c.tier).filter((t) => t !== undefined && t !== null))].sort();
    if (tiers.length) rows.push(["Difficulty tiers", tiers.join(", ")]);
    rows.push(["Source", b.kind === "reference" ? "Committed example pack (site/evidence/workspace.json)" : "Built live by the physics engine"]);
    return rows;
  }

  function renderLeak() {
    const node = $("exports-leak");
    if (!node || !window.PL3D.current) return;
    if (!lastLeak || lastLeak.batch !== window.PL3D.current.key) {
      node.textContent = "Leak check: runs every time the test file or summary is built, and blocks the download if any answer field, source ID or image link is found.";
      node.className = "hint exports-leak";
      return;
    }
    node.textContent = lastLeak.ok
      ? `Leak check passed on ${lastLeak.rows} rows: no answer fields, no source IDs, images embedded.`
      : `Leak check failed: ${lastLeak.problems.slice(0, 3).join("; ")}${lastLeak.problems.length > 3 ? ` and ${lastLeak.problems.length - 3} more` : ""}.`;
    node.className = `hint exports-leak ${lastLeak.ok ? "ok" : "bad"}`;
  }

  function renderRecipe(b) {
    const { el } = window.PL3D;
    const mount = $("recipe-mount");
    if (!mount) return;
    const p = prefix(b);
    const r = b.recipe || {};
    const liveLimit = Number(r.triplets) > 4;
    const card = el("details", { class: "exports-recipe" }, [
      el("summary", {}, [el("span", { text: "Recipe and rebuild" }), el("span", { class: "hint", text: "Settings, fixed quality rules, and how to rebuild or load this batch" })]),
      el("div", { class: "exports-body" }, [
        el("h3", { text: "Settings used" }),
        el("dl", { class: "exports-settings" }, settingRows(b).map(([k, v]) => el("div", {}, [el("dt", { text: k }), el("dd", { text: v })]))),

        el("h3", { text: "Fixed quality rules" }),
        el("p", { class: "hint", text: "These are not settings. They are the same for every batch, so a score on one batch means the same as a score on any other, and every accepted puzzle has one defensible answer." }),
        el("ul", { class: "exports-rules" }, RULES.map(([name, what, why, src]) => el("li", {}, [
          el("strong", { text: name }), el("span", { text: ` ${what}` }),
          el("span", { class: "exports-why", text: `Why fixed: ${why}` }),
          el("code", { class: "exports-src", text: src }),
        ]))),

        el("h3", { text: "Rebuild it" }),
        el("p", { class: "hint", text: liveLimit
          ? `The live engine builds up to 4 question sets per request, so this ${r.triplets}-set batch is rebuilt with the local command. Same seed, same puzzles, given the same MuJoCo and renderer versions.`
          : "Same seed, same puzzles. The live engine and the local command run the same generator and checks." }),
        liveLimit ? null : el("p", { class: "exports-label", text: "Live engine (curl)" }),
        liveLimit ? null : code(curlFor(r)),
        el("p", { class: "exports-label", text: "Local Python (from the repository root)" }),
        code(cliFor(r)),

        el("h3", { text: "Use it in Python" }),
        el("p", { class: "hint", text: "Download the test file and answer key from this page, then:" }),
        code(pythonSnippet(p)),
        el("p", { class: "hint exports-leak", id: "exports-leak" }),
      ]),
    ]);
    mount.replaceChildren(card);
    renderLeak();
  }

  async function copyApiCall() {
    const { current, readRecipe, toast } = window.PL3D;
    const fromForm = readRecipe();
    const recipe = current?.kind === "live" ? current.recipe : (fromForm.error ? { seed: 31415, triplets: 1, audit: true } : fromForm);
    const cmd = curlFor(recipe);
    try {
      await navigator.clipboard.writeText(cmd);
      toast("API call copied");
    } catch {
      window.prompt("Copy this command:", cmd);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    setupButtons();
    $("copy-api").addEventListener("click", copyApiCall);
  });
  document.addEventListener("pl3d:batch", (e) => renderRecipe(e.detail));
})();
