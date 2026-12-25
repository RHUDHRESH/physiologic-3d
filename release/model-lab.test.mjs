import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import * as delivery from './delivery.mjs';
import * as engine from './engine.mjs';
import * as fulfill from './fulfill.mjs';
import * as scoring from './scoring.mjs';

const run = engine.generate(engine.preset('inspection'), {mode:'multi', count:3, seed:'PRIVATE-SEED'});
const {questions, answers} = delivery.audit(run);
const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
const load = new Function('modules', 'fetch', 'document', read('audit-pane.js') + '\n' + read('model-lab.js') +
  '\nreturn {gridInputs,gridNotebook,gridPrediction,renderModelLab};');
const modules = {engine, delivery, fulfill, scoring};
const {gridInputs, gridNotebook} = load(modules);

test('input modes use identical validated IDs without exposing private labels', () => {
  const blind = gridInputs(run, 'blind', 5).publicData;
  const visual = gridInputs(run, 'visual', 5).publicData;
  assert.deepEqual(blind.items, questions.slice(0, 5).map(({id, question}) => ({id, question})));
  assert.deepEqual(blind.images, {});
  assert.deepEqual(visual.items, questions.slice(0, 5));
  for (const {image} of visual.items) {
    const world = run.rows.find(r => image === 'images/' + r.id + '.svg').world;
    assert.equal(visual.images[image], Buffer.from(fulfill.gridPng(world)).toString('base64'));
  }
  const copy = structuredClone(run);
  copy.rows[0].tasks[0].answer = 'wrong';
  assert.throws(() => gridNotebook(copy, 'visual'), /Verification failed/);
});

test('both providers receive only the chosen prompt and optional image', async () => {
  for (const google of [true, false]) for (const png of ['image-data', undefined]) {
    const secret = 'test-credential';
    let request;
    const {gridPrediction} = load(modules, async (url, options) => {
      request = {url, ...options};
      return {ok: true, json: async () => google
        ? {candidates: [{finishReason:'STOP', content:{parts:[{thought:true,text:'hidden'},{text:'  yes '}]}}]}
        : {stop_reason:'end_turn', content:[{type:'text',text:'yes'}]}};
    });
    const reply = await gridPrediction(google ? 'gemini-3.1-flash-lite' : 'claude-haiku-5-5',
      secret, questions[0].question, png, new AbortController().signal);
    assert.equal(reply, 'yes');
    assert.equal(new URL(request.url).hostname, google ? 'generativelanguage.googleapis.com' : 'api.anthropic.com');
    assert.equal(request.headers[google ? 'x-goog-api-key' : 'x-api-key'], secret);
    assert.equal(request.redirect, 'error');
    assert.equal(request.credentials, 'omit');
    assert.equal(request.body.includes('image-data'), !!png);
    assert.ok(request.body.includes(questions[0].question));
    assert.doesNotMatch(request.body + request.url, /test-credential|PRIVATE-SEED|"answer"|"family"|[a-f0-9]{16}/);
  }
});

test('explicit run clears key, stops on failure, saves only scored responses, exports valid JSONL', async () => {
  const elements = [], saved = [], reports = [];
  function createElement(tag) {
    const el = {tag, value:'', isConnected:true, classList:{add(){}}, setAttribute(){}, replaceChildren(){},
      append(child) { if (tag === 'select' && !this.value) this.value = child.value; }};
    elements.push(el);
    return el;
  }
  const entry = {run, quality:{total:answers.length, verified:answers.length, eligible:true}};
  const truth = answers.find(row => row.id === questions[0].id).answer;
  let calls = 0, download;
  const {renderModelLab} = load({...modules, delivery:{...delivery, saveBlob: (_, data) => { download = data; }}},
    async () => ++calls === 1
      ? {ok:true, json:async () => ({candidates:[{finishReason:'STOP', content:{parts:[{text:truth}]}}]})}
      : {ok:false, status:429, json:async () => ({error:'secret-key'})}, {createElement});
  renderModelLab(createElement('div'), {...entry,quality:{...entry.quality,eligible:false}}, {});
  assert.equal(elements.some(el=>el.type==='password'||el.textContent==='Download notebook'),false);
  renderModelLab(createElement('div'), entry, {save:()=>saved.push(JSON.stringify(entry)),report:s=>reports.push(s)});
  const button = name => elements.find(el => el.textContent === name);
  const key = elements.find(el => el.type === 'password');
  elements.filter(el => el.tag === 'select')[2].value = '3';
  key.value = 'secret-key';
  key.oninput();
  assert.equal(calls, 0);
  await button('Run sample').onclick();
  assert.deepEqual(reports, []);
  assert.equal(calls, 2);
  assert.equal(key.value, '');
  assert.equal(saved.length, 1);
  assert.doesNotMatch(saved[0], /secret-key/);
  assert.match(entry.modelRuns[0].failure, /429/);
  assert.equal(entry.modelRuns[0].requested, 3);
  assert.deepEqual(entry.modelRuns[0].rows, [{id:questions[0].id, prediction:truth, correct:true}]);
  await button('Download predictions').onclick();
  const predictions = scoring.parsePredictions(download, answers);
  assert.equal(predictions.size, 1);
  assert.equal(predictions.get(questions[0].id), truth);
});

test('notebook embeds this whole batch and round-trips through the existing importer', () => {
  for (const mode of ['visual', 'blind']) {
    const notebook = gridNotebook(run, mode);
    assert.equal(notebook.nbformat, 4);
    assert.doesNotMatch(JSON.stringify(notebook), /PRIVATE-SEED|api-key|\\"answer\\"|\\"verified\\"/);
    const source = id => notebook.cells.find(cell => cell.id === id).source.join('');
    const payload = JSON.parse(JSON.parse(source('batch').match(/batch = json.loads\((.+)\)/)[1]));
    assert.deepEqual(payload, gridInputs(run, mode).publicData);
    assert.equal(payload.items.length, questions.length);
    // Optional offline smoke test runs real data loading and export with model inference stubbed out.
    if (process.env.PYTHON) {
      const script = `import json, sys, types, io, contextlib, builtins
cells = {cell["id"]: "".join(cell["source"]) for cell in json.load(sys.stdin)["cells"]}
compile(cells["model"], "model", "exec")
sys.modules["google.colab"] = types.SimpleNamespace(files=types.SimpleNamespace(download=lambda name: None))
sys.modules["tqdm.auto"] = types.SimpleNamespace(tqdm=iter)
class File(io.StringIO):
    def close(self): pass
target = File()
def predict(item):
    if "image" in item:
        Image.open(io.BytesIO(base64.b64decode(batch["images"][item["image"]]))).verify()
    return "yes"
with contextlib.redirect_stdout(io.StringIO()):
    exec(cells["batch"])
    def open(*args, **kwargs): return target
    exec(cells["run"])
print(target.getvalue())`;
      const result = spawnSync(process.env.PYTHON, ['-c', script], {encoding:'utf8', input:JSON.stringify(notebook)});
      assert.equal(result.status, 0, result.stderr);
      assert.equal(scoring.parsePredictions(result.stdout, answers).size, questions.length);
    }
  }
});
