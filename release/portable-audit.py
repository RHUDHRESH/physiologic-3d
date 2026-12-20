"""CPU-only independent check of the controller comparison. Python 3.8+, no dependencies."""
from pathlib import Path
import sys, os, time, json, csv, hashlib, platform, argparse, zipfile
from collections import Counter
from reintegrate import integrate, RATES, FAMILIES, require
def run():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path,help="new directory for the result")
    args=parser.parse_args()
    start=time.monotonic()
    with zipfile.ZipFile(sys.argv[0]) as z:
        source=z.read('inputs.json')
    data=json.loads(source)
    rows=[]
    summary=[]
    require(len(data)==400,'incomplete layout list')
    for family in FAMILIES:
        items=[i for i in data if i['family']==family]
        require(len(items)==100,'missing layouts')
        for layout in items:
            require(len(layout['tasks'])==9,'missing experiments')
            for e in layout['tasks']:
                row=dict(id=e['id'],family=family,layout=layout['id'],policy=e['policy'],speed=e['speed'])
                for hz in RATES:
                    result,_=integrate(layout['world'],e['route'],e['policy'],e['speed'],hz)
                    row[str(hz)+'_status']=result['status']
                    row[str(hz)+'_seconds']=result['seconds']
                    row[str(hz)+'_gap_m']=result['min_gap_m']
                rows.append(row)
        print(family,'complete',flush=True)
    require(len(rows)==len(set(r['id'] for r in rows))==3600,'duplicate or missing experiments')
    # Load reference answers only after the last simulation.
    with zipfile.ZipFile(sys.argv[0]) as z:
        expected=json.loads(z.read('reference.json'))
    require({r['id'] for r in rows}==set(expected),'unmatched keys')
    for hz in RATES:
        k=str(hz)+'_'
        summary.append(dict(hz=hz,results=dict(Counter(r[k+'status'] for r in rows)),
            status_mismatches=sum(r[k+'status']!=expected[r['id']][0] for r in rows),
            stop_time_mismatches=sum(r[k+'seconds']!=expected[r['id']][1] for r in rows)))
    out=args.output
    out.mkdir(parents=True,exist_ok=False)
    with (out/'results.csv').open('w',encoding='utf8',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    report=dict(version=1,python=platform.python_version(),platform=platform.system(),architecture=platform.machine(),
        scheduler_job=os.getenv('SLURM_JOB_ID') or os.getenv('PBS_JOBID'),elapsed_s=time.monotonic()-start,
        layouts=len(data),episodes=len(rows),integrations=len(rows)*len(RATES),checks=summary,
        results_sha256=hashlib.sha256((out/'results.csv').read_bytes()).hexdigest(),
        input_sha256=hashlib.sha256(source).hexdigest())
    (out/'report.json').write_text(json.dumps(report,indent=2),encoding='utf8')
    print(json.dumps(report,indent=2))
    require(not summary[0]['status_mismatches'] and not summary[0]['stop_time_mismatches'],'matched-rate comparison failed')
if __name__=='__main__':run()
