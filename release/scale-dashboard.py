"""Build a standalone motion benchmark from the paired production reports."""
import json
import sys
from hashlib import sha256
from pathlib import Path
from string import Template


FAMILIES = ('warehouse', 'assembly', 'inspection', 'sorting')
POLICIES = ('direct', 'planned', 'turn-aware')
OUTCOMES = ('success', 'collision', 'timeout')


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def build(root, destination):
    audit = json.loads((root / 'audit.json').read_bytes())
    def read(name):
        data = (root / name).read_bytes()
        check(sha256(data).hexdigest() == audit['inputs'][name], 'Changed audit input ' + name)
        return json.loads(data)
    sim = read('summary.json')
    replay = read('replay/summary.json')
    counts = audit['counts']
    check(counts['accepted'] + counts['quarantine'] == audit['trials'] == sim['trials']
          and audit['engine'] == sim['engine'] and audit['replay'] == replay['code'],
          'Audit and benchmark differ')
    check(sim['layouts'] == replay['layouts'] == 40000 and
          sim['trials'] == replay['episodes'] == 360000 and
          replay['integrations'] == 1080000, 'Incomplete benchmark')
    check(len(sim['hashes']) == replay['parts'] == len(replay['files']) == 400 and
          all(replay['files'][f'{i:03d}']['source'] == h for i, h in enumerate(sim['hashes'])),
          'Reintegration and simulation use different shards')
    held = len(sim['held'])
    verdict = replay['swept_verdict_changes']
    timing = replay['swept_collision_index_changes']
    check(held == verdict + timing == sim['trials'] - sim['verified'] and
          counts.get('swept_verdict', 0) == verdict and counts.get('swept_time', 0) == timing,
          'Inconsistent swept counts')
    matrix = {(r['policy'], r['speed'], r['family']): [r[k] for k in OUTCOMES] for r in sim['matrix']}
    check(len(matrix) == len(sim['matrix']) == 36 and
          all(sum(row) == 10000 and all(type(x) is int and x >= 0 for x in row)
              for row in matrix.values()), 'Invalid heatmap counts')
    totals = [sum(row[i] for row in matrix.values()) for i in range(3)]
    check(totals == [replay['reference_outcomes'].get(k, 0) for k in OUTCOMES],
          'Outcome totals differ')
    rows = []
    for policy in POLICIES:
        for speed in (2, 6, 12):
            rows.append('<tr>')
            if speed == 2:
                rows.append(f'<th scope="rowgroup" rowspan="3">{policy.capitalize()}</th>')
            rows.append(f'<th scope="row">{speed}</th>')
            for family in FAMILIES:
                cell = matrix[policy, speed, family]
                rows.append(f'<td data-counts="{",".join(map(str, cell))}">{cell[0]/100:.2f}%</td>')
            rows.append('</tr>')
        rows.append('</tbody><tbody>')
    results = replay['results']
    check([r['hz'] for r in results] == [100, 200, 400] and
          all(sum(r['outcomes'].values()) == 360000 and 0 <= r['verdict_changes'] <= 360000
              for r in results), 'Invalid integration results')
    maximum = max(1, *(r['verdict_changes'] for r in results))
    bars = []
    for r in results:
        n = r['verdict_changes']
        bars.append(f'<div class="rate"><span>{r["hz"]} Hz</span>'
                    f'<div class="track"><div style="width:{100*n/maximum:.4f}%"></div></div>'
                    f'<b>{n:,}</b></div>')
    jobs = sim['jobs']
    origin = 'Local execution' if jobs == [None] else 'Slurm array'
    if None in jobs and len(jobs) > 1:
        origin = 'Mixed execution'
    base = results[0]
    return PAGE.substitute(
        origin=origin, rows=''.join(rows[:-1]), bars=''.join(bars), totals=','.join(map(str, totals)),
        held=f'{held:,}', timing=f'{timing:,}', verdict=f'{verdict:,}',
        accepted=f'{counts["accepted"]:,}', quarantine=f'{counts["quarantine"]:,}',
        overlap=f'{counts.get("multiple_flags", 0):,}', contacts=f'{counts.get("contact", 0):,}',
        case='<a href="Contact.html">Explore a contact case →</a>' if destination.with_name('Contact.html').is_file() else '',
        samples=f'{sim["samples"]:,}', changes=f'{replay["changes_200_to_400_hz"]:,}',
        stops=f'{base["changed_stop_times"]:,}', peak=f'{base["max_abs_peak_difference_cells_s"]:.4g}',
        delay=f'{base["max_abs_time_difference_s"]*1000:.4g}',
        baseline='passed' if replay['baseline_agrees'] else 'failed')


PAGE = Template('''<!doctype html>
<html lang="en" data-type="software"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="page-type" content="software"><meta name="site-kind" content="software">
<title>Motion controller benchmark · Scale 100×</title>
<style>
*{box-sizing:border-box}
:root{--ink:#102934;--teal:#087563;--line:#d6dcd6;--muted:#52656b;--copper:#d36e30}
body{margin:0;background:#faf9f4;color:var(--ink);font:15px/1.45 "Segoe UI",Arial,sans-serif;font-variant-numeric:tabular-nums}
main{width:92%;max-width:1240px;margin:auto;padding:26px 0}
header,.heading,.rate,.meta{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{padding-bottom:15px;border-bottom:1px solid var(--ink);font-size:14px}
.brand{font-weight:700;display:flex;align-items:center;gap:10px;font-size:17px;letter-spacing:-.4px}
.brand strong{color:var(--teal)}
.meta,.tag{font-weight:650;color:var(--muted);font-size:11px;letter-spacing:1.3px;text-transform:uppercase}
.meta:before{content:"";width:8px;height:8px;background:var(--teal);border-radius:50%}
h1,h2,p{margin:0}
h1{font:normal clamp(36px,4.1vw,62px)/1.06 Georgia,serif;letter-spacing:-.045em}
.intro{padding:26px 0 24px;display:flex;align-items:center;justify-content:space-between;gap:20px}
.intro p{margin-top:10px;color:var(--muted)}
.metrics{display:flex;gap:24px}
.metrics div{border-left:1px solid var(--line);padding-left:20px;white-space:nowrap;color:var(--muted);font-size:13px}
.metrics b{display:block;color:var(--ink);font-size:clamp(25px,2.4vw,36px);letter-spacing:-1.2px;line-height:1.15;margin-bottom:5px}
.grid{display:grid;grid-template-columns:minmax(0,2.15fr) minmax(305px,1fr);gap:3%}
article{padding-top:20px;border-top:1px solid var(--line)}
h2{font-size:23px;letter-spacing:-.7px;line-height:1.2;font-weight:650}
.buttons{display:flex;gap:3px;background:#eceee8;padding:3px;border-radius:7px}
button{font-family:inherit;font-size:13px;font-weight:600;border:0;background:none;color:var(--muted);border-radius:5px;padding:10px 14px;cursor:pointer;transition:background .15s,transform .15s}
button:hover{background:#dddeda;transform:translateY(-1px)}button:active{transform:translateY(1px)}
button[aria-pressed=true]{background:var(--ink);color:white}button:focus-visible{outline:3px solid var(--copper)}
.note,footer{color:var(--muted);font-size:14px}
.note{margin:10px 0}
table{width:100%;border-spacing:3px;font-size:15px}
thead th{font-size:13px;color:var(--muted);height:36px}
th{font-weight:600}
th:first-child{text-align:left}
th[scope=row]{text-align:center;font-size:14px;font-weight:500}
td{text-align:center;width:17%;height:35px;border-radius:3px;font-weight:600;transition:background-color .2s}
tbody+tbody tr:first-child>*{border-top:5px solid #faf9f4}
.legend{display:flex;align-items:center;gap:8px;margin:9px 0;color:var(--muted);font-size:13px}
#ramp{width:100px;height:9px;background:linear-gradient(to right,#edf1ed,var(--teal))}
output{margin-left:auto;font-weight:600;color:var(--ink)}
aside{background:var(--ink);color:#fff;border-radius:8px;padding:28px;align-self:start}
aside .tag{color:#8cd9c7;display:block;margin-bottom:10px}
aside p{font-size:14px;color:#d6e2e4;margin:12px 0}
.rate{margin:20px 0;font-size:14px}
.rate b{text-align:right;width:54px}
.track{flex:1;background:#304852;height:11px}
.track div{height:100%;background:#ec9055}
.audit{border-top:1px solid #49606a;margin-top:25px;padding-top:21px}
.audit h2{font-size:21px}
.audit strong{color:#ffad79}
.audit a{display:inline-block;color:#8cd9c7;text-underline-offset:4px;font-weight:600;font-size:14px}
.audit a:hover{color:#fff}
.audit p:last-child{margin-bottom:0}
footer{border-top:1px solid var(--line);padding-top:15px;margin-top:16px;display:grid;grid-template-columns:repeat(3,1fr);gap:3%}
footer b{color:var(--ink)}
@media(max-width:1080px){.intro{display:block}.metrics{margin-top:20px}.metrics div:first-child{padding:0;border:0}.heading{align-items:start;flex-direction:column}table{font-size:14px}aside{padding:22px}}
@media(max-width:960px){.grid{display:block}aside{margin-top:22px;display:grid;grid-template-columns:1fr 1fr;gap:25px}.audit{margin:0;padding:0;border:0}.heading{flex-direction:row;align-items:center}}
@media(max-width:630px){.meta,.tag{font-size:10px}.brand{font-size:15px}.heading{align-items:start;flex-direction:column}
.metrics{gap:12px;justify-content:space-between}.metrics div{font-size:12px;padding:0;border:0}.metrics b{font-size:clamp(19px,5vw,26px)}
aside,footer{display:block}.audit,footer p+p{margin-top:18px}.buttons{width:100%}button{flex:1;padding:14px 6px}
table{font-size:clamp(10px,2.9vw,14px);border-spacing:2px}thead th{font-size:clamp(9px,2.4vw,13px)}
th[scope=row]{font-size:12px}td{height:38px}.legend{flex-wrap:wrap}output{margin:0 0 0 auto}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
@media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}main{width:100%}aside,table{break-inside:avoid}}
</style></head><body>
<main><header><div class="brand">
<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
<path d="M3 25V12H14V4H25" stroke="#087563" stroke-width="4" fill="none"/>
<path d="M10 18H24V25H10Z" fill="#102934"/><circle cx="24" cy="4" r="4" fill="#d36e30"/></svg>
Scale <strong>100×</strong></div><span class="meta">$origin</span></header>
<div class="intro"><div><h1>Motion controller benchmark</h1>
<p>Each layout tested three controllers at three speed limits in simulation.</p></div>
<div class="metrics"><div><b>40,000</b>Layouts</div><div><b>360,000</b>Trials</div><div><b>1,080,000</b>Integrations</div></div></div>
<div class="grid"><article>
<div class="heading"><h2>Trial outcomes</h2><div class="buttons" role="group" aria-label="Outcome">
<button aria-pressed="true">Success</button><button>Collisions</button><button>Timeouts</button></div></div>
<p class="note">Each cell includes all 10,000 MuJoCo trials in that group, including trials held for review.</p>
<table aria-label="Outcome rates by controller, speed limit in cells per second and layout family">
<thead><tr><th>Controller</th><th>Cells/s</th><th>Warehouse</th><th>Assembly</th><th>Inspection</th><th>Sorting</th></tr></thead>
<tbody>$rows</tbody></table>
<div class="legend">0% <span id="ramp"></span> 100% <output aria-live="polite"></output></div>
</article>
<aside><div><span class="tag">Independent integration</span><h2>Rate sensitivity</h2>
<p>How often did the outcome differ from the original 100 Hz simulation?</p>
$bars
<p>Comparing 200 Hz directly with 400 Hz, <b>$changes</b> trials changed outcome.</p></div>
<div class="audit"><span class="tag">Strict screening</span><h2>$accepted accepted<br><strong>$quarantine held for review</strong></h2>
<p>Any discrepancy in the baseline, contact, swept collision or faster rate checks put a trial on hold. Of those trials, $overlap had multiple flags.</p>
$case</div>
</aside></div>
<footer><p><b>The strict 100 Hz check $baseline.</b> Stop times differed in $stops trials by up to $delay ms. The largest peak speed difference was $peak cells/s.</p>
<p><b>Swept checks flagged $held trials.</b> Checking between positions changed $verdict outcomes and shifted collision timing in $timing other trials. Contact checks raised $contacts flags.</p>
<p><b>Scope.</b> The $samples recorded positions come from repeated trials across four generated layout families. These results cannot establish how a physical robot will perform.</p></footer>
</main><script>
const buttons = document.querySelectorAll('button')
const totals = [$totals]
function select(i) {
  const hue = [[8,117,99],[146,58,15],[47,86,116]][i]
  const end = 'rgb('+hue.join(',')+')'
  document.querySelector('#ramp').style.background = 'linear-gradient(to right,#edf1ed,'+end+')'
  buttons.forEach((b,k)=>b.setAttribute('aria-pressed',String(i===k)))
  document.querySelectorAll('td').forEach(cell=>{
    const n = Number(cell.dataset.counts.split(',')[i])
    const rgb = [237,241,237].map((c,j)=>Math.round(c+(hue[j]-c)*n/10000))
    cell.style.backgroundColor = 'rgb('+rgb.join(',')+')'
    const linear = rgb.map(v=>Math.pow((v/255+0.055)/1.055,2.4))
    const luminance = .2126*linear[0]+.7152*linear[1]+.0722*linear[2]
    cell.style.color = luminance<.18 ? 'white' : luminance<.27 ? 'black' : '#102934'
    cell.textContent = (n/100).toFixed(2)+'%'
    cell.title = n.toLocaleString('en-US')+' of 10,000'
  })
  document.querySelector('output').textContent = buttons[i].textContent+' · '+totals[i].toLocaleString('en-US')+' of 360,000'
}
buttons.forEach((b,i)=>b.addEventListener('click',()=>select(i)))
select(0)
</script></body></html>''')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python scale-dashboard.py OUT DEST.html')
    page = build(Path(sys.argv[1]), Path(sys.argv[2]))
    Path(sys.argv[2]).write_text(page, encoding='utf-8')
