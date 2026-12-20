import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {scoreProof} from './proof-score.mjs';

const {cases, pilots} = JSON.parse(readFileSync(new URL('../site/evidence/workspace.json', import.meta.url), 'utf8'));
const count = (hits, n) => ({hits, n});

test('Sonnet visual matches independent counts across all four option orders', () => {
  const pilot = pilots.find(p => p.model === 'claude-sonnet-4-6');
  const traces = pilot.traces.filter(t => t.condition === 'visual').reverse();
  assert.deepEqual(scoreProof(cases, traces), {
    n: 160, hits: 124, base: count(40, 48), critical: count(25, 48), lighting: count(43, 48),
    hidden: count(16, 16), triplets: count(16, 48), robust: count(1, 12),
    flipAfterBase: count(19, 40), lightAfterBase: count(37, 40), unsafeHidden: count(0, 16),
    collisionIds: ['002','003','004','005','007','009','010'].map(id => `triplet-${id}-critical_flip`)
  });
});

test('all published pilot conditions agree with strict totals, including seven-case pilots', () => {
  for (const pilot of pilots) {
    for (const condition of new Set(pilot.traces.map(t => t.condition))) {
      const metrics = pilot.strict_metrics[condition];
      const result = scoreProof(cases, pilot.traces.filter(t => t.condition === condition));
      const check = ({hits, n}, {numerator, denominator}) =>
        assert.deepEqual(count(hits, n), count(numerator, denominator), pilot.model + ' ' + condition);
      check(result, metrics.accuracy);
      check(result.triplets, metrics.triplet_consistency);
      check(result.flipAfterBase, metrics.flip_rel_given_correct_base);
      check(result.unsafeHidden, metrics.occluded_hallucination);
      assert.equal(result.robust.n, (pilot.case_count - pilot.occluded_count) / 3);
    }
  }
});

const trace = (case_id, shift, strict_correct = true, strict_valid = true, semantic_text = 'A') =>
  ({case_id, shift, strict_correct, strict_valid, normalized: {semantic_text}});

test('missing shifts leave only available pairs, even when each variant is present', () => {
  const result = scoreProof(cases, [
    trace('triplet-000-base', 0), trace('triplet-000-critical_flip', 0, false),
    trace('triplet-000-base', 1), trace('triplet-000-nuisance_keep', 1),
    trace('triplet-000-critical_flip', 2), trace('triplet-000-nuisance_keep', 2),
    trace('triplet-001-base', 2)
  ]);
  assert.deepEqual(result.flipAfterBase, count(0, 1));
  assert.deepEqual(result.lightAfterBase, count(1, 1));
  assert.deepEqual(result.triplets, count(0, 0));
  assert.deepEqual(result.robust, count(0, 0));
  assert.deepEqual(result.collisionIds, ['triplet-000-critical_flip']);
});

test('invalid hidden replies count as misses even with a recovered answer, never as guesses', () => {
  const result = scoreProof(cases, [
    trace('occluded-000', 0, true, true, 'CANNOT_DETERMINE'),
    trace('occluded-000', 1, false, false),
    trace('occluded-000', 2, false, true, 'SAME_WITHIN_25_MM')
  ]);
  assert.deepEqual(result.hidden, count(1, 3));
  assert.deepEqual(result.unsafeHidden, count(1, 3));
});
