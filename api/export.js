/**
 * Enterprise Visual Task Factory Export API (/api/export)
 *
 * Allows judges and CI evaluation harnesses to pull verified Seed-42 packs directly via curl:
 *   curl "https://physiologic-3d.vercel.app/api/export?format=jsonl&route=wrist_horizontal_order"
 *   curl "https://physiologic-3d.vercel.app/api/export?format=harbor&triplets=4"
 */

const fs = require("node:fs");
const path = require("node:path");

let cachedWorkspace = null;

function getWorkspace() {
  if (cachedWorkspace) return cachedWorkspace;
  const wsPath = path.join(process.cwd(), "site", "evidence", "workspace.json");
  cachedWorkspace = JSON.parse(fs.readFileSync(wsPath, "utf8"));
  return cachedWorkspace;
}

module.exports = function handler(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Use GET /api/export?format=jsonl|harbor|summary" });
  }

  const ws = getWorkspace();
  const format = String(req.query?.format || "jsonl").toLowerCase();
  const route = String(req.query?.route || "all");
  const variant = String(req.query?.variant || "all");
  const maxTriplets = Math.max(1, Math.min(12, Number(req.query?.triplets) || 12));

  const tripletIds = [...new Set(ws.cases.map((c) => c.triplet_id).filter(Boolean))].slice(0, maxTriplets);
  const filtered = ws.cases.filter((c) => {
    if (c.triplet_id && !tripletIds.includes(c.triplet_id)) return false;
    if (route !== "all" && c.route !== route) return false;
    if (variant !== "all" && c.variant !== variant) return false;
    return true;
  });

  const rows = filtered.map((c) => ({
    case_id: c.case_id,
    triplet_id: c.triplet_id,
    seed: c.seed,
    route: c.route,
    variant: c.variant,
    tier: c.tier,
    question: c.question,
    choices: c.choices,
    answer: c.answer_text,
    called_shot_chiral_mirror: c.called_shot_chiral_mirror,
    called_shot_2d_shortcut: c.called_shot_2d_shortcut,
    images: {
      camera: `https://physiologic-3d.vercel.app/evidence/${c.images.camera}`,
      blueprint: `https://physiologic-3d.vercel.app/evidence/${c.images.blueprint}`,
    },
    measurements: {
      margin_mm: c.telemetry.margin_mm,
      margin_px: c.telemetry.margin_px,
      optical_fit_error_mm: c.telemetry.optical_fit_error_mm,
      visible_pixels: c.telemetry.visible_pixels,
    },
  }));

  if (format === "harbor") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.status(200).json({
      format: "harbor-0.25.0-compatible",
      factory: "PhysioLogic-3D",
      seed: ws.pack.seed,
      verified_gates_passed: ws.pack.gates_passed,
      total_pass_checks: ws.pack.total_pass_checks,
      mutants_killed: `${ws.mutations.killed}/${ws.mutations.total}`,
      optical_alignment_mm: ws.colab.optical_alignment_mm,
      task_count: rows.length,
      tasks: rows,
    });
  }

  if (format === "summary") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=300");
    return res.status(200).json({
      factory: "PhysioLogic-3D",
      pack: ws.pack,
      mutations: { killed: ws.mutations.killed, total: ws.mutations.total, passed: ws.mutations.passed },
      rlvr_corpus: ws.rlvr_corpus,
      evaluated_models: ws.pilots.map((p) => ({
        model: p.model,
        cases: p.case_count,
        requests: p.requests,
        visual_accuracy: p.normalized_metrics.visual.accuracy.estimate,
        visual_4shift_robust: p.normalized_metrics.visual.permutation_robust_accuracy.estimate,
        occluded_abstention: p.normalized_metrics.visual.occluded_explicit_abstention.estimate,
      })),
    });
  }

  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=300");
  return res.status(200).send(rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
};
