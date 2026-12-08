"use strict";
// Scale study module: renders the factory-at-scale proof into #scale-mount on pl3d:batch. Owned by the scale-study session.
// Contract: listen for document events "pl3d:batch" (detail = batch) and "pl3d:task" (detail = { task, batch }).
// Read helpers from window.PL3D; never edit site/factory.js.
