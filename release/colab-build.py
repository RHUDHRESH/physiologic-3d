"""Embed the accepted study data and offline training recipe into Colab."""
import base64, hashlib, json
from pathlib import Path
D=Path(__file__).resolve().parent
raw=(D.parent/'orders-local/scale100/colab.zlib').read_bytes()
sha=hashlib.sha256(raw).hexdigest()
if sha!='9b43327b57d1f543e647398ffde142cf8e5151dd261b718f0d6888109d871f49':
    raise ValueError('Unexpected dataset. Review the new snapshot before replacing the reference.')
code=(D/'colab-motion.py').read_text('utf8').split("if __name__==")[0]
cells=[]
def cell(name,s,kind='code',**kwargs):
    block=dict(id=name,cell_type=kind,metadata={'id':name,**kwargs},source=s.strip().splitlines(True))
    if kind=='code':block.update(outputs=[],execution_count=None)
    cells.append(block)
cell('intro',"""# PhysioLogic-3D / Predict a collision before moving
Run all cells in a standard Google Colab Python runtime. CPU is sufficient. PyTorch uses CUDA automatically if the runtime already has a GPU. No account keys, network fetches, installs or Drive mounts are used by this code.

This notebook contains **private simulation labels** for 40,000 layouts. Keep it away from blind model evaluation. All nine action labels are embedded. A question mark excludes a disputed trial. Choose one action for this experiment. The illustration uses a planned path at 6 cells/s. Turn-aware at 2 or 6 has no collision class in this study, so the notebook will reject that training request.

### What the robot knows
The settings baseline receives the family, footprint and scale. The convolutional model also receives four overhead rasters showing obstacles, start footprint, goal footprint and floor extent. The shuffled control swaps complete maps among held-out cases with the same family and footprint. The positive outcome is collision. No trajectory or post-action measurement is an input.

Mixed holdout reserves layouts using their ID modulo five. Alternatively withhold an entire family to test transfer. These generated layouts share templates and may be similar. The original study designated all layouts for evaluation. This new experiment repurposes them for training and testing a separate risk model. Reserve fresh worlds for any later tuning claims.
""",'markdown')
cell('config',"""#@title Select the engineering question
policy = 'planned' #@param ["direct", "planned", "turn-aware"]
speed = 6 #@param [2,6,12] {type:"raw"}
holdout = 'mixed' #@param ["mixed", "Warehouse", "Assembly", "Inspection", "Sorting"]
epochs = 5 #@param {type:"slider", min:1, max:20, step:1}
seed = 20261219 #@param {type:"integer"}
""",cellView='form')
cell('snapshot',"""#@title Load the embedded simulation snapshot and check its fingerprint
import base64, hashlib
payload=base64.b64decode('"""+base64.b64encode(raw).decode()+"""')
if hashlib.sha256(payload).hexdigest()!='"""+sha+"""':
    raise ValueError('The simulation snapshot changed.')
print(len(payload),'compressed bytes verified')
""",cellView='form')
cell('model',code)
cell('fit',"""#@title Fit both models and evaluate the two map conditions
out=Path('motion-study')
metrics,curves=run(payload,policy,int(speed),holdout,int(epochs),int(seed),out)""")
cell('interpret',"""## Read the curves
The ROC curve plots collision recall against the false alarm rate as the warning threshold moves. AUC measures how often a collision scores higher than a success, counting ties as half. A score of 0.5 represents chance ranking. The bar chart uses a fixed 0.5 threshold. A missed collision is an actual collision below this threshold. The score is a learned estimate with no guarantee of calibration. Inspect **both** error types before choosing a threshold. One training seed cannot establish a consistent advantage.
""",'markdown')
cell('chart',"""import matplotlib.pyplot as plt
colors=['#667d8c','#087563','#cf672c']
fig,(ax,errors)=plt.subplots(1,2,figsize=(12,4.7),layout='constrained')
ax.plot([0,1],[0,1],'--',color='#bbb')
for color,(name,curve) in zip(colors,curves.items()):
    if curve is not None:
        ax.plot(*curve,color=color,lw=2.5,label=f"{name}  {metrics['metrics'][name]['auc']:.3f}")
ax.set(title='Collision ranking',xlabel='False alarm rate',ylabel='Collision recall',xlim=(0,1),ylim=(0,1))
if any(v is not None for v in curves.values()): ax.legend(loc='lower right')
else: ax.text(.15,.65,'Only one test class, AUC unavailable')
idx=np.arange(3)
for key,label,offset,color in [('missed','Missed collisions',-.18,colors[2]),('false_alarms','False alarms',.18,colors[0])]:
    bars=errors.bar(idx+offset,[m[key] for m in metrics['metrics'].values()],.36,color=color,label=label)
    errors.bar_label(bars,padding=2)
errors.set_xticks(idx,['Settings','Map + settings','Shuffled map'])
errors.set(title='Prediction errors at 0.5',ylabel='Held-out trials')
errors.margins(y=.22)
errors.legend(loc='upper center',ncol=2)
fig.suptitle(f"{policy} at {speed} cells/s · {holdout} holdout · {metrics['test']:,} trials")
fig.savefig(out/'risk.png',dpi=160)
plt.show()""")
cell('export',"""#@title Save weights, held-out scores, figure and training settings
import shutil
archive=shutil.make_archive('Motion-Study','zip',out)
print(archive)
# Open the Files panel to download Motion-Study.zip before the runtime ends.
""")
nb=dict(nbformat=4,nbformat_minor=5,cells=cells,metadata=dict(kernelspec=dict(name='python3',display_name='Python 3',language='python'),language_info=dict(name='python'),colab=dict(name='Colab-Motion.ipynb')))
(D/'Colab-Motion.ipynb').write_text(json.dumps(nb,ensure_ascii=False,indent=1),encoding='utf8')
