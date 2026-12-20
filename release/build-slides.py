"""Build Delhi-Pitch.pptx offline with Python 3, python-pptx, Pillow and Node.js."""
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree
import json
import subprocess
from PIL import ImageFont
from pptx import Presentation
from pptx.util import Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE, MSO_CONNECTOR
from pptx.enum.text import MSO_ANCHOR, MSO_AUTO_SIZE, PP_ALIGN

ROOT = Path(__file__).resolve().parent
EV = ROOT / 'evidence'
OUT = ROOT / 'Delhi-Pitch.pptx'
read = lambda name: json.loads((EV / name).read_text(encoding='utf8'))
audit, production, cameras, motion = map(read, ['audit.json', 'production.json', 'perception.json', 'motion.json'])
scenes, q, m = audit['scenes'], audit['qwen'], audit['motion']
before, fixed, random, informed = cameras['summary']
std, focus, pairs = production['baseline'].values()
orders = {r['name']: r['world'] for r in production['orders']}

# Use exactly the interactive demo's MuJoCo trials and camera request.
js = """
import {preset} from './engine.mjs'
import {sceneFor,observe,requestCamera} from './perception.mjs'
import {simulate} from './motion.mjs'
const demo = sceneFor(preset(),67)
const request = requestCamera(demo,observe(demo,1,'B'),'informed',67*7129)
const runs = []
for (const [policy,speed] of [['planned',2],['planned',12],['turn-aware',12]]) {
  const r = await simulate(preset('assembly'),{policy,speed})
  runs.push({status:r.status,route:r.route,seconds:r.seconds,obstacle:r.replay.obstacle,ok:r.replayAgrees})
}
console.log(JSON.stringify({demo,request,runs}))
"""
live = json.loads(subprocess.check_output(['node','--input-type=module','-e',js],cwd=ROOT))
runs = live['runs']
assert [r['status'] for r in runs] == ['success','collision','success']
assert all(r['ok'] and r['route'] == runs[0]['route'] for r in runs)
assert runs[1]['obstacle'] == [4,1] and live['request']['camera'] == 3
assert [r['score'] for r in scenes] == [[4,4],[0,4],[4,4]]
assert [r['mm'] for r in scenes] == [63,-63,63]
assert [r['truth'] for r in scenes] == ['A','B','A']
assert audit['checks']==1242 and audit['failed']==0 and audit['mutations']==[20,20]
assert audit['variants']['critical_flip']==[25,48]
assert q['overall']=={'C0':[123,500],'C1':[213,500]}
assert q['stack']=={'C0':[14,125],'C1':[101,125]}
assert q['other']=={'C0':[109,375],'C1':[112,375]}
preds = [json.loads(line) for line in (EV/'qwen.jsonl').read_text().splitlines()]
stack = [r for r in preds if r['condition']=='C1' and r['pillar_id']==2]
assert len(stack)==125 and sum(r['answer_index']==r['prediction'] for r in stack)==101
assert (production['images'],production['questions'])==(1440,10080)
assert (std['counts']['yes'],focus['counts']['yes'],pairs['accepted'])==(91,50,1000)
assert [r['correct'] for r in cameras['summary']]==[132,281,281,374]
assert (cameras['worlds'],cameras['cases'],informed['abstained'])==(192,576,202)
assert (m['worlds'],m['runs'],m['agreements'])==(96,864,864)
assert (m['slow']['success'],m['fast']['collision'],m['turn']['success'])==(96,96,96)
assert motion['runs']==motion['agreements']==864 and round(m['reduction'],1)==34.3
assert round(100*(1-m['turn']['meanSuccessSeconds']/m['slow']['meanSuccessSeconds']),1)==34.3

deck = Presentation()
deck.slide_width, deck.slide_height = Pt(960), Pt(540)
deck.core_properties.title = 'PhysioLogic-3D | Visual Task Factory'
deck.core_properties.author = 'VoltVisionaries'
ink, paper, teal, copper = '102934','F6F7F2','087563','B44E19'
mint, orange, white, muted, line = '70DEC2','FFAB70','FFFFFF','455F69','D7E2DF'
rgb = RGBColor.from_string
fonts = Path('C:/Windows/Fonts')
metrics = {}
for bold, font in [(False,'segoeui.ttf'),(True,'segoeuib.ttf')]:
    path = fonts / font
    if not path.exists():
        path = Path('/usr/share/fonts/truetype/dejavu') / ('DejaVuSans-Bold.ttf' if bold else 'DejaVuSans.ttf')
    if path.exists():
        metrics[bold] = ImageFont.truetype(str(path), 256)

def box(x,y,w,h,fill,ellipse=False):
    shape = slide.shapes.add_shape(MSO_SHAPE.OVAL if ellipse else MSO_SHAPE.RECTANGLE, *map(Pt,(x,y,w,h)))
    shape.fill.solid()
    shape.fill.fore_color.rgb = rgb(fill)
    shape.line.fill.background()
    shape.shadow.inherit = False
    return shape

def stroke(x,y,u,v,color=teal,size=2):
    shape = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT,*map(Pt,(x,y,u,v)))
    shape.line.width = Pt(size)
    shape.line.color.rgb = rgb(color)

def text(x,y,w,words,size=17,color=ink,bold=False,align='left'):
    words = str(words)
    if metrics:
        length = max(metrics[bold].getlength(s) for s in words.splitlines())/256
        size = min(size, (w-2)/max(.1,length)*.975)
    height = size*1.35*len(words.splitlines())
    shape = slide.shapes.add_textbox(*map(Pt,(x,y,w,height)))
    shape.name = words.splitlines()[0][:75]
    tf = shape.text_frame
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.word_wrap = False
    tf.vertical_anchor = MSO_ANCHOR.TOP
    tf.margin_top = tf.margin_left = tf.margin_right = tf.margin_bottom = Pt(0)
    for i, part in enumerate(words.splitlines()):
        p = tf.add_paragraph() if i else tf.paragraphs[0]
        p.space_after = p.space_before = Pt(0)
        p.line_spacing = Pt(size * 1.29)
        p.alignment = {'left':PP_ALIGN.LEFT,'right':PP_ALIGN.RIGHT,'center':PP_ALIGN.CENTER}[align]
        r = p.add_run()
        r.text = part
        r.font.name = 'Segoe UI'
        r.font.size = Pt(size)
        r.font.bold = bold
        r.font.color.rgb = rgb(color)

def page(section,title,source,notes,dark=False):
    global slide
    slide = deck.slides.add_slide(deck.slide_layouts[6])
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = rgb(ink if dark else paper)
    accent, fg, quiet = (mint, white, 'BCD2D5') if dark else (teal, ink, muted)
    box(42,27,16,5,accent)
    text(69,20,540,section.upper(),12,accent,True)
    text(650,20,268,'PhysioLogic-3D   /   VoltVisionaries',12,quiet,True,'right')
    text(42,53,876,title,34,fg,True)
    box(42,498,876,.8,'45616A' if dark else line)
    text(42,505,810,source,10.5,quiet)
    text(854,503,64,f'{len(deck.slides):02} / 11',12,quiet,True,'right')
    slide.notes_slide.notes_text_frame.text = notes+'\n\nSource — '+source

def chart(x,y,w,title,items,accent=teal,gap=73):
    text(x,y,w,title,15,muted,True)
    for i,(label,(a,b),paint) in enumerate(items):
        v = y+40+i*gap
        text(x,v,w*.60,label,17,ink,True)
        text(x+w*.56,v,w*.44,f'{a}/{b}   {100*a/b:.1f}%',16,paint,True,'right')
        box(x,v+30,w,10,line)
        box(x,v+30,w*a/b,10,paint)

def grid(world,x,y,s,route=(),hit=None,camera=False):
    width,height = world['width'],world['height']
    box(x,y,width*s,height*s,'E7EEEB')
    for i in range(1,width):
        box(x+i*s-.45,y,.9,height*s,white)
    for i in range(1,height):
        box(x,y+i*s-.45,width*s,.9,white)
    for u,v in world['walls']:
        box(x+s*u+1,y+s*v+1,s-2,s-2,copper if [u,v]==hit else ink)
    def center(p):
        return x+s*(p[0]+.5),y+s*(p[1]+.5)
    def mark(p,label,paint):
        u,v = center(p)
        box(u-.43*s,v-.43*s,.86*s,.86*s,paint,True)
        text(u-.42*s,v-.34*s,.84*s,label,.47*s,white,True,'center')
    if camera:
        for p in world['bays']:
            stroke(*center(world['cameras'][2]),*center(p),teal,2.8)
        for i,p in enumerate(world['cameras']):
            mark(p,i+1,teal if i==2 else muted)
        for i,p in enumerate(world['bays']):
            mark(p,'AB'[i],copper if i else muted)
    else:
        for a,b in zip(route,route[1:]):
            stroke(*center(a),*center(b),teal,3.5)
        mark(world['start'],'S',teal)
        mark(world['goal'],'G',copper)

for i,(r,title,event) in enumerate(zip(scenes,
        ['Which marker center is higher?', 'Lowering A reverses the answer', 'Moving the light keeps A higher'],
        ['Original scene','A drops 126 mm','Only the light moves'])):
    page(f'Archived camera test   /   Scene {i+1} of 3',title,
         f"evidence/{r['file']}   •   audit.json   •   {r['id']}   •   Claude Sonnet 4.6",
         [
          'Open by asking the audience to compare orange A and teal B using both camera views. We are VoltVisionaries. Our factory makes visual reasoning failures reproducible. The physical height difference is 63 mm, above the 25 mm tie threshold. The four responses rotate the answer options on one example.',
          'Keep the question, camera positions and lighting fixed. The orange center drops from 183 to 57 mm. Teal remains at 120 mm. Both archived camera reconstructions confirm the new label. Sonnet missed all four answer orders on this example.',
          'Reset to the base geometry and move the light. The correct label stays A. This selected triplet separates a physical change from a lighting control. The next slide includes all forty scenes.'
         ][i],True)
    slide.shapes.add_picture(str(EV/r['file']),Pt(42),Pt(129),width=Pt(672))
    text(742,133,176,event,17,white,True)
    text(742,184,176,'A is orange, B is teal',14,'BCD2D5')
    text(740,201,178,r['truth']+'   +63 mm',27,orange if r['truth']=='A' else mint,True)
    box(742,277,171,1,'45616A')
    text(742,307,176,'Sonnet 4.6',15,white,True)
    text(739,326,176,' / '.join(map(str,r['score'])),46,orange if i==1 else mint,True)
    text(742,401,176,'correct across four\nanswer orders',15,'BCD2D5')

page('Archived model evaluation   /   Claude Sonnet 4.6',
     'After physical changes, 23 of 48 answers were wrong',
     'evidence/audit.json   •   sonnet.jsonl   •   40 scenes × 4 option orders per input',
     'The model received camera views, a blueprint or text alone. Camera views added 52 correct responses over text alone. Four option orders for one scene are correlated. The 48 physical-change responses come from 12 scenes. The verifier passed 1,242 checks and caught all 20 injected errors. These are verifier tests.')
chart(42,133,396,'All responses by input',[(label,audit['conditions'][key],c) for label,key,c in [
    ('Camera views','visual',teal),('Blueprint','blueprint',muted),('Text alone','blind',muted)]])
chart(509,133,409,'Camera responses by scene type',[(label,audit['variants'][key],c) for label,key,c in [
    ('Original','base',teal),('Physical change','critical_flip',copper),('Lighting change','nuisance_keep',teal),('Hidden marker','unanswerable_occluded',teal)]],gap=63)
text(42,447,876,'The verifier passed 1,242 checks and caught all 20 injected errors.',19,ink,True)

page('Archived model evaluation   /   Qwen2.5-VL-3B',
     'Stacking accounts for 87 of 90 extra correct answers',
     'evidence/qwen.jsonl   •   audit.json   •   C0 base and C1 tuned on the marked-image evaluation',
     'On 500 marked-image tasks the tuned model went from 123 to 213 correct. Other tasks gained only three correct answers. This is a separate model and dataset from the camera evaluation. The aggregate gain tells us little about generalization across task families.')
text(42,132,850,'Correct responses on the same 500 marked-image tasks',18,muted)
for x,w,t in [(42,258,'Task group'),(320,148,'Base'),(494,148,'Tuned'),(683,210,'Net gain')]:
    text(x,201,w,t,15,muted,True)
for i,(label,key) in enumerate([('Stacking','stack'),('Other tasks','other'),('All tasks','overall')]):
    y=234+53*i
    box(42,y,876,1,line)
    c0,c1 = q[key]['C0'],q[key]['C1']
    for x,w,t in [(42,254,label),(320,150,'%d / %d'%tuple(c0)),(494,150,'%d / %d'%tuple(c1)),(683,210,'+'+str(c1[0]-c0[0]))]:
        text(x,y+9,w,t,21,teal if x==683 else ink,i==2 or x==683)
text(42,429,876,'On the other 375 tasks, tuning added only three correct answers.',19,copper,True)

page('Offline extension   /   Visual orders',
     'One floor plan supports seven kinds of questions',
     'evidence/production.json   •   production.mjs   •   four orders of 360 layout variants each',
     'The following experiments run entirely offline. Start with a customer floor plan, edit walls and robot size, then choose a seed and generation mode. The illustration shows the warehouse preset with start S and goal G. The recorded lot spans warehouse, assembly, inspection and sorting plans. It includes related variants, with a separate geometry check on each answer.')
grid(orders['warehouse'],42,141,29,[[1,4],[12,4]])
text(42,446,408,'Warehouse   /   Can the robot get from S to G?',16,ink,True)
text(498,132,420,'1,440',48,teal,True)
text(500,201,418,'distinct floor plans across four orders',17,ink,True)
text(498,245,420,'10,080',48,teal,True)
text(500,314,418,'questions with checked answers',17,ink,True)
text(500,376,418,'Route, distance, robot clearance, line of sight,\npallet capacity, obstacle groups and pallet fit.',17,muted)

page('Offline extension   /   Label balance',
     'An always-yes rule scored 91% without an image',
     'evidence/production.json   •   Warehouse reachability   •   seed 42   •   100 tasks per sample',
     'A rule that always predicts yes scores 91 on a standard sample of 100. A targeted sample at the same seed makes that shortcut worth 50. These are two generated sets, with no model training between them. The separate paired run produced one thousand pairs, each differing by one obstacle and reversing reachability.')
for i,(label,value) in enumerate([('Standard sample',91),('Targeted sample',50)]):
    y = 145+i*111
    text(42,y,520,label,21,ink,True)
    text(655,y,263,f'{value} / 100 correct',21,teal,True,'right')
    cut = 876*value/100
    box(42,y+41,cut,43,teal)
    box(42+cut,y+41,876-cut,43,'EACCB8')
    text(49,y+48,cut-14,f'{value} yes',18,white,True,'center')
    text(48+cut,y+48,864-cut,f'{100-value} no',18,ink,True,'center')
text(42,399,875,'A separate run generated 1,000 pairs of floor plans.',20,ink,True)
text(42,435,875,'Changing one obstacle reversed the route answer in every pair.',18,muted)

page('Offline extension   /   Active perception',
     'Camera choice beat random by 93 correct answers',
     'evidence/perception.json   •   perception.mjs   •   192 edited layouts × 3 tag states',
     'Compare the informed rule with seeded random selection. Each policy requests one view after each of 444 first-view abstentions. The selector sees wall and bay geometry, plus the first observation. It chooses the camera revealing the most unseen bays. On 249 ties it picks the lower number. The 202 remaining ambiguities require abstention. Visibility is perfect. These are deterministic rules, without a learned vision model.')
grid(live['demo'],42,151,25,camera=True)
text(42,417,355,'Camera 3 sees both bays.',18,teal,True)
text(42,448,355,'Warehouse example   /   Case 67',14,muted)
chart(444,133,474,'Correct out of 576, counting abstentions as misses',[
    (label,(r['correct'],r['cases']),paint) for label,r,paint in [
        ('First view',before,muted),('Fixed camera',fixed,muted),
        ('Seeded random',random,copper),('Most bays revealed',informed,teal)]],gap=58)
text(444,410,470,'The geometric rule abstained on 202 cases\nwhere the available views left several answers.',16,ink,True)

page('Offline extension   /   MuJoCo motion',
     'A valid route can still end in a collision',
     'motion.mjs   •   Assembly preset   •   MuJoCo 4.1.0   •   10 ms simulation steps',
     'The planned controller hits the wall at column 4, row 1 at a requested 12 cells per second. It does not reach that requested speed before impact. The turn-aware controller budgets braking distance before each waypoint. These runs use the same route and a 10 kg sliding box with a 4 m/s² acceleration limit. Independent swept geometry replay agrees on contact or arrival.')
grid(orders['assembly'],42,142,30,runs[0]['route'],hit=[4,1])
text(42,454,362,'Copper wall marks the first collision.',15,copper,True)
for i,(label,outcome,row) in enumerate(zip(['Planned at 2 cells/s','Planned at 12 cells/s','Turn-aware at 12 cells/s'],['Arrived','Hit wall','Arrived'],runs)):
    y = 142 + 108*i
    text(460,y,460,label,17,muted,True)
    text(460,y+29,458,f"{outcome} in {row['seconds']:.2f} s",27,copper if i==1 else teal,True)
    if i<2:
        box(460,y+86,456,1,line)

page('Offline extension   /   Controller benchmark',
     'The faster turn-aware setting cut mean time by 34.3%',
     'evidence/motion.json   •   audit.json   •   96 reachable layouts × 3 policies × 3 requested speeds',
     'Compare the 96 slow planned successes with the 96 turn-aware successes on the same layouts. The speed setting and controller both change, so this is a system comparison. Independent swept geometry replay agreed with all 864 simulation outcomes. This synthetic planar model omits wheel slip and rotation. Hardware needs separate calibration and testing.')
text(42,130,876,'Both successful settings reached the goal on all 96 layouts.',19,muted)
for i,(label,row) in enumerate([('Planned at 2 cells/s',m['slow']),('Turn-aware at 12 cells/s',m['turn'])]):
    y=203+83*i
    text(42,y,710,label,19,ink,True)
    text(720,y,198,f"{row['meanSuccessSeconds']:.3f} s",19,ink,True,'right')
    box(42,y+37,876,17,line)
    box(42,y+37,876*row['meanSuccessSeconds']/m['slow']['meanSuccessSeconds'],17,teal if i else muted)
text(42,395,876,'The planned controller at 12 cells/s collided on all 96 layouts.',19,copper,True)
text(42,438,876,'Independent geometry replay agreed with all 864 simulated outcomes.',17,muted)

page('Customer workflow   /   Visual Task Factory',
     'Turn a customer floor plan into an evaluation',
     'Studio   •   Factory   •   Evaluation   •   Evidence   /   PhysioLogic-3D, VoltVisionaries',
     'Invite the customer to bring one floor plan and a set of model predictions. Agree on the target task and the error that matters. Keep private labels separate, score returned predictions by ID, and generate targeted cases for the weakest family. Recheck on unseen layouts before making any claims about generalization.',True)
for i,(label,desc) in enumerate([
    ('Define the order','Set the layout, robot dimensions and question mix.'),
    ('Deliver the test','Share images and questions. Keep answer keys private.'),
    ('Score predictions','Compare the model with a constant-answer rule.'),
    ('Retest the failure','Generate targeted cases and test fresh layouts.')]):
    y=134+71*i
    text(42,y,54,f'0{i+1}',19,mint,True)
    text(100,y,247,label,20,white,True)
    text(366,y+2,550,desc,17,'D3E4E6')
    box(42,y+47,876,.8,'45616A')
text(42,430,876,'Pilot proposal   /   One floor plan, one model, one failure to investigate.',20,mint,True)

assert len(deck.slides)==11
deck.save(OUT)
with ZipFile(OUT) as z:
    assert z.testzip() is None
    for name in z.namelist():
        if name.endswith(('.xml','.rels')):
            root = ElementTree.fromstring(z.read(name))
            if name.endswith('.rels'):
                assert all(rel.attrib.get('TargetMode')!='External' for rel in root)
verified = Presentation(OUT)
for page in verified.slides:
    assert page.has_notes_slide and 'Source' in page.notes_slide.notes_text_frame.text
    for shape in page.shapes:
        assert min(shape.left,shape.top)>=0
        assert shape.left+shape.width <= deck.slide_width and shape.top+shape.height <= deck.slide_height
print(f'{OUT.name} verified. {len(verified.slides)} slides with speaker notes, no external resources.')
