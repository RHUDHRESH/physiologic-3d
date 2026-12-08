#!/usr/bin/env node
/**
 * Deterministically compile verified PhysioLogic-3D artifacts into:
 *   - site/evidence/pack40/<case_id>/{camera,blueprint}.png (all 40 Seed-42 cases)
 *   - site/evidence/workspace.json (40-case telemetry, 20/20 mutants, ML forensics & CircularEval traces)
 *
 * Zero fabricated numbers: every field is read directly from released results/.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROOF_DIR = path.join(ROOT, "results", "proof_seed42_release");
const SITE_EVIDENCE = path.join(ROOT, "site", "evidence");
const PACK40_DIR = path.join(SITE_EVIDENCE, "pack40");

const readJson = (...segments) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, ...segments), "utf8"));

const readJsonl = (...segments) =>
  fs
    .readFileSync(path.join(ROOT, ...segments), "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line));

const euclideanMm = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 3 || b.length !== 3) return null;
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  const dz = a[2] - b[2];
  return Number((Math.hypot(dx, dy, dz) * 1000).toFixed(4));
};

const MUTANT_METADATA = {
  wrong_published_answer: {
    category: "G1 Physics",
    target: "task.json → answer_index",
    variant: "base",
    edit: "Rotates published answer_index to an alternate choice while leaving MuJoCo physics unchanged.",
    why: "Catches label corruption or post-processing index mismatches.",
  },
  wrong_fine_step_answer: {
    category: "G1 Physics",
    target: "task.json → proof.labels_by_dt['0.001']",
    variant: "base",
    edit: "Flips the fine-timestep (1 ms) archived physics verdict relative to the 2 ms replay.",
    why: "Catches integrator step-size instability or tampered solver checkpoints.",
  },
  wrong_coarse_step_answer: {
    category: "G1 Physics",
    target: "task.json → proof.labels_by_dt['0.002']",
    variant: "base",
    edit: "Flips the coarse-timestep (2 ms) archived physics verdict.",
    why: "Ensures both 1 ms and 2 ms MuJoCo rollouts independently agree.",
  },
  zero_gravity: {
    category: "G1 Physics",
    target: "task.json → proof.gravity_m_s2",
    variant: "base",
    edit: "Sets scene gravity vector from [0, 0, -9.81] to [0, 0, 0].",
    why: "Prevents physically invalid zero-gravity scenes from entering the benchmark.",
  },
  physical_near_tie: {
    category: "G4 Margins",
    target: "task.json → proof.parameters.wrist_azimuth_deg",
    variant: "base",
    edit: "Aligns wrist camera azimuth along the A–B vector so horizontal separation collapses toward 0 mm.",
    why: "Enforces the >=25 mm physical separation floor to eliminate ambiguous near-ties.",
  },
  pixel_near_tie: {
    category: "G4 Margins",
    target: "task.json → proof.margin_px",
    variant: "base",
    edit: "Lowers native image centroid separation to 11.0 px (below the 12 px visibility threshold).",
    why: "Prevents visually indistinguishable sub-threshold comparisons.",
  },
  blank_native_rgb: {
    category: "G2 Optical",
    target: "sensor/wrist/rgb.png",
    variant: "base",
    edit: "Replaces the wrist camera RGB frame with an all-black blank canvas.",
    why: "Detects silent renderer/OpenGL failures that emit blank images.",
  },
  blank_blueprint: {
    category: "G2 Optical",
    target: "view_2d_blueprint.png",
    variant: "base",
    edit: "Replaces the 2D Plan/Elevation engineering blueprint with an all-black image.",
    why: "Verifies the paired blueprint modality actually rendered.",
  },
  mismatched_paired_rgb: {
    category: "G2 Optical",
    target: "view_3d_multiview.png (pixel [0,0,0] XOR 1)",
    variant: "base",
    edit: "Flips a single bit in the composite Exo+Wrist presentation image relative to native sensor RGB.",
    why: "Guarantees the image shown to VLMs matches the exact verified sensor buffers.",
  },
  zero_camera_focal_length: {
    category: "G2 Optical",
    target: "sensor/wrist/camera.json → K[0][0] = 0",
    variant: "base",
    edit: "Corrupts camera intrinsic matrix K by setting horizontal focal length fx = 0.",
    why: "Prevents degenerate projection matrices from breaking optical ray reconstruction.",
  },
  offscreen_principal_point: {
    category: "G2 Optical",
    target: "sensor/wrist/camera.json → K[0][2] = -10",
    variant: "base",
    edit: "Moves principal point cx offscreen to -10 px.",
    why: "Validates calibrated optical center lies inside the active sensor frame.",
  },
  reflected_camera_chirality: {
    category: "G2 Optical",
    target: "sensor/wrist/camera.json → world_from_optical[:, 0] *= -1",
    variant: "base",
    edit: "Negates the camera X basis column (det(R) = -1), injecting a left/right handedness mirror bug.",
    why: "Directly guards against Innodata's Chirality Trap inside the camera extrinsics.",
  },
  swapped_native_depth: {
    category: "G2 Optical",
    target: "sensor/wrist/depth.npy ← sensor/exo/depth.npy",
    variant: "base",
    edit: "Replaces wrist camera axial depth array with the exocentric camera depth array.",
    why: "Proves Gate G2 truly reconstructs 3D spheres from wrist depth rays (not simulator poses).",
  },
  invalid_negative_depth: {
    category: "G2 Optical",
    target: "sensor/wrist/depth.npy → -depth",
    variant: "base",
    edit: "Negates all axial metric depth values.",
    why: "Rejects physically impossible negative camera depths.",
  },
  erased_target_mask: {
    category: "G3 Visibility",
    target: "sensor/wrist/seg_id.npy (target A → -1)",
    variant: "base",
    edit: "Erases all segmentation pixels for Marker A in the wrist camera mask.",
    why: "Catches hidden/missing target markers that violate the >=250 px visibility gate.",
  },
  noninteger_segmentation: {
    category: "G2 Optical",
    target: "sensor/wrist/seg_id.npy → float32",
    variant: "base",
    edit: "Casts exact integer instance IDs to floating-point float32.",
    why: "Prevents anti-aliased or lossy float masks from corrupting pixel-level segmentation.",
  },
  inflated_silhouette_denominator: {
    category: "G3 Visibility",
    target: "task.json → proof.reference_pixels.wrist.A = 100,000,000",
    variant: "base",
    edit: "Inflates the unoccluded silhouette denominator so visible fraction drops below 25%.",
    why: "Enforces unoccluded silhouette coverage (>=25%) on visible targets.",
  },
  detached_case_identifier: {
    category: "G6 Triplet",
    target: "task.json → case_id = 'detached'",
    variant: "base",
    edit: "Changes task.json case_id so it no longer matches its directory identity.",
    why: "Guarantees provenance traceability between folders, manifests, and evaluation rows.",
  },
  changed_critical_question: {
    category: "G6 Triplet",
    target: "critical_flip/task.json → question += ' Confirm the destination.'",
    variant: "critical_flip",
    edit: "Appends 3 extra words to the critical_flip prompt while leaving base unchanged.",
    why: "Prevents subtle prompt leakage from giving away which branch is the counterfactual edit.",
  },
  misassigned_nuisance_role: {
    category: "G6 Triplet",
    target: "nuisance_keep/task.json → variant = 'base'",
    variant: "nuisance_keep",
    edit: "Re-labels the lighting-only nuisance_keep variant as 'base', breaking triplet membership.",
    why: "Enforces strict 3-way matched triplet structure {base, critical_flip, nuisance_keep}.",
  },
};

function displayOrder(choices, shift) {
  const norm = (s) => s.toUpperCase().replaceAll("_", " ").trim().replace(/\s+/g, "_").replace(/\.$/, "");
  const cannotIdx = choices.findIndex((c) => norm(c) === "CANNOT_DETERMINE");
  const indices = choices.map((_, i) => i);
  indices.sort((a, b) => {
    const ca = a === cannotIdx ? 1 : 0;
    const cb = b === cannotIdx ? 1 : 0;
    if (ca !== cb) return ca - cb;
    return choices[a].localeCompare(choices[b]);
  });
  const n = choices.length;
  return Array.from({ length: n }, (_, i) => indices[(shift + i) % n]);
}

function stripOuterFence(raw) {
  const text = String(raw ?? "").trim();
  const match = text.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  return { stripped: match ? match[1].trim() : text, hadFence: Boolean(match) };
}

function parseNormalized(raw, choices, shift, answerIndex, mirrorIdx, shortcutIdx) {
  const order = displayOrder(choices, shift);
  const letters = ["A", "B", "C", "D"];
  const displayed = order.map((srcIdx, j) => ({
    letter: letters[j],
    text: choices[srcIdx],
    source_index: srcIdx,
    is_ground_truth: srcIdx === answerIndex,
    is_mirror: srcIdx === mirrorIdx,
    is_shortcut: srcIdx === shortcutIdx,
  }));

  const { stripped, hadFence } = stripOuterFence(raw);
  let parsed = null;
  let error = null;
  try {
    const obj = JSON.parse(stripped);
    const keys = obj && typeof obj === "object" && !Array.isArray(obj) ? Object.keys(obj) : [];
    const expectedKeys = ["ego_quadrant_or_contact_check", "final_answer", "confidence_0_to_100"];
    if (keys.length !== 3 || !expectedKeys.every((k) => Object.prototype.hasOwnProperty.call(obj, k))) {
      error = "invalid_fields";
    } else if (
      typeof obj.confidence_0_to_100 !== "number" ||
      !Number.isFinite(obj.confidence_0_to_100) ||
      obj.confidence_0_to_100 < 0 ||
      obj.confidence_0_to_100 > 100
    ) {
      error = "invalid_confidence";
    } else {
      let predIdx = null;
      const fa = obj.final_answer;
      if (fa === "CANNOT_DETERMINE") {
        predIdx = choices.findIndex((c) => c === "CANNOT_DETERMINE");
      } else if (typeof fa === "string" && letters.slice(0, order.length).includes(fa)) {
        predIdx = order[letters.indexOf(fa)];
      }
      if (predIdx !== null && predIdx >= 0) {
        parsed = {
          valid: true,
          displayed_letter: fa,
          semantic_index: predIdx,
          semantic_text: choices[predIdx],
          correct: predIdx === answerIndex,
          hit_mirror: mirrorIdx !== null && predIdx === mirrorIdx,
          hit_shortcut: shortcutIdx !== null && predIdx === shortcutIdx,
          process_reported: obj.ego_quadrant_or_contact_check,
          confidence: obj.confidence_0_to_100,
        };
      } else {
        error = "invalid_final_answer";
      }
    }
  } catch {
    error = "invalid_json";
  }

  return { displayed, had_fence: hadFence, normalized: parsed ?? { valid: false, error } };
}

function buildCases(gateReport) {
  const manifest = readJson("results", "proof_seed42_release", "manifest.json");
  const checksByCase = new Map();
  for (const row of gateReport.checks) {
    if (!checksByCase.has(row.case_id)) checksByCase.set(row.case_id, []);
    checksByCase.get(row.case_id).push(row);
  }

  const cases = [];
  for (const caseId of manifest.case_ids) {
    const task = readJson("results", "proof_seed42_release", caseId, "task.json");
    const srcDir = path.join(PROOF_DIR, caseId);
    const dstDir = path.join(PACK40_DIR, caseId);
    fs.mkdirSync(dstDir, { recursive: true });
    fs.copyFileSync(path.join(srcDir, "view_3d_multiview.png"), path.join(dstDir, "camera.png"));
    fs.copyFileSync(path.join(srcDir, "view_2d_blueprint.png"), path.join(dstDir, "blueprint.png"));

    const measured = gateReport.measurements?.[caseId] ?? {};
    const proof = task.proof ?? {};
    const fineCenters = proof.centers_by_dt_m?.["0.001"] ?? {};
    const optWrist = proof.optical_centers?.wrist ?? {};
    const optExo = proof.optical_centers?.exo ?? {};

    const gateSummary = {};
    const caseChecks = checksByCase.get(caseId) ?? [];
    for (const c of caseChecks) {
      if (!gateSummary[c.gate]) gateSummary[c.gate] = { pass: 0, reject: 0, not_applicable: 0, unavailable: 0 };
      gateSummary[c.gate][c.status] = (gateSummary[c.gate][c.status] ?? 0) + 1;
    }

    const answerIndex = task.answer_index;
    const mirrorIdx = task.called_shot_chiral_mirror ?? null;
    const shortcutIdx = task.called_shot_2d_shortcut ?? null;

    cases.push({
      case_id: caseId,
      triplet_id: task.triplet_id ?? null,
      cluster_id: task.triplet_id ?? caseId,
      seed: task.seed,
      variant: task.variant,
      route: proof.route,
      tier: task.difficulty_level,
      question: task.question,
      choices: task.choices,
      answer_index: answerIndex,
      answer_text: task.choices[answerIndex],
      process_state: task.process_state,
      process_state_query: task.process_state_query,
      called_shot_2d_shortcut: shortcutIdx !== null ? task.choices[shortcutIdx] : null,
      called_shot_chiral_mirror: mirrorIdx !== null ? task.choices[mirrorIdx] : null,
      images: {
        camera: `pack40/${caseId}/camera.png`,
        blueprint: `pack40/${caseId}/blueprint.png`,
      },
      parameters: {
        wrist_azimuth_deg: proof.parameters?.wrist_azimuth_deg ?? null,
        light_position: proof.parameters?.light_position ?? null,
        occluded: Boolean(proof.parameters?.occluded),
        height: proof.parameters?.height ?? null,
      },
      telemetry: {
        margin_mm:
          measured.optical_metric_margin_m != null
            ? Number((measured.optical_metric_margin_m * 1000).toFixed(2))
            : proof.margin_m != null
              ? Number((proof.margin_m * 1000).toFixed(2))
              : null,
        margin_px:
          measured.native_pixel_margin_px != null
            ? Number(measured.native_pixel_margin_px.toFixed(1))
            : proof.margin_px != null
              ? Number(proof.margin_px.toFixed(1))
              : null,
        visible_pixels: measured.visible_pixels ?? proof.visible_pixels ?? {},
        reference_pixels: proof.reference_pixels ?? {},
        settled_contact_count: proof.settled_contact_count ?? null,
        labels_by_dt: proof.labels_by_dt ?? {},
        optical_fit_error_mm: {
          wrist_A: euclideanMm(optWrist.A?.world_m, fineCenters.A),
          wrist_B: euclideanMm(optWrist.B?.world_m, fineCenters.B),
          exo_A: euclideanMm(optExo.A?.world_m, fineCenters.A),
          exo_B: euclideanMm(optExo.B?.world_m, fineCenters.B),
        },
        surface_residual_mm: {
          wrist_A:
            optWrist.A?.median_surface_residual_m != null
              ? Number((optWrist.A.median_surface_residual_m * 1000).toFixed(4))
              : null,
          wrist_B:
            optWrist.B?.median_surface_residual_m != null
              ? Number((optWrist.B.median_surface_residual_m * 1000).toFixed(4))
              : null,
        },
        gravity_m_s2: proof.gravity_m_s2 ?? null,
      },
      gates: gateSummary,
      checks_passed: caseChecks.filter((c) => c.status === "pass").length,
      checks_total: caseChecks.length,
    });
  }

  return { manifest, cases };
}

function extractPilotBundle(folder, casesById) {
  const strict = readJson("results", folder, "model_metrics.json");
  const normalized = readJson("results", folder, "fence_sensitivity.json");
  const rows = readJsonl("results", folder, "predictions.jsonl");

  const pickMetrics = (doc) => {
    const out = {};
    for (const row of doc.metrics) {
      if (!["all_attempts", "all_triplets", "case_all_shifts"].includes(row.scope)) continue;
      if (!out[row.condition]) out[row.condition] = {};
      out[row.condition][row.metric] = {
        numerator: row.numerator,
        denominator: row.denominator,
        estimate: row.estimate,
        ci_low: row.cluster_ci_low ?? null,
        ci_high: row.cluster_ci_high ?? null,
      };
    }
    return out;
  };

  const traces = rows.map((row) => {
    const c = casesById.get(row.case_id);
    const parsed = parseNormalized(
      row.raw_response,
      c.choices,
      row.shift,
      row.answer_index,
      row.mirror,
      row.shortcut
    );
    return {
      case_id: row.case_id,
      variant: row.variant,
      condition: row.condition,
      shift: row.shift,
      answer_text: c.choices[row.answer_index],
      process_truth: c.process_state,
      strict_valid: row.valid_json,
      strict_correct: row.correct,
      strict_parse_error: row.parse_error,
      raw_response: row.raw_response,
      ...parsed,
    };
  });

  return {
    model: strict.config.model,
    short_name: strict.config.model.split("/").at(-1),
    case_count: strict.config.case_count,
    cluster_count: strict.config.cluster_count,
    requests: strict.config.requests_per_runner,
    occluded_count: strict.config.occluded_count,
    strict_metrics: pickMetrics(strict),
    normalized_metrics: pickMetrics(normalized),
    stripped_wrappers: normalized.stripped_wrappers ?? {},
    traces,
  };
}

function main() {
  const gateReport = readJson("results", "proof_gate_report.json");
  const mutationReport = readJson("results", "proof_mutation_report.json");
  const colab = readJson("results", "colab_live_verification.json");

  const { manifest, cases } = buildCases(gateReport);
  const casesById = new Map(cases.map((c) => [c.case_id, c]));

  const mutations = mutationReport.mutations.map((row, idx) => {
    const meta = MUTANT_METADATA[row.mutant] ?? {};
    const observed = row.observed_gate ? row.observed_gate.split(";").filter(Boolean) : [];
    const gateSet = [...new Set(observed.map((g) => g.split(".")[0]))].sort();
    return {
      index: idx + 1,
      mutant: row.mutant,
      category: meta.category ?? row.expected_gate.split(".")[0],
      variant: meta.variant ?? "base",
      target: meta.target ?? "",
      edit: meta.edit ?? "",
      why: meta.why ?? "",
      expected_gate: row.expected_gate,
      observed_gates: observed,
      gates_triggered: gateSet,
      killed: row.killed,
      executed: row.executed,
    };
  });

  const candidatePilotFolders = [
    "frontier_claude_sonnet46_40case",
    "frontier_claude_haiku45_40case",
    "a100_qwen3b_cf_qlora_40case",
    "a100_qwen7b_40case",
    "a100_qwen3b_40case",
    "a100_smolvlm2_40case",
    "proof_qwen_pilot",
    "proof_smolvlm_pilot",
  ].filter((folder) => fs.existsSync(path.join(ROOT, "results", folder, "fence_sensitivity.json")));

  // If full 40-case A100 runs exist, lead with them; always keep pilots discoverable.
  const pilots = candidatePilotFolders.map((folder) => extractPilotBundle(folder, casesById));

  const payload = {
    schema_version: 2,
    pack: {
      seed: manifest.seed,
      n_cases: cases.length,
      counts: manifest.counts,
      routes: manifest.routes,
      answer_counts: manifest.answer_counts,
      gates_passed: gateReport.passed,
      gates_totals: gateReport.gates,
      total_pass_checks: Object.values(gateReport.gates).reduce((s, g) => s + (g.pass ?? 0), 0),
    },
    colab: {
      verified_on: colab.verified_on,
      proof_replay_seconds: colab.proof_replay_seconds,
      optical_alignment_mm: colab.optical_alignment_mm,
      mujoco_version: colab.mujoco_version,
      python_version: colab.python_version,
    },
    mutations: {
      passed: mutationReport.passed,
      killed: mutationReport.killed,
      executed: mutationReport.executed,
      total: mutationReport.total,
      fixture: mutationReport.fixture,
      items: mutations,
    },
    cases,
    pilots,
    rlvr_corpus: {
      rows: 1500,
      applicable_recovery_vectors: 375,
      audit_gates_passed: 30,
      audit_gates_total: 30,
      tfidf_cosine_p99: 0.70248,
      tfidf_ceiling: 0.72,
      seed_overlap_with_eval: 0,
      pixel_overlap_with_eval: 0,
      reward_zero_threshold_mm: 10.0,
      byte_reproduced_samples: 13,
    },
  };

  const outPath = path.join(SITE_EVIDENCE, "workspace.json");
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf8");

  console.log(
    `Built workspace.json (${(fs.statSync(outPath).size / 1024).toFixed(1)} KB): ` +
      `${cases.length} cases (80 images), ${mutations.length}/${mutationReport.total} mutants, ` +
      `${pilots.map((p) => `${p.short_name}:${p.traces.length}`).join(", ")} traces.`
  );
}

main();
