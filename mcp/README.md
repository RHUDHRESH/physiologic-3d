# PhysioLogic robotics test factory

Start with the arm example in [arm-guide.md](arm-guide.md). Your existing MCP client turns a request into structured settings. This server creates diagrams, questions and checked answers locally. It does not call a model or move hardware.

## Connect

This workspace already contains the installed dependencies. On a new machine use Node 20 or newer. From the project root run `npm ci --prefix mcp --ignore-scripts` once. Keep the sibling release directory. The server reuses the browser's geometry, ZIP and grading code.

Use the project .mcp.json when the client launches from the project root. For a client that launches elsewhere, set the stdio command to node and give the absolute path to mcp/server.mjs as its only argument. On this PC the generated client configuration is in mcp/client.local.json. The client starts and stops the process. No public URL or API key is needed.

## Try this request in the connected client

> Preview a pick-and-place test with a 300 mm first link and a 240 mm second link. The jaws open to 65 mm. Put a 48 mm part at X 400, Y 120, Z 75 mm down. Set tool yaw to 15 degrees. Put the post at X 265, Y 250 mm. Start the shoulder at -40, elbow at 60 and wrist at -20 degrees. Compare positive and negative elbow bends. Keep all other settings fixed. Generate both tests and explain the difference in clearance using the private measurements.

For a more diverse order try “Generate 100 mixed arm tests with seed 81 and 51 sampled poses. Leave the part, fixture and target variable. Verify the run and give me the test ZIP.”

| Tool | Purpose |
|---|---|
| preview_arm, preview_floor, preview_vision | Render the first question as a PNG with effective settings. No files written. |
| generate_arm, generate_floor, generate_vision | Make tests and store four ZIPs, a preview and a private report. Return paths and a run ID. |
| verify_run | Recompute the run and compare all four packages byte for byte. |
| grade_run | Supply runId and predictions, an array of objects with id and prediction strings. Omitted rows count as misses. |
| inspect_test | Inspect a one-based index, diagram, answer and measurements for private review. |

## Delivery

The output root defaults to orders-local/mcp. Set PHYSIOLOGIC_OUTPUT on the server to change it. Each run uses its own directory. The owner can see answers through this server. For blind testing give the evaluated model only rendered images and questions from test.zip in an isolated session without these tools. The training files are labeled copies of the same tasks. Generate new seeds and exclude overlapping scenarios before evaluating. A matching package proves reproducibility, not physical performance.

The arm generator supports up to 500 tasks per order. The diagram generator supports six part comparison tasks and up to 500 questions. Floor generation supports up to 100 plans, seven measurements and combinations of up to twelve conditions. Names, units and accepted ranges appear in the tool schemas. Unsupported input fields fail validation.

## Tests

Run `node --test --test-isolation=none mcp/arm.test.mjs mcp/floor.test.mjs` for geometry, `node mcp/integration.mjs` for the SDK client, or `python mcp/stdio-check.py` for a second stdio client. If child processes are unavailable, use `node mcp/integration.mjs --memory` for the SDK transport checks. The Python command writes sample orders and tests corruption on its own fresh outputs.
