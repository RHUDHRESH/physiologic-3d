// Stable pseudonyms keep the public rows and ZIP directory in separate shuffled
// orders. This removes ordering cues from the kit. The local scorer holds the key.
function proofToken(...parts) {
  let h = 2166136261
  for (const c of JSON.stringify(parts)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0')
}

function proofIndex(cases, traces) {
  const scenes = new Map(), images = new Map(), tasks = new Map()
  for (const scene of cases) {
    const name = 'images/' + proofToken('camera', scene.case_id) + '.png'
    if (!scene.case_id || images.has(name)) throw Error('Invalid or duplicate challenge image.')
    images.set(name, scene.case_id)
    scenes.set(scene.case_id, {scene, name, shifts: new Set()})
  }
  for (const trace of traces) {
    const item = scenes.get(trace.case_id)
    if (!item || trace.condition !== 'visual' || ![0, 1, 2, 3].includes(trace.shift)
        || item.shifts.has(trace.shift)) throw Error('Invalid or duplicate visual trial.')
    item.shifts.add(trace.shift)
    const {scene, name} = item
    if (trace.displayed.length !== 4 || new Set(trace.displayed.map(d => d.source_index)).size !== 4
        || !trace.displayed.every((d, i) => d.letter === 'ABCD'[i] && d.text === scene.choices[d.source_index]
          && d.is_ground_truth === (d.source_index === scene.answer_index))) {
      throw Error('Challenge options do not match the evidence.')
    }
    const choices = Object.fromEntries(trace.displayed.map(d => [d.letter, d.text]))
    const id = proofToken('task', scene.case_id, scene.question, choices)
    if (tasks.has(id)) throw Error('Duplicate challenge ID.')
    tasks.set(id, {trace, row: {id, image: name, question: scene.question, choices}})
  }
  if (!images.size || tasks.size !== images.size * 4) throw Error('Each image needs four visual trials.')
  return {images, tasks}
}

export function proofKit(cases, traces, cameraBytes) {
  const {images, tasks} = proofIndex(cases, traces)
  const rows = [...tasks.keys()].sort().map(id => tasks.get(id).row)
  const jsonl = items => items.map(item => JSON.stringify(item)).join('\n') + '\n'
  const instructions = `PhysioLogic-3D | Blind visual challenge

Run each of the ${rows.length} tasks in tasks.jsonl independently, with a fresh
context and identical model settings. Each of the ${images.size} images appears
four times with different option orders. Keep earlier responses out of context.

For each row, attach the PNG at its relative image path. The left panel shows
the world view and the right panel shows the wrist view. Send the question
and all four choices in the supplied order. Ask for one uppercase option
letter (A, B, C or D). The option letter can differ from the marker name.
For example, if option D says "A" and the model selects marker A, record D.

Fill each empty prediction in predictions.jsonl with the displayed letter.
Keep every id exactly once. Save as UTF-8 JSON Lines, one object per line.
Upload the completed predictions.jsonl to the scorer. Missing rows, duplicate
or unknown IDs and invalid letters are rejected. Scoring checks the submitted
letters only. Keep original model outputs separately for audit.
`
  const files = [
    {name: 'README.txt', data: instructions},
    {name: 'tasks.jsonl', data: jsonl(rows)},
    {name: 'predictions.jsonl', data: jsonl(rows.map(({id}) => ({id, prediction: ''})))}
  ]
  for (const name of [...images.keys()].sort()) {
    const data = cameraBytes(images.get(name))
    if (!(data instanceof Uint8Array) || !data.length) throw Error('Missing camera image.')
    files.push({name, data})
  }
  return {files, taskCount: rows.length, imageCount: images.size}
}

export function readProofPredictions(cases, traces, text) {
  const {tasks} = proofIndex(cases, traces)
  const predictions = new Map()
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue
    let row
    try { row = JSON.parse(line.trim()) }
    catch { throw Error(`Invalid JSON on line ${i + 1}.`) }
    if (!tasks.has(row?.id)) throw Error(`Unknown task ID on line ${i + 1}.`)
    if (predictions.has(row.id)) throw Error(`Duplicate task ID on line ${i + 1}.`)
    if (!['A', 'B', 'C', 'D'].includes(row.prediction) || Object.keys(row).length !== 2) {
      throw Error(`Line ${i + 1} needs only id and prediction (A, B, C or D).`)
    }
    predictions.set(row.id, row.prediction)
  }
  if (predictions.size !== tasks.size) {
    throw Error(`Missing ${tasks.size - predictions.size} of ${tasks.size} predictions.`)
  }
  return [...tasks].map(([id, {trace}]) => {
    const letter = predictions.get(id)
    const choice = trace.displayed.find(d => d.letter === letter)
    return {
      ...trace, raw_response: letter, had_fence: false,
      strict_valid: true, strict_correct: choice.is_ground_truth, strict_parse_error: null,
      normalized: {
        valid: true, displayed_letter: letter, semantic_index: choice.source_index,
        semantic_text: choice.text, correct: choice.is_ground_truth,
        hit_mirror: choice.is_mirror, hit_shortcut: choice.is_shortcut,
        process_reported: null, confidence: null
      }
    }
  })
}
