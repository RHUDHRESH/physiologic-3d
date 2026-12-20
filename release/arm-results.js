const armChecks = {
  radial: 'Out of reach', vertical: 'Too high or low', shoulder: 'Shoulder limit',
  elbow: 'Elbow limit', wrist: 'Wrist limit', grip: 'Part too wide', fixture: 'Hit the post'
};

function armFailed(key, value) {
  return key === 'fixture' ? value <= 0 : value < 0;
}

function armMeasure(key, value) {
  const n = Math.abs(value);
  const unit = ['shoulder', 'elbow', 'wrist'].includes(key) ? '°' : ' mm';
  return (n && n < .01 ? n.toPrecision(2) : +n.toFixed(2)) + unit;
}

function armReason(row) {
  const {check, start, goal, target, machine} = row.meta;
  const {margins, closest} = check;
  const reasons = [];
  for (const key of Object.keys(armChecks)) {
    if (!armFailed(key, margins[key])) continue;
    const by = armMeasure(key, margins[key]);
    if (key === 'radial') {
      reasons.push(check.radius < check.inner
        ? `The target is ${by} too close to the base.`
        : `The target is ${by} beyond the arm’s reach.`);
    } else if (key === 'vertical') {
      reasons.push(target.z < 0
        ? `The target is ${by} above the top of the stroke.`
        : `The target is ${by} below the bottom of the stroke.`);
    } else if (key === 'grip') {
      reasons.push(`The part is ${by} wider than the open jaws.`);
    } else if (key === 'fixture') {
      const contact = margins.fixture === 0 ? 'touches the post' : `overlaps the post by ${by}`;
      reasons.push(`The ${closest.link === 1 ? 'upper arm' : 'forearm'} ${contact} at step ${closest.sample} of ${machine.samples}.`);
    } else {
      const when = Math.abs(start[key]) > Math.abs(goal[key]) ? 'the start' : 'the goal';
      reasons.push(`The ${key} exceeds its ±${machine[key]}° limit by ${by} at ${when}.`);
    }
  }
  if (reasons.length) return 'Pick failed. ' + reasons.join(' ');
  const fit = margins.grip===0 ? 'The part fits the open gripper exactly.' : `The gripper opens ${armMeasure('grip', margins.grip)} wider than the part.`;
  return `Pick passed. ${fit} The arm comes closest to the post at step ${closest.sample} of ${machine.samples}, with ${armMeasure('fixture', margins.fixture)} to spare.`;
}

function armResults(root, run, chooseRow, editSetup) {
  const total = run.rows.length;
  const groups = Object.entries(armChecks).map(([key, label]) => ({key, label, count: 0}));
  let failed = 0;
  run.rows.forEach(({meta}, index) => {
    let bad = false;
    for (const group of groups) {
      const margin = meta.check.margins[group.key];
      if (!armFailed(group.key, margin)) continue;
      bad = true;
      if (!group.count || margin < group.worst) {
        group.worst = margin;
        group.index = index;
      }
      group.count++;
    }
    if (bad) failed++;
  });
  groups.sort((a,b) => b.count - a.count);
  const bars = groups.filter(group => group.count).map(({key, label, count, worst, index}) => {
    const amount = worst === 0 ? 'Touching' : armMeasure(key, worst);
    const description = `${label}, ${count} of ${total} picks. Open pick ${index + 1} with the largest shortfall, ${amount}.`;
    return `<button type="button" class="arCase" data-pick="${index}" title="${description}" aria-label="${description}">
      <span>${label}</span><span class="arTrack"><i style="width:${count / total * 100}%"></i></span>
      <b>${count}</b><span>${amount}</span><span aria-hidden="true">→</span>
    </button>`;
  }).join('');
  const overlap = groups.reduce((sum,g) => sum + g.count, 0) > failed;
  const passed = total - failed;
  root.innerHTML = `<section class="arReport" aria-label="Pick results">
    <div class="arColumns">
      <div class="arReview">
        <div class="arSummary">
          <h2>Will the pick work?</h2>
          <span><b>${passed}</b> passed</span><span><b>${failed}</b> failed</span>
        </div>
        <div class="arBalance" aria-hidden="true"><i style="width:${passed/total*100}%"></i></div>
        ${failed ? `<div class="arList"><div class="arHead"><span>What went wrong</span><span></span><span>Picks</span><span>Worst miss</span></div>${bars}</div>
          <p>Choose a cause to see the biggest miss.${overlap ? ' Some picks failed more than one check.' : ''}</p>
          <button type="button" class="primary" id="arImprove" aria-expanded="false" aria-controls="arChanges">Try improvements →</button>`
          : '<p>Every pick stays within reach, fits the gripper and clears the post at each step we checked.</p>'}
        <small>We checked ${run.spec.samples} steps per move. Contact between steps can go undetected. These tests measure geometry only.</small>
      </div>
      <div class="arMap"></div>
    </div>
    <div id="arChanges" hidden></div>
  </section>`;
  for (const button of root.querySelectorAll('[data-pick]')) {
    button.onclick = () => chooseRow(Number(button.dataset.pick));
  }
  armPositionMap(root, run, chooseRow);
  if (failed) armImprove(root, run, passed, editSetup);
}

// Use one marker per test. When positions coincide, a grid keeps all tests selectable.
function armPositionMap(root, {rows, spec}, chooseRow) {
  const map = root.querySelector('.arMap');
  const targets = rows.map(r => r.meta.target);
  const xy = p => Math.hypot(p.x, p.y);
  const spatial = rows.length === 1 || new Set(targets.map(p => [p.x,p.y].join(','))).size === rows.length;
  const first = rows[0].meta.fixture;
  const post = rows.every(({meta:m})=>m.fixture.x===first.x&&m.fixture.y===first.y)?first:null;
  const reach = spec.link1 + spec.link2;
  const extent = Math.max(reach, ...targets.map(xy), post ? xy(post)+spec.fixtureRadius : 0);
  const k = 113/extent;
  const cols = Math.ceil(Math.sqrt(rows.length*1.5));
  const pitch = Math.min(36, 318/cols, 218/Math.ceil(rows.length/cols));
  const r = spatial ? (rows.length > 200 ? 3 : 4.4) : Math.min(pitch*.36,8);
  const backdrop = spatial ? `
    <circle cx="180" cy="134" r="${reach*k}" fill="#1d5557" fill-opacity=".3" stroke="#5e9699" stroke-dasharray="4 3"/>
    <circle cx="180" cy="134" r="${Math.abs(spec.link1-spec.link2)*k}" fill="#102731" stroke="#487077"/>
    <path d="M12 134H348M180 10V254" stroke="#528087" stroke-opacity=".55"/>
    <circle cx="180" cy="134" r="6" fill="#99b1bd" stroke="white"/>
    <text x="11" y="20">Top view</text><text x="348" y="20" text-anchor="end">${+reach.toFixed(2)} mm reach</text>
    ${post ? `<circle cx="${180+post.x*k}" cy="${134-post.y*k}" r="${spec.fixtureRadius*k}" fill="#fbc857" stroke="#eed98a"/>` : ''}`
    : '<text x="11" y="20">Test order · positions overlap</text>';
  const points = rows.map(({answer,meta},i) => {
    const x = spatial ? 180+meta.target.x*k : 180+(i%cols-(cols-1)/2)*pitch;
    const y = spatial ? 134-meta.target.y*k : 139+(Math.floor(i/cols)-(Math.ceil(rows.length/cols)-1)/2)*pitch;
    const verdict = answer==='YES'?'passed':'failed';
    const label = `Pick ${i+1} ${verdict} · X ${+meta.target.x.toFixed(1)}, Y ${+meta.target.y.toFixed(1)}, Z down ${+meta.target.z.toFixed(1)} mm`;
    return `<g transform="translate(${x} ${y})" role="button" tabindex="${i?-1:0}" data-marker="${i}" aria-label="${label}">
      <title>${label}</title><circle class="arFocus" r="${r+3}" fill="transparent"/>
      ${answer==='YES' ? `<circle r="${r}" fill="#60e3bf"/>` : `<rect x="-${r}" y="-${r}" width="${r*2}" height="${r*2}" rx=".7" transform="rotate(45)" fill="#ff9c65"/>`}
    </g>`;
  }).join('');
  map.innerHTML = `<svg viewBox="0 0 360 264" role="group" aria-label="Select a pick. Use arrow keys to move between picks and Enter to open a drawing.">
    ${backdrop}${points}</svg>
    <div class="arLegend"><span>● Pass</span><span>◆ Fail</span>${spatial&&post?'<span>● Post</span>':''}<small>Tap a marker to inspect</small></div>`;
  const markers = Array.from(map.querySelectorAll('[data-marker]'));
  let selected = 0;
  root.selectCase = id => {
    const index = rows.findIndex(r => r.id===id);
    if (index<0) return;
    markers[selected].setAttribute('tabindex','-1');
    markers[selected].removeAttribute('aria-current');
    selected=index;
    markers[index].setAttribute('tabindex','0');
    markers[index].setAttribute('aria-current','true');
  };
  markers.forEach((marker,i) => {
    marker.onclick = () => {root.selectCase(rows[i].id);chooseRow(i)};
    marker.onkeydown = e => {
      if (e.key==='Enter'||e.key===' ') {e.preventDefault();marker.onclick();return}
      const delta = {ArrowUp:-1,ArrowDown:1,ArrowLeft:-1,ArrowRight:1}[e.key];
      if (!delta) return;
      e.preventDefault();
      const next = (i+delta+markers.length)%markers.length;
      root.selectCase(rows[next].id);
      markers[next].focus();
    };
  });
}

// One intervention at a time. Skip post locations that would occupy any part.
function armAlternatives({spec:s,rows}) {
  const choices = [];
  if (s.fixture && !s.request?.ranges?.postX && !s.request?.ranges?.postY && rows.some(r => r.meta.check.margins.fixture<=0)) {
    const f = s.fixture, radius = Math.hypot(f.x,f.y);
    const steps = [200,150,100,50];
    for (const d of steps) {
      const x = Math.round(f.x+(radius?f.x/radius:1)*d);
      const y = Math.round(f.y+(radius?f.y/radius:0)*d);
      if (Math.max(Math.abs(x),Math.abs(y))>2000) continue;
      if (rows.some(({meta:m}) => Math.hypot(m.target.x-x,m.target.y-y)<=s.fixtureRadius+m.partWidth/2)) continue;
      choices.push({label:'Move the post farther from the base',detail:`Post center at X ${x} mm, Y ${y} mm.`,patch:{fixture:{x,y}}});
      break;
    }
  }
  const width = Math.min(150,Math.ceil(Math.max(...rows.map(r=>r.meta.partWidth))));
  const depth = Math.min(400,Math.ceil(Math.max(...rows.map(r=>r.meta.target.z))));
  if (width > s.grip) choices.push({label:'Use a wider gripper',detail:`Jaw opening from ${s.grip} to ${width} mm.`,patch:{grip:width}});
  if (depth > s.stroke) choices.push({label:'Use a longer vertical slide',detail:`Downward travel from ${s.stroke} to ${depth} mm.`,patch:{stroke:depth}});
  if (s.link1<600 && rows.some(r=>r.meta.check.radius>r.meta.check.outer)) {
    const length = Math.min(600,Math.ceil(Math.max(...rows.map(r=>r.meta.check.radius))-s.link2));
    choices.push({label:'Use a longer upper arm',detail:`Upper arm from ${s.link1} to ${length} mm.`,patch:{link1:length}});
  }
  const branch = s.branch==='positive'?'negative':'positive';
  choices.push({label:'Bend the elbow the other way',detail:`Use the ${branch} elbow angle at the target.`,patch:{branch}});
  return choices;
}

// A seed alone does not guarantee identical targets after a hardware change.
// Freeze every sampled input and re-check the original before comparing answers.
async function armMatched(run, choices, progress) {
  const {makeArm,verifyArm} = modules.arm;
  const baseline = {patch:{}};
  const {request, ...baseSpec} = run.spec;
  const cases = run.rows.map(({meta:m}) => ({
    ...baseSpec,count:1,start:m.start,target:m.target,fixture:m.fixture,partWidth:m.partWidth,yaw:m.yaw
  }));
  const total = cases.length*(choices.length+1);
  let n=0;
  for (const option of [baseline,...choices]) {
    option.gained = option.lost = 0;
    for (const [i,scene] of cases.entries()) {
      if (n%25===0) {
        if (!progress(n,total)) return false;
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      const next = makeArm({...scene,...option.patch}).rows[0];
      if (!verifyArm(next)) throw Error('The comparison failed its independent check.');
      const changed = run.rows[i].answer!==next.answer;
      if (changed && option===baseline) throw Error('The original answers could not be reproduced with fixed inputs.');
      if (changed && next.answer==='YES') option.gained++;
      else if (changed) option.lost++;
      n++;
    }
    option.delta = option.gained-option.lost;
  }
  choices.sort((a,b)=>b.delta-a.delta);
  return true;
}

function armImprove(root, run, passed, editSetup) {
  const trigger = root.querySelector('#arImprove');
  const panel = root.querySelector('#arChanges');
  const total = run.rows.length;
  let ready = false;
  trigger.onclick = async () => {
    panel.hidden = !panel.hidden;
    trigger.setAttribute('aria-expanded', String(!panel.hidden));
    trigger.textContent = panel.hidden ? 'Show comparisons' : 'Hide comparisons';
    if (panel.hidden) return;
    if (ready) return panel.scrollIntoView({block:'nearest'});
    trigger.disabled = true;
    trigger.textContent = 'Comparing setups…';
    panel.innerHTML = '<p role="status"></p>';
    const choices = armAlternatives(run);
    try {
      const finished = await armMatched(run,choices,(n,all)=>{
        panel.firstChild.textContent = `Rechecking the same positions… ${n} of ${all}`;
        return panel.isConnected;
      });
      if (!finished) return;
      const best = choices[0].delta;
      const message = best>0 ? `${best} more ${best===1?'pick passes':'picks pass'} with one change` : 'None of these changes increased the pass count';
      const bar = (name,count) => `<div class="arCompareBar"><span>${name}</span><div class="arTrack"><i style="width:${count/total*100}%"></i></div><b>${count} / ${total}</b></div>`;
      panel.innerHTML = `<h2>${message}</h2>
        <p>We repeated the same ${total===1?'pick':total+' picks'} for each option, changing one setting at a time. Every answer passed a second geometry check.</p>
        <div class="arOptions">${choices.map(({label,detail,gained,lost,delta},i)=>`
          <div class="arOption">
            <div><h3>${label}</h3><small>${detail}</small></div>
            <div>${bar('Before',passed)}${bar('After',passed+delta)}</div>
            <p>${gained} now pass · ${lost} now fail</p>
            ${editSetup?`<button data-apply="${i}" type="button">Try this setup →</button>`:''}
          </div>`).join('')}</div>
        <small>The original downloads are unchanged. Trying a setup opens the editor. A new batch may use different positions.</small>`;
      for (const el of panel.querySelectorAll('[data-apply]')) {
        el.onclick = () => editSetup({...run.spec,...choices[Number(el.dataset.apply)].patch});
      }
      ready = true;
      if (trigger.getBoundingClientRect().bottom > 0) panel.scrollIntoView({block:'nearest'});
    } catch (error) {
      panel.firstChild.textContent = 'Comparison stopped. '+error.message;
    } finally {
      trigger.disabled = false;
      trigger.textContent = 'Hide comparisons';
    }
  };
}
