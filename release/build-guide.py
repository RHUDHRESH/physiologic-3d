"""Rebuild the print pack with Python, ReportLab and installed Segoe UI fonts."""
import json,re,os
from pathlib import Path
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import simpleSplit
D=Path(__file__).resolve().parent
fonts=Path(os.environ.get('WINDIR','C:/Windows'))/'Fonts'
for name,font in [('Book','segoeui.ttf'),('Bold','segoeuib.ttf'),('Mono','consola.ttf')]:
    pdfmetrics.registerFont(TTFont(name,str(fonts/font)))
data=json.loads((D/'evidence/audit.json').read_text())
qs=json.loads(re.search(r'<script id="questions" type="application/json">(.*?)</script>',(D/'Drill.html').read_text('utf8'),re.S).group(1))
assert len(qs)==72 and data['qwen']['share']>96 and data['scenes'][0]['mm']==63
W,H=A4
ink='#102934'; muted='#445D66'; teal='#087563'; copper='#A04E1E'
def start(name):
    global c,num
    c=Canvas(str(D/name),pagesize=A4)
    c.setTitle(name[:-4].replace('-',' ')+' | PhysioLogic-3D')
    c.setAuthor('VoltVisionaries')
    num=0
def line(x,y,t,font='Book',size=11,color=ink):
    c.setFillColor(HexColor(color));c.setFont(font,size);c.drawString(x,y,t)
def page(section,title):
    global num,y
    if num:
        assert y>=38,(num,y)
        c.showPage()
    num+=1
    c.setFillColor(HexColor('#F6F7F2'));c.rect(0,0,W,H,fill=1,stroke=0)
    line(38,H-40,'PhysioLogic-3D', 'Bold',12)
    line(352,H-40,'V O L T V I S I O N A R I E S','Mono',10,teal)
    c.setStrokeColor(HexColor('#BDCFCA'));c.line(38,H-54,W-38,H-54)
    line(38,22,'INNODATA    /    TRACK 2     •     VISUAL TASK FACTORY','Mono',9,muted)
    line(W-66,22,format(num,'02'),'Mono',10)
    line(38,H-80,section.upper(),'Mono',10,teal)
    y=H-116
    para(title,24,ink,'Bold',16)
def para(t,size=12,color=ink,font='Book',space=10):
    global y
    for s in simpleSplit(t,font,size,W-78):
        line(38,y,s,font,size,color)
        y-=size*1.32
    y-=space
def heading(t):
    para(t,14,teal,'Bold',3)
def block(time,t,action=''):
    heading(time)
    if action:para(action,10.5,copper,'Bold',5)
    para(t,12.4,ink,'Book',14)
def finish():
    assert y>=38,(num,y)
    c.save()
    print(num,'pages')
def cue():
    page('Stage card   /   6 min 35 s + 25 s spare','One edit should change the answer.')
    for a,b in [
    ('00:00   •   Ask the jury','Which center is higher? Orange by 63 mm. Wait before each reveal. Lower orange 126 mm. Then restore it and relight. Sonnet scored 4/4, 0/4, 4/4 on this selected example.'),
    ('00:59   •   Explain the product','A customer specifies a physical skill and its failure condition. We generate matched tests, check the labels independently and grade predictions.'),
    ('01:32   •   Show the mechanism','Choose an answer. Rotate the options. Corrupt the key. Two archived camera measurements reject the changed label. Restore it.'),
    ('02:44   •   Zoom out','Camera scores 40/48 original, 25/48 geometry, 43/48 lighting, 16/16 hidden. Total 124/160 versus 72/160 blind. Repeated rotations share a scene.'),
    ('03:23   •   Challenge our own score','Qwen scored 123 then 213 out of 500. Stacking accounts for 87 of the 90 extra correct answers. The other 375 gained only three.'),
    ('04:00   •   Label the extension','Warehouse, seed 42. Always yes scores 91/100 then 50/100 by design. Camera rule resolves 374/576 versus random 281/576.'),
    ('04:50   •   Replay Assembly','Planned at 2 succeeds. Planned at 12 hits a wall. Turn-aware at 12 succeeds. Across 96 route-feasible variants, the two successful policies differ by 34.3% in mean time.'),
    ('05:55   •   Close','Show 1,440 plans, 10,080 questions, separate private keys. Move the sphere. Move the light. We manufacture the evidence that distinguishes those decisions.')]:
        para(a,12,teal,'Bold',2);para(b,10.8,ink,'Book',9)
    para('If extensions are restricted, select Original only before opening. If the server fails, double-click Stage.html. Keep the original solution deck and video available.',10.5,copper,'Bold')
start('Cue-Card.pdf');cue();finish()
start('Pitch-and-Defense.pdf')
cue()
page('01    /    Opening experiment','Give the jury the question first.')
block('0:00–0:27   •   Original view','Which sphere’s center is higher above the table? The orange one or the teal one? Take a second. Orange is higher by 63 millimeters. We asked Claude Sonnet 4.6 the same question with the four options in four different orders. It got every order right.','Open Stage.html. Wait three seconds, then press Space to reveal.')
block('0:27–0:44   •   Geometry','What about now? We lowered the orange sphere by 126 millimeters. The words and the possible answers stayed the same. Teal is now higher by exactly 63 millimeters. Claude missed all four orders.','Space for the second scene. Wait for the jury, then reveal.')
block('0:44–0:59   •   Lighting','One more. We restored the original heights and moved the light. Orange is higher again. Four correct answers. I picked this example because you can see the failure. In a moment I’ll show every result.','Advance once for lighting and once for the score.')
block('0:59–1:32   •   Product','Imagine an assembly robot checking which part is higher. Changing the light should preserve its decision. Changing the physical relationship should reverse it. How would you test both at scale? I’m Rhudhresh from VoltVisionaries. We built PhysioLogic-3D to turn a customer’s requirement into illustrated questions, verified answers and evidence of what a model misses.','Advance to the four manufacturing steps.')
page('02    /    Original submission','Show why the answers deserve trust.')
block('1:32–2:09   •   Demonstrate the grader','We store the physical identity of each marker separately from the letter beside an answer. Whichever letter you choose, we map it back to the marker. Watch what happens when I rotate the choices. The correct letter moves. The correct sphere stays the same. A gap of 25 millimeters or less counts as a tie. If a necessary marker is hidden, the model should abstain.','Open Evidence. Click an answer and change the rotation.')
block('2:09–2:44   •   Deliberately break it','A generator can make a mistake in its own label. So we check the saved camera evidence. Depth, segmentation and camera calibration give us a second way to estimate the sphere centers. Here I change the stored key. Both camera reconstructions disagree with it, and scoring stops. The full archived verifier also replays physics at two timesteps. Across 40 cases it passed 1,242 applicable checks and detected twenty deliberately planted errors.','Corrupt the key, then restore it. Return to Stage.')
block('2:44–3:23   •   Complete population','The camera test has twelve groups of three scenes, plus four hidden cases. With four answer orders each, that is 160 responses. Claude got 40 of 48 originals right, 25 of 48 after the physical change, 43 of 48 under relighting, and all sixteen hidden responses. Camera accuracy was 77.5 percent. Text alone reached 45 percent. The images helped. Our small sample still leaves uncertainty about the size of the edit effect.','Do not describe four orders as four independent scenes.')
page('03    /    Findings and extension','Investigate high scores, including ours.')
block('3:23–4:00   •   A misleading gain','A separate experiment made us question our own evaluation. After tuning Qwen on marked images, accuracy rose by eighteen percentage points. That sounds impressive. But 87 of 90 additional correct answers came from stacking. On the other 375 scenes we gained just three. The stacking labels were highly imbalanced. We could defend the higher score. We could not defend a claim that general physical reasoning had improved.','If original submission only, skip to the closing below.')
block('4:00–4:30   •   New work after submission','We added a configurable workstation after submission. Here’s why. In a hundred warehouse variants, just saying yes to every route question earns 91 correct. Our targeted generator searches for a one-cell change that flips the answer. We deliberately alternate the two sides of the boundary. The same guess now gets fifty. We changed what the test rewards.','Use the route comparison. Offer a jury-selected edit only if time permits.')
block('4:30–4:50   •   Request evidence','If the first camera is blocked, which view would help? Across 576 simulated tag cases, a geometry rule resolved 374. A seeded random choice resolved 281. The rule still abstained 202 times. This tests camera selection with perfect visible-tag detection.','Avoid describing this as learned vision.')
block('Original-only closing','Give us a skill, a physically meaningful change and a condition that should leave the answer unchanged. We can generate the paired evidence, challenge the answer key and expose where the model needs another test. That is the factory we want to build with Innodata.')
page('04    /    Motion and delivery','Finish with what a customer receives.')
block('4:50–5:25   •   A valid route can fail','This assembly layout has a clear route. At two cells per second the simulated cart reaches the goal. Now I ask for twelve on the same path. It collides before it can turn. Our third controller brakes in advance and reaches the goal. Twelve is the command. The acceleration limit determines how fast the robot actually moves.','Use the three recorded replays. In Studio select Assembly and the matching controller for a fresh run.')
block('5:25–5:55   •   Controlled test','Across 96 reachable versions of four floor plans, the slow planned controller finished every time, the fast planned controller collided every time, and the turn-aware controller finished every time. Comparing the two successful policies, mean simulated time fell from 11.035 seconds to 7.249. That is a 34.3 percent reduction under these specific conditions. It’s a simulated stress test. Hardware validation is a separate question.')
block('5:55–6:20   •   Commercial case','An Innodata customer could supply a floor plan, a robot footprint and the skill they need to evaluate. Our sample order contains 1,440 illustrated plans and 10,080 questions. The customer package has images and questions. A private audit package holds the answers and generation recipes. Score a model, find a failure and order more examples around it.')
block('6:20–6:35   •   Return to the opening','Move the sphere, and the answer should change. Move the light, and it should stay the same. We built PhysioLogic-3D to manufacture the evidence that tells those decisions apart. Thank you.','Stop. Keep the remaining 25 seconds for transitions.')
page('05    /    Jury strategy','Defend the evidence at the right scale.')
for h,t in [
('25%   Working implementation','Use the offline Studio. Edit a wall, find the one-cell change, run the assembly cart and export a small multi-task order. Keep the Stage replay ready as a fallback.'),
('25%   Accuracy and validation','Describe the second geometry calculation, the two timestep checks and the Python verifier that reconstructs the visible grid from SVG shapes. Show one rejected key.'),
('20%   Meaningful variation','Explain a physical flip, an appearance control and a necessarily unanswerable case. They require different model behaviors.'),
('15%   Originality and engineering','Show how an easy benchmark was diagnosed. The 50/50 correction is intentional. Do not claim it estimates the frequency of factory failures.'),
('15%   Practical impact and clarity','Give the customer only the evaluation ZIP. Keep model inputs separate from scoring. Explain who would review failures and why an order would be repeated.'),
('The hardest challenge','A conventional calibrated geometry solver is a strong baseline. The product tests whether an expensive multimodal model adds value. It can reveal that a simpler approach already solves the problem.'),
('Your role','Describe the decisions you personally made and identify assistance from AI tools. Do not claim outside judges, independent human results, deployments, hardware trials or partnerships that you cannot demonstrate.')]:
    heading(h);para(t,11.4)
page('06    /    Interpret the numbers','Separate observations from conclusions.')
for h,t in [
('What the 63 mm case proves','For this recorded triplet, all four option orders changed from correct to wrong under a physical edit. Lighting restored the original score after the original geometry was restored. Other triplets behaved differently.'),
('Statistical uncertainty','Original minus physical edit was +31.25 percentage points, with a 95% cluster bootstrap interval of −2.08 to +64.58. Original minus lighting was −6.25 points [−18.75, +6.25]. Both include zero. Treat these as descriptive sample effects.'),
('Camera evidence','Camera minus blind was +32.50 points [+21.59, +45.83]. We resampled whole scene groups, keeping repeated answer orders together. There were only 16 groups and many shared generation rules.'),
('Independent checks','Grid labels come from two algorithms. The Python export check reads graphical coordinates. Motion replay checks the recorded path geometrically. None of these is a separate real robot or a second physics simulator.'),
('How to describe scale','The 10,080-question customer ZIP contains 1,440 distinct images. The separate throughput run counts 11,880 distinct layouts and 83,160 questions. Do not add either to the original 40 scenes or call them frontier inference runs.'),
('What to leave out','The inherited figures of 69.9%, 3,456 replays, 98.9% and threefold enrichment belong to a different claimed package. Its underlying files were unavailable. The extension uses its own measured numbers.'),
('Backup decision','If the editor, projector or live setup fails, use the standalone Stage replay. If HTML is unavailable, use Delhi-Pitch.pptx. If extensions are disallowed, use the original submission and the first six Stage frames plus closing.')]:
    heading(h);para(t,11.1)
for index in range(12):
    group=qs[index*6:index*6+6]
    page('Jury drill   /   '+str(index+1).zfill(2)+' of 12',group[0][0])
    for j,(area,question,direct,deeper) in enumerate(group):
        para(str(index*6+j+1).zfill(2)+'    '+question,11.3,teal,'Bold',2)
        para(direct,10.4,ink,'Bold',2)
        para(deeper,10.1,muted,'Book',11)
finish()
