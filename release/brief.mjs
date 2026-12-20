// Closed vocabulary. A setting is applied only when all its mentions agree.
const choices = {
  preset: [
    ['warehouse', 'Warehouse', /\bwarehouse\b/gi],
    ['assembly', 'Assembly', /\bassembly\b/gi],
    ['inspection', 'Inspection', /\binspection\b/gi],
    ['sorting', 'Sorting', /\bsorting\b/gi],
    ['blank', 'Blank grid', /\bblank (?:grid|room)\b/gi]
  ],
  family: [
    ['distance', 'Shortest distance', /\b(?:shortest (?:path|route|distance)(?: length)?|path length|distance)\b/gi],
    ['route', 'Reachability', /\b(?:navigate|navigation|routing|routes?|reachability|reachable|pathfinding|can (?:the )?(?:cart|robot) reach)\b/gi],
    ['sizing', 'Robot clearance', /\b(?:(?:robot )?(?:sizing|clearance)|largest robot)\b/gi],
    ['visibility', 'Line of sight', /\b(?:visibility|line[ -]of[ -]sight|visible)\b/gi],
    ['capacity', 'Pallet capacity', /\b(?:pallet )?capacity\b/gi],
    ['groups', 'Obstacle groups', /\b(?:obstacle (?:groups?|clusters?)|connected components|groups)\b/gi],
    ['placement', 'Pallet fit', /\b(?:placement|pallet fits?|fit a pallet)\b/gi]
  ],
  purpose: [
    ['stress', 'Failure discovery', /\b(?:stress(?:[ -]test(?:ing)?)?|failure (?:cases?|discovery))\b/gi],
    ['evaluate', 'Model evaluation', /\b(?:evaluate|evaluating|(?:model )?evaluation|benchmark(?:ing)?|model test(?:ing)?)\b/gi],
    ['train', 'Training', /\b(?:train|(?:model )?training|fine[ -]?tun(?:e|ing))\b/gi],
    ['review', 'Human review', /\b(?:human |manual )?review\b/gi]
  ],
  mode: [
    ['standard', 'Standard', /\b(?:standard|single[ -]family)\b/gi],
    ['variation', 'Vary dimensions', /\b(?:variation|var(?:y|ied) (?:physical )?dimensions)\b/gi],
    ['multi', 'Seven tasks per plan', /\b(?:multi[ -]?task|all (?:7|seven)(?: families| tasks)?|seven tasks per plan)\b/gi],
    ['counterfactual', 'One-change pairs', /\b(?:paired|counterfactuals?|one[ -]change)\b/gi],
    ['targeted', 'Target weak cases', /\b(?:targeted|decision boundary|target weak cases)\b/gi]
  ]
}

const labels = {
  preset:'Layout', family:'Capability', mode:'Sampling', purpose:'Use', count:'Count',
  robot:'Robot side', seed:'Seed', batch:'Batch size', format:'Format',
  minYield:'Minimum yield', maxMajority:'Top answer limit', target:'Required model score', cost:'Hourly cost'
}
const formats = {jsonl:'JSONL + SVG', json:'JSON + SVG', csv:'CSV + SVG', hf:'ImageFolder + PNG', png:'JSONL + PNG'}
const limits = [
  ['batch', 'batch(?: size)?|batches of', 1, 1000],
  ['robot', '(?:robot|cart)(?: (?:side(?: length)?|width|size))?', 1, 40],
  ['count', 'count|quantity|number of (?:plans|pairs|tasks|questions|problems)', 1, 1000],
  ['minYield', '(?:min(?:imum)?[.]? )?yield', 1, 100],
  ['maxMajority', '(?:max(?:imum)?[.]? )?(?:majority(?: share)?|top[ -]answer)(?: limit| share)?', 1, 100],
  ['target', '(?:(?:min(?:imum)?[.]?|required|target) )?(?:model )?score|target accuracy', 0, 100],
  ['cost', 'cost per (?:machine )?hour|hourly cost|machine cost per hour', 0, Infinity]
]

export function interpretBrief(text) {
  const patch = {}, warnings = [], matched = []
  const result = {patch, warnings, matched}
  const warn = message => { if (!warnings.includes(message)) warnings.push(message) }
  if (typeof text !== 'string' || !text.trim() || text.length > 600) {
    warn('Enter an English brief of 1 to 600 characters.')
    return result
  }
  let rest = text.trim().replace(/\s+/g, ' ')
  const values = new Map(), blocked = new Set()
  function reject(key, message) {
    blocked.add(key)
    warn(message)
  }
  function set(key, value, display = value) {
    if (values.has(key) && values.get(key).value !== value) {
      reject(key, 'Conflicting settings for ' + labels[key].toLowerCase() + '. Choose one value.')
    } else values.set(key, {value, display})
  }
  // Remove seeds before matching vocabulary. A seed such as "train" is opaque.
  rest = rest.replace(/\bseed\b\s*(?:[:=]|is\b)?\s*([^\s,;]*)/gi, (_, token) => {
    const seed = token.replace(/[.]$/, '')
    if (/^[a-z0-9_-]{1,60}$/i.test(seed)) set('seed', seed)
    else reject('seed', 'Use a seed of 1 to 60 letters, digits, underscores or hyphens.')
    return ' '
  })
  if (/\b(?:not|no|never|except|excluding|avoid|without|instead|either|between|unless|don['’]t)\b|\d\s*(?:to|or|[-–+*/])\s*\d/i.test(rest)) {
    warn('Use one positive request with exact values. Remove exclusions, alternatives and ranges.')
    return result
  }
  if (/\bpairs?\b/i.test(rest)) set('mode', 'counterfactual', 'One-change pairs')
  for (const [key, pattern, min, max] of limits) {
    const percent = max === 100
    const field = new RegExp('\\b(?:' + pattern + ')\\b\\s*(<=|>=|≤|≥|[:=]|of\\b|is\\b)?\\s*([+-]?[0-9]+(?:,[0-9]{3})*(?:[.][0-9]+)?)(?![a-z0-9_]|[.,]\\d)\\s*(%|percent\\b|cells?\\b|meters?\\b|metres?\\b|m\\b|mm\\b|cm\\b|ft\\b|inches?\\b)?', 'gi')
    rest = rest.replace(field, (_, operator, token, unit = '') => {
      const n = Number(token.replace(/,/g, ''))
      const badUnit = unit && !(percent && /^(%|percent)$/i.test(unit)) && !(key === 'robot' && /^cells?$/i.test(unit))
      const badDirection = /^[<>≤≥]/.test(operator) && !(percent && (key === 'maxMajority' ? /^(<=|≤)$/ : /^(>=|≥)$/).test(operator))
      if (badUnit || badDirection || !Number.isFinite(n) || n < min || n > max || (key !== 'cost' && !Number.isInteger(n))) {
        reject(key, labels[key] + (key === 'cost' ? ' must be a nonnegative number.' :
          ' needs a whole number from ' + min + ' to ' + max + (percent ? '%.' : key === 'robot' ? ' cells.' : '.')))
      } else set(key, n, n + (percent ? '%' : key === 'robot' ? ' cells' : ''))
      return ' '
    })
  }
  for (const [key, options] of Object.entries(choices)) {
    for (const [value, title, pattern] of options) {
      rest = rest.replace(pattern, () => { set(key, value, title); return ' ' })
    }
  }
  const mode = values.get('mode')?.value
  const all = mode === 'multi' || mode === 'variation'
  if (all && values.has('family')) {
    reject('family', 'This sampling method covers all seven families. Choose standard sampling for one capability.')
  }
  rest = rest.replace(/(^|[\s:=])([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s+(?:of\s+)?(pairs?|plans?|layouts?|worlds?|problems?|examples?|tasks?|questions?|samples?|cases?|records?|images?|scenarios?)\b/gi,
    (_, prefix, token, unit) => {
      const count = Number(token.replace(/,/g, ''))
      if (!Number.isInteger(count) || count < 1 || count > 1000) reject('count', 'Request 1 to 1,000 plans or pairs.')
      else if (all && !/^(plans?|layouts?|worlds?)$/i.test(unit)) reject('count', 'Specify a plan count for seven tasks per plan.')
      else set('count', count)
      return ' '
    })
  const found = new Set()
  rest = rest.replace(/\b(jsonl|json|csv|png|svg|imagefolder|hf|hugging face|huggingface)\b/gi, (_, name) => {
    found.add(/^(hf|imagefolder|hugging ?face)$/i.test(name) ? 'hf' : name.toLowerCase())
    return ' '
  })
  if (found.has('hf')) found.delete('png')
  if (found.has('png')) found.delete('jsonl')
  if (found.has('svg') && (found.has('jsonl') || found.has('json') || found.has('csv'))) found.delete('svg')
  if (found.size === 1 && found.has('svg')) warn('Specify JSONL, JSON or CSV with SVG.')
  else for (const f of found) set('format', f, formats[f])
  if (/\b(?:jpe?g|gif|pdf|xlsx?|parquet|xml|webp|mp4|coco|yolo)\b/i.test(rest)) {
    reject('format', 'Unsupported format. Choose JSONL, CSV, JSON, PNG or ImageFolder.')
  }
  if (/\b(?:batch|robot side|count|yield|majority|top answer|score|hourly cost)\b/i.test(rest)) {
    warn('Check numeric settings. Use a field followed by a number, such as batch size 25 or max majority 70%.')
  }
  if (/\b(?:custom|saved) (?:world|grid|layout)\b/i.test(rest)) {
    reject('preset', 'Import a saved grid separately in Layout.')
  }
  if (/[0-9]/.test(rest)) warn('Some numbers were not recognized. Check quantities and units.')
  if (/\b(?:video|audio|photorealistic|lidar|satellite|animation|3d meshes|segmentation|depth maps?|bounding boxes|point clouds?)\b/i.test(rest)) {
    warn('Factory generates grid plans and questions. Check any requests for other assets separately.')
  }
  for (const [key, {value, display}] of values) {
    if (blocked.has(key)) continue
    if (key === 'robot') result.robot = value
    else patch[key] = value
    const suffix = key === 'count' && mode === 'counterfactual' && !blocked.has('mode') ? ' pairs' : ''
    matched.push(labels[key] + ' · ' + display + suffix)
  }
  if (!matched.length && !warnings.length) warn('No settings recognized. Try “100 warehouse navigation tasks” or set fields manually.')
  return result
}
