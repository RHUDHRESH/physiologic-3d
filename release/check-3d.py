"""Independently check the sample ZIPs after PNG encoding. Needs Pillow."""
import hashlib,io,json,math,sys,zipfile
from collections import Counter
from pathlib import Path
from PIL import Image
root=Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).resolve().parent/'examples-3d'
def check(ok,why):
    if not ok: raise ValueError(why)
def read_lines(archive,name):
    return [json.loads(x) for x in archive.read(name).splitlines()]
def by_id(rows):
    result={r['id']:r for r in rows}
    check(len(rows)==len(result),'duplicate ID')
    return result
def outline(im,color):
    mask=Image.new('1',im.size)
    values=im.get_flattened_data() if hasattr(im,'get_flattened_data') else im.getdata()
    mask.putdata([px[:3]==color for px in values])
    x,y,u,v=mask.getbbox()
    return (x+u)/2,(y+v)/2,(u-x+v-y)/4
with zipfile.ZipFile(root/'Evaluation-endpoints.zip') as prompts, zipfile.ZipFile(root/'PRIVATE-endpoints.zip') as private, zipfile.ZipFile(root/'PRIVATE-sweep.zip') as traces:
    questions=by_id(read_lines(prompts,'questions.jsonl'))
    keys=by_id(read_lines(private,'answers.jsonl'))
    evidence=by_id(read_lines(private,'evidence.jsonl'))
    skipped=json.loads(private.read('rejections.json'))
    check(questions.keys()==keys.keys()==evidence.keys() and bool(keys),'ID mismatch')
    check(sorted([e['index'] for e in evidence.values()]+[r['index'] for r in skipped])==list(range(len(traces.namelist()))),'coverage')
    check(set(prompts.namelist())=={'questions.jsonl','README.txt'}|{q['image'] for q in questions.values()},'blind file list')
    for key,q in questions.items():
        check(set(q)=={'id','question','image'},'blind row schema')
        item=evidence[key]
        im=Image.open(io.BytesIO(prompts.read(q['image']))).convert('RGBA')
        check(hashlib.sha256(im.tobytes()).hexdigest()==item['digest'],'pixel digest')
        x,y,_=outline(im,(224,0,96))
        gx,gy,rad=outline(im,(0,104,78))
        check(abs(math.dist((x,y),(gx,gy))-rad)>6,'ambiguous pixels')
        visual=math.dist((x,y),(gx,gy))<=rad
        row=json.loads(traces.read('trial-%d.json'%item['index']))
        s=row['spec']
        check(s==item['spec'],'recipe mismatch')
        last=row['run']['frames'][-1]
        p=next(p['position'] for p in last['poses'] if p['id']==s['target'])
        physical=math.dist(p[:2],s['goal']['center'])<=s['goal']['radius']
        check(visual==physical and keys[key]['answer']==('yes' if physical else 'no'),'wrong key')
    print(len(keys),'delivered images checked against pixels, traces and answers.',len(skipped),'excluded.',dict(Counter(r['answer'] for r in keys.values())))
