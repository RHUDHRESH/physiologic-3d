"""Build the numerical appendix from frozen measurements and link the primary references."""
from pathlib import Path
import json
import runpy
ctx=runpy.run_path(str(Path(__file__).with_name('build-guide.py')))
page,para,heading,start,finish,line=[ctx[k] for k in ('page','para','heading','start','finish','line')]
g=page.__globals__
root=Path(__file__).parent/'evidence'
def load(s):return json.loads((root/(s+'.json')).read_text('utf8'))
a,p,m,c,t,stats=map(load,['audit','production','motion','perception','scale','statistics'])
teal,ink,copper,muted=[g[k] for k in ('teal','ink','copper','muted')]
def bars(rows,accent=1):
    for i,(label,value,total) in enumerate(rows):
        y=g['y']
        line(38,y,label,'Bold',11)
        for fraction,color in [(1,'#DEE6E0'),(value/total,teal if i!=accent else copper)]:
            g['c'].setFillColor(g['HexColor'](color))
            g['c'].rect(206,y-1,224*fraction,10,fill=1,stroke=0)
        line(444,y,f'{value}/{total}   {value*100/total:.1f}%','Mono',10)
        g['y']-=26
    g['y']-=10
def source(s):para(s,10,muted,'Mono')
start('Benchmarks.pdf')
page('Original submission    /    Claude Sonnet 4.6','When should the answer change?')
para('Triplet 003 was selected to illustrate a failure. Its orange-minus-teal height differences were +63, −63 and +63 mm. Sonnet scored 4/4, 0/4 and 4/4 across rotated answer orders.')
for i,s in enumerate(a['scenes']):
    g['c'].drawImage(str(root/s['file']),38+176*i,g['y']-78,169,84,mask='auto')
g['y']-=112
heading('Camera responses by scene type')
bars([(label,*a['variants'][k]) for label,k in zip(['Original','Height or position edit','Lighting edit','Hidden marker'],['base','critical_flip','nuisance_keep','unanswerable_occluded'])])
heading('All 40 cases, four answer orders each')
bars([(k.title(),*a['conditions'][k]) for k in ['visual','blueprint','blind']],2)
para('The raw response is decoded back to a semantic choice for the actual option rotation. Wrong or unsupported answers do not earn partial credit. A correct abstention counts on the explicitly occluded tabletop cases.')
source('evidence/sonnet.jsonl  ·  sonnet-key.json  ·  audit.json')
page('Original submission    /    Statistical limits','How stable are the observed gaps?')
para('Each contrast is the first score minus the second in percentage points. The whiskers show the exact 95% paired cluster bootstrap interval. The vertical line marks zero.')
for label,r in zip(['Original − physical','Original − lighting','Camera − blind'],stats['comparisons'].values()):
    l,h=r['interval95pp'];d=r['differencePp']
    heading(label)
    para(f'{d:+.2f} pp     [{l:+.2f}, {h:+.2f}]     {r["clusters"]} clusters',11,ink,'Mono')
    x=lambda v:38+5.1*(v+25)
    y=g['y'];pdf=g['c']
    pdf.setStrokeColor(g['HexColor']('#C9D6D3'));pdf.setLineWidth(1)
    pdf.line(38,y,548,y);pdf.line(x(0),y-13,x(0),y+13)
    pdf.setStrokeColor(g['HexColor'](teal if l>0 else copper));pdf.setLineWidth(4)
    pdf.line(x(l),y,x(h),y);pdf.setFillColor(g['HexColor'](ink));pdf.circle(x(d),y,5,fill=1,stroke=0)
    g['y']-=44
para('Group the four rotations with their scene and keep all three variants in each triplet together. The camera versus text analysis adds four separate occluded clusters. Per draw we use the pooled response denominator.')
para('Both edit intervals contain zero. Seven triplets favored the original, four favored the physical edit and one tied. The camera advantage is more consistent under this resampling scheme. Clusters still share the same scene generator.')
source('evidence/statistics.json  ·  stats.mjs  ·  STATISTICS.md')
page('Original submission    /    Separate Qwen study','Most of the gain came from one task.')
para('Qwen2.5-VL-3B · 500 held-out scenes. C0 denotes the original model with marked images, C1 the adapted model on the corresponding images.')
for k,name in [('overall','All marked images'),('stack','Stacking only'),('other','Remaining tasks')]:
    heading(name)
    bars([(label,*a['qwen'][k][v]) for label,v in [('C0  /  before','C0'),('C1  /  after','C1')]],0)
para('Overall improvement was 90 extra correct answers. Stacking accounted for 87 of those 90, or 96.7%. The non-stack gain was three correct out of 375. The numerator is the change in correct counts, not the number of trained examples.')
para('The archived semantic audit reports a constant stack prediction. Its original Parquet choice table is absent, so we could independently recount correctness from indices but could not re-decode the semantic label of every Qwen prediction.')
source('evidence/qwen.jsonl  ·  qwen-stack.json  ·  audit.json')
page('Extension    /    Customer orders','Can a constant answer pass?')
para('Take a warehouse with one passage, seed 42. Change one cell around a decision boundary and alternate the answer class. The baseline always predicts yes without looking at the plan.')
bars([(k.title(),p['baseline'][k]['counts']['yes'],p['baseline'][k]['accepted']) for k in ['standard','targeted']],0)
para('Balancing the classes lowers this shortcut by design. The score does not measure a model learning to navigate. In a separate run, 1,000 one-cell pairs had opposite reachability answers.')
heading('The delivered mixed order')
para('360 worlds per preset, seven tasks per world. The bars show how often the most common answer in each family occurs. Several shortcuts remain.')
bars([(k.title(),max(v.values()),sum(v.values())) for k,v in p['distribution'].items()],-1)
para('10,080 keys were checked a third way by reconstructing 1,440 diagrams from the SVG primitives in the customer ZIP. This is a structural drawing check, not a human readability trial.')
source('evidence/production.json  ·  production.mjs  ·  check_delivery.py')
page('Extension    /    View planning and control','Two ways a correct plan can fail')
heading('An object can be hidden from a camera')
bars([(r['policy'].title(),r['correct'],r['cases']) for r in c['summary']],0)
para('All methods use the same first observation. Each alternative gets one extra view on the 444 unresolved cases. Informed selection chooses by geometry, with 249 ties. A correct localization earns one point and abstentions earn zero. Visible tags are detected perfectly by assumption.')
heading('A vehicle can miss a turn')
bars([(label,r['success'],r['runs']) for label,r in zip(['Planned, 2 cells/s','Planned, 12 cells/s','Turn-aware, 12 cells/s'],[a['motion'][k] for k in ['slow','fast','turn']])])
para('We selected the first 24 route-feasible edited layouts per family. At requested speeds of 2, 6 and 12 cells/s we ran direct, planned and turn-aware controllers. A separate geometric replay agreed on 864/864 verdicts. Layouts share routes and controller parameters.')
para('Both successful compared policies finished all 96 layouts. Their mean simulated times were 11.035 and 7.249 seconds. The difference combines a change of policy and requested speed. It does not isolate either factor.')
source('evidence/perception.json  ·  motion.json  ·  MOTION.md')
page('Extension    /    Delivery and references','What can a customer reproduce?')
r=t['result']; b=t['measurement']
heading('Local throughput run')
para(f"{r['attempts']:,} attempts produced {r['generated']:,} worlds before cross-shard checks. We removed {r['repeatedSvg']} duplicate images and {r['repeatedLayout']} other repeated obstacle layouts. {r['acceptedPlans']:,} plans yielded {r['verifiedQuestions']:,} accepted questions.")
para(f"{b['elapsedMs']/1000:.3f} seconds on {b['host']['cpu']} · Node {b['host']['node']}. Includes generation, verification, SVG serialization and duplicate checks. Excludes package writing, inference, manual review and physical simulations.")
source('evidence/scale.json  ·  SCALE.md  ·  scale.mjs')
heading('Sources and related work')
for title,url,note in [
('Hack2skill · Innodata AI Hackathon','https://hack2skill.com/event/innodata/?sectionid=6aee108b9be15aea67016065','Track 2 brief and indicative judging weights.'),
('Innodata · Benchmark development','https://innodata.com/benchmarks/','Context for proposing a private evaluation order.'),
('Innodata · Physical AI','https://innodata.com/physical-ai/','Robotics data work provides commercial context. No partnership is claimed.'),
('Liu et al. · MMBench','https://arxiv.org/abs/2307.06281','Rotating answer positions tests sensitivity to option order.'),
('RoboCasa · Large-scale simulation','https://arxiv.org/abs/2406.02523','Related work on programmatic robot environments at larger scope.'),
('Zeng et al. · View planning in robot active vision','https://www.sciopen.com/article/10.1007/s41095-020-0179-3','Background on selecting observations for a task.')]:
    g['c'].linkURL(url,(38,g['y']-4,540,g['y']+12),relative=0)
    para(title,11,teal,'Bold',1)
    para(note,10.2,muted,'Book',8)
finish()
