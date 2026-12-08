"use strict";
// Exports module: owns the download buttons (#dl-jsonl, #dl-manifest, #copy-api) and #recipe-mount.
// Reads the shown batch from window.PL3D.current. Owned by the exports session.

(() => {
  const $ = (id) => document.getElementById(id);

  function exportJsonl() {
    const { current: b, download, toast } = window.PL3D;
    if (!b) return;
    download(`physiologic3d-seed${b.recipe.seed}-tasks.jsonl`, b.jsonl.map((r) => JSON.stringify(r)).join("\n") + "\n", "application/x-ndjson");
    toast(`Downloaded ${b.jsonl.length} puzzles`);
  }

  function exportManifest() {
    const { current: b, download, toast, sumGates } = window.PL3D;
    if (!b) return;
    const g = sumGates(b.gates);
    const manifest = {
      ...b.manifest,
      gates: b.gates,
      checks_passed: g.pass,
      checks_failed: g.fail,
      corruption_audit: b.mutation ? { caught: b.mutation.killed, total: b.mutation.total } : null,
    };
    download(`physiologic3d-seed${b.recipe.seed}-manifest.json`, JSON.stringify(manifest, null, 2), "application/json");
    toast("Downloaded summary");
  }

  async function copyApiCall() {
    const { current, readRecipe, toast, API } = window.PL3D;
    const fromForm = readRecipe();
    const recipe = current?.kind === "live" ? current.recipe : (fromForm.error ? { seed: 31415, triplets: 1, audit: true } : fromForm);
    const origin = /^https?:/.test(location.origin) ? location.origin : "https://physiologic-3d.vercel.app";
    const body = JSON.stringify({ action: "factory", seed: recipe.seed, triplets: recipe.triplets, audit: recipe.audit, include_images: false });
    const cmd = `curl -s -X POST ${origin}${API.engine} -H "content-type: application/json" -d '${body}'`;
    try {
      await navigator.clipboard.writeText(cmd);
      toast("API call copied");
    } catch {
      window.prompt("Copy this command:", cmd);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("dl-jsonl").addEventListener("click", exportJsonl);
    $("dl-manifest").addEventListener("click", exportManifest);
    $("copy-api").addEventListener("click", copyApiCall);
  });
})();
