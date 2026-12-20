const armChecks = {
  radial: 'Horizontal reach', vertical: 'Vertical travel', shoulder: 'Shoulder',
  elbow: 'Elbow', wrist: 'Wrist', grip: 'Jaw opening', fixture: 'Fixture contact'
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
      const contact = margins.fixture === 0 ? 'touches the fixture' : `overlaps the fixture by ${by}`;
      reasons.push(`Link ${closest.link} ${contact} at pose ${closest.sample} of ${machine.samples}.`);
    } else {
      const when = Math.abs(start[key]) > Math.abs(goal[key]) ? 'the start' : 'the goal';
      reasons.push(`The ${key} exceeds its ±${machine[key]}° limit by ${by} at ${when}.`);
    }
  }
  if (reasons.length) return 'Pick failed. ' + reasons.join(' ');
  return `Pick feasible. The jaws have ${armMeasure('grip', margins.grip)} to spare. The smallest sampled gap to the fixture is ${armMeasure('fixture', margins.fixture)} at pose ${closest.sample} of ${machine.samples}.`;
}

function armResults(root, run, chooseRow) {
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
  root.innerHTML = `<section class="arReport" aria-label="Modeled pick feasibility">
    <div class="arSummary"><h2>Pick feasibility</h2>
      <span><b>${total - failed}</b> feasible</span><span><b>${failed}</b> failed</span>
    </div>
    ${failed ? `<p>Choose a cause to open the pick with the largest shortfall.${overlap ? ' Some picks fail more than one check.' : ''}</p>
      <div class="arList"><div class="arHead"><span>Cause</span><span></span><span>Picks</span><span>Worst gap</span></div>${bars}</div>`
      : '<p>All picks meet the reach, joint and jaw limits and clear the fixture at each sampled pose.</p>'}
    <small>Planar model · ${run.spec.samples} poses per path. Contact between poses can go undetected.</small>
  </section>`;
  for (const button of root.querySelectorAll('[data-pick]')) {
    button.onclick = () => chooseRow(Number(button.dataset.pick));
  }
}
