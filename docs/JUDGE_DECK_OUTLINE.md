# PhysioLogic-3D: 10-slide outline and demo script

Use this original outline with any official template you are authorized to use. It does not reproduce an official participant guide or presentation template.

| Slide | Heading | Show and say |
| --- | --- | --- |
| 1 | Can a visual model track physical changes? | Show the same scene in camera and blueprint form. State the three outcomes the benchmark tests: revise, preserve, abstain. |
| 2 | The input does not define the answer | Show camera, blueprint, and question alone. Explain that the same task can be represented with different evidence. |
| 3 | One settled state, two views | Show the exocentric/wrist pair and top/side blueprint, with the scale. Point to a visible relation that both represent. |
| 4 | One physical change should flip the answer | Show a base and critical case from one triplet. Read the unchanged question and indicate the edited geometric axis. |
| 5 | An appearance change should preserve the answer | Show base and nuisance images from the same triplet. Name the changed render parameter and the relation that stays fixed. |
| 6 | Missing evidence should trigger abstention | Show an occluded case. Reveal the judge-only alternative afterwards and explain why neither released view distinguishes the two hidden states. |
| 7 | Two verification routes and a mutation audit | Take one case from the gate report and show one actually executed corruption from the mutation report. Do not quote a pass count without the corresponding run. |
| 8 | Score answers and the stated intermediate check | Show the final answer and process-state schema. Explain shortcut capture, triplet consistency, and confidence calibration in one example. |
| 9 | Results and bounds | Show measured legacy results separately from any proof-pack scores. Label model, population, and condition. Identify which proof-pack model measurements were unavailable or unrun. |
| 10 | Reproduce the proof | Show `JUDGES_START_HERE.md`, the Docker command, the retained machine-readable audit, and Harbor oracle/no-op verification. Call the Harbor checks plumbing tests. |

## Short live demo

1. **0:00–0:20.** Open the two assets for a single base case. “Both views depict the same settled state. In the wrist view, the question asks about the relationship from the gripper’s frame.”
2. **0:20–0:45.** Switch between `base`, `critical_flip`, and `nuisance_keep`. “The question and choices are unchanged. The physical edit moves the queried relation across the boundary. The appearance edit leaves the relation on the same side.” Show the answer only after the views.
3. **0:45–1:00.** Open an occluded case. “The alternative hidden state reverses the physical relation while preserving the visible evidence. The correct decision is to abstain.”
4. **1:00–1:30.** Open the gate and mutation reports from a completed run. Show the exact run status. If rebuilding live, start the container before presenting and do not say it passed until the conditional marker appears. Close with the local judge entrypoint and what it does not establish.
