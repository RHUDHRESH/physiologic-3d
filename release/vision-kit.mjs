const file = (name, data) => ({name, data});
const lines = rows => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
const text = value => typeof value === 'string' && value.trim().length > 0;

// Preserve the generator's opaque IDs. Other generators can put a label,
// variant or a path in the ID, so give those rows stable public aliases.
function publicId(row) {
  if (/^v[0-9a-f]{16}$/.test(row.id)) return row.id;
  let hash = 2166136261;
  for (const c of JSON.stringify([row.id, row.question])) {
    hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  }
  return 'q' + (hash >>> 0).toString(16).padStart(8, '0');
}

function indexRun(run) {
  if (!Array.isArray(run?.rows) || !run.rows.length) throw Error('No visual questions to export or grade.');
  const source = new Set(), index = new Map();
  for (const row of run.rows) {
    if (!text(row?.id) || !text(row.question) || !text(row.answer)) {
      throw Error('Each visual row needs an ID, a question and a text answer.');
    }
    const id = publicId(row);
    if (source.has(row.id) || index.has(id)) throw Error('Duplicate visual question ID.');
    source.add(row.id);
    index.set(id, row);
  }
  return index;
}

// Generated SVGs contain visible object names needed to answer the question.
// Exclude nonvisual annotations when writing the model inputs.
function imageData(svg) {
  if (!text(svg) || !/^\s*<svg\b/i.test(svg)) throw Error('Missing or invalid SVG image.');
  return svg.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(metadata|title|desc)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/\s+(?:data-[\w-]+|aria-label)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '');
}

function csvCell(value) {
  return /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

export function visionFiles(run, kind) {
  if (!['blind', 'private', 'train', 'csv'].includes(kind)) throw Error('Unknown visual package type.');
  const index = indexRun(run);
  const ids = [...index.keys()].sort();
  if (kind === 'private') {
    if (!run.spec) throw Error('Missing visual recipe.');
    return [
      file('README.txt', 'Private answer key. Join answers.jsonl to questions.jsonl by id. Keep the recipe and audit records separate from evaluation inputs.\n'),
      file('answers.jsonl', lines(ids.map(id => ({id, answer: index.get(id).answer})))),
      file('recipe.json', JSON.stringify(run.spec, null, 2) + '\n'),
      file('audit.jsonl', lines(ids.map(id => {
        const row = index.get(id);
        return {id, source_id: row.id, meta: row.meta ?? {}};
      })))
    ];
  }
  const questions = ids.map(id => ({id, image: 'images/' + id + '.svg', question: index.get(id).question}));
  const images = questions.map(({id, image}) => file(image, imageData(index.get(id).svg)));
  if (kind === 'blind') {
    return [
      file('README.txt', `Read questions.jsonl one line at a time. Resolve each image path from this folder.
Render the SVG and send only the picture and question to the model.
Fill predictions.jsonl with one nonempty text prediction per id, including quotes around counts.
Keep IDs unchanged. Save as UTF-8 JSON Lines. Case and surrounding spaces in answers are ignored.
Omit an entire line for a missing prediction. Missing answers count as wrong.
Blank predictions, duplicate IDs and unknown IDs cause the submission to be rejected.
`),
      file('questions.jsonl', lines(questions)),
      file('predictions.jsonl', lines(ids.map(id => ({id, prediction: ''})))),
      ...images
    ];
  }
  const rows = questions.map(q => ({...q, answer: index.get(q.id).answer}));
  const data = kind === 'train' ? file('training.jsonl', lines(rows)) :
    file('training.csv', 'id,image,question,answer\r\n' +
      rows.map(({id, image, question, answer}) => [id, image, question, answer].map(csvCell).join(',')).join('\r\n') + '\r\n');
  return [
    file('README.txt', 'Labeled training data. Read ' + data.name + ' as UTF-8 text. Use each rendered image and question as inputs and the answer as the target. Image paths are relative to this folder.\n'),
    data, ...images
  ];
}

export function visionGrade(run, jsonl) {
  const index = indexRun(run);
  if (typeof jsonl !== 'string') throw Error('Predictions must be JSON Lines text.');
  const predictions = new Map();
  const normalize = value => value.trim().toLowerCase();
  for (const [i, line] of jsonl.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let row;
    try { row = JSON.parse(line.trim()); }
    catch { throw Error(`Invalid JSON on line ${i + 1}.`); }
    if (!text(row?.id) || !text(row.prediction) || Object.keys(row).length !== 2) {
      throw Error(`Line ${i + 1} needs only id and prediction as nonempty strings.`);
    }
    if (!index.has(row.id)) throw Error(`Unknown ID on line ${i + 1}.`);
    if (predictions.has(row.id)) throw Error(`Duplicate ID on line ${i + 1}.`);
    predictions.set(row.id, normalize(row.prediction));
  }
  const missed = [];
  for (const [id, row] of index) {
    if (predictions.get(id) !== normalize(row.answer)) missed.push(id);
  }
  return {correct: index.size - missed.length, total: index.size, missed};
}
