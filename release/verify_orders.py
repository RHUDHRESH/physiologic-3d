"""Cross-check every delivered grid task independently from visible SVG geometry."""
import argparse, hashlib, json, os, re, time
from pathlib import Path
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from check_delivery import check

def verify_shard(job):
    folder,shard=job
    paths=[]
    for side in ('customer','private'):
        part=shard[side]
        path=(folder/part['path']).resolve()
        assert path.parent==folder/side and path.suffix=='.zip'
        assert path.stat().st_size==part['bytes']
        assert hashlib.sha256(path.read_bytes()).hexdigest()==part['sha256'], 'Changed archive '+str(path)
        paths.append(path)
    by_prompt=Counter()
    ids=bytearray()
    seen=set()
    layouts=[]
    def visit(row,key,spec):
        n,h,unit,s,a,b,walls,start,goal=spec
        ids.extend(bytes.fromhex(row['id']))
        if row['image'] not in seen:
            seen.add(row['image'])
            ids.extend(bytes.fromhex(key['world']))
            layouts.append(hashlib.sha256(str((n,h,sorted(walls))).encode()).digest())
        # Ignore the exact meters-per-step parameter. Preserve footprint or pallet dimensions in the prompt.
        text=re.sub(r'Each step is [0-9.]+ m','Each step is ? m',row['question'])
        by_prompt[key['family'],text,key['answer']]+=1
    report=check(*paths,visit=visit,verbose=False)
    assert report['verified']==shard['verifiedQuestions']==7*shard['acceptedPlans']
    assert report['images']==shard['acceptedPlans']
    return shard['preset'],report,by_prompt,ids,layouts

def compare(groups):
    result={}
    if len(groups)<2:return result
    for holdout,counts in groups.items():
        train=Counter()
        for name,hist in groups.items():
            if name!=holdout:train.update(hist)
        families=defaultdict(Counter)
        prompts=defaultdict(Counter)
        for (f,q,y),n in train.items():
            families[f][y]+=n
            prompts[f,q][y]+=n
        def best(hist):return min(hist,key=lambda y:(-hist[y],y))
        constant={k:best(v) for k,v in families.items()}
        guesses={k:best(v) for k,v in prompts.items()}
        rows=defaultdict(lambda:dict(total=0,constant=0,questionOnly=0))
        for (f,q,y),n in counts.items():
            rows[f]['total']+=n
            rows[f]['constant']+=n*(constant[f]==y)
            rows[f]['questionOnly']+=n*(guesses.get((f,q),constant[f])==y)
        result[holdout]=rows
    return result

def run(folder,workers):
    if not __debug__:raise SystemExit('Enable Python assertions')
    start=time.perf_counter()
    file=folder/'manifest.json'
    raw=file.read_bytes()
    m=json.loads(raw)
    assert m['status']=='complete' and m['shards']
    grouped=defaultdict(Counter)
    ids,layouts=set(),set()
    counts=Counter()
    jobs=[(folder,s) for s in m['shards']]
    try:
        pool=ProcessPoolExecutor(workers) if workers>1 else None
    except PermissionError:
        print('Worker IPC unavailable. Checking all shards sequentially.',flush=True)
        pool=None
    try:
        iterator=(pool.map if pool else map)(verify_shard,jobs)
        for i,(name,summary,hist,newids,newlayouts) in enumerate(iterator,1):
            before=len(ids)
            ids.update(int.from_bytes(newids[j:j+8],'big') for j in range(0,len(newids),8))
            assert len(ids)==before+summary['verified']+summary['images'], 'ID reuse'
            before=len(layouts)
            layouts.update(newlayouts)
            assert len(layouts)==before+summary['images'], 'Repeated obstacle map'
            grouped[name].update(hist)
            counts.update(summary['counts'])
            if i%10==0 or i==len(jobs):print(i,'/',len(jobs),sum(counts.values()),'verified',flush=True)
    finally:
        if pool:pool.shutdown()
    assert len(layouts)==m['acceptedPlans']==m['config']['plans']
    assert sum(counts.values())==m['verifiedQuestions']==7*len(layouts)
    dist=defaultdict(Counter)
    for hist in grouped.values():
        for (f,q,y),n in hist.items():dist[f][y]+=n
    assert dict(dist)==m['distribution'], 'Distribution mismatch'
    assert file.read_bytes()==raw
    report=dict(manifestSha256=hashlib.sha256(raw).hexdigest(),distinctPlans=len(layouts),distinctIds=len(ids),
        verified=sum(counts.values()),counts=counts,zipPairs=len(jobs),seconds=round(time.perf_counter()-start,3),
        method='Reconstructed visible SVG geometry with Python. Each holdout uses the other layout families for training. Question-only lookup ignores scale and falls back to family majority.',
        holdouts=compare(grouped))
    tmp=folder/'independent.tmp'
    tmp.write_text(json.dumps(report,indent=2),encoding='utf8')
    os.replace(tmp,folder/'independent.json')
    print({k:v for k,v in report.items() if k!='holdouts'})
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('directory',type=Path)
    p.add_argument('--workers',type=int,default=1,choices=range(1,7))
    args=p.parse_args()
    run(args.directory.resolve(),args.workers)
