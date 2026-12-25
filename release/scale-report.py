"""Audit the joined MuJoCo and independent replay tables and publish disjoint partitions."""
import csv, gzip, hashlib, json, sys
from collections import Counter
from contextlib import ExitStack
from pathlib import Path
from uuid import uuid4

def require(ok, detail):
    if not ok:
        raise ValueError(detail)

def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for block in iter(lambda:f.read(1024*1024),b''):
            h.update(block)
    return h.hexdigest()

def read(path):
    return json.loads(path.read_bytes())

def audit(out):
    plan,ref,check=[read(out/p) for p in ('plan.json','summary.json','replay/summary.json')]
    require(plan['engine']==ref['engine'] and check['parts']==plan['parts']==400,'run identity')
    require(check['code']==sha(Path(__file__).with_name('scale-replay.mjs')),'replay code changed')
    require(sha(out/'comparisons.csv')==ref['csvSha256'],'comparisons digest')
    counts=Counter()
    totals=Counter()
    layouts=set()
    ids=set()
    flagged=set()
    root=out/str(uuid4())
    root.mkdir()
    try:
        with ExitStack() as stack:
            rows=csv.DictReader(stack.enter_context((out/'comparisons.csv').open(newline='',encoding='utf8')))
            writers={}
            for group in ('accepted','quarantine'):
                target=stack.enter_context((root/(group+'.csv')).open('w',newline='',encoding='utf8'))
                writer=csv.writer(target,lineterminator='\n')
                writer.writerow(rows.fieldnames[:-1]+['swept_agrees','hz100','hz200','hz400','hold_reasons'])
                writers[group]=writer
            for i in range(400):
                n=f'{i:03d}'
                raw=out/'shards'/(n+'.json.gz')
                replay=out/'replay'/(n+'.jsonl.gz')
                require(sha(out/'plans'/(n+'.json'))==plan['hashes'][i],n+' plan')
                require(sha(raw)==ref['hashes'][i]==check['files'][n]['source'],n+' input')
                require(sha(replay)==check['files'][n]['output'],n+' output')
                with gzip.open(replay,'rb') as stream:
                    for _ in range(900):
                        a=next(rows)
                        b=json.loads(next(stream))
                        key=a['id']
                        require(key not in ids and all(a[k]==b[k] for k in ('id','family','layout','policy')),key)
                        require(int(a['speed'])==b['speed'] and float(a['seconds'])==b['reference_seconds']
                                and a['status']==b['reference'] and a['swept_status']==b['replay_status'],key)
                        ids.add(key)
                        layouts.add(a['layout'])
                        totals[a['family'],a['policy'],int(a['speed']),a['status']]+=1
                        issues=[]
                        if a['accepted']!='true':
                            flagged.add(key)
                            issues.append('swept_verdict' if a['status']!=b['replay_status'] else 'swept_time')
                        elif not b['contact_agrees']:
                            issues.append('contact')
                        base=b['100']
                        if base['seconds']!=b['reference_seconds'] or base['status']!=a['status'] or base['max_error_cells']>1e-7 or abs(base['peak_cells_s']-b['reference_peak_cells_s'])>1e-7:
                            issues.append('baseline')
                        for rate in ('200','400'):
                            if b[rate]['status']!=a['status']:
                                issues.append('changed_'+rate)
                        if len(issues)>1:
                            counts['multiple_flags']+=1
                        counts.update(issues)
                        group='quarantine' if issues else 'accepted'
                        counts[group]+=1
                        writers[group].writerow([a[k] for k in rows.fieldnames]+[b[k]['status'] for k in ('100','200','400')]+['|'.join(issues)])
                    require(next(stream,None) is None,n+' extra replay')
            require(next(rows,None) is None,'extra CSV')
        require(len(ids)==360000 and len(layouts)==40000,'wrong totals')
        require(flagged=={e['id'] for e in ref['held']},'swept set')
        require(counts['swept_verdict']==check['swept_verdict_changes'] and counts['swept_time']==check['swept_collision_index_changes'],'swept totals')
        for rate in check['results']:
            require(counts['changed_'+str(rate['hz'])]==rate['verdict_changes'],'rate totals')
        for r in ref['matrix']:
            for status in ('collision','success','timeout'):
                require(totals[r['family'],r['policy'],r['speed'],status]==r[status],'matrix')
        result=dict(counts=counts,trials=len(ids),layouts=len(layouts),engine=plan['engine'],replay=check['code'],
            inputs={p:sha(out/p) for p in ('plan.json','summary.json','replay/summary.json','comparisons.csv')},
            outputs={p.name:sha(p) for p in root.glob('*.csv')})
        (root/'audit.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
        for name in ('accepted.csv','quarantine.csv','audit.json'):
            (root/name).replace(out/name)
    finally:
        for f in root.iterdir():
            f.unlink()
        root.rmdir()
    print(dict(counts))

if __name__=='__main__':
    audit(Path(sys.argv[1]))
