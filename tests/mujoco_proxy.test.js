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

test("objects is forwarded for the factory when it is classic, varied or a flat custom object", () => {
  const forward = (objects) => buildPayload({ action: "factory", seed: 3, objects }).payload.objects;
  assert.equal(forward("classic"), "classic");
  assert.equal(forward("varied"), "varied");
  const custom = { style: "custom", ball_radius_mm: 36, ball_a: "yellow", ball_b: "blue", pillar_shape: "square", pillar_color: "clay" };
  assert.deepEqual(forward(custom), custom);
  assert.notEqual(forward(custom), custom, "a copy is forwarded, not the caller's object");
  assert.deepEqual(forward({ style: "custom" }), { style: "custom" });
  // The engine checks names, ranges and the colour rule and answers 422; the proxy only screens the shape.
  assert.deepEqual(forward({ style: "custom", ball_a: "purple", ball_radius_mm: 99 }), { style: "custom", ball_a: "purple", ball_radius_mm: 99 });
});

test("a missing or null objects means classic; anything else malformed is refused; run never gets objects", () => {
  for (const objects of [undefined, null]) {
    const checked = buildPayload({ action: "factory", seed: 3, objects });
    assert.equal(checked.error, undefined);
    assert.equal("objects" in checked.payload, false);
  }
  const refused = [
    "fancy", "", 5, true, [], ["varied"],
    { style: "custom", size: 30 },
    { style: "custom", ball_a: { name: "yellow" } },
    { style: "custom", ball_a: ["yellow"] },
    { style: "custom", ball_radius_mm: true },
    { style: "custom", ball_radius_mm: null },
    { style: "custom", ball_radius_mm: Number.NaN },
    { style: "custom", ball_radius_mm: Infinity },
    Object.assign(Object.create({ inherited: 1 }), { style: "custom" }),
    new Date(0),
  ];
  for (const objects of refused) {
    const checked = buildPayload({ action: "factory", seed: 3, objects });
    assert.match(checked.error || "", /^objects must be/, String(JSON.stringify(objects)));
    assert.equal(checked.payload, undefined);
  }
  assert.equal("objects" in buildPayload({ action: "run", seed: 3, objects: "varied" }).payload, false);
});

test("include_sensors is forwarded only when it is exactly true", () => {
  assert.equal(buildPayload({ action: "factory", seed: 3, include_sensors: true }).payload.include_sensors, true);
  assert.equal("include_sensors" in buildPayload({ action: "factory", seed: 3 }).payload, false);
  assert.equal("include_sensors" in buildPayload({ action: "factory", seed: 3, include_sensors: "yes" }).payload, false);
  assert.equal("include_sensors" in buildPayload({ action: "run", seed: 3, include_sensors: true }).payload, false);
});
