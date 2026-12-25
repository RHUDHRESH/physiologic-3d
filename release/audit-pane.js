function auditView(root, ui) {
  function node(tag, value = '', cls = '') {
    const item = document.createElement(tag);
    if (cls) item.className = 'ap-' + cls;
    item.textContent = value;
    return item;
  }
  const box = cls => node('div', '', cls);
  const pane = document.createElement('div');
  pane.className = 'audit-pane';
  root.replaceChildren(pane);
  function button(label, action, cls) {
    const item = node('button', label, cls);
    item.type = 'button';
    item.onclick = async () => {
      try { await action(); }
      catch (error) { ui.report(error.message); }
    };
    return item;
  }
  function heading(title, detail) {
    const block = box('copy');
    block.append(node('h3', title), node('p', detail));
    return block;
  }
  function meter(value, mark, warn = false) {
    const track = box('track');
    track.setAttribute('aria-hidden', 'true');
    const fill = box(warn ? 'over' : 'fill');
    fill.style.width = value + '%';
    const tick = box('tick');
    tick.style.left = mark + '%';
    track.append(fill, tick);
    return track;
  }
  const family = key => modules.engine.families[key] || key;
  const count = n => n.toLocaleString('en-US');
  const percent = n => n.toFixed(1) + '%';
  return {pane, node, box, button, heading, meter, family, count, percent};
}

function renderChecks(root, entry, ui) {
  const {pane, node, box, button, heading, meter, family, count, percent} = auditView(root, ui);
  const {quality: q, run, spec} = entry;
  const limit = spec.maxMajority ?? 70;
  const passed = q.checks.filter(c => c.pass).length;
  const worst = [...q.families].sort((a, b) => b.percent - a.percent)[0];
  const summary = box('row');
  const title = passed + ' of ' + q.checks.length + ' checks passed';
  if (q.eligible) {
    summary.append(heading(title, 'All release requirements met.'), button('Export dataset', ui.exportData, 'primary'));
  } else if (worst?.total && worst.percent > limit) {
    const reason = family(worst.family) + ' exceeds the answer limit. Rebalancing tries a new run of ' +
      count(spec.count) + ' layouts for this family only.';
    summary.append(heading(title, reason), button('Rebalance', ui.repair, 'primary'));
  } else {
    summary.append(heading(title, 'Export is on hold. Review the failed checks and regenerate the dataset.'));
  }
  pane.append(summary);

  const {previous} = ui;
  if (previous?.quality) {
    const comparison = box('comparison');
    comparison.append(node('strong', 'Compared with ' + previous.name),
      node('span', 'Questions changed from ' + count(previous.quality.total) + ' to ' + count(q.total) + '.'));
    for (const current of q.families) {
      const before = previous.quality.families.find(g => g.family === current.family);
      if (before?.total && current.total) comparison.append(node('span',
        family(current.family) + ' top share ' + percent(before.percent) + ' → ' + percent(current.percent)));
    }
    pane.append(comparison);
  }

  const grid = box('grid'), checklist = box('checks'), distribution = box('distribution');
  for (const check of [...q.checks].sort((a, b) => a.pass - b.pass)) {
    const row = box('check');
    const flag = node('span', check.pass ? '✓' : '!', check.pass ? 'pass' : 'fail');
    flag.setAttribute('role', 'img');
    flag.setAttribute('aria-label', check.pass ? 'Passed' : 'Failed');
    row.append(flag, heading(check.name, check.detail));
    checklist.append(row);
  }
  distribution.append(heading('Answer distribution', 'The marker shows the ' + limit + '% limit for the most frequent answer.'));
  for (const group of q.families) {
    const {total, guess, majority, percent: share} = group;
    const line = box('line');
    line.append(node('strong', family(group.family)), node('strong', total ? percent(share) : 'No data', !total || share > limit ? 'warn' : 'good'));
    distribution.append(line);
    if (!total) continue;
    distribution.append(meter(share, limit, share > limit),
      node('p', '“' + guess + '” in ' + count(majority) + ' of ' + count(total) + ' questions'));
  }
  if (worst?.total && q.families.length === 1) {
    const counts = new Map();
    for (const row of run.rows) for (const task of row.tasks) {
      if (task.family === worst.family) counts.set(task.answer, (counts.get(task.answer) || 0) + 1);
    }
    const list = box('answers');
    for (const [answer, n] of [...counts].sort((a, b) => b[1] - a[1])) {
      const line = box('line');
      line.append(node('strong', answer), node('span', count(n) + ' · ' + percent(100 * n / worst.total)));
      list.append(line);
    }
    distribution.append(list);
  }
  grid.append(checklist, distribution);
  pane.append(grid);

  if (q.verified && q.verified === q.total) {
    const test = box('row'), status = node('p');
    status.setAttribute('role', 'status');
    test.append(heading('Verifier test', 'Change one answer in a copy and check that the verifier catches it.'),
      button('Test verifier', () => {
        const copy = structuredClone(run);
        copy.rows.find(row => row.tasks.length).tasks[0].answer = 'deliberately-wrong';
        const result = modules.quality.inspectQuality(copy, spec);
        const caught = !result.eligible && result.verified === q.total - 1;
        status.className = caught ? 'ap-good' : 'ap-warn';
        status.textContent = caught
          ? 'Changed answer rejected. ' + count(result.verified) + ' of ' + count(q.total) + ' answers still match. The original is unchanged.'
          : 'The verifier missed the change. Review the checks before release.';
      }));
    pane.append(test, status);
  }
}

function renderEvaluation(root, entry, ui) {
  const {pane, node, box, button, heading, meter, family, count, percent} = auditView(root, ui);
  const {run, quality, spec} = entry;
  const {audit, saveBlob, plan} = modules.delivery;
  const {parsePredictions, assess} = modules.scoring;
  if (!quality.total || quality.verified !== quality.total) {
    pane.append(heading('Scoring unavailable', 'Generate a dataset with verified answers before importing predictions.'));
    return;
  }
  const scores = entry.scores ??= [];
  const toolbar = box('row'), actions = box('actions'), file = node('input');
  file.type = 'file';
  file.accept = '.jsonl,.ndjson,application/x-ndjson';
  file.hidden = true;
  const template = button('Download template', () => {
    const lines = audit(run).questions.map(({id}) => JSON.stringify({id, prediction: ''}));
    saveBlob('predictions-template.jsonl', lines.join('\n') + '\n', 'application/x-ndjson');
  });
  const upload = button('Import predictions', () => file.click(), 'primary');
  actions.append(template, upload, file);
  toolbar.append(heading('Score predictions', count(quality.total) + ' questions · ' + spec.target + '% accuracy target'), actions);
  const guide = node('details');
  guide.append(node('summary', 'Prediction file format'),
    node('p', 'Fill the blind template with one prediction per ID. Use a number or a short answer. Omitted IDs count as errors.'),
    node('code', JSON.stringify({id: run.rows[0].tasks[0].id, prediction: '…'})),
    node('p', 'JSONL files up to 8 MB. Duplicate IDs, unknown IDs and empty predictions are rejected.'),
    node('p', 'Score history saves up to 120 characters of each wrong prediction with this dataset.'));
  const reference = box('row');
  const baseline = button('Run baseline', () => score(null, 'Majority baseline'));
  reference.append(heading('Majority baseline', 'Uses the most common correct answer in each family to measure label imbalance.'), baseline);
  const status = node('p'), results = box('results');
  status.setAttribute('role', 'status');
  pane.append(toolbar, guide, reference, status, results);

  file.onchange = async () => {
    const selected = file.files[0];
    if (!selected) return;
    file.value = '';
    upload.disabled = true;
    try {
      if (selected.size > 8000000) throw Error('Prediction file exceeds 8 MB.');
      const text = await selected.text();
      if (root.contains(pane)) await score(text, selected.name);
    } catch (error) {
      ui.report(error instanceof SyntaxError ? 'Invalid JSONL. Use one JSON object per line.' : error.message);
    } finally { upload.disabled = false; }
  };

  async function score(text, name) {
    const keys = audit(run).answers;
    const predictions = text === null ? null : parsePredictions(text, keys);
    const groups = assess(keys, predictions);
    const correct = groups.reduce((sum, g) => sum + g.correct, 0);
    const total = keys.length;
    // Persist only error IDs and short prediction previews. The run already holds the keys and plans.
    const errors = groups.flatMap(g => g.wrong.map(({id}) => {
      const value = predictions ? predictions.get(id) : g.guess;
      return [id, value?.length > 120 ? value.slice(0, 120) + '…' : value ?? null];
    }));
    scores.push({name, correct, total, percent: 100 * correct / total, provided: predictions?.size ?? total,
      baseline: !predictions, byFamily: groups.map(({wrong, ...summary}) => summary), errors});
    showScores();
    status.textContent = name + ' scored. ' + count(correct) + ' of ' + count(total) + ' correct.';
    await ui.save();
  }

  function showScores() {
    if (!scores.length) return;
    const header = box('row'), selection = node('select'), report = box('report');
    selection.setAttribute('aria-label', 'Choose a score');
    for (let i = scores.length - 1; i >= 0; i--) {
      const summary = scores[i];
      const option = node('option', (i + 1) + '. ' + summary.name + ' · ' + percent(summary.percent));
      option.value = i;
      selection.append(option);
    }
    selection.onchange = () => showReport(report, scores[selection.value]);
    const options = box('actions');
    options.append(selection, button('Download report', () => {
      const score = scores[selection.value];
      const data = {dataset: entry.id, name: entry.name, target: spec.target, score};
      saveBlob('PRIVATE-score.json', JSON.stringify(data, null, 2), 'application/json');
    }));
    header.append(node('h3', 'Score history'), options);
    results.replaceChildren(header, report);
    selection.onchange();
  }

  function showReport(report, score) {
    const {correct, total, provided, baseline, byFamily, errors} = score;
    const summary = box('summary');
    const met = score.percent >= spec.target;
    summary.append(node('strong', percent(score.percent)),
      heading(baseline ? 'Baseline accuracy' : met ? 'Target met' : 'Below target',
        count(correct) + '/' + count(total) + ' correct · ' + count(provided - correct) + ' wrong · ' + count(total - provided) + ' missing'));
    report.replaceChildren(summary, node('p', 'The marker shows the majority baseline for each family.'));
    for (const group of byFamily) {
      const line = box('line');
      const value = 100 * group.correct / group.total;
      line.append(node('strong', family(group.family)), node('span', count(group.correct) + '/' + count(group.total) + ' · ' + percent(value)));
      report.append(line, meter(value, 100 * group.majority / group.total),
        node('p', 'Always answering “' + group.guess + '” scores ' + percent(100 * group.majority / group.total) + '.'));
    }
    if (errors?.length) reviewErrors(report, errors);
  }

  function reviewErrors(report, errors) {
    const tasks = new Map();
    for (const {world, tasks: items} of run.rows) for (const task of items) tasks.set(task.id, {world, task});
    const toolbar = box('row'), counter = node('h3'), controls = box('actions'), caseView = box('case');
    caseView.setAttribute('aria-live', 'polite');
    let index = 0;
    const back = button('Previous', () => show(--index));
    const next = button('Next', () => show(++index));
    controls.append(back, next);
    toolbar.append(counter, controls);
    report.append(toolbar, caseView);
    function show(i) {
      back.disabled = i === 0;
      next.disabled = i === errors.length - 1;
      counter.textContent = 'Error ' + count(i + 1) + ' of ' + count(errors.length);
      const [id, prediction] = errors[i];
      const {task, world} = tasks.get(id);
      const image = node('img');
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(plan(world));
      image.alt = 'Plan for question ' + id;
      const info = box('info');
      info.append(node('p', family(task.family) + ' · ' + id), node('strong', task.question),
        node('div', 'Expected “' + task.answer + '”', 'good'),
        node('div', prediction === null ? 'Missing prediction' : 'Received “' + prediction + '”', 'warn'),
        button('Generate similar tasks', () => ui.target(world, task.family)));
      caseView.replaceChildren(image, info);
    }
    show(index);
  }
  showScores();
}
