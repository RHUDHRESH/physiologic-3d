function renderExplorer(root, entry, ui) {
  const engine = typeof modules === 'undefined' ? null : modules.engine
  const names = engine?.families ?? {
    route: 'Reachability', distance: 'Shortest distance', sizing: 'Robot clearance',
    visibility: 'Line of sight', capacity: 'Pallet capacity', groups: 'Obstacle groups',
    placement: 'Pallet fit'
  }
  const number = n => n.toLocaleString('en-US')
  const reviews = new Map()
  const storageKey = 'physiologic:reviews:v1:' + entry.id
  const labels = ['Unreviewed', 'Approved', 'Flagged']
  // Keep a session copy for browsers where file:// storage is unavailable or full.
  const session = renderExplorer.session ??= new Map()
  try {
    const saved = session.get(storageKey) ?? localStorage.getItem(storageKey)
    for (const [id, value] of JSON.parse(saved || '[]')) {
      if (value === 'Approved' || value === 'Flagged') reviews.set(id, value)
    }
  } catch {
    ui.report('Saved reviews could not be loaded. Export your reviews before leaving.')
  }

  function summary(task, world) {
    const robot = world.robot + '×' + world.robot
    const pallet = world.pallet?.join('×')
    switch (task.family) {
      case 'route': return 'Can the ' + robot + ' robot reach the goal?'
      case 'distance': return 'How far must the ' + robot + ' robot travel on the shortest route?'
      case 'sizing': return 'What is the largest square robot that can reach the goal?'
      case 'visibility': return 'Is the line of sight from start to goal clear?'
      case 'capacity': return 'How many fixed ' + pallet + ' pallet slots are clear?'
      case 'groups': return 'How many edge-connected groups of obstacles are there?'
      case 'placement': return 'Can a ' + pallet + ' pallet fit at the goal?'
      default: return task.question.split(/(?<=\?)/)[0]
    }
  }

  const records = []
  const pairs = new Map()
  const recheck = entry.quality?.verified < entry.quality?.total && engine?.tasks
  for (const row of entry.run.rows) {
    // A changed key can fail the final audit even with the original verified bit.
    let gold
    if (recheck) {
      try { gold = engine.tasks(row.world) } catch { gold = [] }
    }
    for (const task of row.tasks) {
      const index = records.length
      const family = names[task.family] ?? task.family
      const title = summary(task, row.world)
      const verified = task.verified === true && (!gold || gold.some(t =>
        t.verified && t.family === task.family && t.question === task.question && t.answer === task.answer))
      const search = [task.id, row.id, row.pairId, task.family, family, title, task.question].join(' ').toLowerCase().replaceAll('×', 'x')
      const record = {index, row, task, family, title, verified, search}
      records.push(record)
      if (row.pairId) {
        if (!pairs.has(row.pairId)) pairs.set(row.pairId, [])
        pairs.get(row.pairId).push(record)
      }
    }
  }

  // Keep styles local when the workspace reuses this pane for other tabs.
  const pane = root
  root = document.createElement('div')
  root.className = 'explorer'
  pane.replaceChildren(root)
  root.innerHTML = `
    <div class="ex-tools">
      <label class="ex-search">
        <svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></svg>
        <input type="search" placeholder="Search questions or IDs" aria-label="Search questions or IDs">
      </label>
      <select class="ex-family" aria-label="Question family"><option value="">All families</option></select>
      <select class="ex-verification" aria-label="Verification">
        <option value="">All checks</option><option>Verified</option><option>Disputed</option>
      </select>
      <select class="ex-review" aria-label="Review status"><option value="">All reviews</option></select>
      <div class="ex-switch ex-mode" role="group" aria-label="Scene rendering">
        <button type="button" aria-label="Engineering view" aria-pressed="true" title="Engineering view">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/></svg>3D view
        </button>
        <button type="button" aria-label="Model input" aria-pressed="false" title="Exact plan shown to the model">Model input</button>
      </div>
      <div class="ex-switch ex-layout" role="group" aria-label="Display">
        <button type="button" aria-label="Gallery view" aria-pressed="true" title="Gallery view">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z"/></svg>
        </button>
        <button type="button" aria-label="Table view" aria-pressed="false" title="Table view">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 4h18v16H3zM3 9h18M3 14h18M9 4v16"/></svg>
        </button>
      </div>
    </div>
    <div class="ex-sheet">
      <div class="ex-info">
        <span class="ex-count" role="status"></span>
        <div class="ex-density" role="group" aria-label="Filter by obstacle count">
          <span>Obstacles</span><div class="ex-bars"></div>
          <button class="ex-clear" type="button" hidden aria-label="Clear obstacle filter"></button>
        </div>
        <label class="ex-toggle"><input type="checkbox"> Show key</label>
        <button type="button" class="ex-export" title="Export all approved and flagged questions in this dataset without answers">
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>
          Export reviews CSV
        </button>
      </div>
      <table aria-label="Dataset questions">
        <thead><tr>
          <th scope="col">Question</th><th scope="col">Family</th><th scope="col">Check</th>
          <th scope="col" hidden>Key</th><th scope="col">Review</th>
        </tr></thead>
        <tbody></tbody>
      </table>
      <div class="ex-empty" hidden>
        <p></p><button type="button">Clear filters</button>
      </div>
      <div class="ex-pages">
        <label><span></span> <select aria-label="Rows per page"><option>12</option><option>24</option><option>48</option></select></label>
        <span class="ex-range"></span>
        <button type="button" aria-label="Previous page"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
        <button type="button" aria-label="Next page"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>
      </div>
    </div>
    <dialog class="ex-comparison" aria-label="Counterfactual pair">
      <div class="ex-pair-head"><h2>Counterfactual pair</h2><button type="button">Close</button></div>
      <p></p>
      <div class="ex-pair-scenes"></div>
      <div class="ex-pair-actions"><button type="button"></button><label><input type="checkbox"> Show key</label></div>
    </dialog>`
  const find = selector => root.querySelector(selector)
  const search = find('input[type=search]')
  const family = find('.ex-family')
  const check = find('.ex-verification')
  const review = find('.ex-review')
  const key = find('.ex-toggle input')
  const [iso, plan] = root.querySelectorAll('.ex-mode button')
  const [grid, list] = root.querySelectorAll('.ex-layout button')
  const clearBar = find('.ex-clear')
  const table = find('table')
  const body = find('tbody')
  const empty = find('.ex-empty')
  const reset = find('.ex-empty button')
  const download = find('.ex-export')
  const size = find('.ex-pages select')
  const [prev, next] = root.querySelectorAll('.ex-pages button')
  for (const id of new Set(records.map(r => r.task.family))) family.add(new Option(names[id] ?? id, id))
  for (const label of labels) review.add(new Option(label, label))

  let page = 0
  let matches = []
  let rows = []
  let gallery = true
  let flat = false
  let selectedBin = null
  const activeTasks = new Map()
  const walls = r => r.row.world.walls.length
  const low = records.reduce((min, r) => Math.min(min, walls(r)), Infinity)
  const high = records.reduce((max, r) => Math.max(max, walls(r)), -Infinity)
  const step = Math.ceil((high - low + 1) / 10)
  const bin = r => Math.floor((walls(r) - low) / step)
  const bars = []
  find('.ex-density').hidden = high <= low
  if (high > low) {
    for (let start = low; start <= high; start += step) {
      const end = Math.min(high, start + step - 1)
      const label = start === end ? String(start) : start + '–' + end
      const button = document.createElement('button')
      const index = bars.length
      button.type = 'button'
      button.onclick = () => {
        selectedBin = selectedBin === index ? null : index
        firstPage()
      }
      find('.ex-bars').append(button)
      bars.push({button, label})
    }
  }
  clearBar.onclick = () => { selectedBin = null; firstPage() }
  function histogram(pool) {
    if (!bars.length) return
    const counts = bars.map(() => 0)
    for (const r of pool) counts[bin(r)]++
    const max = Math.max(1, ...counts)
    bars.forEach(({button, label}, i) => {
      const selected = selectedBin === i
      button.disabled = !counts[i] && !selected
      button.setAttribute('aria-pressed', selected)
      button.title = label + ' obstacle cells · ' + number(counts[i]) + ' questions'
      button.setAttribute('aria-label', button.title)
      button.style.setProperty('--height', Math.max(2, counts[i] / max * 25) + 'px')
      if (selected) clearBar.textContent = label + ' ×'
    })
    clearBar.hidden = selectedBin === null
  }
  const status = record => record.verified ? 'Verified' : 'Disputed'
  function filter() {
    const query = search.value.trim().toLowerCase().replaceAll('×', 'x')
    const pool = records.filter(record =>
      (!family.value || record.task.family === family.value) &&
      (!check.value || status(record) === check.value) &&
      (!review.value || (reviews.get(record.task.id) || labels[0]) === review.value) &&
      record.search.includes(query))
    histogram(pool)
    matches = selectedBin === null ? pool : pool.filter(r => bin(r) === selectedBin)
    rows = []
    // Multi-task runs share a world across questions. Keep the original
    // record index for the inspector and the individual task ID for reviews.
    for (const r of matches) {
      const last = rows[rows.length - 1]
      if (gallery && last?.[0].row === r.row) last.push(r)
      else rows.push([r])
    }
    paint()
  }

  function updateCount() {
    const count = records.reduce((n, r) => n + Number(reviews.has(r.task.id)), 0)
    const filtered = matches.length === records.length ? '' : ' of ' + number(records.length)
    find('.ex-count').textContent = number(matches.length) + filtered +
      (records.length === 1 ? ' question' : ' questions') + ' · ' + number(count) + ' reviewed'
    download.disabled = !count
  }

  function annotate(id, control, offset) {
    if (control.value === labels[0]) reviews.delete(id)
    else reviews.set(id, control.value)
    const data = JSON.stringify([...reviews])
    session.set(storageKey, data)
    try {
      if (reviews.size) localStorage.setItem(storageKey, data)
      else localStorage.removeItem(storageKey)
      session.delete(storageKey)
    } catch {
      ui.report('Reviews are saved for this session only. Export the CSV before closing.')
    }
    if (review.value) {
      filter()
      const adjacent = body.rows[Math.min(offset, body.rows.length - 1)]
      const target = adjacent ? adjacent.querySelector('[data-review]') : reset
      target.focus()
    } else {
      control.dataset.review = control.value
      updateCount()
    }
  }

  // Isolated images keep gradient and crate IDs local to each SVG.
  function preview(row, exact) {
    const svg = exact ? ui.plan(row.world) : ui.scene(row.world)
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  }

  function compare(pair) {
    const dialog = find('.ex-comparison')
    const scenes = find('.ex-pair-scenes')
    const toggle = find('.ex-pair-actions button')
    const reveal = find('.ex-pair-actions input')
    const cell = pair[0].row.cell
    let exact = flat
    reveal.checked = key.checked
    find('.ex-comparison p').textContent = pair[0].title + (cell ? ' Changed cell (' + cell.join(', ') + ').' : '')
    find('.ex-pair-head button').onclick = () => dialog.close()
    function draw() {
      toggle.textContent = exact ? 'Show 3D view' : 'Show model input'
      scenes.replaceChildren()
      pair.forEach((r, i) => {
        const open = document.createElement('button')
        open.type = 'button'
        open.innerHTML = '<strong></strong><img alt=""><span></span>'
        open.querySelector('strong').textContent = (i ? 'Edited' : 'Original') + ' · Question ' + number(r.index + 1)
        open.querySelector('img').src = preview(r.row, exact)
        open.querySelector('span').textContent = number(walls(r)) + ' obstacle cells' +
          (reveal.checked ? ' · Key ' + r.task.answer : '')
        open.onclick = () => { dialog.close(); ui.inspect(r.index) }
        scenes.append(open)
      })
    }
    toggle.onclick = () => { exact = !exact; draw() }
    reveal.onchange = draw
    draw()
    dialog.showModal()
  }

  function paint() {
    const limit = Number(size.value)
    page = Math.max(0, Math.min(page, Math.ceil(rows.length / limit) - 1))
    const start = limit * page
    const end = Math.min(start + limit, rows.length)
    prev.disabled = page === 0
    next.disabled = end === rows.length
    grid.setAttribute('aria-pressed', gallery)
    list.setAttribute('aria-pressed', !gallery)
    iso.setAttribute('aria-pressed', !flat)
    plan.setAttribute('aria-pressed', flat)
    find('.ex-range').textContent = number(start + 1) + '–' + number(end) + ' of ' + number(rows.length)
    find('.ex-pages label span').textContent = gallery ? 'Layouts per page' : 'Rows per page'
    root.classList.toggle('ex-gallery', gallery)
    root.classList.toggle('ex-flat', flat)
    table.hidden = find('.ex-pages').hidden = !matches.length
    table.classList.toggle('ex-with-key', key.checked)
    table.tHead.rows[0].cells[3].hidden = !key.checked
    empty.hidden = !!matches.length
    reset.hidden = !records.length
    find('.ex-empty p').textContent = records.length ? 'No questions match these filters.' : 'This dataset has no questions.'
    updateCount()
    body.replaceChildren()
    const scenes = new Map()
    for (const group of rows.slice(start, end)) {
      const record = group.find(r => activeTasks.get(r.row) === r.index) || group[0]
      const {task, row, index, title} = record
      const tr = body.insertRow()
      const cell = tr.insertCell()
      const open = document.createElement('button')
      open.type = 'button'
      open.className = 'ex-open'
      open.setAttribute('aria-haspopup', 'dialog')
      open.title = task.question
      open.innerHTML = '<span class="ex-art"><img alt=""><span></span></span><span class="ex-copy"><span></span><small></small></span>'
      if (!scenes.has(row)) scenes.set(row, preview(row, flat))
      open.querySelector('img').src = scenes.get(row)
      open.querySelector('.ex-art span').textContent = 'Q' + String(index + 1).padStart(3, '0')
      open.querySelector('.ex-copy span').textContent = title
      open.querySelector('small').textContent = task.id
      open.onclick = () => ui.inspect(index)
      cell.append(open)
      const type = tr.insertCell()
      if (group.length === 1) type.textContent = record.family
      else {
        const picker = document.createElement('select')
        picker.setAttribute('aria-label', 'Choose question for layout ' + row.id)
        for (const r of group) picker.add(new Option(r.family, r.index))
        picker.value = index
        picker.onchange = () => {
          activeTasks.set(row, Number(picker.value))
          const offset = tr.sectionRowIndex
          paint()
          body.rows[offset].querySelector('select').focus()
        }
        type.append(picker)
      }
      const result = tr.insertCell()
      result.className = record.verified ? 'ex-pass' : 'ex-disputed'
      result.textContent = status(record)
      if (key.checked) {
        const answer = tr.insertCell()
        answer.className = 'ex-answer'
        answer.textContent = task.answer
      }
      const control = document.createElement('select')
      control.setAttribute('aria-label', 'Review question ' + (index + 1))
      for (const value of labels) control.add(new Option(value, value))
      control.dataset.review = control.value = reviews.get(task.id) || labels[0]
      control.onchange = () => annotate(task.id, control, tr.sectionRowIndex)
      const actions = tr.insertCell()
      const pair = pairs.get(row.pairId)
      if (pair?.length === 2) {
        const compareButton = document.createElement('button')
        compareButton.type = 'button'
        compareButton.className = 'ex-compare'
        compareButton.textContent = 'Compare pair'
        compareButton.setAttribute('aria-haspopup', 'dialog')
        compareButton.onclick = () => compare(pair)
        actions.append(compareButton)
      }
      actions.append(control)
    }
  }

  download.onclick = () => {
    const quote = value => {
      const text = String(value)
      const prefix = /^\s*[=+@-]/.test(text) ? "'" : ''
      return '"' + prefix + text.replaceAll('"', '""') + '"'
    }
    const csv = ['dataset_id,task_id,layout_id,family,verification,review']
    for (const r of records) if (reviews.has(r.task.id)) {
      csv.push([entry.id, r.task.id, r.row.id, r.task.family, status(r), reviews.get(r.task.id)].map(quote).join(','))
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv.join('\r\n') + '\r\n'], {type: 'text/csv;charset=utf-8'}))
    a.download = 'reviews-' + String(entry.id).replace(/[^a-zA-Z0-9_-]/g, '_') + '.csv'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  function firstPage() { page = 0; filter() }
  iso.onclick = () => { flat = false; paint() }
  plan.onclick = () => { flat = true; paint() }
  grid.onclick = () => { if (!gallery) { gallery = true; firstPage() } }
  list.onclick = () => { if (gallery) { gallery = false; firstPage() } }
  search.oninput = firstPage
  family.onchange = check.onchange = review.onchange = size.onchange = firstPage
  key.onchange = paint
  reset.onclick = () => {
    search.value = family.value = check.value = review.value = ''
    selectedBin = null
    firstPage()
    search.focus()
  }
  function turn(step) {
    page += step
    paint()
    body.querySelector('button')?.focus()
  }
  prev.onclick = () => turn(-1)
  next.onclick = () => turn(1)
  firstPage()
}
