// Work in millimetres. The local editor compares equal-radius markers.
export function heightVerdict(a, b, hidden) {
  if (hidden) return 'CANNOT_DETERMINE';
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw Error('Missing marker height.');
  return Math.abs(a - b) <= 25 ? 'SAME_WITHIN_25_MM' : a > b ? 'A' : 'B';
}

export const arenaModel = 'claude-sonnet-4-6';
export const arenaRounds = ['triplet-005-critical_flip', 'triplet-002-critical_flip', 'occluded-000'];

export function arenaRecords(data) {
  const pilot = data.pilots.find(p => p.model === arenaModel);
  if (!pilot) throw Error('Missing Sonnet recordings.');
  return data.cases.map(scene => {
    const trials = pilot.traces.filter(t => t.condition === 'visual' && t.case_id === scene.case_id)
      .sort((a,b) => a.shift - b.shift);
    if (trials.length !== 4 || trials.some((t,i) => t.shift !== i || t.answer_text !== scene.answer_text))
      throw Error('Incomplete or mismatched trials for ' + scene.case_id);
    const replies = trials.map(t => t.strict_valid ? t.normalized?.semantic_text : null);
    if (trials.some((t,i) => !!t.strict_correct !== (replies[i] === scene.answer_text)))
      throw Error('Inconsistent scoring for ' + scene.case_id);
    return {scene, replies, hit: replies[0] === scene.answer_text};
  });
}

// Keep the entire set of edits on one side. The six first sets and two
// occlusions include the three curated rounds. Never rank using retest scores.
export function arenaAnalysis(rows) {
  const group = r => r.scene.cluster_id;
  const discovery = new Set(['triplet-000','triplet-001','triplet-002','triplet-003',
    'triplet-004','triplet-005','occluded-000','occluded-001']);
  const sample = rows.filter(r => discovery.has(group(r)));
  const reserved = rows.filter(r => !discovery.has(group(r)));
  if (sample.length !== 20 || reserved.length !== 20) throw Error('Expected the recorded seed 42 split.');
  const groups = new Map();
  for (const row of sample) {
    const {route,variant} = row.scene;
    const key = route + '/' + variant;
    if (!groups.has(key)) groups.set(key,{route,variant,rows:[],misses:0});
    const g = groups.get(key);
    g.rows.push(row);
    if (!row.hit) g.misses++;
  }
  const ranked = [...groups.values()].sort((a,b) => b.misses/b.rows.length - a.misses/a.rows.length || b.misses-a.misses);
  const target = ranked[0];
  const matched = reserved.filter(r => r.scene.route === target.route && r.scene.variant === target.variant);
  const controls = reserved.filter(r => matched.some(m => group(m) === group(r)) && !matched.includes(r));
  const tier = Math.max(...target.rows.filter(r => !r.hit).map(r => r.scene.tier));
  return {sample,ranked,target,matched,controls,tier};
}

export function arenaPlan(analysis, seed) {
  const {target,tier} = analysis;
  if (!target.misses) throw Error('No misses to retest.');
  const hidden = target.variant === 'unanswerable_occluded';
  return {seed, triplets:2, hidden:hidden ? 2 : 1, tiers:[tier],
    route:hidden ? 'world_height_order' : target.route, objects:'classic', audit:true};
}
