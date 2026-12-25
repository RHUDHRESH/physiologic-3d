"""Render a narrated-by-presenter backup from the actual calibrated images and MuJoCo samples."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json, re, subprocess, os, functools
D=Path(__file__).resolve().parent
EV=D/'evidence'
def load(name):return json.loads((EV/(name+'.json')).read_text(encoding='utf8'))
a,p,c=map(load,['audit','production','perception'])
w=next(o['world'] for o in p['orders'] if o['name']=='assembly')
runs=json.loads(re.search(r',runs=(\[.*?\]);\n',(D/'Stage.html').read_text('utf8')).group(1))
assert [r['status'] for r in runs]==['success','collision','success']
fps=20
out=D/'Offline-Replay.mp4'
ink='#102934';teal='#087563';bg='#F6F7F2';copper='#B65120';muted='#455D64';pale='#E0E9E5'
@functools.lru_cache(None)
def font(size,face):
    name=['segoeui','segoeuib','consola'][face]
    return ImageFont.truetype(str(Path(os.environ.get('WINDIR','C:/Windows'))/'Fonts'/(name+'.ttf')),size)
def label(img,x,y,s,size,color=ink,face=1,width=None):
    f=font(size,face)
    maxw=width or 1225-x
    while f.getlength(s)>maxw:
        size-=1
        assert size>=16,s
        f=font(size,face)
    ImageDraw.Draw(img).text((x,y),s,font=f,fill=color,anchor='lt')
def page(n,section,title,footer):
    im=Image.new('RGB',(1280,720),bg)
    label(im,54,32,'PhysioLogic-3D',23)
    label(im,281,35,'/   '+section,21,teal,2)
    label(im,1042,35,'VOLT VISIONARIES',18,muted,2)
    ImageDraw.Draw(im).line((54,76,1226,76),fill='#C8D6D3',width=2)
    label(im,54,105,title,47)
    label(im,54,662,footer,21,muted,0,1080)
    label(im,1150,662,f'{n:02} / 11',19,teal,2)
    return im
def picture(im,name,x,y,s):
    pic=Image.open(EV/name).convert('RGB')
    pic.thumbnail((s,440),Image.Resampling.LANCZOS)
    im.paste(pic,(x,y))
def bars(im,items):
    for j,(name,v,t,col) in enumerate(items):
        y=218+99*j
        label(im,54,y,name,26,ink,1,325)
        dr=ImageDraw.Draw(im)
        dr.rectangle((395,y,1010,y+24),fill=pale)
        if v:dr.rectangle((395,y,395+round(v*615/t),y+24),fill=col)
        label(im,1055,y,f'{v} / {t}',28,col,2)
def put(im,seconds):
    raw=im.tobytes()
    for _ in range(round(seconds*fps)):pipe.stdin.write(raw)
pipe=subprocess.Popen(['ffmpeg','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1280x720','-r',str(fps),'-i','-','-an','-c:v','libx264','-preset','veryfast','-threads','4','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(out)],stdin=subprocess.PIPE)
try:
    for i,r in enumerate(a['scenes']):
        im=page(i+1,'RECORDED STUDY    /    SONNET 4.6',['Which sphere is higher above the table?','Lower orange by 126 mm.','Restore the geometry. Change the light.'][i],
                'Selected example   /   Two views of the same scene. Four answer orders for each scene.')
        picture(im,r['file'],54,194,830)
        label(im,920,239,['ORIGINAL','PHYSICAL EDIT','LIGHTING EDIT'][i],21,muted,2)
        put(im,[3,2,2][i])
        label(im,920,304,('Orange' if r['mm']>0 else 'Teal'),55,ink)
        label(im,920,378,f"by {abs(r['mm'])} mm",33)
        label(im,920,483,f"{r['score'][0]} / {r['score'][1]} correct",32,copper if i==1 else teal)
        put(im,3)
    im=page(4,'RECORDED STUDY    /    ALL CAMERA INPUTS','How often did the model get it right?',
        '40 scenes × 4 answer orders. Related images share a scene. Both edit intervals include zero.')
    bars(im,[(name,*a['variants'][key],col) for name,key,col in [('Original','base',teal),('Physical edit','critical_flip',copper),('Lighting only','nuisance_keep',teal),('Occluded','unanswerable_occluded',muted)]])
    put(im,6)
    im=page(5,'OFFLINE EXTENSION    /    CUSTOMER ORDER','Manufacture a test for a new floor plan.',
        'Four layout families. Each SVG was checked against the private answers by a second program.')
    picture(im,'warehouse-iso.png',54,179,630)
    for i,(n,t) in enumerate([(f"{p['images']:,}",'distinct floor plans'),('7','questions per plan'),(f"{p['questions']:,}",'verified questions')]):
        label(im,746,198+141*i,n,56,teal)
        label(im,746,272+141*i,t,25,muted,0)
    put(im,6)
    im=page(6,'OFFLINE EXTENSION    /    FAILURE DISCOVERY','How far can a constant “yes” get?',
        'Warehouse reachability, seed 42. Targeted generation deliberately balances yes and no.')
    bars(im,[(name,p['baseline'][key]['counts']['yes'],p['baseline'][key]['accepted'],col) for name,key,col in [('Standard','standard',copper),('Targeted','targeted',teal)]])
    label(im,54,470,'Change one wall. Recompute the answer.',36)
    label(im,54,536,'The test got harder for a model that ignores the picture.',28,muted,0)
    put(im,6)
    im=page(7,'OFFLINE EXTENSION    /    ACTIVE PERCEPTION','Which camera resolves the uncertainty?',
        'Programmed selector with perfect visible-tag detection. Each extra-view policy made 444 requests.')
    bars(im,[(name,r['correct'],r['cases'],teal if i==3 else muted) for i,(name,r) in enumerate(zip(['First view','Fixed camera','Random camera','Geometry rule'],c['summary']))])
    put(im,6)
    for i,r in enumerate(runs):
        im=page(8+i,'OFFLINE EXTENSION    /    MUJOCO REPLAY','Same route. '+['Start slowly.','Raise the speed command.','Brake before each turn.'][i],
                'Recorded trajectory on the Assembly preset. Playback is time-scaled. The clock shows simulated seconds.')
        plot=ImageDraw.Draw(im)
        s=43
        def pt(x,y):return (round(54+x*s),round(188+y*s))
        plot.rectangle((*pt(0,0),*pt(w['width'],w['height'])),fill=pale)
        for x in range(w['width']+1):plot.line((*pt(x,0),*pt(x,w['height'])),fill=bg,width=2)
        for y in range(w['height']+1):plot.line((*pt(0,y),*pt(w['width'],y)),fill=bg,width=2)
        for x,y in w['walls']:plot.rectangle((*pt(x,y),*pt(x+.96,y+.96)),fill=ink)
        gx,gy=w['goal']
        plot.ellipse((*pt(gx+.16,gy+.16),*pt(gx+.84,gy+.84)),fill=teal)
        label(im,673,216,r['policy'].upper(),24,teal,2)
        label(im,673,265,f"{r['speed']} cells/s",54)
        label(im,673,356,'Commanded speed',24,muted,0)
        n=[5,3,5][i]*fps
        for j in range(n):
            v=j/(n-1)
            frame=im.copy()
            plot=ImageDraw.Draw(frame)
            track=r['trace'][:round(v*(len(r['trace'])-1))+1]
            if len(track)>1:plot.line([pt(x+.5,y+.5) for x,y in track],fill=teal,width=4)
            x,y=track[-1]
            plot.rounded_rectangle((*pt(x+.05,y+.05),*pt(x+.95,y+.95)),6,fill='#D36E30',outline=ink,width=2)
            label(frame,673,444,f"{v*r['seconds']:05.2f} s",43,ink,2)
            put(frame,1/fps)
        label(frame,673,531,'Reached the goal' if r['status']=='success' else 'Collision',37,teal if i!=1 else copper)
        put(frame,1.5)
    m=a['motion']
    im=page(11,'OFFLINE EXTENSION    /    96 REACHABLE LAYOUTS','Did the simulated robot reach its goal?',
        'Simplified planar dynamics. Swept geometry agreed on all 864 trajectories across nine controller settings.')
    bars(im,[(name,r['success'],r['runs'],col) for name,r,col in [('Planned at 2',m['slow'],teal),('Planned at 12',m['fast'],copper),('Turn-aware at 12',m['turn'],teal)]])
    label(im,54,553,f"Mean time fell by {m['reduction']:.1f}% between the two successful policies.",31)
    put(im,7)
finally:
    pipe.stdin.close()
    if pipe.wait():raise RuntimeError('Video encoding failed')
print(out.name,out.stat().st_size)
