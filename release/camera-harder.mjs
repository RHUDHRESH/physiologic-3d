// Keep the comparison on the same side of the inclusive 25 mm boundary.
function tighten(s) {
  if (s.task === 'wrist') {
    const projection = angle => {
      const a = angle * Math.PI / 180
      return s.spacing * Math.cos(a) + s.depth * Math.sin(a)
    }
    const start = projection(s.azimuth)
    let best = Math.abs(start)
    for (let angle = -180; angle < 180; angle++) {
      const mm = projection(angle), gap = Math.abs(mm)
      if (mm * start < 0 || (gap <= 25) !== (best <= 25)) continue
      if (Math.abs(gap - 25) < Math.abs(best - 25) - 0.001) {
        best = gap
        s.azimuth = angle
      }
    }
    return best
  }
  const width = s.task === 'width'
  const fields = width ? ['widthA','widthB'] : ['heightA','heightB']
  if (s.objectCount === 3) fields.push('heightC')
  const [upper, lower, third] = fields.sort((a,b) => s[b] - s[a])
  const gap = s[upper] - s[lower]
  const target = gap <= 25 ? 25 : Math.min(gap, 26 + (5 - s.tier) * 4)
  s[lower] = Math.min(s[lower], (width ? 130 : 320) - target)
  // When a tie is near the height ceiling the runner-up may move below third place.
  if (third) s[third] = Math.min(s[third], s[lower])
  s[upper] = s[lower] + target
  return target
}

export function harderPlans(scenes, run) {
  if (!Array.isArray(scenes) || !run?.answers) return []
  const groups = new Map(), seen = new Set(), duplicates = new Set()
  for (const row of scenes) {
    if (!row?.group && row?.group !== 0) continue
    if (seen.has(row.id)) duplicates.add(row.id)
    seen.add(row.id)
    if (!groups.has(row.group)) groups.set(row.group, [])
    groups.get(row.group).push(row)
  }
  const plans = []
  for (const rows of groups.values()) {
    if (rows.length !== 3) continue
    const [base, flip, keep] = ['base', 'critical_flip', 'nuisance_keep']
      .map(variant => rows.find(row => row.variant === variant))
    if (!base || !flip || !keep || base.answer !== keep.answer || base.answer === flip.answer) continue
    const {task, tier: sourceTier, settings: source} = base
    if (!['height','width','hidden','wrist'].includes(task) || source?.task !== task ||
        !Number.isInteger(sourceTier) || sourceTier < 1 || sourceTier > 5 ||
        source.tier !== sourceTier || !Number.isInteger(source.seed)) continue
    const triple = source.objectCount === 3
    if (triple && (task !== 'height' || !Number.isInteger(source.heightC))) continue
    const labels = ['A','B','SAME_WITHIN_25_MM','CANNOT_DETERMINE']
    if (triple) labels.push('C')
    if (rows.some(row => {
      const result = run.answers[row.id]
      return !row.id || duplicates.has(row.id) || row.task !== task || row.tier !== sourceTier ||
        row.verified === false || !row.settings || result?.invalid || result?.error ||
        (row.settings.objectCount === 3) !== triple ||
        !labels.includes(row.answer) ||
        result?.reply !== row.answer
    })) continue
    const settings = {...source, ranges:{}, tier:Math.min(5, sourceTier + 1),
      seed:(source.seed + 1) >>> 0, light:Math.max(50, source.light - 10),
      relight:Math.max(25, source.relight - 10)}
    if (settings.light === source.light) {
      settings.colorA = source.colorB
      settings.colorB = source.colorA
    }
    const gap = tighten(settings)
    if (![gap,settings.light,settings.relight].every(Number.isFinite)) continue
    const description = `${+gap.toFixed(3)} mm gap at a 25 mm cutoff. Lighting ${settings.light}%, dimmed to ${settings.relight}% of that level.`
    plans.push({task, settings, sourceTier, description})
  }
  return plans
}
