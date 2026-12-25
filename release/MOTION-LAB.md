# Motion Lab

Open [Motion.html](Motion.html) in a desktop browser. The HTML includes MuJoCo, the physics model, the grid editor and the exporters. Simulation stays on the device. Refreshing resets the session.

## Compare controllers on an exact floor

1. The initial preview runs three controllers on the assembly floor at 2, 6 and 12 cells/s. Select the Planned cell in the 12 column. The cart reaches a wall after 0.82 simulated seconds. Switch to Turn-aware at the same speed to see the difference braking makes.
2. Choose a preset or use **Import JSON** with world.json saved from [Studio](Studio.html). Select **Wall** to toggle an obstacle. **Start** and **Goal** place the top-left corner of a square footprint. Click a tile or focus the grid, use arrow keys and press Enter. Undo reverts the last edit.
3. Set cell size in metres, robot side in whole cells and up to three different speed caps from 0.5 to 12 cells/s. Select **Simulate this floor**. A blocked path prevents the waypoint controllers from starting. Direct can still make contact.
4. The player opens paused partway through each selected trace. Drag the timeline, click the speed graph or use Play. Playback speed changes only the display. **Trace CSV** saves the selected anchor positions and instantaneous speed. It omits forces.

## Build a matched order

Set the number of reachable layouts, held-out layouts and seed. **Generate dataset** samples edits of the base grid. It excludes the unedited preview floor. Fixed sampling changes obstacles. Varied sampling also changes the robot footprint, start, goal and metres per cell. The heat map changes from individual outcomes to arrival percentages across the whole order. Selecting a cell changes controller and speed while keeping the replay layout fixed.

Use varied sampling on Warehouse with speeds 2, 4 and 8 to explore outcomes that vary within a controller and speed group. Some fixed floors make the outcome predictable from controller and speed alone. Unreachable candidates are skipped before dynamics. If the requested number cannot be filled, change the seed or reduce the order size.

The three archives have distinct audiences. **Training** contains labeled time series, including failures. Select successful runs for imitation demonstrations. **Blind evaluation** contains held-out images, questions, controller schedules and a prediction template. **Private audit** contains the answer key, underlying held-out traces and recipe. With all layouts held out, the training archive is disabled. See the [trajectory schema and checks](trajectory.md) for units, force reconstruction and model limitations.

## Analyze outcomes

Keep **Labeled CSV for Data** private. Import it in [Data](Data.html). Each row represents a simulated episode. The label is 1 for an arrival and 0 otherwise. The score is the fraction of successful runs among training layouts at the same speed and controller, excluding the row's own layout. It is blank if no such layouts exist. It measures a simple frequency baseline.

Use evaluation rows to assess that baseline. The status, contacts, elapsed time, distance traveled and peak speed are measured after running the episode. Exclude them from inputs to a model predicting outcomes before launch. Keep all runs from the same layout together. The synthetic cart has no rotation, wheel slip or sensor noise.

## Rebuild and check

From the release directory, run `node rollout-build.mjs` after editing rollout.mjs, rollout.css, rollout-template.txt or any dependency. Run `node trajectory.test.mjs` for generator and archive tests. With PySide6 and Qt WebEngine installed, run `python rollout-qt.py` for an offscreen replay, import, responsive layout and download check. It writes temporary screenshots and test downloads under a timestamped rollout-shots directory beside the script.
