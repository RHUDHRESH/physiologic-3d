"""Separate Python check of sampled cart contacts, terminal state and the comparison matrix."""
import csv, gzip, json, hashlib, sys, math
from pathlib import Path
from itertools import product
from collections import Counter, defaultdict
FAMILIES=['warehouse','assembly','inspection','sorting']
POLICIES=['direct','planned','turn-aware']
SPEEDS=[2,6,12]
def require(ok,why):
    if not ok: raise ValueError(why)
def check_trace(w,trace):
    side=w['robot']
    walls={tuple(p) for p in w['walls']}
    require(2<=len(trace)<=30001 and math.dist(trace[0],w['start'])<1e-7,'bad trace')
    last=len(trace)-1
    peak=0
    for i,(x,y) in enumerate(trace):
        require(math.isfinite(x) and math.isfinite(y),'invalid pose')
        speed=math.dist((x,y),trace[i-1])*100 if i else 0
        peak=max(speed,peak)
        # Rasterize each open footprint from its two edges. A boundary touch has zero area.
        left,top=x+.05,y+.05
        right,bottom=x+side-.05,y+side-.05
        hit=left<0 or top<0 or right>w['width'] or bottom>w['height']
        for col in range(math.floor(left),math.ceil(right)):
            for row in range(math.floor(top),math.ceil(bottom)):
                if (col,row) in walls: hit=True
        if hit:
            require(i==last,'continued after contact')
            return 'collision',peak
    if math.dist(trace[-1],w['goal'])<=.02 and speed<=.1:
        return 'success',peak
    require(last==30000,'stopped too soon')
    return 'timeout',peak

def audit(root):
    seen=set()
    ids=set()
    results=[]
    sources={}
    counts=defaultdict(Counter)
    jobs=set()
    samples=0
    for idx,family in enumerate(FAMILIES):
        file=root/(family+'.json.gz')
        payload=file.read_bytes()
        sources[file.name]=hashlib.sha256(payload).hexdigest()
        batch=json.loads(gzip.decompress(payload))
        require(batch['spec']==dict(family=family,count=100,holdout=100,seed='factory-comparison-v1-'+family,speeds=SPEEDS,variation=True),'unexpected recipe')
        require(batch['task'] is None or batch['task']==str(idx),'wrong array task')
        jobs.add(batch['job'])
        worlds={row['id']:row['world'] for row in batch['layouts']}
        require(len(worlds)==len(batch['layouts'])==100,'layout count')
        for w in worlds.values():
            fingerprint=(w['width'],w['height'],tuple(sorted(map(tuple,w['walls']))))
            require(fingerprint not in seen,'repeated layout')
            seen.add(fingerprint)
        remaining=set(product(worlds,POLICIES,SPEEDS))
        for r in batch['episodes']:
            key=(r['layout'],r['policy'],r['speed'])
            require(key in remaining and r['id'] not in ids,'duplicate or unknown episode')
            ids.add(r['id'])
            remaining.remove(key)
            world=worlds[r['layout']]
            status,peak=check_trace(world,r['trace'])
            require(status==r['status']==r['replay']['status'] and r['replayAgrees'],'outcome mismatch')
            require((r['contactCount']>0)==(status=='collision'),'contact mismatch')
            require(r['stepSeconds']==.01 and r['seconds']==(len(r['trace'])-1)/100 and abs(peak-r['peakSpeed'])<1e-7,'time or speed mismatch')
            samples+=len(r['trace'])
            results.append(dict(family=family,id=r['id'],layout=r['layout'],policy=r['policy'],speed=r['speed'],status=status,seconds=r['seconds'],peak_speed=peak,robot=world['robot'],cell_m=world['cell']))
            counts[family,r['policy'],r['speed']][status]+=1
        require(not remaining,'missing trials')
    require(len(jobs)==1,'mixed job IDs')
    matrix=[dict(family=f,policy=p,speed=s,**{k:counts[f,p,s][k] for k in ['success','collision','timeout']}) for f,p,s in product(FAMILIES,POLICIES,SPEEDS)]
    return dict(layouts=len(seen),verified=len(results),samples=samples,slurmArrayJob=jobs.pop(),files=sources,matrix=matrix,outcomes=dict(Counter(r['status'] for r in results))),results
if __name__=='__main__':
    root=Path(sys.argv[1])
    summary,rows=audit(root)
    with (root/'comparisons.csv').open('w',encoding='utf8',newline='') as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    (root/'comparisons.json').write_text(json.dumps(summary,indent=2)+'\n',encoding='utf8')
    print(summary['verified'],'trials across',summary['layouts'],'layouts and',summary['samples'],'poses.',summary['outcomes'])
