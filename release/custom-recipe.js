function customRecipe(root, onBack = () => go('settings')) {
  const {predicates, ruleOrder, checkRules, ruleFiles} = modules.rules;
  const {preset} = modules.engine;
  const {plan, saveBlob} = modules.delivery;
  const templates = {
    delivery: ['Short, visible route', 'warehouse', [{family:'distance', op:'<=', value:8}, {family:'visibility', op:'yes'}]],
    storage: ['Pallet storage', 'sorting', [{family:'capacity', op:'>=', value:12}, {family:'placement', op:'yes'}]],
    access: ['Robot access', 'inspection', [{family:'route', op:'yes'}, {family:'sizing', op:'>=', value:2}, {family:'visibility', op:'yes'}]]
  };
  const names = Object.fromEntries(Object.entries(templates).map(([key, [name]]) => [key, name]));
  const floors = {warehouse:'Warehouse', inspection:'Inspection', sorting:'Sorting floor', assembly:'Assembly line', blank:'Empty floor'};
  if (draft.spec.world) floors.current = 'Current floor draft';
  const get = key => root.querySelector('#cr' + key);
  const bind = (key, fn) => get(key).onclick = fn;
  let rules, order, index = 0;
  root.innerHTML = heading('Custom floor test', 'Combine conditions into one yes or no question for each floor plan.', btn('crBack','Back','back')) +
    '<div class="cr-layout"><section class="box stack pad" id="crSettings" aria-label="Test settings">' +
      pair(select('crTemplate','Start with',names,'delivery'), select('crFloor','Floor plan',floors,'warehouse')) +
      '<div class="rule"><div class="row"><h2>Conditions</h2>'+btn('crAdd','Add condition','plus','ghost green')+'</div>' +
      '<div id="crRules"></div></div>' + field('How many must pass?', '<select id="crMinimum"></select>') +
      select('crVariation','Change between plans',{all:'Obstacles, positions and dimensions', walls:'Obstacles only'},'all') +
      pair(input('crCount','Plans',24,1,1000), input('crSeed','Seed','42',null,128)) +
      btn('crGenerate','Generate and verify','play','primary') +
      '<p role="status" class="muted" id="crStatus"></p></section>' +
      '<section class="box stack pad" aria-label="Test preview"><div class="row"><h2>Floor plan</h2>' +
      '<div class="line">'+tool('crPrev','Previous plan','back')+'<span id="crPosition"></span>'+tool('crNext','Next plan','next')+'</div></div>' +
      '<div id="crPlan" role="img" aria-label="Floor plan with obstacles, start and goal"></div>' +
      '<div class="row"><details id="crPrompt"><summary>Full question</summary><p></p></details>'+btn('crReveal','Reveal answer')+'</div>' +
      '<div id="crAnswer" class="stack" aria-live="polite" hidden></div>' +
      '<div class="rule stack"><div class="line">'+btn('crPublic','Public questions ZIP','download')+btn('crPrivate','Private audit ZIP','lock')+'</div>' +
      '<small>Share the public ZIP with the model. Keep the answers, test settings and checks in the private ZIP.</small></div>' +
      '</section></div>';
  bind('Back', onBack);
  const settings = get('Settings');
  const choices = (pairs, current) => pairs.map(([value, title]) =>
    '<option value="'+esc(value)+'"'+(value === current ? ' selected' : '')+'>'+esc(title)+'</option>').join('');
  function controls(minimum, focus) {
    get('Rules').innerHTML = rules.map(({family, op, value}, i) => {
      const binary = predicates[family][2], n = i + 1;
      const options = binary ? [['yes','Yes'],['no','No']] : [['<=','At most'],['>=','At least'],['=','Exactly']];
      return '<div class="cr-clause"><select aria-label="Measurement '+n+'">' +
        choices(Object.entries(predicates).map(([id, [name]]) => [id, name]), family) +
        '</select><select class="'+(binary?'cr-binary':'')+'" aria-label="Comparison '+n+'">'+choices(options, op)+'</select>' +
        (binary?'':'<input aria-label="Threshold '+n+'" type="number" min="0" max="1000000" step="any" required value="'+esc(value)+'">') +
        tool('crRemove'+i,'Remove condition '+n,'close')+'</div>';
    }).join('');
    for (const [i, row] of [...get('Rules').children].entries()) {
      const [field, op] = row.querySelectorAll('select'), value = row.querySelector('input');
      field.onchange = () => {
        const family = field.value;
        rules[i] = predicates[family][2] ? {family, op:'yes'} : {family, op:'>=', value:1};
        controls(+get('Minimum').value, i);
        stale();
      };
      op.onchange = () => { rules[i].op = op.value; stale(); };
      if (value) value.oninput = () => rules[i].value = value.valueAsNumber;
      row.querySelector('button').disabled = rules.length === 1;
      bind('Remove'+i, () => {
        rules.splice(i, 1);
        controls(Math.min(rules.length, +get('Minimum').value), Math.min(i, rules.length - 1));
        stale();
      });
    }
    const all = rules.length === 1 ? 'One condition' : rules.length === 2 ? 'Both conditions' : 'All '+rules.length+' conditions';
    get('Minimum').innerHTML = choices(rules.map((_, i) =>
      [i+1, i+1===rules.length ? all : 'At least '+(i+1)+' of '+rules.length]), minimum);
    get('Add').disabled = rules.length >= 12;
    if (focus != null) get('Rules').children[focus].querySelector('select').focus();
  }
  function floor() {
    return get('Floor').value === 'current' ? draft.spec.world : preset(get('Floor').value);
  }
  function show() {
    const row = order?.rows[index];
    get('Plan').innerHTML = plan(row?.world ?? floor());
    get('Position').textContent = row ? (index+1)+' / '+order.rows.length : 'Draft';
    get('Prev').disabled = !row || index === 0;
    get('Next').disabled = !row || index === order.rows.length-1;
    for (const id of ['Public','Private','Reveal']) get(id).disabled = !row;
    get('Prompt').hidden = !row;
    get('Prompt').open = false;
    get('Prompt').querySelector('p').textContent = row?.question ?? '';
    get('Answer').hidden = true;
    get('Answer').replaceChildren();
    get('Reveal').textContent = 'Reveal answer';
    get('Reveal').setAttribute('aria-expanded','false');
  }
  function status(message, error = false) {
    get('Status').textContent = message;
    get('Status').classList.toggle('cr-error',error);
  }
  function stale() {
    order = null;
    show();
    status('Settings changed. Generate again to verify the new test.');
  }
  function generate() {
    try {
      const seed = get('Seed').value.trim();
      if (!seed) throw Error('Enter a seed to reproduce these plans.');
      const batch = ruleOrder({world:floor(), rules, minimum:+get('Minimum').value, seed,
        count:get('Count').valueAsNumber, variation:get('Variation').value === 'all'});
      checkRules(batch);
      index = 0;
      order = batch;
      show();
      status(batch.rows.length+' of '+batch.spec.count+' plans verified. '+batch.rejected.length+' attempts rejected.');
    } catch (e) {
      order = null;
      show();
      status(e.message, true);
    }
  }
  function applyTemplate() {
    const [, layout, initial] = templates[get('Template').value];
    get('Floor').value = layout;
    rules = structuredClone(initial);
    controls(rules.length);
  }
  settings.oninput = stale;
  get('Template').onchange = () => { applyTemplate(); stale(); };
  for (const key of ['Floor','Variation','Minimum']) get(key).onchange = stale;
  bind('Add', () => {
    const minimum = +get('Minimum').value;
    const family = Object.keys(predicates).find(key => !rules.some(r => r.family === key)) ?? 'distance';
    rules.push(predicates[family][2] ? {family, op:'yes'} : {family, op:'>=', value:rules.length});
    controls(minimum === rules.length-1 ? rules.length : minimum, rules.length-1);
    stale();
  });
  bind('Generate', generate);
  bind('Prev', () => { index--; show(); });
  bind('Next', () => { index++; show(); });
  bind('Reveal', () => {
    const row = order.rows[index], reveal = get('Answer').hidden;
    get('Answer').hidden = !reveal;
    get('Reveal').textContent = reveal ? 'Hide answer' : 'Reveal answer';
    get('Reveal').setAttribute('aria-expanded', String(reveal));
    get('Answer').innerHTML = reveal ? '<h3>'+(row.answer==='yes'?'Yes':'No')+' · '+row.results.filter(Boolean).length+
      ' of '+rules.length+' passed</h3>'+rules.map(({family}, i) => '<div class="row"><span>'+esc(predicates[family][0])+
        '</span><strong>'+esc(row.measures[family])+'</strong><span class="pill'+(row.results[i]?'':' hold')+'">'+
        (row.results[i]?'Pass':'Fail')+'</span></div>').join('') : '';
  });
  for (const kind of ['Public','Private']) bind(kind, () => {
    try {
      saveBlob(kind === 'Private' ? 'PRIVATE-floor-audit.zip' : 'Floor-questions.zip', ruleFiles(order, kind.toLowerCase()), 'application/zip');
    } catch (e) { status(e.message, true); }
  });
  applyTemplate();
  generate();
}
