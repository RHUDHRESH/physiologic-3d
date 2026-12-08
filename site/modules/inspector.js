"use strict";
// Scene inspector module: renders extra angles, depth, masks and fit overlays into #inspector-mount on pl3d:task. Owned by the scene-inspector session.
// Contract: listen for document events "pl3d:batch" (detail = batch) and "pl3d:task" (detail = { task, batch }).
// Read helpers from window.PL3D; never edit site/factory.js.
