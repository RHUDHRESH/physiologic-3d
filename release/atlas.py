"""Build the offline benchmark atlas from local measured artifacts."""
from pathlib import Path
from collections import Counter,defaultdict
from html import escape
import os,zipfile,json,hashlib,random,math
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
D=Path(__file__).resolve().parent
R=D.parent/'orders-local'
if not (R/'motion'/'PRIVATE-report.json').is_file():
    R=D/'reproduction'
load=lambda n:json.loads((R/n).read_bytes())
digest=lambda p:hashlib.sha256((R/p).read_bytes()).hexdigest()
m=load('million/manifest.json')
a=load('million/independent.json')
s=load('stress/summary.json')
assert m['status']=='complete' and digest('million/manifest.json')==a['manifestSha256']
assert s['sourceShardsSha256']==m['shardsSha256'] and s['examples']==2400 and s['pairs']==1200
assert a['verified']==m['verifiedQuestions']==1008000 and a['distinctPlans']==m['acceptedPlans']==144000
assert m['attempts']==m['acceptedPlans']+sum(m[k] for k in ('unused','engineRejected','repeatedSvg','repeatedLayout','repeatedId'))
assert s['uniqueQuestions']==21 and s['labels']==dict(yes=1200,no=1200)
assert s['majorityAccuracy']==s['questionOnlyAccuracy']==.5
assert all(len(group)==3 and set(group.values())=={100} for group in s['byPreset'].values())
baselines={}
for f in a['counts']:
    groups=[g[f] for g in a['holdouts'].values()]
    assert sum(x['total'] for x in groups)==144000
    baselines[f]=[sum(x[k] for x in groups)/1440 for k in ('constant','questionOnly')]
orders=[]
example=[]
policies=['direct','planned','turn-aware']
for index,path in enumerate(['motion','motion/varied']):
    report=load(path+'/PRIVATE-report.json')
    rows=[]
    seen=set()
    for train in (True,False):
        with zipfile.ZipFile(R/path/('Motion-Training.zip' if train else 'PRIVATE-Motion-Audit.zip')) as z:
            assert z.testzip() is None
            read=lambda n:[json.loads(line) for line in z.read(n+'.jsonl').splitlines()]
            batch=read('episodes' if train else 'rollouts')
            worlds={w['id']:w['world'] for w in read('layouts')}
            for w in worlds.values():
                key=(w['width'],w['height'],tuple(sorted(map(tuple,w['walls']))))
                assert key not in seen
                seen.add(key)
            assert set(worlds)=={r['layout'] for r in batch}
            for r in batch:
                assert r['split']==('training' if train else 'evaluation')
                assert r['replayAgrees'] and r['status']==r['replay']['status']
                assert abs((r.get('samples') or len(r['trace']))*.01-.01-r['seconds'])<.0001
            if train and not index:
                layout=next(iter(worlds))
                scene=worlds[layout]
                for p in policies:
                    r=next(r for r in batch if r['layout']==layout and r['policy']==p and r['speed']==6)
                    trace=[list(map(float,line.split(',')[2:4])) for line in z.read(r['csv']).decode().splitlines()[1:]]
                    example.append((r,trace))
            rows.extend(batch)
    assert len(rows)==report['episodes']==report['verified']==len(seen)*9
    assert len({r['id'] for r in rows})==len(rows)
    assert len({(r['layout'],r['policy'],r['speed']) for r in rows})==len(rows)
    for cell in report['byController']:
        group=[r for r in rows if (r['policy'],r['speed'])==(cell['policy'],cell['speed'])]
        assert len(group)==cell['episodes']==len(seen)
        assert sum(r['status']=='success' for r in group)==cell['success']
    orders.append((rows,report))

# A pre-outcome risk score uses only the three known inputs. Integer ranks use
# common denominator 36 because training has 18 or 36 layouts per order.
blocks=[]
holdout=[]
for rows,report in orders:
    train=[r for r in rows if r['split']=='training']
    test=[r for r in rows if r['split']=='evaluation']
    key=lambda r:(r['policy'],r['speed'])
    hist=Counter(key(r) for r in train)
    collisions=Counter(key(r) for r in train if r['status']=='collision')
    assert set(hist.values()) in ({18},{36})
    groups=defaultdict(list)
    for r in test:
        assert r['status'] in ('success','collision')
        groups[r['layout']].append((collisions[key(r)]*(36//hist[key(r)]),r['status']=='collision'))
        holdout.append(dict(order=['Assembly','Warehouse'][len(blocks)],id=r['id'],layout=r['layout'],
            policy=r['policy'],speed=r['speed'],label=r['status'],score=collisions[key(r)]/hist[key(r)]))
    assert all(len(g)==9 for g in groups.values())
    blocks.append(list(groups.values()))
def roc(groups):
    freq=Counter(pair for g in groups for pair in g)
    pos=sum(n for (score,y),n in freq.items() if y)
    neg=sum(freq.values())-pos
    tp=fp=ties=0
    curve=[(0,0)]
    for score in sorted({k[0] for k in freq},reverse=True):
        good,bad=freq[score,True],freq[score,False]
        ties+=good*bad
        tp+=good
        fp+=bad
        curve.append((fp/neg,tp/pos))
    area=sum((u-x)*(v+y)/2 for (x,y),(u,v) in zip(curve,curve[1:]))
    return area,curve,pos,neg,ties
auc,curve,pos,neg,ties=roc(sum(blocks,[]))
testrows=sum(sum(blocks,[]),[])
assert abs(auc-sum((x>y)+.5*(x==y) for x,b in testrows if b for y,c in testrows if not c)/(pos*neg))<1e-12
rng=random.Random(193)
boot=sorted(roc([rng.choice(g) for g in blocks for _ in g])[0] for _ in range(5000))
lo,hi=boot[124],boot[4874]
allrows=[r for rows,report in orders for r in rows]
assert len(allrows)==648 and len(testrows)==162
assert Counter(r['status'] for r in allrows)=={'success':327,'collision':321}
metrics=dict(visualManifestSha256=a['manifestSha256'],heldOutAccuracyPercent={f:dict(majority=b,questionOnly=q,changePoints=q-b) for f,(b,q) in baselines.items()},
    motion=[dict(order=path,trainingSha256=digest(path+'/Motion-Training.zip'),evaluationSha256=digest(path+'/PRIVATE-Motion-Audit.zip')) for path in ['motion','motion/varied']],
    forecast=dict(method='Training collision fraction by order, policy and requested speed',auc=auc,positive=pos,negative=neg,tiedComparisons=ties,
      rocFalsePositiveTruePositive=curve,interval95=[lo,hi],bootstrap='5000 stratified test layout draws with replacement, fixed training, seed 193, nearest-rank percentiles'),
    successTimesSeconds={p:sorted(r['seconds'] for r in allrows if r['policy']==p and r['status']=='success') for p in policies},
    trialsPerController=216)
(D/'atlas-metrics.json').write_text(json.dumps(metrics,indent=2)+'\n',encoding='utf8')
payload=json.dumps(holdout,separators=(',',':')).replace('<',r'\u003c')
page=(D/'Data.html').read_text('utf8')
head,tail=page.split('<script id="risk" type="application/json">')
(D/'Data.html').write_bytes((head+'<script id="risk" type="application/json">'+payload+'</script>'+tail.split('</script>',1)[1]).encode('utf8'))
(D/'evidence'/'held-out-risk.jsonl').write_bytes(''.join(json.dumps(r)+'\n' for r in holdout).encode())


W,H=1440,810
ink,green,orange,sub,rule,paper='#102934','#087563','#AC4B1F','#49636A','#CEDAD5','#F6F7F2'
fonts=Path(os.environ.get('WINDIR','C:/Windows'))/'Fonts'
for k,file in [('r','segoeui'),('b','segoeuib'),('m','consola'),('g','georgia')]:
    pdfmetrics.registerFont(TTFont(k,str(fonts/(file+'.ttf'))))
c=Canvas(str(D/'Atlas.pdf'),pagesize=(W,H))
c.setAuthor('PhysioLogic-3D')
c.setTitle('Benchmark atlas · Visual questions and simulated control')
slides=[]
def text(x,y,t,size=22,color=ink,font='r',anchor='start'):
    t=str(t)
    width=pdfmetrics.stringWidth(t,font,size)
    left=x-width*{'start':0,'middle':.5,'end':1}[anchor]
    assert left>0 and left+width<W,(t,left,width)
    c.setFont(font,size)
    c.setFillColor(HexColor(color))
    c.drawString(left,H-y,t)
    svg.append(f'<text x="{x}" y="{y}" text-anchor="{anchor}" class="{font}" font-size="{size}" fill="{color}">{escape(t)}</text>')
def rect(x,y,w,h,col):
    c.setFillColor(HexColor(col))
    c.rect(x,H-y-h,w,h,fill=1,stroke=0)
    svg.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{col}"/>')
def point(x,y,r,col):
    c.setFillColor(HexColor(col))
    c.circle(x,H-y,r,fill=1,stroke=0)
    svg.append(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{col}"/>')
def path(coords,color=rule,width=1.5):
    p=c.beginPath()
    p.moveTo(coords[0][0],H-coords[0][1])
    for x,y in coords[1:]:p.lineTo(x,H-y)
    c.setStrokeColor(HexColor(color));c.setLineWidth(width);c.setLineJoin(1)
    c.drawPath(p)
    pts=' '.join(f'{x:.2f},{y:.2f}' for x,y in coords)
    svg.append(f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linejoin="round"/>')
def line(x,y,x2,y2,col=rule,w=1.5):path([(x,y),(x2,y2)],col,w)
def note(x,y,lines,size=22,step=32):
    for j,t in enumerate(lines):text(x,y+j*step,t,size,sub)
def start(label,title='',desc=''):
    global svg,section
    section=label
    svg=[]
    rect(0,0,W,H,paper)
    for x,y,col in [(0,0,green),(14,0,ink),(0,14,orange)]:rect(64+x,36+y,11,11,col)
    text(107,57,'PhysioLogic-3D',23,ink,'b')
    text(320,57,'/   BENCHMARK ATLAS',18,sub,'m')
    text(1375,57,label.upper(),19,green,'m','end')
    line(64,83,1375,83)
    if title:text(64,158,title,51,ink,'g')
    if desc:text(65,205,desc,24,sub)
def end(credit):
    line(64,740,1375,740)
    text(64,779,credit,18,sub)
    text(1375,779,f'{len(slides)+1:02d}   /   13',18,ink,'m','end')
    slides.append((section,''.join(svg)))
    c.showPage()
def draw_grid(x,y,u,traces):
    w,h=scene['width'],scene['height']
    for i in range(w+1):line(x+i*u,y,x+i*u,y+h*u)
    for j in range(h+1):line(x,y+j*u,x+w*u,y+j*u)
    for i,j in scene['walls']:rect(x+i*u+1,y+j*u+1,u-2,u-2,'#284650')
    def xy(i,j):return x+(i+.5)*u,y+(j+.5)*u
    for r,trace in traces:
        col=green if r['status']=='success' else orange
        path([xy(i,j) for i,j in trace],col,u*.11)
        if col==orange:
            a,b=xy(*trace[-1])
            point(a,b,u*.2,col)
    for name,key in [('S','start'),('G','goal')]:
        a,b=xy(*scene[key]);point(a,b,u*.39,green);text(a,b+u*.135,name,u*.40,paper,'b','middle')
start('Overview')
text(64,170,'VISUAL REASONING   /   SIMULATED MOTION',20,orange,'m')
text(60,272,'From grid plans',75,ink,'g')
text(60,360,'to motion trials',75,ink,'g')
note(65,437,['Seven questions per plan test spatial reasoning.','A separate simulation tests how a cart moves','when its controller and requested speed change.'],24,36)
for x,t,label in [(64,'1,008,000','Verified visual questions'),(462,'648','Simulated trials')]:
    line(x,583,x+275,583,green,3)
    text(x,647,t,54,green,'g')
    text(x,687,label,22,sub)
draw_grid(755,139,51,[example[2]])
text(755,688,'Assembly training trace   /   Turn-aware   /   6 cells/s',20,sub)
end('Measured orders   ·   Visual verification and control trials use separate datasets.')
start('Visual verification','What survived the production checks?','The independent checker reconstructed the delivered SVG geometry and solved all seven questions per plan.')
text(63,317,f"{m['acceptedPlans']:,}",96,ink,'g')
text(65,396,'distinct obstacle layouts',30,green,'b')
note(65,462,['Each preset contributed 36,000 plans.','Changing only a marker, scale or robot','size did not count as a new layout.'],22,34)
for i,(t,v) in enumerate([('Candidate attempts',m['attempts']),('Rejected by the engine',-m['engineRejected']),('Repeated SVG images',-m['repeatedSvg']),('Additional repeated layouts',-m['repeatedLayout']),('Unused after quotas filled',-m['unused']),('Accepted plans',m['acceptedPlans'])]):
    y=278+i*54
    line(673,y-35,1374,y-35)
    text(676,y,t,23,ink,'b' if i==5 else 'r')
    text(1370,y,f'{v:,}'.replace('-','−'),25,green if i==5 else orange if v<0 else ink,'m','end')
for i,(label,num) in enumerate([('Generation and export',m['elapsedMs']/1000),('Independent audit',a['seconds'])]):
    y=632+56*i
    text(65,y,label,22,ink,'b')
    rect(380,y-22,790*num/a['seconds'],24,[green,'#537781'][i])
    text(1367,y,f'{num:.3f} s',23,ink,'m','end')
end(f"Source   ·   Delhi-100x manifest and independent geometry audit   /   {a['zipPairs']} ZIP pairs   /   {a['distinctIds']:,} unique IDs   /   Local timings")
start('Question-only baselines','How much does the wording reveal?','Each fold trains on three presets and scores the fourth. Each row pools 144,000 held-out answers.')
for x,t in [(67,'TASK FAMILY'),(946,'MAJORITY'),(1136,'TEXT ONLY'),(1368,'CHANGE')]:
    text(x,260,t,18,sub,'m','start' if x==67 else 'end')
for i in range(5):
    x=334+i*117
    line(x,278,x,635)
    text(x,260,str(i*20)+'%',17,sub,'m','middle')
names={'route':'Reachability','groups':'Obstacle groups','sizing':'Robot clearance','distance':'Shortest distance','capacity':'Pallet capacity','visibility':'Line of sight','placement':'Pallet fit'}
for i,f in enumerate(sorted(baselines,key=lambda f:-baselines[f][1])):
    b,q=baselines[f]
    y=307+50*i
    text(65,y+6,names[f],22,ink,'b')
    rect(334,y-13,5.85*b,10,'#779198')
    rect(334,y+1,5.85*q,10,green)
    text(946,y+6,f'{b:.1f}%',22,sub,'m','end')
    text(1136,y+6,f'{q:.1f}%',22,green,'m','end')
    text(1368,y+6,f'{q-b:+.1f} pp' if q!=b else '0.0 pp',22,orange if q<b else ink,'m','end')
note(65,674,['The text lookup keeps robot and pallet sizes but masks step length. Unseen prompts use the family majority.','Pallet fit gained the most. Line of sight lost 1.5 percentage points. Neither baseline saw an image.'],21,32)
end('Source   ·   Four-fold preset holdouts from independent.json   /   pp = percentage points   /   Changes use unrounded rates.')
start('Matched challenge','The same words can require opposite answers','Every pair matches the preset and question text. One plan gets a yes and the other a no.')
text(65,298,'1,200 pairs',56,ink,'g')
note(65,356,['Each of four presets contributes 100','pairs per family. The 2,400 plans come','from the larger visual order.'],23,36)
text(65,545,'50% per item',42,green,'g')
text(65,606,'0% per complete pair',42,orange,'g')
note(65,661,['Any fixed answer per question string','gets exactly one item right in each pair.'],21,31)
for i,(label,y) in enumerate([('Reachability',283),('Pallet fit',416),('Line of sight',549)]):
    text(619,y,label,25,ink,'b')
    rect(619,y+20,375,59,green);rect(994,y+20,375,59,orange)
    text(806,y+59,'400 yes',24,paper,'b','middle');text(1181,y+59,'400 no',24,paper,'b','middle')
text(619,696,'21 distinct question strings, each exactly balanced.',22,sub)
end('Source   ·   Matched visual subset   /   These baselines follow from the label counts. Multiple scene features can change within a pair.')


start('Control example','One layout, three ways to drive','The same assembly layout and requested speed of 6 cells/s produced three different trajectories.')
for i,((r,trace),title) in enumerate(zip(example,['Direct','Planned','Turn-aware'])):
    x=66+i*448
    text(x,267,title,25,ink,'b')
    draw_grid(x,291,34,[(r,trace)])
    text(x,680,r['status'].capitalize(),26,green if r['status']=='success' else orange,'b')
    text(x+408,680,f"{r['seconds']:.2f} s",24,sub,'m','end')
end('Assembly training example   ·   S marks the start and G the goal. Lines follow recorded cart centers at 10 ms intervals. Dots mark collisions.')
start('Control outcomes','How often did each controller succeed?','Each layout ran all nine settings. Cells show success rate and completed goals at each requested speed in cells/s.')
for j,(rows,report) in enumerate(orders):
    x=66+676*j
    text(x,280,['Assembly','Varied warehouse'][j],30,ink,'b')
    text(x+622,280,f"{report['layouts']} layouts",21,sub,'r','end')
    for k,speed in enumerate(report['spec']['speeds']):
        text(x+250+149*k,333,speed,23,ink,'m','middle')
        for i,p in enumerate(policies):
            left=x+177+149*k
            top=350+99*i
            if k==0:text(x,top+55,p.capitalize(),23,ink,'b')
            group=[r for r in rows if (r['speed'],r['policy'])==(speed,p)]
            n=sum(r['status']=='success' for r in group)
            q=n/len(group)
            col='#'+''.join(f'{round(lo*(1-q)+hi*q):02x}' for lo,hi in zip((246,224,209),(8,117,99)))
            fg=ink if q<.6 else paper
            rect(left,top,144,94,col)
            text(left+72,top+42,f'{100*q:.1f}%'.replace('.0%','%'),29,fg,'b','middle')
            text(left+72,top+73,f'{n} / {len(group)}',19,fg,'m','middle')
text(65,702,'Across both orders, 327 trials reached the goal, 321 collided and none timed out. Turn-aware reached 216 of 216 goals.',22,ink)
end('Source   ·   MuJoCo 4.1.0   /   Training and evaluation combined   /   72 simulated layouts   /   Requested speed can exceed actual speed.')
start('Time to goal','What share reached the goal by each second?','All 216 trials per controller stay in the denominator, including collisions. Each step marks a successful finish.')
x0,x1,y0,y1=156,1004,639,280
def axes(x0,x1,y0,y1,xticks):
    for j in range(5):
        y=y0-(y0-y1)*j/4
        line(x0,y,x1,y)
        text(x0-17,y+7,f'{j*25}%',18,sub,'m','end')
    for j,v in enumerate(xticks):
        x=x0+(x1-x0)*j/(len(xticks)-1)
        line(x,y0,x,y0+7,sub)
        text(x,y0+33,v,19,sub,'m','middle')
axes(x0,x1,y0,y1,[0,4,8,12,16,20])
text(x0,254,'Cumulative success',19,sub,'b')
text((x0+x1)/2,710,'Simulated seconds since launch',21,sub,'r','middle')
assert max(r['seconds'] for r in allrows)<=20
for j,(p,col) in enumerate(zip(policies,[orange,'#425E77',green])):
    group=[r for r in allrows if r['policy']==p]
    assert len(group)==216
    times=sorted(r['seconds'] for r in group if r['status']=='success')
    coords=[(x0,y0)]
    for i,t in enumerate(times,1):
        x=x0+(x1-x0)*t/20
        coords.extend([(x,coords[-1][1]),(x,y0-(y0-y1)*i/216)])
    coords.append((x1,coords[-1][1]))
    path(coords,col,4);point(*coords[-1],6,col)
    y=310+(2-j)*135
    line(1062,y-6,1103,y-6,col,5)
    text(1121,y,p.capitalize(),23,col,'b')
    text(1062,y+45,f'{len(times)}/216   {len(times)/216:.1%}',24,ink,'m')
end('Both orders pooled across speeds   ·   Each layout contributes three trials per controller. These repeated trials share the same scene.')
start('Collision prediction','Can trial settings predict collision risk?','A lookup table uses order, controller and requested speed. It sees no image, waypoints or trajectory.')
text(149,260,'True positive rate',19,sub,'b')
axes(149,670,641,287,['0%','25%','50%','75%','100%'])
line(149,641,670,287,'#B3BEB8',2)
rocpoints=[(149+521*x,641-354*y) for x,y in curve]
path(rocpoints,green,4)
for xy in rocpoints:point(*xy,5,green)
text(408,712,'False positive rate',21,sub,'r','middle')
text(754,310,f'{auc:.3f}',64,green,'g')
text(945,308,'ROC AUC',26,green,'b')
text(754,355,f'95% layout bootstrap interval   {lo:.3f} – {hi:.3f}',23,ink,'b')
note(754,410,['Training rates came from 486 trials on 54 layouts.','Testing used 18 unseen layouts with 85 collisions','and 77 successes. Scores use collision fractions.'],22,32)
note(754,546,['Seven scores produced 49 ties across 6,545 pairs','of collisions and successes. Each tie received','half credit. This test covers two simulation orders.'],22,32)
text(754,683,'Driving performance is a separate outcome.',21,orange,'b')
end('5,000 bootstrap draws   ·   Whole test layouts resampled within each order, training fixed. The diagonal marks random ranking.')
assert len(curve)==8
import csv, statistics
from statistics import mean
comp=load('comparisons/comparisons.json')
independent=load('reintegration/reintegration.json')
assert independent['files']==comp['files'] and independent['episodes']==comp['verified']==3600
assert comp['layouts']==400 and comp['samples']==962336
replays=independent['results']
assert [r['verdict_changes'] for r in replays]==[0,6,12]
start('Larger replication','One rare collision survived a larger test','A separate order tested four floor families, 100 edited layouts each, three controllers and three speeds.')
for j,(p,name) in enumerate(zip(policies,['Direct','Planned','Turn-aware'])):
    y=315+j*130
    n=replays[0]['by_policy'][p]['success']
    text(64,y,name,26,ink,'b')
    rect(308,y-35,751,40,'#E0E7E3')
    rect(308,y-35,n*751/1200,40,[orange,'#377387',green][j])
    text(1370,y,f'{n:,} / 1,200',30,ink,'m','end')
note(65,660,['The turn-aware controller reached 1,199 of 1,200 goals. Its one collision happened on a warehouse boundary.','The next test asks whether that verdict depends on how often the simulator updates the cart.'],23,35)
end('New local MuJoCo order   ·   400 layouts   /   Three speeds per controller   /   Successes across all trials')
start('Independent replay','How sensitive is the verdict to timing?','A separate Python implementation integrated the commanded waypoints at three update intervals.')
for col,title in zip([65,383,694,1020],['Interval','Arrivals','Collisions','Changed verdicts']):
    text(col,294,title,23,sub,'b')
for j,r in enumerate(replays):
    y=373+86*j
    line(64,y-53,1374,y-53)
    for x,t in zip([65,383,694,1020],[f"{r['dt_ms']:g} ms",f"{r['outcomes']['success']:,}",f"{r['outcomes']['collision']:,}",r['verdict_changes']]):
        text(x,y,t,32,green if not j else ink,'m')
note(65,625,['At 10 ms all 3,600 verdicts and stop times agreed across 962,336 sampled positions.','Finer updates changed both control and contact sampling. The original boundary collision persisted.','At 2.5 ms, 12 additional trials ended in collisions.'],22,32)
end('10,800 independent integrations   ·   Each row compares with the same 10 ms MuJoCo reference')
failure=json.loads((D/'failure-study.json').read_bytes())
assert failure['source']['episode']==independent['turn_aware_reference_failures'][0]['id']
start('Failure discovery','Can we deliberately reproduce that failure?','We compared 138 reachable layouts in each group. The baseline drove at 12 cells/s and the retry used 6.')
for i,(key,label) in enumerate([('random','New warehouse layouts'),('matched','Several edits near failure'),('targeted','One wall changed')]):
    g=failure['summary'][key]
    y=319+i*104
    assert g['layouts']==138 and g['cappedCollisions']==0
    text(64,y,label,25,ink,'b')
    rect(437,y-31,695,33,'#E0E7E3')
    rect(437,y-31,695*g['collisions']/138,33,orange)
    text(1370,y,str(g['collisions'])+' / 138',29,ink,'m','end')
text(64,630,'At 6 cells/s all 414 layouts avoided collision.',29,green,'b')
note(65,681,['These nearby variants share geometry. The counts measure diagnostic yield around one known failure.'],23)
end('Collisions at 12 cells/s   ·   Adjacent variants are correlated   /   Compare paired recoveries in Failure Lab')
learn=list(csv.DictReader((D/'learn-seeds.csv').open(encoding='utf8')))
diff=[float(r['score_auc'])-float(r['random_auc']) for r in learn]
assert len(diff)==20 and sum(v>0 for v in diff)==9
start('Learning experiment','Did targeting improve the trained model?','Twenty paired runs retrained logistic regression with the same budget of 24 extra layouts per strategy.')
text(65,282,'ROC AUC difference by seed, targeted minus random',22,sub,'b')
limit=max(map(abs,diff))
line(65,455,905,455,ink,2)
for i,v in enumerate(diff):
    x=69+42*i;h=135*abs(v)/limit
    rect(x,455-h if v>0 else 455,32,h,green if v>0 else orange)
    text(x+16,627,i,16,sub,'m','middle')
text(962,329,'9 wins, 11 losses',32,ink,'b')
for j,key in enumerate(['random_auc','score_auc']):
    text(964,404+61*j,['Random','Targeted'][j],23,sub)
    text(1365,404+61*j,f"{mean(float(r[key]) for r in learn):.4f}",26,ink,'m','end')
note(962,552,['We found no consistent gain','over random sampling.'],23,34)
text(65,694,'Finding more failures and improving a model are separate tests.',25,green,'b')
end('Local grid-feature baseline   ·   Mean held-out ROC AUC   /   One paired comparison per seed   /   No frontier model')
push=json.loads((D/'push.json').read_bytes())
ps=push['summary']
assert ps['trials']==ps['verified']==840 and ps['gained']==65 and ps['lost']==60
start('3D force sweep','When does a stronger push make things worse?','The same slider starts at rest. We vary its mass, contact friction and the horizontal force applied for 0.25 s.')
left=65
for key,label,col in [('short','Stopped short','#4d7181'),('arrival','Inside goal',green),('overshoot','Overshot',orange)]:
    width=1300*ps[key]/840
    rect(left,296,width,80,col)
    text(left+width/2,347,ps[key],30,'#FFFFFF','b','middle')
    text(left+width/2,413,label,20,ink,'r','middle')
    left+=width
text(65,529,'65 gains',46,green,'g')
text(442,529,'60 losses',46,orange,'g')
text(834,529,'645 unchanged',46,ink,'g')
note(65,610,['Each comparison adds 2 N while holding mass and friction fixed. A bigger push can miss on the far side.','In 57 of 70 series the slider went from short to inside to overshoot. Each label uses its center at 2 s.'],23,37)
end('840 MuJoCo rigid-body trials   ·   770 adjacent force comparisons   /   10 masses × 7 friction settings × 12 forces')
assert len(slides)==13
c.save()
nav=''.join(f'<option value="{i}">{i+1:02}  ·  {name}</option>' for i,(name,_) in enumerate(slides))
pages=''.join(f'<section aria-label="{name}"><svg role="img" aria-label="{name}" viewBox="0 0 {W} {H}" xmlns="http://www.w3.org/2000/svg">{body}</svg></section>' for name,body in slides)
template=(D/'atlas-template.html').read_text(encoding='utf-8-sig')
(D/'Atlas.html').write_text(template.replace('@@pages@@',pages).replace('@@nav@@',nav),encoding='utf8')
print('Atlas built',len(slides),'slides')

