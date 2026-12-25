import test from 'node:test';
import assert from 'node:assert/strict';
import {visionFiles, visionGrade} from './vision-kit.mjs';
import {zipStore} from './zip.mjs';

const first = 'v0123456789abcdef', second = 'vfedcba9876543210';
const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>A</text></svg>';
const run = {
  spec: {seed: 'private-seed', count: 2},
  rows: [
    {id: first, question: 'Is "A" blocked,\nfrom this view?', answer: 'BLOCKED', svg, meta: {angle: 35}},
    {id: second, question: 'Count the parts.', answer: '3', svg, meta: {family: 'count'}}
  ]
};
const files = (kind, batch = run) => Object.fromEntries(visionFiles(batch, kind).map(f => [f.name, f.data]));
const parse = data => data.trim().split('\n').map(line => JSON.parse(line));
const predict = (id, prediction) => JSON.stringify({id, prediction});

test('blind archive keeps public inputs separate and lines up with the private key', () => {
  const blind = files('blind'), key = files('private');
  const questions = parse(blind['questions.jsonl']);
  assert.deepEqual(Object.keys(blind).sort(), ['README.txt', 'predictions.jsonl', 'questions.jsonl',
    ...run.rows.map(r => 'images/' + r.id + '.svg')].sort());
  assert.deepEqual(questions, run.rows.map(({id, question}) => ({id, image: 'images/' + id + '.svg', question})));
  assert.deepEqual(parse(blind['predictions.jsonl']), [first, second].map(id => ({id, prediction: ''})));
  for (const q of questions) assert.equal(blind[q.image], svg);
  assert.deepEqual(JSON.parse(key['recipe.json']), run.spec);
  assert.deepEqual(parse(key['audit.jsonl']), run.rows.map(({id, meta}) => ({id, source_id: id, meta})));
  const predictions = parse(key['answers.jsonl']).map(({id, answer}) => predict(id, answer)).join('\n');
  assert.deepEqual(visionGrade(run, predictions), {correct: 2, total: 2, missed: []});
  const bytes = zipStore(visionFiles(run, 'blind'));
  assert.deepEqual(bytes, zipStore(visionFiles({...run, rows: [...run.rows].reverse()}, 'blind')));
  assert.doesNotMatch(new TextDecoder().decode(bytes), /private-seed|BLOCKED|family|angle/);
});

test('descriptive IDs and nonvisual annotations stay out of the blind ZIP', () => {
  const row = {...run.rows[0], id: '../../BLOCKED', svg: `<svg aria-label="BLOCKED">
    <!--BLOCKED--><title>BLOCKED</title><desc>BLOCKED</desc><metadata>BLOCKED</metadata>
    <text data-label='BLOCKED'>A</text></svg>`};
  const batch = {...run, rows: [row]};
  const blind = files('blind', batch);
  assert.doesNotMatch(JSON.stringify(blind), /BLOCKED|\.\.\//);
  const [{id, image}] = parse(blind['questions.jsonl']);
  assert.match(blind[image], /<text>A<\/text>/);
  assert.equal(parse(files('private', batch)['audit.jsonl'])[0].source_id, row.id);
  assert.equal(visionGrade(batch, predict(id, 'blocked')).correct, 1);
});

test('JSONL and CSV training packages reference the same images and preserve multiline quotes', () => {
  const train = files('train'), csv = files('csv');
  const rows = parse(train['training.jsonl']);
  assert.deepEqual(rows, run.rows.map(({id, question, answer}) => ({
    id, image: 'images/' + id + '.svg', question, answer
  })));
  for (const {image} of rows) {
    assert.equal(train[image], svg);
    assert.equal(csv[image], svg);
  }
  assert.equal(csv['training.csv'], 'id,image,question,answer\r\n' +
    `${first},images/${first}.svg,"Is ""A"" blocked,\nfrom this view?",BLOCKED\r\n` +
    `${second},images/${second}.svg,Count the parts.,3\r\n`);
});

test('grading ignores surrounding spaces and answer case, preserving the full denominator', () => {
  const one = predict(first, ' BLockeD ');
  const partial = {correct: 1, total: 2, missed: [second]};
  assert.deepEqual(visionGrade(run, one), partial);
  assert.deepEqual(visionGrade(run, predict(second, '03') + '\r\n\r\n' + one), partial);
  assert.deepEqual(visionGrade(run, ''), {correct: 0, total: 2, missed: [first, second]});
});

test('rejects malformed predictions and ambiguous source data', () => {
  const one = predict(first, 'blocked');
  for (const bad of ['{', 'null', '[]', '{}', predict(second, 3), predict(first, '  '),
    JSON.stringify({id: first, prediction: 'blocked', answer: 'blocked'})]) {
    assert.throws(() => visionGrade(run, one + '\n' + bad), /line 2/i);
  }
  assert.throws(() => visionGrade(run, one + '\n' + one), /duplicate/i);
  assert.throws(() => visionGrade(run, predict('no-id', 'A')), /unknown/i);
  assert.throws(() => visionFiles(run, 'other'), /unknown/i);
  assert.throws(() => visionFiles({rows: [run.rows[0], run.rows[0]]}, 'blind'), /duplicate/i);
  assert.throws(() => visionFiles({rows: [{...run.rows[0], svg: null}]}, 'blind'), /SVG/);
});
