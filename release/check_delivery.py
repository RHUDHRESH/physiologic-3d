"""Verify unzipped semantics from the visible vector primitives. Standard library only."""
import json, re, sys, itertools, hashlib, zipfile
from xml.etree import ElementTree
from pathlib import Path
from decimal import Decimal
from collections import Counter

HERE=Path(__file__).resolve().parent
def decode(svg):
    root=ElementTree.fromstring(svg)
    texts=[n.text for n in root.iter() if n.tag.endswith('text')]
    n,h,unit,s,ss,a,b=map(Decimal,re.findall(r'\d+(?:\.\d+)?',texts[0]))
    assert s==ss
    n,h,s,a,b=map(int,(n,h,s,a,b))
    g=root.find('{*}g')
    base=g.find('{*}rect')
    k=int(base.get('width'))//n
    assert int(base.get('height'))==k*h and int(base.get('width'))==k*n
    assert texts[1:1+n+h]==list(map(str,range(n)))+list(map(str,range(h)))
    walls=set()
    for r in g.findall('{*}rect')[1:]:
        if r.get('fill')=='#293e48':
            assert int(r.get('width'))==int(r.get('height'))==k-2
            i,j=int(r.get('x')),int(r.get('y'))
            assert i%k==j%k==1 and 0<i<n*k and 0<j<h*k
            walls.add((i//k,j//k))
    positions={}
    for circle in g.findall('{*}circle'):
        cx,cy=float(circle.get('cx')),float(circle.get('cy'))
        assert cx%k==cy%k==k/2
        name=next(t.text for t in g.findall('{*}text') if float(t.get('x'))==cx and abs(float(t.get('y'))-cy)<k/4)
        positions[name]=int(cx//k),int(cy//k)
    return n,h,unit,s,a,b,walls,positions['S'],positions['G']

def solve(n,h,unit,s,a,b,walls,start,goal):
    def clear(x,y,w,d):
        return 0<=x<=n-w and 0<=y<=h-d and all((i,j) not in walls for i in range(x,x+w) for j in range(y,y+d))
    def near(p):
        x,y=p
        return {(x+1,y),(x-1,y),(x,y+1),(x,y-1)}
    def shortest(side):
        if not clear(*start,side,side) or not clear(*goal,side,side): return None
        front,seen,steps={start},{start},0
        while front:
            if goal in front: return steps
            front={q for p in front for q in near(p) if q not in seen and clear(*q,side,side)}
            seen.update(front)
            steps+=1
        return None
    route=shortest(s)
    largest=next((k-1 for k in range(1,min(n,h)+2) if shortest(k) is None))
    remaining=walls.copy()
    groups=0
    while remaining:
        groups+=1
        pending=[remaining.pop()]
        while pending:
            neighbors=near(pending.pop())&remaining
            pending.extend(neighbors)
            remaining-=neighbors
    # Separating axes of a segment and an axis-aligned closed unit box.
    x0,y0=[2*x+s for x in start]
    x1,y1=[2*x+s for x in goal]
    def missed(x,y):
        if min(x0,x1)>2*x+2 or max(x0,x1)<2*x or min(y0,y1)>2*y+2 or max(y0,y1)<2*y: return True
        d=[(j-y0)*(x1-x0)-(i-x0)*(y1-y0) for i,j in itertools.product((2*x,2*x+2),(2*y,2*y+2))]
        return min(d)>0 or max(d)<0
    cap=sum(clear(i,j,a,b) for i in range(0,n,a) for j in range(0,h,b))
    yn=lambda q:'yes' if q else 'no'
    return dict(route=yn(route is not None),distance='impossible' if route is None else format(unit*route,'f'),
                sizing=str(largest),groups=str(groups),placement=yn(clear(*goal,a,b)),capacity=str(cap),
                visibility=yn(all(missed(*p) for p in walls)))

def check(public,private,visit=None,verbose=True):
    with zipfile.ZipFile(public) as customer,zipfile.ZipFile(private) as audit:
        assert customer.testzip() is None and audit.testzip() is None
        for z in (customer,audit):
            assert len(z.namelist())==len(set(z.namelist())), 'Repeated ZIP member'
        assert all(re.fullmatch(r'images/[a-zA-Z0-9_-]+\.svg|README\.txt|questions\.jsonl',p) for p in customer.namelist())
        read=lambda z,p:[json.loads(line) for line in z.read(p).splitlines()]
        rows=read(customer,'questions.jsonl')
        keys=read(audit,'answers.jsonl')
        key={r['id']:r for r in keys}
        assert len(key)==len(keys)==len(rows)==len({r['id'] for r in rows}) and set(key)=={r['id'] for r in rows}
        cache,counts,parameters={},Counter(),{}
        seen=set()
        for r in rows:
            assert set(r)=={'id','image','question'}
            answer=key[r['id']]
            assert answer['verified'] and r['image']=='images/'+answer['world']+'.svg'
            if r['image'] not in cache:
                spec=decode(customer.read(r['image']))
                parameters[r['image']]=spec
                cache[r['image']]=solve(*spec)
            family=answer['family']
            prefix={'route':'Can the','distance':'How far','sizing':'What is the largest','visibility':'Is the straight','groups':'How many distinct','placement':'Can one pallet','capacity':'Starting at'}
            assert r['question'].startswith(prefix[family])
            assert (r['image'],family) not in seen
            seen.add((r['image'],family))
            n,h,unit,s,a,b,*_=parameters[r['image']]
            prompt=r['question']
            if family in ('route','distance','visibility'):
                assert f' {s} by {s} cell ' in prompt
            if family in ('placement','capacity'):
                assert f' {a} wide by {b} high cells' in prompt
            if family=='distance':
                assert Decimal(re.search(r'Each step is ([0-9.]+) m',prompt)[1])==unit
            value=cache[r['image']][family]
            if family=='distance' and value!='impossible':
                assert Decimal(value)==Decimal(answer['answer'])
            else:
                assert value==answer['answer'],(r['id'],family,value,answer['answer'])
            counts[family]+=1
            if visit:visit(r,answer,parameters[r['image']])
        assert len(cache)==sum(p.endswith('.svg') for p in customer.namelist())
        summary=dict(images=len(cache),verified=len(rows),counts=counts)
        if verbose: print(json.dumps(summary))
        return summary

if __name__=='__main__':
    if not __debug__: raise SystemExit('Run without -O for verification')
    folder=HERE/'samples' if (HERE/'samples').is_dir() else HERE.parent
    check(*sys.argv[1:] if sys.argv[1:] else [folder/'Visual-Orders.zip',folder/'PRIVATE-Answers.zip'])
