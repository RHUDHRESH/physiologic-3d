function renderInsights(root, entry, ui) {
  const pane = document.createElement('section')
  pane.className = 'insights'
  root.replaceChildren(pane)
  const records = []
  for (const row of entry.run.rows) {
    for (const task of row.tasks) records.push({index: records.length, task, row})
  }
  if (!records.length) {
    pane.textContent = 'There are no questions to analyze.'
    return
  }
  const number = n => n.toLocaleString('en-US')
  const pct = (n, d) => d ? Number((100 * n / d).toFixed(1)) + '%' : '–'
  const families = modules.engine.families
  const verified = entry.quality?.verified === records.length
  const scores = (entry.scores || []).filter(s => s.total === records.length &&
    Array.isArray(s.errors) && s.errors.length === s.total - s.correct)
  // Live samples use the first N public IDs in delivery order. A stopped
  // sample counts missing requests, never questions outside that sample.
  const samples = entry.modelRuns || []
  if (samples.length) {
    const sorted = [...records].sort((a, b) => a.task.id < b.task.id ? -1 : a.task.id > b.task.id ? 1 : 0)
    for (const sample of samples) {
      const items = sorted.slice(0, sample.requested)
      if (!items.length || !sample.rows.every((row, i) => row.id === items[i]?.task.id)) continue
      const errors = []
      items.forEach(({task}, i) => {
        const row = sample.rows[i]
        if (!row?.correct) errors.push([task.id, row?.prediction ?? null])
      })
      scores.push({name: sample.model + ' · ' + sample.condition + ' sample (' + items.length + ')', items, errors})
    }
  }
  pane.innerHTML = `
    <div class="in-options">
      <select aria-label="Analysis source" class="in-source"><option value="">Dataset coverage</option></select>
      <select aria-label="Analyze question family" class="in-family"><option value="">All families</option></select>
      <span class="in-count" role="status"></span>
    </div>
    <div class="in-body">
      <section class="in-map">
        <h2></h2><p></p>
        <div class="in-scroll"><div class="in-matrix" role="group" aria-label="Obstacle coordinates"></div></div>
        <div class="in-legend"><span>0%</span><i></i><span>100%</span><span>Unobserved</span></div>
        <div class="in-readout"></div>
      </section>
      <div class="in-side">
        <section class="in-outcomes">
          <h2></h2>
          <div class="in-summary"><div class="in-ring"><strong></strong><small></small></div><div class="in-totals"></div></div>
          <p></p>
        </section>
        <section class="in-hist"><h2></h2><div class="in-rows"></div></section>
      </div>
    </div>`
  const find = selector => pane.querySelector(selector)
  const source = find('.in-source')
  const family = find('.in-family')
  const matrix = find('.in-matrix')
  let population = records
  scores.forEach((s, i) => source.add(new Option((i + 1) + '. ' + s.name, i)))
  if (scores.length) source.value = scores.length - 1
  if (verified && !scores.some(s => s.baseline)) source.add(new Option('Majority baseline', 'baseline'))
  source.hidden = source.length === 1
  let baseline
  function errorsForSource() {
    if (!source.value) return null
    if (source.value !== 'baseline') return new Map(scores[source.value].errors)
    if (!baseline) {
      const groups = modules.scoring.assess(records.map(r => r.task))
      baseline = new Map(groups.flatMap(g => g.wrong.map(t => [t.id, g.guess])))
    }
    return baseline
  }

  function outcomes(items, errors) {
    const total = items.length
    const layouts = new Set(items.map(r => r.row))
    const {width, height} = items[0].row.world
    const fromBaseline = source.value === 'baseline' || scores[source.value]?.baseline
    let good, wrong, omitted, denominator, label, breakdown, description
    if (errors) {
      wrong = omitted = 0
      for (const {task} of items) {
        if (errors.get(task.id) === null) omitted++
        else if (errors.has(task.id)) wrong++
      }
      good = total - wrong - omitted
      denominator = total
      label = 'Accuracy'
      breakdown = [['Correct', good], ['Wrong', wrong], ['Missing', omitted]]
      description = fromBaseline ? 'The baseline always picks the most frequent answer in each family.' :
        pct(total - omitted, total) + ' of questions received a prediction. Missing predictions count as errors.'
    } else {
      const cells = new Set()
      for (const {world} of layouts) for (const [x, y] of world.walls) cells.add(y * width + x)
      denominator = width * height
      good = cells.size
      wrong = 0
      label = 'Coverage'
      breakdown = [['Observed cells', good], ['Open throughout', denominator - good]]
      description = 'Share of grid positions occupied by an obstacle at least once across ' +
        number(layouts.size) + (layouts.size === 1 ? ' layout.' : ' layouts.')
    }
    find('.in-outcomes h2').textContent = errors ? (fromBaseline ? 'Baseline results' : 'Prediction results') : 'Obstacle coverage'
    find('.in-ring strong').textContent = pct(good, denominator)
    find('.in-ring small').textContent = label
    find('.in-ring').style.setProperty('--good', good / denominator * 100 + '%')
    find('.in-ring').style.setProperty('--answered', (good + wrong) / denominator * 100 + '%')
    const totals = find('.in-totals')
    totals.replaceChildren()
    for (const [name, value] of breakdown) {
      const line = document.createElement('div')
      const valueLabel = document.createElement('strong')
      valueLabel.textContent = number(value)
      line.append(name, valueLabel)
      totals.append(line)
    }
    find('.in-outcomes p').textContent = description
  }

  function distribution(items, errors) {
    const groupFamilies = !family.value && !family.hidden
    const groups = new Map()
    for (const r of items) {
      const key = groupFamilies ? r.task.family : r.task.answer
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(r)
    }
    find('.in-hist h2').textContent = groupFamilies ? (errors ? 'Error rate by family' : 'Questions by family') :
      (verified ? 'Reference answers' : 'Recorded answers')
    const list = find('.in-rows')
    list.replaceChildren()
    list.style.setProperty('--tone', errors && groupFamilies ? 'var(--warm)' : 'var(--cool)')
    for (const [key, group] of [...groups].sort((a, b) => b[1].length - a[1].length)) {
      const rate = errors && groupFamilies
      const n = rate ? group.filter(r => errors.has(r.task.id)).length : group.length
      const d = rate ? group.length : items.length
      const button = document.createElement('button')
      button.type = 'button'
      button.innerHTML = '<span></span><strong></strong><i></i>'
      button.querySelector('span').textContent = groupFamilies ? families[key] || key : key
      button.querySelector('strong').textContent = number(n) + (rate ? '/' + number(d) : '') + ' · ' + pct(n, d)
      button.querySelector('i').style.setProperty('--fill', n / d * 100 + '%')
      button.title = groupFamilies ? 'Filter by family' : 'Inspect an example'
      button.onclick = () => {
        if (groupFamilies) { family.value = key; draw(); family.focus() }
        else ui.inspect((group.find(r => errors?.has(r.task.id)) || group[0]).index)
      }
      list.append(button)
    }
  }

  function heatmap(items, errors) {
    const {width, height} = items[0].row.world
    const cells = Array.from({length: width * height}, () => ({count: 0, failed: 0}))
    // Every task contributes once to each occupied coordinate. Retain only
    // one example index per cell, preferring an error when one exists.
    for (const r of items) {
      const failed = errors?.has(r.task.id)
      for (const [x, y] of r.row.world.walls) {
        const cell = cells[y * width + x]
        if (!cell.count || (failed && !cell.failed)) cell.index = r.index
        cell.count++
        if (failed) cell.failed++
      }
    }
    pane.classList.toggle('in-scored', !!errors)
    find('.in-map h2').textContent = errors ? 'Error rate by obstacle position' : 'Obstacle frequency'
    find('.in-map p').textContent = errors ?
      'Each cell shows the error rate among questions with an obstacle there. Select a cell to inspect an example.' :
      'Each cell shows how often an obstacle appears there across the selected questions. Select a cell to inspect a layout.'
    matrix.replaceChildren()
    matrix.style.setProperty('--cols', width)
    matrix.style.maxWidth = 24 + width * Math.min(48, Math.max(22, 366 / height)) + 'px'
    matrix.style.minWidth = 24 + width * 20 + 'px'
    const label = value => {
      const span = document.createElement('span')
      span.textContent = value
      matrix.append(span)
    }
    label('')
    for (let x = 0; x < width; x++) label(x)
    const readout = find('.in-readout')
    readout.textContent = 'No obstacles in this selection.'
    let peak = -1
    cells.forEach(({count, failed, index}, pos) => {
      const x = pos % width, y = Math.floor(pos / width)
      if (!x) label(y)
      const button = document.createElement('button')
      button.type = 'button'
      matrix.append(button)
      button.disabled = !count
      if (!count) { button.setAttribute('aria-label', '(' + x + ', ' + y + ') unobserved'); return }
      const n = errors ? failed : count
      const d = errors ? count : items.length
      const detail = '(' + x + ', ' + y + ') · ' + number(n) + '/' + number(d) +
        (errors ? ' errors' : ' questions') + ' · ' + pct(n, d)
      const display = () => { readout.textContent = detail }
      if (n / d > peak) { display(); peak = n / d }
      button.style.setProperty('--intensity', (9 + 91 * n / d) + '%')
      button.setAttribute('aria-label', detail + ' · Inspect question ' + number(index + 1))
      button.onfocus = button.onmouseenter = display
      button.onclick = () => { display(); ui.inspect(index) }
    })
  }
  function draw() {
    const items = family.value ? population.filter(r => r.task.family === family.value) : population
    const errors = errorsForSource()
    find('.in-count').textContent = number(items.length) + (items.length === 1 ? ' question' : ' questions')
    outcomes(items, errors)
    distribution(items, errors)
    heatmap(items, errors)
  }
  source.onchange = () => {
    population = scores[source.value]?.items || records
    const familyIds = new Set(population.map(r => r.task.family))
    const current = family.value
    family.length = 1
    for (const id of familyIds) family.add(new Option(families[id] || id, id))
    family.hidden = familyIds.size === 1
    family.value = !family.hidden && familyIds.has(current) ? current : ''
    draw()
  }
  family.onchange = draw
  source.onchange()
}
