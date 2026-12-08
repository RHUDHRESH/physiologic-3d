"use strict";
// Model insights module: renders the 'Where models struggle' analysis into #insights-mount on pl3d:batch. Owned by the model-insights session.
// Contract: listen for document events "pl3d:batch" (detail = batch) and "pl3d:task" (detail = { task, batch }).
// Read helpers from window.PL3D; never edit site/factory.js.
