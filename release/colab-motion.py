"""Train a pre-motion risk model from the compact 100× simulation snapshot."""
import base64, csv, hashlib, json, time, zlib
from pathlib import Path
import numpy as np
import torch
from torch import nn

FAMILIES = ('Warehouse','Assembly','Inspection','Sorting')
POLICIES = ('direct','planned','turn-aware')
SPEEDS = (2,6,12)

def prepare(payload, policy, speed, holdout):
    rows = json.loads(zlib.decompress(payload))
    action = POLICIES.index(policy)*3 + SPEEDS.index(speed)
    kept = [r for r in rows if r[-1][action]!='?']
    n=len(kept)
    if len(rows)!=40000 or len({r[0] for r in rows})!=40000:
        raise ValueError('Missing or duplicate layouts')
    maps=np.zeros((n,4,12,16),dtype=np.float32)
    meta=np.zeros((n,6),dtype=np.float32)
    y=np.zeros(n,dtype=np.float32)
    test=np.empty(n,dtype=bool)
    for i,(lid,f,w,h,size,cell,sx,sy,gx,gy,packed,labels) in enumerate(kept):
        maps[i,0]=np.unpackbits(np.frombuffer(base64.b64decode(packed),np.uint8)).reshape(12,16)
        maps[i,1,sy:sy+size,sx:sx+size]=1
        maps[i,2,gy:gy+size,gx:gx+size]=1
        maps[i,3,:h,:w]=1
        meta[i,f]=1
        meta[i,4:]=[size/3,cell]
        y[i]=int(labels[action])
        test[i]=(int(lid,16)%5==0) if holdout=='mixed' else (f==FAMILIES.index(holdout))
    return kept,maps,meta,y,test

class RiskNet(nn.Module):
    def __init__(self,visual):
        super().__init__()
        self.visual=visual
        if visual:
            self.encoder=nn.Sequential(nn.Conv2d(4,12,3,padding=1),nn.ReLU(),
                nn.Conv2d(12,16,3,padding=1,stride=2),nn.ReLU(),
                nn.Conv2d(16,16,3,padding=1,stride=2),nn.ReLU(),nn.Flatten())
        self.predictor=nn.Sequential(nn.Linear(198 if visual else 6,48),nn.ReLU(),
                                    nn.Linear(48,24),nn.ReLU(),nn.Linear(24,1))
    def forward(self,settings,image):
        x=torch.cat((settings,self.encoder(image)),1) if self.visual else settings
        return self.predictor(x).flatten()

def roc(y,p):
    y=np.asarray(y,dtype=np.int64)
    p=np.asarray(p)
    if not np.isfinite(p).all(): raise ValueError('Nonfinite prediction')
    if len(np.unique(y))<2: return None,None
    order=np.argsort(-p)
    end=np.r_[np.flatnonzero(np.diff(p[order])!=0),len(y)-1]
    t=np.r_[0,np.cumsum(y[order])[end]] / y.sum()
    f=np.r_[0,np.cumsum(1-y[order])[end]] / (len(y)-y.sum())
    return float(np.sum(np.diff(f)*(t[1:]+t[:-1])/2)),(f,t)

def score(y,p):
    auc,curve=roc(y,p)
    predicted=p>=.5
    return dict(auc=auc,accuracy=float(np.mean(predicted==y)),brier=float(np.mean((p-y)**2)),
                missed=int(np.sum((y==1)&~predicted)),false_alarms=int(np.sum((y==0)&predicted))),curve

def run(payload,policy='planned',speed=6,holdout='mixed',epochs=5,seed=20261219,output='motion-study'):
    if not 1<=epochs<=50:raise ValueError('Choose 1–50 epochs')
    start=time.perf_counter()
    device=torch.device('cuda' if torch.cuda.is_available() else 'cpu')
    torch.set_num_threads(min(torch.get_num_threads(),4))
    if device.type=='cuda':
        torch.backends.cudnn.benchmark=False
        torch.backends.cudnn.deterministic=True
    folder=Path(output)
    folder.mkdir(parents=True,exist_ok=True)
    rows,maps,meta,y,test=prepare(payload,policy,speed,holdout)
    tr,te=np.flatnonzero(~test),np.flatnonzero(test)
    if len(set(y[tr]))<2:
        raise ValueError('Only one training outcome. Try planned at 6 cells/s.')
    print(f'{policy} at {speed} cells/s | {device} | {len(tr):,} train | {len(te):,} test | {40000-len(rows):,} held by QA')
    x,m,target=[torch.from_numpy(a).to(device) for a in (maps,meta,y)]
    rng=np.random.default_rng(seed)
    shuffled=te.copy()
    # Rotate complete maps, including both footprint masks, within family and robot size.
    for family in range(4):
        for size in (1,2,3):
            ids=np.flatnonzero((meta[te,family]==1)&(np.rint(meta[te,4]*3)==size))
            if not len(ids): continue
            if len(ids)==1: raise ValueError('Singleton shuffle group')
            ix=rng.permutation(ids)
            shuffled[ix]=te[np.roll(ix,1)]
    assert not np.any(shuffled==te) and set(shuffled)==set(te)
    predictions={}
    for visual in (False,True):
        torch.manual_seed(seed)
        rng=np.random.default_rng(seed)
        net=RiskNet(visual).to(device)
        opt=torch.optim.Adam(net.parameters(),lr=.003)
        name='Map + settings' if visual else 'Settings only'
        for epoch in range(epochs):
            net.train()
            order=rng.permutation(tr)
            for j in range(0,len(tr),512):
                idx=torch.as_tensor(order[j:j+512],device=device)
                opt.zero_grad(set_to_none=True)
                loss=nn.functional.binary_cross_entropy_with_logits(net(m[idx],x[idx]),target[idx])
                loss.backward()
                opt.step()
            print(f'{name} — epoch {epoch+1}/{epochs}',flush=True)
        net.eval()
        with torch.inference_mode():
            def predict(mapping):
                return torch.cat([torch.sigmoid(net(m[te[j:j+512]],x[mapping[j:j+512]]))
                                  for j in range(0,len(te),512)]).cpu().numpy()
            predictions[name]=predict(te)
            if visual: predictions['Shuffled map']=predict(shuffled)
        torch.save(net.cpu().state_dict(),folder/('map.pt' if visual else 'settings.pt'))
    metrics,curves={},{}
    for name,p in predictions.items():
        metrics[name],curves[name]=score(y[te],p)
        print(name,metrics[name])
    data=dict(policy=policy,speed=speed,holdout=holdout,epochs=epochs,seed=seed,
        device=str(device),torch=str(torch.__version__),numpy=np.__version__,
        payload_sha256=hashlib.sha256(payload).hexdigest(),train=len(tr),test=len(te),
        quarantined=40000-len(rows),positive=int(y[te].sum()),metrics=metrics,
        elapsed_seconds=round(time.perf_counter()-start,3))
    (folder/'metrics.json').write_text(json.dumps(data,indent=2),encoding='utf8')
    with (folder/'predictions.csv').open('w',newline='',encoding='utf8') as f:
        writer=csv.writer(f)
        writer.writerow(['layout','family','collision','shuffled_layout',*predictions])
        for i,k in enumerate(te):
            writer.writerow([rows[k][0],FAMILIES[rows[k][1]],int(y[k]),rows[shuffled[i]][0],
                             *[float(p[i]) for p in predictions.values()]])
    return data,curves

if __name__=='__main__':
    import sys
    run(Path(sys.argv[1]).read_bytes(),output=sys.argv[2])
