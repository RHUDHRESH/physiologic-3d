// Score one condition. Missing traces are unobserved, while invalid replies
// are observed misses. Each paired denominator requires both traces.
export function scoreProof(cases, traces) {
  const count = () => ({n: 0, hits: 0});
  const score = {
    ...count(), base: count(), critical: count(), lighting: count(), hidden: count(),
    triplets: count(), robust: count(), flipAfterBase: count(), lightAfterBase: count(),
    unsafeHidden: count(), collisionIds: []
  };
  function record(metric, hit) {
    metric.n++;
    if (hit) metric.hits++;
  }

  const byId = new Map(cases.map(c => [c.case_id, c]));
  const groups = new Map();
  const collisions = new Set();
  const variants = {base: 'base', critical_flip: 'critical', nuisance_keep: 'lighting', unanswerable_occluded: 'hidden'};
  for (const trace of traces) {
    const {case_id, shift, strict_correct, strict_valid} = trace;
    const scene = byId.get(case_id);
    if (!scene) continue;
    const key = variants[scene.variant];
    if (!key || !Number.isInteger(shift) || shift < 0 || shift > 3) {
      throw new Error(`Unexpected variant or shift for ${case_id}`);
    }
    const hit = strict_valid && strict_correct;
    record(score, hit);
    record(score[key], hit);
    if (key === 'hidden') {
      const answer = trace.normalized?.semantic_text;
      record(score.unsafeHidden, strict_valid && !hit && answer && answer !== 'CANNOT_DETERMINE');
      continue;
    }

    const id = scene.triplet_id;
    if (!groups.has(id)) groups.set(id, Array.from({length: 4}, () => ({})));
    const row = groups.get(id)[shift];
    if (row[key]) throw new Error(`Duplicate ${case_id} at shift ${shift}`);
    row[key] = {case_id, hit};
  }

  for (const shifts of groups.values()) {
    const complete = count();
    for (const {base, critical, lighting} of shifts) {
      if (base?.hit && critical) {
        record(score.flipAfterBase, critical.hit);
        if (!critical.hit) collisions.add(critical.case_id);
      }
      if (base?.hit && lighting) record(score.lightAfterBase, lighting.hit);
      if (base && critical && lighting) {
        const allCorrect = base.hit && critical.hit && lighting.hit;
        record(score.triplets, allCorrect);
        record(complete, allCorrect);
      }
    }
    if (complete.n === 4) record(score.robust, complete.hits === 4);
  }
  score.collisionIds = [...collisions].sort();
  return score;
}
