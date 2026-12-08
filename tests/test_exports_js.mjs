// Node test for the pure builders in site/modules/exports.js: leak check, answer key, Harbor layout and the zip writer.
// Run: node tests/test_exports_js.mjs   (writes the Harbor zip to $EXPORTS_ZIP_OUT if set, for an external unzip check)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = { window: {}, TextEncoder, crypto: webcrypto, atob, btoa, console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, "site/modules/exports.js"), "utf8"), sandbox);
const X = sandbox.window.PL3DExports;
assert.ok(X, "exports.js must expose window.PL3DExports");

// A batch shaped like factory.js loadReference(), built from the committed seed-42 example.
const w = JSON.parse(fs.readFileSync(path.join(ROOT, "site/evidence/workspace.json"), "utf8"));
const batch = {
  key: "reference-42", kind: "reference", recipe: { seed: 42, triplets: 12, audit: true }, gatesPassed: true,
  cases: w.cases.map((c) => ({
    id: c.case_id, variant: c.variant, question: c.question, choices: c.choices, answer: c.answer_text,
    camera: `evidence/${c.images.camera}`, blueprint: `evidence/${c.images.blueprint}`,
    measurements: {
      visible_pixels: c.telemetry?.visible_pixels || {},
      margin_mm: c.telemetry?.margin_mm ?? null,
      margin_px: c.telemetry?.margin_px ?? null,
      optical_fit_error_mm: c.telemetry?.optical_fit_error_mm || null,
    },
    route: c.route, triplet_id: c.triplet_id || null,
    tier: c.tier, seed: c.seed,
  })),
};
const read = (rel) => new Uint8Array(fs.readFileSync(path.join(ROOT, "site", rel)));
const bytes = Object.fromEntries(batch.cases.map((c) => [c.id, { camera: read(c.camera), blueprint: read(c.blueprint) }]));
const uris = Object.fromEntries(Object.entries(bytes).map(([id, v]) => [id, { camera: X.bytesToDataUri(v.camera), blueprint: X.bytesToDataUri(v.blueprint) }]));
let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log(`ok - ${name}`); };

const ids = await X.publicIds(batch);

await test("public IDs are opaque, unique and stable", async () => {
  const values = Object.values(ids);
  assert.equal(new Set(values).size, batch.cases.length);
  for (const v of values) assert.match(v, /^q[0-9a-f]{12}$/);
  assert.equal(JSON.stringify(await X.publicIds(batch)), JSON.stringify(ids));
});

const rows = X.buildTestRows(batch, ids, uris);

await test("test file passes the leak check", () => {
  const r = X.leakCheck(rows, batch);
  assert.deepEqual([...r.problems], []);
  assert.equal(r.ok, true);
  assert.equal(r.rows, 40);
  for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ["case_id", "choices", "images", "question"]);
});

await test("leak check fails loudly on planted leaks", () => {
  const leaks = [
    (r) => ({ ...r, answer: "A" }),
    (r) => ({ ...r, answer_index: 0 }),
    (r) => ({ ...r, measurements: {} }),
    (r) => ({ ...r, images: { ...r.images, parameters: {} } }),
    (r) => ({ ...r, case_id: "triplet-000-base" }),
    (r) => ({ ...r, images: { ...r.images, camera: "https://x/evidence/pack40/occluded-000/camera.png" } }),
    (r) => ({ ...r, question: r.question + " (critical_flip)" }),
  ];
  for (const leak of leaks) {
    const bad = [leak(rows[0]), ...rows.slice(1)];
    const r = X.leakCheck(bad, batch);
    assert.equal(r.ok, false, `not caught: ${JSON.stringify(Object.keys(bad[0]))}`);
    assert.ok(r.problems.length > 0);
  }
});

await test("answer key joins the test file and matches the source answers", () => {
  const key = X.buildAnswerKey(batch, ids);
  const byId = Object.fromEntries(key.map((k) => [k.case_id, k]));
  assert.deepEqual(new Set(Object.keys(byId)), new Set(rows.map((r) => r.case_id)));
  for (const c of w.cases) {
    const k = byId[ids[c.case_id]];
    assert.equal(k.answer, c.answer_text);
    assert.equal(k.answer_index, c.answer_index);
    assert.equal(k.variant, c.variant);
    assert.equal(k.source_case_id, c.case_id);
  }
});

await test("full training file keeps answers and measurements", () => {
  const full = X.buildFullRows(batch, ids, { "triplet-000-base": { parameters: { wrist_azimuth_deg: 43 } } });
  assert.equal(full.length, 40);
  const first = full.find((r) => r.case_id === "triplet-000-base");
  assert.equal(first.answer, "B");
  assert.equal(first.answer_index, 3);
  assert.deepEqual(first.parameters, { wrist_azimuth_deg: 43 });
  assert.equal(first.test_id, ids["triplet-000-base"]);
});

await test("crc32 matches the reference value", () => {
  assert.equal(X.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});

await test("Harbor files match judges/harbor_sample byte for byte", () => {
  const files = X.harborFiles(batch, bytes, "bundle");
  assert.equal(files.length, 40 * 9 + 1);
  const sample = path.join(ROOT, "judges/harbor_sample");
  let compared = 0;
  for (const task of fs.readdirSync(sample)) {
    for (const f of files.filter((x) => x.name.startsWith(`bundle/${task}/`))) {
      const rel = f.name.slice(`bundle/${task}/`.length);
      const want = fs.readFileSync(path.join(sample, task, rel));
      const got = typeof f.data === "string" ? Buffer.from(f.data, "utf8") : Buffer.from(f.data);
      assert.ok(want.equals(got), `${task}/${rel} differs from the committed Harbor sample`);
      compared++;
    }
  }
  assert.equal(compared, fs.readdirSync(sample).length * 9);
  const zip = X.zipStore(files);
  assert.equal(new DataView(zip.buffer).getUint32(0, true), 0x04034b50);
  if (process.env.EXPORTS_ZIP_OUT) fs.writeFileSync(process.env.EXPORTS_ZIP_OUT, zip);
});

console.log(`${passed} passed`);

// Optional: write small sample outputs with the same builders (used for samples/seed42 in the repository).
if (process.env.EXPORTS_SAMPLES_OUT) {
  const out = process.env.EXPORTS_SAMPLES_OUT;
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "test-file-first-row.jsonl"), X.jsonl(rows.slice(0, 1)));
  fs.writeFileSync(path.join(out, "answer-key.jsonl"), X.jsonl(X.buildAnswerKey(batch, ids)));
  // Same fields exports.js reads back from workspace.json for the reference batch.
  const extras = Object.fromEntries(w.cases.map((c) => [c.case_id, {
    parameters: c.parameters ?? null, telemetry: c.telemetry ?? null, cluster_id: c.cluster_id ?? null,
    process_state: c.process_state ?? null, process_state_query: c.process_state_query ?? null,
    called_shot_2d_shortcut: c.called_shot_2d_shortcut ?? null, called_shot_chiral_mirror: c.called_shot_chiral_mirror ?? null,
    gates: c.gates ?? null, checks_passed: c.checks_passed ?? null, checks_total: c.checks_total ?? null,
  }]));
  fs.writeFileSync(path.join(out, "full-training-file.jsonl"), X.jsonl(X.buildFullRows(batch, ids, extras)));
  console.log(`samples written to ${out}`);
}
