# PhysioLogic-3D | VoltVisionaries

Innodata AI Hackathon grand finale, New Delhi, Sunday 20 December 2026. The project uses physics simulations to evaluate how well AI models interpret visual scenes. Its challenge is **Track 2, Visual Task Factory**.

## Start the demo

1. Open the [live pitch deck](https://physiologic-3d.vercel.app/deck) and [Factory Floor](https://physiologic-3d.vercel.app/) in separate tabs. Look for **Engine online** before generating a fresh batch. The [Cloud Run health check](https://physiologic-3d.vercel.app/api/mujoco) should return `"status":"ok"`.
2. Start with the recorded seed 42 batch. Compare the same question across the original scene, the geometry change and the lighting change. Show how the answer flips only for the geometry change. Use an occluded case to explain when the correct response is `CANNOT_DETERMINE`.
3. Show the [recorded batch summary](https://physiologic-3d.vercel.app/api/export?format=summary). Its 40 tasks passed 1,242 applicable checks. The verifier caught all 20 deliberately introduced errors. These counts measure the verifier, not model accuracy.
4. Walk through the robot camera order desk in about 60 seconds. On the [live site](https://physiologic-3d.vercel.app/#order) choose **Cameras**, then **Tests**, and start the default sweep of seed 42 across all five tiers; when it completes, open **View certificate** to show the checks, the planted-mistake result and the closest call against the 25 mm floor. Click **Test live**, read the ACCEPT, HOLD or MORE EVIDENCE NEEDED verdict against the revise, preserve and abstain bars, then click **Order more scenes like the misses** to show the follow-up order it fills in with a new seed. If the renderer is busy, click **Recorded 40-scene study** and present the recorded seed 42 batch instead.

**Without Wi-Fi** — Extract the demo ZIP first. On Windows with Node.js 20 or newer, double-click `START-DEMO.cmd` and keep the terminal open. On other systems run `node scripts/offline-demo.mjs`. Open the [local app](http://localhost:5251/) and [local deck](http://localhost:5251/deck). The app loads the 40 recorded tasks automatically. **Engine offline** is expected. Use the reference batch and recorded scores. Generating fresh scenes and calling models require the live service. Press Ctrl+C to stop the server.

**Without Node.js** — Open the [solution deck](./PhysioLogic-3D_Solution_Deck.pdf) and [walkthrough video](./PhysioLogic-3D_Demo_Walkthrough.mp4). The matching subtitle file sits beside the video.

## Demo Day schedule

All times are local to New Delhi (IST). The show flow lists VoltVisionaries last among 15 teams, which suggests **Team 15**. Confirm the pitch order at check-in.

| Time | Activity |
| --- | --- |
| 08:00–09:00 | Check in, collect badges and confirm pitch order |
| 09:30–10:00 | Briefing and opening talks |
| 10:00–11:00 | New challenge reveal and ideation only. No prototyping. |
| 13:00–14:00 | Lunch |
| 14:00–15:10 | Teams 10–15. Wait beside the stage during the preceding pitch. |
| 15:00–15:07 | Expected VoltVisionaries pitch |
| 15:07–15:10 | Expected jury questions |
| 15:40–16:25 | Recognition, awards, closing and group photo |

## What the demo should prove

1. Run the generator on multiple scenes. Show how the visual relationships and reasoning change.
2. Show a question that requires the image and point to the evidence a viewer can use to answer it.
3. Explain how the pipeline independently verifies the reference answer. Demonstrate scoring on one correct and one incorrect response.
4. Present measured model strengths and failures, their practical consequences and any limitations.

The organizer's indicative weights are 25% repeatability, 25% validity, 20% variation, 15% originality and engineering judgment, and 15% impact and communication.

## Project and sources

- [GitHub source](https://github.com/RHUDHRESH/physiologic-3d) · [Judge quickstart](https://github.com/RHUDHRESH/physiologic-3d/blob/main/JUDGES_START_HERE.md) · [CI verification](https://github.com/RHUDHRESH/physiologic-3d/actions/runs/49338414549) · [Pages deployment](https://github.com/RHUDHRESH/physiologic-3d/actions/runs/49338414227)
- Use the deck and walkthrough from the 14 December GitHub archive. Earlier recordings have the same filename.
- [Hack2skill event page](https://hack2skill.com/event/innodata/?sectionid=6aee108b9be15aea67016065) — Track 2 problem and judging rubric. No separate finale upload URL was verified.
- Organizer files in Drive — `Innodata_AI_Hackathon_Demo_Day_-_Show_Flow_Team_Names.pdf` (schedule and pitch order, pages 1–2) and `Innodata AI Hackathon - Participant Submission Process and Guidelines` (deliverables).
