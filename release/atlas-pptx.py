"""Transfer the verified 16:9 PDF pages to portable, font-independent PowerPoint slides."""
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile
import pypdfium2 as pdf
from pptx import Presentation
from pptx.util import Inches
D=Path(__file__).resolve().parent
notes=[
"Ask the customer what decision the robot has to make, where it operates and what a wrong answer costs. Show the order desk. A grid puzzle tests geometry. A trajectory tests execution. The experiments use separate datasets.",
"Count obstacle layouts first. Each accepted plan gets seven questions. The independent checker reads the delivered SVG, recovers the geometry and calculates the answers again. The million figure counts questions. The 144,000 figure counts layouts.",
"Can we score well without seeing the floor? A lookup uses the wording from three presets and tests on the remaining one. Rotate the held-out preset four times. On reachability it scores 76.0 percent versus 66.9 for the majority answer. This is evidence of a shortcut.",
"Fix the diagnostic by pairing two plans with the same wording and opposite labels. Any deterministic answer from that wording alone now gets one of two. These pairs may change several things at once. The separate Studio intervention edits a single obstacle.",
"Watch the same floor at one requested speed. Choosing waypoints changes the path. Slowing at corners changes how the cart follows it. In Motion Lab, click a cell in the controller matrix, then press Play. A second geometric check inspects the sampled trace.",
"Read each cell as successes divided by trials. Nine runs share each layout. Turn-aware finished all 216 trials across both orders. These are reachable layouts, with static obstacles and a fixed planar cart. Hardware transfer is untested.",
"At a deadline, read the share of all trials that have already reached the goal. Collisions stay in the denominator. Restricting the comparison to successful trials could make an unreliable controller look faster.",
"How did a system that sees no image rank collision risk this well? We looked up training collision frequency by order, policy and requested speed. All nine trials per layout stay together. AUC is a ranking measure. The interval resamples test layouts within each order with the training table fixed. Click Held-out risk in Data lab to inspect the 162 scores. For a harder visual benchmark, match settings across opposite outcomes and test on new layouts."
]
notes.extend([
"Now change the test population. The earlier 648 trials used two orders. This larger, separate study covers 400 edited layouts with nine trials on each. Turn-aware failed once. Show that exact trial in Failure Lab before interpreting the near-perfect percentage.",
"The verifier receives the world and waypoints. It integrates new positions independently of the MuJoCo trace. At 10 ms every verdict and stop time matched. Finer updates also change the controller timing. Twelve extra collisions at 2.5 ms show why the precise simulation contract matters.",
"Every arm gets 138 layouts. One-wall edits near the failure yield 133 collisions. Larger edits with the same anchors yield 97. Broader variation yields none. All 414 are selected diagnostic examples, not an unbiased estimate of fleet risk. The speed cap is a tested mitigation for this neighborhood.",
"More failures are useful only if they help the next decision. A separate reachability learner uses engineered grid features. We compare equal additional label budgets. On held-out layouts the targeted strategy wins nine runs and loses eleven. Keep the random control in the next experiment.",
"Here is the commercial task. Specify the physics, define the outcome and change one factor. Of 770 adjacent force increases, 60 turn an arrival into a miss. Open the force heat map and replay a specific pair. These are simulated results under a fixed contact model."
])
deck=Presentation()
deck.slide_width=Inches(40/3)
deck.slide_height=Inches(7.5)
deck.core_properties.title='PhysioLogic-3D | Benchmark atlas'
deck.core_properties.author='PhysioLogic-3D'
with pdf.PdfDocument(D/'Atlas.pdf') as doc:
    assert len(doc)==len(notes)
    for p,note in zip(doc,notes):
        text=p.get_textpage().get_text_range()
        assert len(text)>100 and 'Â' not in text and 'collision?success' not in text
        raw=BytesIO()
        p.render(scale=1.5).to_pil().save(raw,'PNG')
        slide=deck.slides.add_slide(deck.slide_layouts[6])
        picture=slide.shapes.add_picture(raw,0,0,deck.slide_width,deck.slide_height)
        picture._element.nvPicPr.cNvPr.set('descr',text)
        slide.notes_slide.notes_text_frame.text=note
out=D/'Atlas.pptx'
deck.save(out)
with ZipFile(out) as z:
    assert z.testzip() is None
copy=Presentation(out)
assert len(copy.slides)==13
for slide,note in zip(copy.slides,notes):
    assert len(slide.shapes)==1 and slide.shapes[0].image.size==(2160,1215)
    assert slide.notes_slide.notes_text_frame.text==note
print('Thirteen slides, embedded figures and notes verified.')
