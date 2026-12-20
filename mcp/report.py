"""Render a one-page report for an existing local arm order."""
import sys,json,zipfile,hashlib
from pathlib import Path
from collections import Counter
from reportlab.pdfgen.canvas import Canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
root=Path(sys.argv[1])
data=json.loads((root/'PRIVATE-report.json').read_text('utf8'))
assert data['kind']=='arm'
for k,name in [('blind','test.zip'),('private','PRIVATE-key.zip'),('train','PRIVATE-training.zip'),('csv','PRIVATE-training-csv.zip')]:
    assert hashlib.sha256((root/name).read_bytes()).hexdigest()==data['sha256'][k]
with zipfile.ZipFile(root/'PRIVATE-key.zip') as f:
    rows=[json.loads(x)['meta'] for x in f.read('audit.jsonl').splitlines()]
    assert len(rows)==data['checked']
settings=data['settings']
pdf=Canvas(str(root/'Arm-Report.pdf'),pagesize=A4)
ink='#132B36'
muted='#526971'
teal='#026B5B'
orange='#B45320'
def text(x,y,s,size=10,c=ink,b=False):
    pdf.setFont('Helvetica-Bold' if b else 'Helvetica',size)
    pdf.setFillColor(HexColor(c))
    pdf.drawString(x,y,str(s))
def bar(x,y,w,h,c):
    pdf.setFillColor(HexColor(c))
    pdf.rect(x,y,w,h,fill=1,stroke=0)
def para(x,y,s,w=515):
    for line in simpleSplit(s,'Helvetica',10,w):
        text(x,y,line,10,muted)
        y-=14
pdf.setTitle('SCARA geometry | Batch verification')
bar(0,833,596,9,teal)
text(38,796,'PHYSIOLOGIC  /  ROBOTICS TEST FACTORY',10,teal,True)
text(427,796,'PRIVATE    /    QUALITY',10,muted,True)
text(38,750,'Pick-and-place arm tests',26,ink,True)
text(38,727,'SCARA geometry    /    Seed '+str(settings['seed'])+'    /    '+str(settings['samples'])+' sampled poses per path',11,muted)
for i,(value,label) in enumerate([(data['count'],'questions'),(data['checked'],'answers checked'),(data['duplicateCount'],'duplicate tests'),(str(data['elapsedMs'])+' ms','generate and check')]):
    text(38+i*134,679,value,19,ink,True)
    text(38+i*134,661,label,10,muted)
bar(38,640,518,1,'#C8D7D5')
text(38,610,'What is in the order?',16,ink,True)
text(38,591,'The bars count reference answers. No AI was scored on this batch.',10,muted)
for i,(family,label) in enumerate([('reach','Within reach'),('limits','Within joint limits'),('grip','Jaws fit the part'),('collision','Link hits the post'),('pick','All pick checks pass')]):
    stat=data['distribution'].get(family)
    if not stat:continue
    yes,no=stat.get('YES',0),stat.get('NO',0)
    y=554-32*i
    text(38,y,label,10,ink,True)
    bar(168,y,265,10,'#D7E1E2')
    bar(168,y,265*yes/(yes+no),10,teal)
    text(447,y,str(yes)+' yes',10,teal,True)
    text(504,y,str(no)+' no',10,muted,True)
text(38,391,'A yes on the collision question means contact occurred.',10,orange,True)
pdf.drawImage(str(root/'preview.png'),38,174,289,188,preserveAspectRatio=True)
text(342,340,'Arm dimensions',13,ink,True)
for i,line in enumerate([f"Links   {settings['link1']} and {settings['link2']} mm",f"Downward travel   {settings['stroke']} mm",f"Jaw opening   {settings['grip']} mm",f"Wrist limit   +/- {settings['wrist']} degrees",f"Link width   {settings['thickness']} mm",f"Post radius   {settings['fixtureRadius']} mm"]):
    text(342,313-i*21,line,10,muted)
text(38,146,'How to read the result',13,ink,True)
para(38,126,'A second calculation checked each answer against the geometry. The four ZIP files matched the recorded checksums. The elapsed time excludes packaging. The collision check covers the two arm links at sampled positions. It can miss contact between samples and excludes tool and payload collisions. Physical grip, cycle time and hardware safety were not tested.')
text(38,42,'Run '+data['runId'],9,muted)
pdf.save()
