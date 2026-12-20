function validationRecord(entry) {
  const {run, spec, id, name, parent, created} = entry
  const report = modules.validation.validateRun(run, spec)
  const recipe = run?.recipe || {}
  const date = new Date(created)
  const source = {
    Dataset: name, 'Run ID': id, 'Parent run': parent || 'Original',
    Generated: Number.isFinite(date.getTime()) ? date.toISOString() : 'Unknown',
    Checked: new Date().toISOString(), Layout: spec?.preset,
    Sampling: recipe.mode, Family: ['multi','variation'].includes(recipe.mode) ? 'All seven' : recipe.family,
    Seed: recipe.seed, 'Requested units': recipe.count, 'Batch size': recipe.batch,
    'Initial edit budget': recipe.editBudget===undefined?'Automatic':recipe.editBudget+' cells',
    'Minimum yield': (spec?.minYield ?? 95) + '%', 'Maximum answer share': (spec?.maxMajority ?? 70) + '%'
  }
  return {...report, source}
}

// A standalone PDF with built-in fonts. Keep the stream ASCII so character
// positions are byte offsets. Escape non-ASCII names and seeds visibly.
function validationPDF(report) {
  const safe = s => String(s).replace(/[^ -~]/gu, c => '\\u{' + c.codePointAt(0).toString(16) + '}')
  const quote = s => safe(s).replace(/[()\\]/g, c => '\\' + c)
  const ink='0.08 0.16 0.19', dim='0.27 0.35 0.39', green='0 0.41 0.32', hold='0.62 0.24 0'
  const pages=[]
  let y
  function line(x,text,size=10,font='F1',color=ink) {
    pages[pages.length-1] += 'BT /'+font+' '+size+' Tf '+color+' rg '+x+' '+y+' Td ('+quote(text)+') Tj ET\n'
  }
  function page() {
    pages.push('0.01 0.43 0.35 rg 0 830 595 12 re f\n')
    y=794
    line(40,'PhysioLogic-3D    /    PRIVATE    /    VALIDATION V'+report.version,10,'F2',green)
    line(476,'Page '+pages.length,10,'F1',dim)
    y=759
    line(40,'Run validation',23,'F2')
    line(450,report.ok?'PASSED':'ON HOLD',14,'F2',report.ok?green:hold)
    y-=25
    line(40,report.worlds+' worlds     /     '+report.matched+' of '+report.questions+' answers matched     /     '+report.plans+' SVG plans matched',11)
    y-=27
  }
  function block(title,body,status) {
    const lines=safe(body).replace(/(\S{84})(?=\S)/g,'$1 ').match(/.{1,84}(?:\s+|$)/g)||[]
    if(y-25-lines.length*13<35) page()
    const check=status!==undefined
    if(check) line(40,status?'PASS':'HOLD',10,'F2',status?green:hold)
    line(check?86:40,title,11,'F2')
    y-=16
    for(const v of lines) { line(40,v,9.7,'F3',dim); y-=13 }
    y-=10
  }
  page()
  block('Run details',Object.entries(report.source).map(([k,v])=>k+' = '+v).join('   /   '))
  for(const c of report.checks) block(c.name,c.detail+(c.pass?'':' Action: '+c.fix),c.pass)
  if(Object.keys(report.byFamily).length) block('Independent answers by family',Object.entries(report.byFamily)
    .map(([key,v])=>modules.engine.families[key]+' '+v.matched+'/'+v.total).join('    |    '))
  block('Method and limits',report.method+' '+report.limits+' Keep the private audit ZIP with this report for the full recipe and worlds.')
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(6+2*i)+' 0 R').join(' ')+'] >>',
    ...['Helvetica','Helvetica-Bold','Courier'].map(font=>'<< /Type /Font /Subtype /Type1 /BaseFont /'+font+' >>')]
  for(const stream of pages) {
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents '+(objects.length+2)+' 0 R >>',
      '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream')
  }
  let pdf='%PDF-1.4\n', table='0000000000 65535 f \n'
  objects.forEach((obj,i)=>{
    table+=String(pdf.length).padStart(10,'0')+' 00000 n \n'
    pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'
  })
  const end=pdf.length
  pdf+='xref\n0 '+(objects.length+1)+'\n'+table+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+end+'\n%%EOF\n'
  return new TextEncoder().encode(pdf)
}

function downloadReport(entry,format='pdf') {
  const report=validationRecord(entry)
  const name='PRIVATE-validation-'+String(entry.id||'run').replace(/[^a-zA-Z0-9_-]/g,'_')
  if(format==='json') modules.delivery.saveBlob(name+'.json',JSON.stringify(report,null,2)+'\n','application/json')
  else modules.delivery.saveBlob(name+'.pdf',validationPDF(report),'application/pdf')
}

function renderValidation(root,entry,ui) {
  const result=validationRecord(entry)
  const {checks,worlds,questions,matched,plans,ok}=result
  const passed=checks.filter(c=>c.pass).length
  const row=c=>'<li><b class="'+(c.pass?'vr-pass':'vr-hold')+'">'+(c.pass?'Pass':'Hold')+'</b><div><h3>'+esc(c.name)+'</h3><p>'+esc(c.detail)+'</p>'+
    (c.pass?'':'<p class="vr-action">'+esc(c.fix)+'</p>')+'</div></li>'
  const families=Object.entries(result.byFamily).map(([key,v])=>'<div><dt>'+esc(modules.engine.families[key])+'</dt><dd>'+v.matched+' / '+v.total+'</dd></div>').join('')
  root.innerHTML='<section class="vr box"><div class="vr-head"><div><h2>Validation report</h2><p>'+
    passed+' of '+checks.length+' checks passed · '+matched+' / '+questions+' answers matched · '+plans+' / '+worlds+' SVG plans matched</p></div>'+
    '<div class="vr-buttons"><button type="button" data-vr="pdf">'+icon('download')+'Download PDF</button><button type="button" data-vr="json">Save JSON</button></div></div>'+
    '<details '+(ok?'':'open')+'><summary>Checks and run details</summary>'+
    '<ul>'+checks.slice().sort((a,b)=>Number(a.pass)-Number(b.pass)).map(row).join('')+'</ul>'+
    (families?'<h3>Answers matched by family</h3><dl>'+families+'</dl>':'')+
    '<h3>Run details</h3><dl>'+Object.entries(result.source).map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+
    '</dl><h3>Method and limits</h3><p>'+esc(result.method)+'</p><p>'+esc(result.limits)+'</p></details><p class="vr-private">For internal review. Keep these reports with the private audit ZIP.</p></section>'
  for(const button of root.querySelectorAll('[data-vr]')) button.onclick=()=>{
    try { downloadReport(entry,button.dataset.vr); ui.report('Private validation report prepared.') }
    catch(e) { ui.report(e.message) }
  }
}
