// A "yes" for collision means the arm touched the post. Count that as a failed move.
function armOrderPass(row) {
  return row.answer === (row.meta.family === 'collision' ? 'NO' : 'YES');
}

function armMeasurementsCSV(rows) {
  const header = [
    'id','family','reference_answer','check_passed','seed','sample_count',
    'part_x_mm','part_y_mm','part_depth_mm','part_width_mm','tool_yaw_deg',
    'post_x_mm','post_y_mm','post_radius_mm','upper_arm_mm','forearm_mm',
    'link_width_mm','vertical_stroke_mm','gripper_mm',
    'start_shoulder_deg','start_elbow_deg','start_wrist_deg',
    'goal_shoulder_deg','goal_elbow_deg','goal_wrist_deg',
    'shoulder_limit_deg','elbow_limit_deg','wrist_limit_deg',
    'radial_margin_mm','vertical_margin_mm','grip_margin_mm',
    'shoulder_margin_deg','elbow_margin_deg','wrist_margin_deg',
    'post_clearance_mm','closest_step','closest_link'
  ];
  const angles = q => [q.shoulder,q.elbow,q.wrist];
  // Only generated IDs, enum values and numeric measurements are included.
  const records = rows.map(row => {
    const {seed,machine:s,target:t,partWidth,yaw,fixture:f,start,goal,check} = row.meta;
    const {margins:m,closest} = check;
    return [
      row.id,row.meta.family,row.answer,Number(armOrderPass(row)),seed,s.samples,
      t.x,t.y,t.z,partWidth,yaw,f.x,f.y,s.fixtureRadius,s.link1,s.link2,
      s.thickness,s.stroke,s.grip,...angles(start),...angles(goal),...angles(s),
      m.radial,m.vertical,m.grip,...angles(m),m.fixture,closest.sample,closest.link
    ].join(',');
  });
  return [header.join(','),...records].join('\r\n')+'\r\n';
}

function armOrderReport(root, {spec,rows,stats}) {
  const request = spec.request;
  if (!request || !rows.length) { root.hidden=true; return; }
  root.hidden=false;
  const subjects = {
    pick:'Full pick', reach:'Reach', grip:'Gripper fit', limits:'Joint angles', collision:'Post clearance'
  };
  const modes = {
    any:'All outcomes',balanced:'Balanced outcomes',pass:'Passes only',fail:'Failures only',
    post:'Post contact',reach:'Out of reach',grip:'Part too wide',limits:'Joint limit exceeded',
    close:'Within '+request.margin+' mm of post contact'
  };
  const labels = {
    x:['Part X',m=>m.target.x], y:['Part Y',m=>m.target.y], z:['Part depth',m=>m.target.z],
    partWidth:['Part width',m=>m.partWidth], postX:['Post X',m=>m.fixture.x],
    postY:['Post Y',m=>m.fixture.y], yaw:['Tool angle',m=>m.yaw]
  };
  const counts = Object.entries(subjects).map(([key,label])=>{
    const tests = rows.filter(r=>r.meta.family===key);
    if (!tests.length) return '';
    const passed = tests.filter(armOrderPass).length;
    return `<tr><th scope="row">${label}</th><td class="aoBar"><span><i style="width:${passed*100/tests.length}%"></i></span></td>
      <td>${passed}</td><td>${tests.length-passed}</td></tr>`;
  }).join('');
  const fmt = v=>String(+v.toFixed(3));
  const interval = (lo,hi)=>fmt(lo)===fmt(hi)?fmt(lo):fmt(lo)+' to '+fmt(hi);
  const ranges = Object.entries(request.ranges||{}).map(([key,{min,max}])=>{
    const [label,read] = labels[key];
    const data = rows.map(r=>{
      const value = read(r.meta);
      return key==='yaw' && value===-180 && max===180 && min>-180 ? 180 : value;
    });
    return `<tr><th scope="row">${label} (${key==='yaw'?'°':'mm'})</th>
      <td>${interval(min,max)}</td><td>${interval(Math.min(...data),Math.max(...data))}</td></tr>`;
  }).join('');
  const reasons = {overlap:'part overlaps post',duplicate:'duplicate scene',outcome:'outside requested mix'};
  const skipped = Object.entries(stats?.reasons||{}).filter(([,n])=>n>0)
    .map(([key,n])=>n.toLocaleString()+' '+(reasons[key]||esc(key))).join(' · ');
  root.innerHTML = `<section class="aoReport" aria-label="Generation report">
    <div class="aoTop">
      <div><h2>${rows.length} of ${spec.count} tests delivered</h2>
        <p>${modes[request.mode||'any']}${stats?' · '+stats.attempted.toLocaleString()+' candidates · '+stats.rejected.toLocaleString()+' rejected':''}</p>
      </div>
      <div class="aoFiles">${btn('armMeasurements','Measurements CSV','download')}${btn('armRecipeDownload','Recipe JSON','download')}</div>
    </div>
    <div class="aoTables">
      <table aria-label="Geometric outcomes by test">
        <thead><tr><th colspan="2">Geometry checks</th><th>Passed</th><th>Failed</th></tr></thead>
        <tbody>${counts}</tbody>
      </table>
      ${ranges?`<table aria-label="Requested and measured ranges"><thead><tr><th>Measurement</th><th>Requested</th><th>Observed</th></tr></thead><tbody>${ranges}</tbody></table>`:''}
    </div>
    ${skipped?'<p>Rejected candidates · '+skipped+'</p>':''}
    <p>Passes reflect the selected geometry check. Keep both downloads private. The CSV includes answers and the recipe reveals the selection rules.</p>
  </section>`;
  const prefix = 'PRIVATE-arm-'+spec.seed;
  root.querySelector('#armMeasurements').onclick = ()=>
    saveBlob(prefix+'-measurements.csv',armMeasurementsCSV(rows),'text/csv;charset=utf-8');
  root.querySelector('#armRecipeDownload').onclick = ()=>
    saveBlob(prefix+'-recipe.json',JSON.stringify(spec,null,2)+'\n','application/json');
}
