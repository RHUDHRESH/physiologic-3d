# Open research systems for a visual task factory

Eight public references selected for relevance to synthetic data production and robotics. No ranking or exclusivity is implied. For the challenge entries see [COMPETITORS.md](COMPETITORS.md).

| Project and reviewed revision | Design lesson for the factory |
| --- | --- |
| [facebookresearch/clevr-dataset-gen](https://github.com/facebookresearch/clevr-dataset-gen/tree/f0ce2c81750bfae09b5bf94d009f42e055f2cb3a) | Use executable question programs and check the answer after changing the world. Our grid engine keeps the generator and a second geometric calculation separate. |
| [google-research/kubric](https://github.com/google-research/kubric/tree/61f2422c84bab75006df33c6989e0b483db3ccfe) | Separate the renderer from scene annotation. We keep presentation, SVG and raster output distinct from private geometry. |
| [robocasa/robocasa](https://github.com/robocasa/robocasa/tree/8471065f52d088a0070d310c0d6ed599d099089e) | Vary the environment as well as the task. Compare performance on held-out layout families before scaling a single template. |
| [vimalabs/VIMABench](https://github.com/vimalabs/VIMABench/tree/97e0af11e126fd477c9d81eeabfb6c739021c680) | Control what information a multimodal prompt reveals. Test the most predictive question wording without showing any pixels. |
| [allenai/ai2thor](https://github.com/allenai/ai2thor/tree/24f79883b4889e3f0e6f4ae301808b9025872dfc) | Treat the camera as part of the experiment. Report how a requested observation affects both coverage and accuracy. |
| [stepjam/RLBench](https://github.com/stepjam/RLBench/tree/02720bba4c73fe02eb75df946b8791b806028a9d) | Define the success condition as an executable check. The controller replay measures arrival and contact separately from planned reachability. |
| [facebookresearch/habitat-lab](https://github.com/facebookresearch/habitat-lab/tree/0fb6f43ffe806a8088a171b036336c093bcf604e) | Keep environment, task, observation and evaluator interfaces distinct. A new controller should run on the same saved layouts. |
| [google-deepmind/mujoco](https://github.com/google-deepmind/mujoco/tree/7472e99e66a95876a67bf3d2bf12bd4c949fc3ad) | Record the dynamics, controller settings and stopping conditions. The live motion experiment uses the separately licensed offline engine. |

## Public challenge sources

These are links to public project revisions and to GitHub's source ZIPs. The project authors identify the challenge track. Organizer confirmation of the final roster was unavailable. Their results have not been independently reproduced here.

| Project | Public source at reviewed revision |
| --- | --- |
| [prateekxai/innodata-dumaloo](https://github.com/prateekxai/innodata-dumaloo/tree/9ab2f68a0caac7602075edf3716c688bfd6aa7bb) | [Download 9ab2f68a](https://codeload.github.com/prateekxai/innodata-dumaloo/zip/9ab2f68a0caac7602075edf3716c688bfd6aa7bb) |
| [Sanjay-Sunil/third-angle](https://github.com/Sanjay-Sunil/third-angle/tree/000da87887199e58d493eadac8e03ad892f27438) | [Download 000da878](https://codeload.github.com/Sanjay-Sunil/third-angle/zip/000da87887199e58d493eadac8e03ad892f27438) |
| [Nagarajan-26/pipeforge](https://github.com/Nagarajan-26/pipeforge/tree/21fb3d2874f27cacdbde902545ce69ba6ccdf3c2) | [Download 21fb3d28](https://codeload.github.com/Nagarajan-26/pipeforge/zip/21fb3d2874f27cacdbde902545ce69ba6ccdf3c2) |
| [24f3003188/subtext](https://github.com/24f3003188/subtext/tree/f54d05d2a75ecff61971ebcb53090ea156072513) | [Download f54d05d2](https://codeload.github.com/24f3003188/subtext/zip/f54d05d2a75ecff61971ebcb53090ea156072513) |
| [swaritbkp/vsfactory](https://github.com/swaritbkp/vsfactory/tree/0a6273b30f0a4a74d2b93a2f15d1d3f845e165c0) | [Download 0a6273b3](https://codeload.github.com/swaritbkp/vsfactory/zip/0a6273b30f0a4a74d2b93a2f15d1d3f845e165c0) |
| [Parva-28/EkaYantra](https://github.com/Parva-28/EkaYantra/tree/a97dc6379e7661b47823660887985a6b5c8a9ae2) | [Download a97dc637](https://codeload.github.com/Parva-28/EkaYantra/zip/a97dc6379e7661b47823660887985a6b5c8a9ae2) |
| [TusharTechs/needlepoint](https://github.com/TusharTechs/needlepoint/tree/c1eda24321c15c839b8e1f1a29362c2264ac8338) | [Download c1eda243](https://codeload.github.com/TusharTechs/needlepoint/zip/c1eda24321c15c839b8e1f1a29362c2264ac8338) |
| [ShivaneshV/Kine-Truth](https://github.com/ShivaneshV/Kine-Truth/tree/3ce266809ace916a5c555aeb0b9ffe583687ce98) | [Download 3ce26680](https://codeload.github.com/ShivaneshV/Kine-Truth/zip/3ce266809ace916a5c555aeb0b9ffe583687ce98) |
| [yashm-0804/plan-review-factory](https://github.com/yashm-0804/plan-review-factory/tree/720b6003570f240c51fdbc078b8ca77ddb726803) | [Download 720b6003](https://codeload.github.com/yashm-0804/plan-review-factory/zip/720b6003570f240c51fdbc078b8ca77ddb726803) |
| [s4h7l/missing-scratch](https://github.com/s4h7l/missing-scratch/tree/7c5aab45cf06e59b36513dcc6ec6a5a437cef23f) | [Download 7c5aab45](https://codeload.github.com/s4h7l/missing-scratch/zip/7c5aab45cf06e59b36513dcc6ec6a5a437cef23f) |
| [NischaySai35/gaugeforge](https://github.com/NischaySai35/gaugeforge/tree/d6690b959466fc1ae0f039483b11c4761d6c7fed) | [Download d6690b95](https://codeload.github.com/NischaySai35/gaugeforge/zip/d6690b959466fc1ae0f039483b11c4761d6c7fed) |
| [alonefounder/visfactory](https://github.com/alonefounder/visfactory/tree/dd30563552645f4c8750a9feda34d65c61fdab38) | [Download dd305635](https://codeload.github.com/alonefounder/visfactory/zip/dd30563552645f4c8750a9feda34d65c61fdab38) |
| [Prithvirajketco/orthoforge-visual-task-factory](https://github.com/Prithvirajketco/orthoforge-visual-task-factory/tree/a388736e7954c2f7fabc05efea583987aedca036) | [Download a388736e](https://codeload.github.com/Prithvirajketco/orthoforge-visual-task-factory/zip/a388736e7954c2f7fabc05efea583987aedca036) |
| [Rasagna8412/visual-task-factory](https://github.com/Rasagna8412/visual-task-factory/tree/0d9ff87f90cb619f1ebe4f96efa207ff74925736) | [Download 0d9ff87f](https://codeload.github.com/Rasagna8412/visual-task-factory/zip/0d9ff87f90cb619f1ebe4f96efa207ff74925736) |

## Local material

The separate research folder in the workspace contains 22 README snapshots as inert JSON, the public source manifest with revision links and selected file indexes. Network restrictions blocked Git cloning. These files are research references, outside the application package. No competitor code was run or integrated.

The measured sensitivity of route prediction to robot size led to the matched [challenge subset](STRESS.md). Its questions are paired within each layout family so that a fixed answer per question string yields 50%. The subset shares its source images with the million-question order. Do not present it as an independent holdout from that order.
