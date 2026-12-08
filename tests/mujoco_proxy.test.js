// Run with: node --test tests/mujoco_proxy.test.js
// Validation of the Vercel proxy's request whitelist (api/mujoco.js), mirroring demo/server.py FactoryInput.
const test = require("node:test");
const assert = require("node:assert/strict");
const { buildPayload } = require("../api/mujoco.js");

test("legacy bodies produce the same upstream payload as before", () => {
  assert.deepEqual(buildPayload({ seed: 42 }), { action: "run", payload: { seed: 42, audit: false } });
  assert.deepEqual(buildPayload({ action: "factory", seed: 42, triplets: 9, audit: 1 }), {
    action: "factory", payload: { seed: 42, triplets: 4, audit: true, include_images: true },
  });
  assert.deepEqual(buildPayload({ action: "factory", seed: 7, tier: null, occluded: null }), {
    action: "factory", payload: { seed: 7, triplets: 1, audit: false, include_images: true },
  });
});

test("recipe fields pass through when valid", () => {
  const { payload } = buildPayload({ action: "factory", seed: 1, triplets: 2, routes: ["world_height_order"], tier: 5, occluded: 0 });
  assert.deepEqual(payload, { seed: 1, triplets: 2, audit: false, include_images: true, routes: ["world_height_order"], tier: 5, occluded: 0 });
  const both = buildPayload({ action: "factory", seed: 1, routes: ["world_height_order", "wrist_horizontal_order"], occluded: 4 });
  assert.deepEqual(both.payload.routes, ["world_height_order", "wrist_horizontal_order"]);
  assert.equal(both.payload.occluded, 4);
});

test("invalid recipe fields are refused", () => {
  const bad = [
    { routes: [] }, { routes: ["nope"] }, { routes: "world_height_order" },
    { routes: ["world_height_order", "world_height_order"] },
    { routes: ["world_height_order", "wrist_horizontal_order", "world_height_order"] },
    { tier: 0 }, { tier: 6 }, { tier: "3" }, { tier: 2.5 }, { tier: true },
    { occluded: -1 }, { occluded: 5 }, { occluded: "1" }, { occluded: 1.5 },
    { seed: -1 }, { seed: 1000000 },
  ];
  for (const extra of bad) {
    const result = buildPayload({ action: "factory", seed: 3, ...extra });
    assert.ok(result.error, JSON.stringify(extra));
  }
});

test("only whitelisted fields are forwarded", () => {
  const { payload } = buildPayload({ action: "factory", seed: 1, difficulty: 3, __proto__x: 1, include_images: false });
  assert.deepEqual(Object.keys(payload).sort(), ["audit", "include_images", "seed", "triplets"]);
});

test("include_sensors is forwarded only when it is exactly true", () => {
  assert.equal(buildPayload({ action: "factory", seed: 3, include_sensors: true }).payload.include_sensors, true);
  assert.equal("include_sensors" in buildPayload({ action: "factory", seed: 3 }).payload, false);
  assert.equal("include_sensors" in buildPayload({ action: "factory", seed: 3, include_sensors: "yes" }).payload, false);
  assert.equal("include_sensors" in buildPayload({ action: "run", seed: 3, include_sensors: true }).payload, false);
});
