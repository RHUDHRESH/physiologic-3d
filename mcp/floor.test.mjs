import test from 'node:test';
import assert from 'node:assert/strict';
import {families, preset, tasks} from '../release/engine.mjs';
import {plan} from '../release/delivery.mjs';
import {floorSchema, makeFloor} from './floor.mjs';

const rules = [{family:'distance', op:'<=', value:5}, {family:'visibility', op:'yes'}];

test('one verified SVG question per plan for all seven floor families', () => {
  const ids = new Set();
  for (const family of Object.keys(families)) {
    const {spec, rows} = makeFloor({family, count:3, seed:101});
    assert.equal(rows.length, 3);
    assert.equal(spec.preset, 'warehouse');
    const layout = preset(spec.preset);
    const reference = tasks(layout).find(t => t.family === family);
    assert.equal(rows[0].answer, reference.answer);
    assert.equal(rows[0].question, reference.question);
    assert.equal(rows[0].svg, plan(layout));
    for (const row of rows) {
      assert.match(row.id, /^v[0-9a-f]{16}$/);
      assert.equal(ids.has(row.id), false);
      ids.add(row.id);
      assert.equal(row.meta.verified, true);
      assert.equal(row.meta.family, family);
      assert.equal(typeof row.answer, 'string');
      assert.match(row.svg, /^<svg .*viewBox=.*<path .*S = start .*G = goal.*<\/svg>$/);
      assert.doesNotMatch(row.svg, /<script|answer|solution|verified/i);
    }
  }
});

test('custom thresholds change question IDs and decisions while preserving seeded geometry', () => {
  const all = makeFloor({rules, count:8, seed:'forklift', variation:false});
  const any = makeFloor({...all.spec, minimum:1});
  assert.equal(all.spec.family, 'custom');
  assert.equal(all.spec.minimum, 2);
  assert.equal(all.rows[0].answer, 'no');
  assert.equal(any.rows[0].answer, 'yes');
  assert.match(any.rows[0].question, /at least 1 of these 2/);
  assert.deepEqual(makeFloor(all.spec), all);
  for (const [i, row] of all.rows.entries()) {
    assert.equal(row.svg, any.rows[i].svg);
    assert.equal(row.meta.family, 'custom');
    assert.notEqual(row.id, any.rows[i].id);
    assert.match(row.id, /^v[0-9a-f]{16}$/);
    assert.match(row.answer, /^(yes|no)$/);
  }
});

test('schema and runtime agree on defaults, presets and the plan limit', () => {
  const {properties} = floorSchema;
  assert.equal(floorSchema.additionalProperties, false);
  assert.equal(properties.count.maximum, 100);
  const {spec} = makeFloor();
  assert.equal(spec.family, 'route');
  for (const key of ['count','preset','seed','variation']) assert.equal(spec[key], properties[key].default);
  for (const name of properties.preset.enum) assert.equal(makeFloor({preset:name}).rows[0].svg, plan(preset(name)));
  const {rows} = makeFloor({count:100, family:'distance', preset:'assembly'});
  assert.equal(new Set(rows.map(r => r.id)).size, 100);
});

test('invalid specifications fail before delivery', () => {
  for (const input of [
    null, [], {extra:1}, {family:'unknown'}, {preset:'unknown'}, {family:'custom'}, {rules:[]},
    {seed:' '}, {seed:'a'.repeat(129)}, {seed:{}}, {variation:1}, {minimum:1}, {family:'route', rules},
    {rules, minimum:0}, {rules, minimum:3}, {rules:[rules[0], rules[0]]}, {rules:[null]},
    {rules:[{...rules[1], value:5}]}, {rules:[{...rules[0], typo:1}]}, {rules:[{...rules[0], value:'5'}]},
    {rules:[{...rules[0], op:'yes'}]}, {rules:[{...rules[1], op:'='}]}, {rules:[{family:['route'], op:'yes'}]}
  ]) assert.throws(() => makeFloor(input), Error);
  for (const count of [0, -1, 1.5, '5', 101]) assert.throws(() => makeFloor({count}), /1 to 100/);
});
