// Bundled into the same closure as auditView. Never attach credentials to an entry.
const gridModels = [
  ['gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite', 'Google'],
  ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite', 'Google'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5', 'Anthropic'],
  ['claude-sonnet-5-5', 'Claude Sonnet 5.5', 'Anthropic']
];
const gridInstruction = 'S and G mark start and goal. Dark cells are obstacles. Reply with only the requested short answer, without units, punctuation or explanation.';

function gridInputs(run, mode, limit) {
  // Use the same sorted, verified question IDs for both conditions and every model.
  const {questions, answers} = modules.delivery.audit(run);
  const worlds = new Map(run.rows.map(row => ['images/' + row.id + '.svg', row.world]));
  const images = {};
  const items = questions.slice(0, limit).map(({id, question, image}) => {
    if (mode === 'blind') return {id, question};
    if (!images[image]) {
      const bytes = modules.fulfill.gridPng(worlds.get(image));
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      images[image] = btoa(binary);
    }
    return {id, question, image};
  });
  return {publicData: {items, images, instruction: gridInstruction}, answers};
}

async function gridPrediction(model, key, question, png, signal) {
  const provider = gridModels.find(row => row[0] === model)?.[2];
  if (!provider) throw Error('Unknown model.');
  const text = gridInstruction + '\n' + question;
  const headers = {'content-type': 'application/json'};
  let url, payload;
  if (provider === 'Google') {
    url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent';
    headers['x-goog-api-key'] = key;
    const parts = [{text}];
    if (png) parts.unshift({inlineData: {mimeType: 'image/png', data: png}});
    payload = {contents: [{role: 'user', parts}], generationConfig: {maxOutputTokens: 512}};
  } else {
    url = 'https://api.anthropic.com/v1/messages';
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    const content = [{type: 'text', text}];
    if (png) content.unshift({type: 'image', source: {type: 'base64', media_type: 'image/png', data: png}});
    payload = {model, max_tokens: 256, messages: [{role: 'user', content}]};
  }
  let response, data;
  try {
    response = await fetch(url, {method: 'POST', headers, signal, body: JSON.stringify(payload),
      redirect: 'error', referrerPolicy: 'no-referrer', credentials: 'omit', cache: 'no-store'});
    if (response.ok) data = await response.json();
  } catch {
    throw Error(signal.aborted ? 'Request stopped or timed out.' : 'Could not read a response. Check the network and browser access.');
  }
  if (!response.ok) {
    const hint = response.status === 429 ? 'Check your quota or try later.' :
      response.status === 404 ? 'Try another model.' : 'Check your key and model access.';
    throw Error(provider + ' returned HTTP ' + response.status + '. ' + hint);
  }
  const candidate = data?.candidates?.[0];
  const parts = provider === 'Google' ? candidate?.content?.parts : data?.content;
  const complete = provider === 'Google' ? candidate?.finishReason === 'STOP' : data?.stop_reason === 'end_turn';
  const reply = Array.isArray(parts) && parts.filter(p => !p?.thought && typeof p?.text === 'string')
    .map(p => p.text).join('').trim();
  if (!complete || !reply || reply.length > 200 || reply.includes(key)) throw Error('No complete short answer returned.');
  return reply;
}

function gridNotebook(run, mode) {
  const {publicData} = gridInputs(run, mode);
  const cells = [];
  function cell(id, source, cell_type = 'code') {
    const block = {id, cell_type, metadata: {id}, source: source.trim().split(/(?<=\n)/)};
    if (cell_type === 'code') Object.assign(block, {outputs: [], execution_count: null});
    cells.push(block);
  }
  cell('intro', `# Grid evaluation · ${mode} · ${publicData.items.length} questions
Use a fresh Colab Python runtime. A GPU is recommended for larger batches. Run all cells to download the public SmolVLM model from Hugging Face and evaluate this batch in Colab. No API key or private answer file is needed.

Return the downloaded JSONL to **Import predictions** in the original dataset. The workspace counts missing IDs as errors. If the runtime stops, download the partial file from the Files pane.`, 'markdown');
  cell('setup', '%pip -q install "transformers==4.56.2"');
  // Double encode so strings from the dataset remain data, never Python source.
  cell('batch', `#@title Load the public batch
import base64, io, json
from PIL import Image
batch = json.loads(${JSON.stringify(JSON.stringify(publicData))})
print(len(batch["items"]), "questions,", len(batch["images"]), "images")`);
  cell('model', `import torch
from transformers import AutoProcessor, AutoModelForImageTextToText

name = "HuggingFaceTB/SmolVLM-500M-Instruct"
device = "cuda" if torch.cuda.is_available() else "cpu"
dtype = torch.float16 if device == "cuda" else torch.float32
processor = AutoProcessor.from_pretrained(name)
model = AutoModelForImageTextToText.from_pretrained(name, dtype=dtype).to(device).eval()

@torch.inference_mode()
def predict(item):
    content, images = [], []
    if "image" in item:
        png = base64.b64decode(batch["images"][item["image"]])
        images.append(Image.open(io.BytesIO(png)).convert("RGB"))
        content.append({"type": "image"})
    content.append({"type": "text", "text": batch["instruction"] + "\\n" + item["question"]})
    chat = [{"role": "user", "content": content}]
    prompt = processor.apply_chat_template(chat, tokenize=False, add_generation_prompt=True)
    inputs = processor(text=prompt, images=images or None, return_tensors="pt").to(device, dtype=dtype)
    output = model.generate(**inputs, do_sample=False, max_new_tokens=32)
    suffix = output[:, inputs["input_ids"].shape[1]:]
    return processor.batch_decode(suffix, skip_special_tokens=True)[0].strip()`);
  cell('run', `from google.colab import files
from tqdm.auto import tqdm

filename = "SmolVLM-500M-${mode}.jsonl"
written = 0
with open(filename, "w", encoding="utf-8") as out:
    for item in tqdm(batch["items"]):
        reply = predict(item)
        if reply:
            print(json.dumps({"id": item["id"], "prediction": reply}, ensure_ascii=False), file=out, flush=True)
            written += 1
print(written, "predictions for", len(batch["items"]), "questions")
if not written:
    raise RuntimeError("The model produced no answers.")
files.download(filename)`);
  return {nbformat: 4, nbformat_minor: 5, metadata: {kernelspec: {name: 'python3', display_name: 'Python 3'}}, cells};
}

function renderModelLab(root, entry, ui) {
  const {pane, node, box, button, heading, count} = auditView(root, ui);
  const {quality, run} = entry;
  if (!quality.eligible) {pane.append(heading('Model tests on hold','Resolve the failed Quality checks before sending questions to an external model.'));return}
  if (!quality.total || quality.total !== quality.verified) return;
  pane.classList.add('model-lab');
  const top = box('row'), fields = box('model-fields'), status = node('p'), history = box('model-history');
  status.setAttribute('role', 'status');
  function field(label, options) {
    const group = node('label', label), control = node(options ? 'select' : 'input');
    for (const [value, title] of options || []) {
      const option = node('option', title);
      option.value = value;
      control.append(option);
    }
    group.append(control);
    fields.append(group);
    return control;
  }
  const model = field('Model', gridModels);
  const mode = field('Model input', [['visual', 'Grid + question'], ['blind', 'Question only']]);
  const sizes = [...new Set([1, 3, 5, 10].map(n => Math.min(n, quality.total)))];
  const sample = field('Questions', sizes.map(n => [n, String(n)]));
  const secret = field('Your API key');
  secret.type = 'password';
  secret.autocomplete = 'off';
  const warning = node('p'), actions = box('actions');
  let active;
  const start = button('Run sample', evaluate, 'primary');
  const stop = button('Stop', () => active?.abort());
  stop.hidden = true;
  actions.append(start, stop);
  fields.append(actions);
  top.append(heading('Test a live model', 'Use the same first questions by ID to compare models or remove the grid.'));
  function configure() {
    const provider = gridModels.find(row => row[0] === model.value)[2];
    secret.placeholder = provider + ' key';
    const n = Number(sample.value);
    warning.textContent = 'Up to ' + n + (n === 1 ? ' billable request' : ' billable requests') + ' directly to ' + provider +
      ' with ' + (mode.value === 'visual' ? 'questions and grid images.' : 'questions only.') +
      ' Browser scripts can read keys. Use a restricted, temporary key on a trusted device. The workspace saves results and clears the key when you run.';
    start.disabled = !secret.value.trim() || !!active;
  }
  model.onchange = () => { secret.value = ''; configure(); };
  sample.onchange = mode.onchange = configure;
  secret.oninput = () => { start.disabled = !secret.value.trim() || !!active; };
  configure();
  const colab = box('row'), links = box('actions'), open = node('a', 'Open Colab');
  open.href = 'https://colab.research.google.com/';
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  const notebook = button('Download notebook', () => {
    const data = gridNotebook(run, mode.value);
    modules.delivery.saveBlob('grid-' + mode.value + '.ipynb', JSON.stringify(data), 'application/x-ipynb+json');
  });
  links.append(notebook, open);
  colab.append(heading('Run all ' + count(quality.total) + ' in Colab',
    'SmolVLM 500M uses the selected input mode. No key needed. Upload the notebook to Colab, run all cells, then import the downloaded JSONL below.'), links);
  pane.append(top, fields, warning, status, history, colab);

  async function evaluate() {
    if (active || !secret.value.trim()) return;
    const n = Number(sample.value), selected = model.value, condition = mode.value;
    if (!sizes.includes(n)) return;
    let key = secret.value.trim();
    secret.value = '';
    if ((key.startsWith('sk-') && selected.startsWith('gemini-')) || (selected.startsWith('claude-') && !key.startsWith('sk-ant-'))) {
      configure();
      throw Error('Use a key for the selected provider.');
    }
    active = new AbortController();
    const controls = [secret, model, mode, sample, start];
    controls.forEach(el => { el.disabled = true; });
    stop.hidden = false;
    const rows = [];
    let failure = '';
    try {
      const {publicData, answers} = gridInputs(run, condition, n);
      const truth = new Map(answers.map(t => [t.id, t.answer]));
      for (const item of publicData.items) {
        if (!pane.isConnected || active.signal.aborted) break;
        status.textContent = 'Request ' + (rows.length + 1) + ' of ' + n + '…';
        const timer = setTimeout(() => active.abort(), 45000);
        try {
          const reply = await gridPrediction(selected, key, item.question, publicData.images[item.image], active.signal);
          rows.push({id: item.id, prediction: reply, correct: modules.scoring.same(truth.get(item.id), reply)});
        } catch (error) { failure = error.message; break; }
        finally { clearTimeout(timer); }
      }
      if (!pane.isConnected) return;
      status.textContent = failure || 'Sample complete.';
      if (rows.length) {
        (entry.modelRuns ??= []).push({model: selected, condition, requested: n, rows, failure});
        showHistory();
        await ui.save();
      }
    } finally {
      key = '';
      active = undefined;
      stop.hidden = true;
      controls.forEach(el => { el.disabled = false; });
      configure();
    }
  }

  function showHistory() {
    history.replaceChildren();
    const sources=new Map(run.rows.flatMap(row=>row.tasks.map(task=>[task.id,row.world])));
    const tasks = new Map();
    for (const row of run.rows) for (const task of row.tasks) tasks.set(task.id, task);
    for (const result of [...(entry.modelRuns || [])].reverse()) {
      const {model, condition, rows, requested, failure} = result;
      const details = node('details'), hits = rows.filter(row => row.correct).length;
      details.append(node('summary', model + ' · ' + condition + ' · ' + hits + '/' + requested +
        ' correct · ' + rows.length + ' of ' + count(quality.total) + ' answered'));
      if (failure) details.append(node('p', failure + ' Missing sample responses count as errors.', 'warn'));
      for (const {id, prediction, correct} of rows) {
        const task = tasks.get(id);
        details.append(node('p', task.question), node('strong', 'Received “' + prediction + '” · Expected “' +
          task.answer + '”', correct ? 'good' : 'warn'));
        if(!correct)details.append(button('Generate similar cases',()=>ui.target(sources.get(id),task.family)));
      }
      details.append(button('Download predictions', () => {
        const lines = rows.map(({id, prediction}) => JSON.stringify({id, prediction})).join('\n');
        modules.delivery.saveBlob(model + '-' + condition + '.jsonl', lines + '\n', 'application/x-ndjson');
      }));
      history.append(details);
    }
  }
  showHistory();
}
