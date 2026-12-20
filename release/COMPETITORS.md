# Innodata Visual Task Factory · Public repository review

**Presenter research · 19 December 2026**

Fourteen distinct projects below explicitly identify the Innodata visual challenge in their public documentation. Seven also appear in [Team KKCA’s public comparison](https://github.com/Sanjay-Sunil/third-angle/blob/ec80ac52d712deab47bde6641205e7a463be023d/research_notes/competitor_analysis/00-INDEX-and-action-plan.md). The [Hack2skill event page](https://hack2skill.com/event/innodata/?sectionid=6aee18049be15aea6703ac81) describes the New Delhi final but does not establish a repository roster. A project README establishes what its authors built for the challenge. Selection, actual submission and the version shown in Delhi remain unverified unless stated otherwise.

## Seven projects identified in the peer comparison

The team names marked † come from the peer comparison alone. Links in the first column open the repositories. Links in the next column open the exact revisions reviewed.

| Repository and team | What the public files show | What to demonstrate in PhysioLogic-3D |
| --- | --- | --- |
| [Kernle AI](https://github.com/prateekxai/innodata-dumaloo) · Dum Aloo | The [reproducibility test](https://github.com/prateekxai/innodata-dumaloo/blob/9ab2f68a0caac7602075edf3716c688bfd6aa7bb/tests/test_reproducible.py) compares task content independently of platform differences in antialiasing. The generator varies visual density and camera effects. | Regenerate a seed and name exactly which properties must match. Show a light change that preserves the answer. |
| [Third Angle](https://github.com/Sanjay-Sunil/third-angle) · KKCA | The [cube-count generator](https://github.com/Sanjay-Sunil/third-angle/blob/000da87887199e58d493eadac8e03ad892f27438/thirdangle/families/count.py) accepts a three-view drawing when its minimum and maximum possible counts agree with the generated part. | Show the complementary case. When the visible evidence allows two outcomes, explain why the model should abstain and which new view could decide it. |
| [PipeForge / PipeSight Ops](https://github.com/Nagarajan-26/pipeforge) · Vektor Labs† | Its [paired-case checks](https://github.com/Nagarajan-26/pipeforge/blob/21fb3d2874f27cacdbde902545ce69ba6ccdf3c2/src/pipeforge/twins/validation.py) hold the pipeline graph fixed and test how changing a fault affects the diagnosis. | Keep the scene and question fixed while pointing to the one intervention that changes the result. |
| [SUBTEXT](https://github.com/24f3003188/subtext) · Ajeet† | The [claims benchmark](https://github.com/24f3003188/subtext/blob/f54d05d2a75ecff61971ebcb53090ea156072513/README.md) asks whether a model notices pen marks that change the payable amount on a synthetic document. | Translate an error into a decision. Would the cart have reached its goal with that controller? |
| [Knotwork](https://github.com/swaritbkp/vsfactory) · Team Bilota | Its [gauge reader](https://github.com/swaritbkp/vsfactory/blob/0a6273b30f0a4a74d2b93a2f15d1d3f845e165c0/src/knotwork/knotcore/gauge.py) reconstructs a reading from the dial and needle masks and verified scale markings. The [author profile](https://github.com/swaritbkp/swaritbkp/blob/19d730d11bcca989774a9534edbd52abe7d2d155/README.md) self-reports finalist status. | Reveal the evidence behind one answer and deliberately corrupt the key to show when scoring stops. |
| [EkaYantra](https://github.com/Parva-28/EkaYantra) | A [network solver](https://github.com/Parva-28/EkaYantra/blob/a97dc6379e7661b47823660887985a6b5c8a9ae2/backend/families/networks.py) checks connectivity through two implementations. The [reported example](https://github.com/Parva-28/EkaYantra/blob/a97dc6379e7661b47823660887985a6b5c8a9ae2/README.md) shows that always answering yes can get 12 of 16 right while missing all four outages. | Report the number of answer changes detected and unchanged controls preserved alongside overall accuracy. |
| [NEEDLEPOINT](https://github.com/TusharTechs/needlepoint) · Gauge Theory† | Its [wiring report](https://github.com/TusharTechs/needlepoint/blob/c1eda24321c15c839b8e1f1a29362c2264ac8338/evidence/frontier/REPORT.md) records generation rejections and scores multi-wire tracing both by individual connection and complete task. | Separate generation yield, verifier checks and model scores. Give a denominator for each. |

[A second Third Angle repository](https://github.com/nevil-sanish/third-angle) describes the same project. The peer comparison uses BilotaAI for the team that the Knotwork README calls Team Bilota. A team can have repositories for multiple tracks. The companion coding project alone cannot establish which entry reached the final.

## Closest technical comparisons outside that list

- **[KINE-TRUTH](https://github.com/ShivaneshV/Kine-Truth)** covers warehouse robotics. Its [geometry implementation](https://github.com/ShivaneshV/Kine-Truth/blob/3ce266809ace916a5c555aeb0b9ffe583687ce98/backend/engine/raycast_verifier.py) includes visibility, line of sight, reflections and moving objects entering zones. A claim that 3D or motion alone is unique would be hard to defend.
- **[Vantage](https://github.com/yashm-0804/plan-review-factory)** asks about routes through floor plans. Its [evaluation notes](https://github.com/yashm-0804/plan-review-factory/blob/720b6003570f240c51fdbc078b8ca77ddb726803/README.md) describe image-based checking, human review and accuracy on both members of a pair.
- **[The Missing Scratch](https://github.com/s4h7l/missing-scratch)** tests whether an inspection camera can see a target through a mirror. Its [demo protocol](https://github.com/s4h7l/missing-scratch/blob/7c5aab45cf06e59b36513dcc6ec6a5a437cef23f/evidence/DEMO.md) follows an obstruction change through to an inspection failure. A rehearsal script titled for the final is weak evidence of selection.
- Other self-identified visual entries cover [industrial dials](https://github.com/NischaySai35/gaugeforge), [scene specifications and pixel checks](https://github.com/alonefounder/visfactory), [mechanical drawings](https://github.com/Prithvirajketco/orthoforge-visual-task-factory) and [2D occlusion and counting](https://github.com/Rasagna8412/visual-task-factory). Their inclusion here makes no claim about participation in Delhi.

## What to show the jury

**Can the model tell which change matters, and can we act on the failure?** Start with the [recorded height comparison](START-HERE.md). Move the orange sphere and the answer changes. Restore its position, move the light and the answer stays the same. Show the full batch after that selected example. Four orderings of a single question share the same scene.

If extensions are allowed, invite a judge to edit the warehouse, then show the accepted and rejected cases and the separate customer and answer files. Finish with the [assembly simulation](MOTION.md). On the same floor plan, a cart following the planned route arrives at low speed, collides at a higher requested speed and arrives again with earlier braking. Label these as controller simulations. The visual model scores come from a separate experiment.

## Ambiguous names and other tracks

- [Vektor Labs’ Crucible](https://github.com/IamKishan08/crucible), [another copy of that project](https://github.com/njNagaraj/crucible), [vj-io’s Crucible](https://github.com/vj-io/crucible), [TUSHARARORATA’s Kiln](https://github.com/TUSHARARORATA/kiln-task-factory) and [Darshilmodi15’s Kiln](https://github.com/Darshilmodi15/kiln-task-factory) all explicitly identify Track 1, the coding challenge.
- [A second Kernle AI project](https://github.com/masoomprakhar/innodata-v2) describes [flood simulation and drone evaluation](https://github.com/masoomprakhar/innodata-v2/blob/a6f9a5de2f23871a0d1746897009d49b6d152a65/HACKATHON_SUBMISSION.md). The reviewed files do not establish a link to Dum Aloo. [RailSwitch](https://github.com/Upparam-Shravani/railswitch-vlm-evaluation) names Innodata and Team Evalynx but does not specify the track in its README.

## Evidence boundaries

This is a selective reading of public GitHub documentation and selected source files. No competitor code was executed or included. Scores are author reports across different tasks and model settings. They cannot support a head-to-head ranking. The workspace file `research/competitors/sources.json` records the reviewed commit, date, paths and Git blob identifiers for each repository. Revisions may include changes after the submission cutoff.
