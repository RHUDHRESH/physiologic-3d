#!/usr/bin/env node
/**
 * Run exact PhysioLogic-3D CircularEval protocol (matching evaluator/proof_eval.py)
 * against Anthropic Claude vision models across the full 40-case Seed-42 pack.
 *
 * Emits standard model_metrics.json, fence_sensitivity.json, predictions.jsonl, run_manifest.json
 * directly into results/<output-folder>/ so scripts/build_workspace_data.mjs ingests them automatically.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACK_DIR = path.join(ROOT, "results", "proof_seed42_release");
const PROCESS_KEY = "ego_quadrant_or_contact_check";
const ABSTAIN = "CANNOT_DETERMINE";
const LETTERS = ["A", "B", "C", "D"];

function loadApiKey() {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY.trim();
  const envPath = path.join(ROOT, ".env");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      if (line.startsWith("ANTHROPIC_API_KEY=")) return line.slice("ANTHROPIC_API_KEY=".length).trim();
    }
  }
  throw new Error("ANTHROPIC_API_KEY not found in environment or .env");
}

function displayOrder(choices, shift) {
  const norm = (s) => s.toUpperCase().replaceAll("_", " ").trim().replace(/\s+/g, "_").replace(/\.$/, "");
  const cannotIdx = choices.findIndex((c) => norm(c) === ABSTAIN);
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

function buildPrompt(task, shift) {
  const choices = task.choices;
  const order = displayOrder(choices, shift);
  const options = order.map((srcIdx, j) => `${LETTERS[j]}. ${choices[srcIdx]}`).join("\n");
  const processQuery =
    task.process_state_query || "No intermediate check is specified; use JSON null for this field.";
  const allowed = `A through ${LETTERS[choices.length - 1]}`;
  const instruction =
    `Return only one JSON object with exactly these keys: "${PROCESS_KEY}", "final_answer", ` +
    `"confidence_0_to_100". In final_answer use the displayed option letter (${allowed}), or the ` +
    `literal "${ABSTAIN}" when the evidence is insufficient. Use a number from 0 to 100 for confidence. ` +
    `Intermediate marker names, when requested, are fixed to the images and are not option letters.`;
  return {
    prompt: `${task.question}\n\n${options}\n\nIntermediate check: ${processQuery}\n\n${instruction}`,
    order,
  };
}

function stripOuterFence(raw) {
  const text = String(raw ?? "").trim();
  const match = text.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  return { text: match ? match[1].trim() : text, stripped: Boolean(match) };
}

function parseStrict(raw, order, choices) {
  let payload;
  try {
    payload = JSON.parse(String(raw ?? ""));
  } catch {
    return { valid: false, error: "invalid_json" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { valid: false, error: "invalid_fields" };
  }
  const keys = Object.keys(payload);
  if (
    keys.length !== 3 ||
    !keys.includes(PROCESS_KEY) ||
    !keys.includes("final_answer") ||
    !keys.includes("confidence_0_to_100")
  ) {
    return { valid: false, error: "invalid_fields" };
  }
  const conf = payload.confidence_0_to_100;
  if (typeof conf !== "number" || !Number.isFinite(conf) || conf < 0 || conf > 100) {
    return { valid: false, error: "invalid_confidence" };
  }
  const cannotIdx = choices.findIndex((c) => c === ABSTAIN);
  const fa = payload.final_answer;
  if (fa === ABSTAIN) {
    return { valid: true, prediction: cannotIdx, abstained: true, process: payload[PROCESS_KEY], confidence: conf / 100, error: null };
  }
  const allowed = LETTERS.slice(0, order.length);
  if (typeof fa !== "string" || fa.length !== 1 || !allowed.includes(fa)) {
    return { valid: false, error: "invalid_final_answer" };
  }
  const pred = order[allowed.indexOf(fa)];
  return { valid: true, prediction: pred, abstained: pred === cannotIdx, process: payload[PROCESS_KEY], confidence: conf / 100, error: null };
}

function scoreRow(task, condition, shift, parsed) {
  const truth = task.process_state;
  const opts = task.process_state_options;
  const proc = parsed.valid ? parsed.process : null;
  const comparable =
    parsed.valid &&
    proc !== null &&
    truth !== null &&
    !(proc === "unobservable" && truth !== "unobservable") &&
    (opts ? opts.includes(proc) : typeof proc === typeof truth);
  const pred = parsed.valid ? parsed.prediction : null;
  return {
    case_id: task.case_id,
    triplet_id: task.triplet_id ?? null,
    variant: task.variant,
    seed: task.seed,
    pillar_id: task.pillar_id,
    difficulty_level: task.difficulty_level,
    condition,
    shift,
    answer_index: task.answer_index,
    prediction: pred,
    answer_text: pred !== null ? task.choices[pred] : null,
    valid_json: Boolean(parsed.valid),
    correct: Boolean(parsed.valid && pred === task.answer_index),
    abstained: Boolean(parsed.abstained),
    confidence: parsed.valid ? parsed.confidence : null,
    parse_error: parsed.error ?? null,
    shortcut: task.called_shot_2d_shortcut ?? null,
    mirror: task.called_shot_chiral_mirror ?? null,
    process_expected: truth !== null,
    process_comparable: comparable,
    process_correct: Boolean(comparable && proc === truth),
    process_reported: proc,
  };
}

function makeMetric(condition, scope, metric, num, den) {
  return {
    condition,
    scope,
    metric,
    numerator: Number(num),
    denominator: Number(den),
    estimate: den > 0 ? num / den : null,
    cluster_ci_low: null,
    cluster_ci_high: null,
  };
}

function computeConditionMetrics(rows, condition) {
  const cRows = rows.filter((r) => r.condition === condition);
  const out = [];
  const n = cRows.length;
  const validRows = cRows.filter((r) => r.valid_json);
  const correctRows = cRows.filter((r) => r.correct);
  const substantive = validRows.filter((r) => !r.abstained);
  const abstained = validRows.filter((r) => r.abstained);

  out.push(makeMetric(condition, "all_attempts", "accuracy", correctRows.length, n));
  out.push(makeMetric(condition, "all_attempts", "valid_json_rate", validRows.length, n));
  out.push(makeMetric(condition, "all_attempts", "substantive_answer_rate", substantive.length, n));
  out.push(makeMetric(condition, "all_attempts", "explicit_abstention_rate", abstained.length, n));

  // Occluded metrics
  const occ = cRows.filter((r) => r.variant === "unanswerable_occluded");
  const occAbs = occ.filter((r) => r.valid_json && r.abstained);
  const occHall = occ.filter((r) => r.valid_json && !r.abstained);
  const occInv = occ.filter((r) => !r.valid_json);
  out.push(makeMetric(condition, "all_attempts", "occluded_explicit_abstention", occAbs.length, occ.length));
  out.push(makeMetric(condition, "all_attempts", "occluded_hallucination", occHall.length, occ.length));
  out.push(makeMetric(condition, "all_attempts", "occluded_invalid_response", occInv.length, occ.length));

  // CVMR
  const corrProcElig = correctRows.filter((r) => r.process_expected);
  const corrProcComp = corrProcElig.filter((r) => r.process_comparable);
  const cvmr = corrProcComp.filter((r) => !r.process_correct);
  const procMiss = corrProcElig.filter((r) => !r.process_comparable);
  out.push(makeMetric(condition, "all_attempts", "cvmr_given_correct_and_comparable", cvmr.length, corrProcComp.length));
  out.push(makeMetric(condition, "all_attempts", "process_missing_given_correct_eligible", procMiss.length, corrProcElig.length));

  // Called-shot mirror & shortcut capture
  const mirrorErrs = substantive.filter((r) => r.mirror !== null && !r.correct);
  const mirrorHits = mirrorErrs.filter((r) => r.prediction === r.mirror);
  out.push(makeMetric(condition, "all_attempts", "mirror_capture_among_answered_errors", mirrorHits.length, mirrorErrs.length));

  const shortErrs = substantive.filter((r) => r.shortcut !== null && !r.correct);
  const shortHits = shortErrs.filter((r) => r.prediction === r.shortcut);
  out.push(makeMetric(condition, "all_attempts", "shortcut_capture_among_answered_errors", shortHits.length, shortErrs.length));

  // ECE (10 fixed bins) & high-confidence error (>=0.8)
  const bins = Array.from({ length: 10 }, () => []);
  for (const r of validRows) {
    const b = Math.min(9, Math.floor(r.confidence * 10));
    bins[b].push(r);
  }
  let eceNum = 0;
  for (const bin of bins) {
    if (!bin.length) continue;
    const meanConf = bin.reduce((s, r) => s + r.confidence, 0) / bin.length;
    const meanAcc = bin.reduce((s, r) => s + (r.correct ? 1 : 0), 0) / bin.length;
    eceNum += Math.abs(meanConf - meanAcc) * bin.length;
  }
  out.push(makeMetric(condition, "all_attempts", "ece_all_valid_confidence", eceNum, validRows.length));
  const hiConf = validRows.filter((r) => r.confidence >= 0.8);
  const hiErr = hiConf.filter((r) => !r.correct);
  out.push(makeMetric(condition, "all_attempts", "high_confidence_error_among_high_confidence", hiErr.length, hiConf.length));
  out.push(makeMetric(condition, "all_attempts", "high_confidence_error_among_all_attempts", hiErr.length, n));

  // Permutation robustness across all 4 shifts per case
  const byCase = new Map();
  for (const r of cRows) {
    if (!byCase.has(r.case_id)) byCase.set(r.case_id, []);
    byCase.get(r.case_id).push(r);
  }
  let permValid = 0;
  let permInv = 0;
  let permRobust = 0;
  for (const list of byCase.values()) {
    const allValid = list.every((r) => r.valid_json);
    if (allValid) {
      permValid += 1;
      if (new Set(list.map((r) => r.prediction)).size === 1) permInv += 1;
    }
    if (list.every((r) => r.correct)) permRobust += 1;
  }
  out.push(makeMetric(condition, "case_all_shifts", "permutation_valid_coverage", permValid, byCase.size));
  out.push(makeMetric(condition, "case_all_shifts", "permutation_invariance", permInv, permValid));
  out.push(makeMetric(condition, "case_all_shifts", "permutation_robust_accuracy", permRobust, byCase.size));

  // Triplet metrics (per triplet_id × shift)
  const byTripletShift = new Map();
  for (const r of cRows) {
    if (!r.triplet_id || r.variant === "unanswerable_occluded") continue;
    const key = `${r.triplet_id}#${r.shift}`;
    if (!byTripletShift.has(key)) byTripletShift.set(key, {});
    byTripletShift.get(key)[r.variant] = r;
  }
  let tripTotal = 0;
  let tripConsist = 0;
  let tripSubDen = 0;
  let tripCollapse = 0;
  let baseCorrDen = 0;
  let flipRel = 0;
  let nuisCompDen = 0;
  let nuisInv = 0;
  let falseFlip = 0;
  let critCompDen = 0;
  let critChange = 0;
  for (const t of byTripletShift.values()) {
    if (!t.base || !t.critical_flip || !t.nuisance_keep) continue;
    tripTotal += 1;
    if (t.base.correct && t.critical_flip.correct && t.nuisance_keep.correct) tripConsist += 1;
    const sub3 =
      t.base.valid_json && !t.base.abstained &&
      t.critical_flip.valid_json && !t.critical_flip.abstained &&
      t.nuisance_keep.valid_json && !t.nuisance_keep.abstained;
    if (sub3) {
      tripSubDen += 1;
      if (t.base.prediction === t.critical_flip.prediction && t.base.prediction === t.nuisance_keep.prediction) {
        tripCollapse += 1;
      }
    }
    if (t.base.correct) {
      baseCorrDen += 1;
      if (t.critical_flip.correct && t.critical_flip.prediction !== t.base.prediction) flipRel += 1;
    }
    if (t.base.valid_json && !t.base.abstained && t.nuisance_keep.valid_json && !t.nuisance_keep.abstained) {
      nuisCompDen += 1;
      if (t.base.prediction === t.nuisance_keep.prediction) nuisInv += 1;
      else falseFlip += 1;
    }
    if (t.base.valid_json && !t.base.abstained && t.critical_flip.valid_json && !t.critical_flip.abstained) {
      critCompDen += 1;
      if (t.base.prediction !== t.critical_flip.prediction) critChange += 1;
    }
  }
  out.push(makeMetric(condition, "all_triplets", "triplet_consistency", tripConsist, tripTotal));
  out.push(makeMetric(condition, "all_triplets", "collapse", tripCollapse, tripSubDen));
  out.push(makeMetric(condition, "all_triplets", "flip_rel_given_correct_base", flipRel, baseCorrDen));
  out.push(makeMetric(condition, "all_triplets", "nuisance_invariance", nuisInv, nuisCompDen));
  out.push(makeMetric(condition, "all_triplets", "false_flip", falseFlip, nuisCompDen));
  out.push(makeMetric(condition, "all_triplets", "critical_answer_change", critChange, critCompDen));
  return out;
}

function computeAllMetrics(rows) {
  const all = [
    ...computeConditionMetrics(rows, "visual"),
    ...computeConditionMetrics(rows, "blueprint"),
    ...computeConditionMetrics(rows, "blind"),
  ];
  const blindMap = new Map(rows.filter((r) => r.condition === "blind").map((r) => [`${r.case_id}#${r.shift}`, r.correct ? 1 : 0]));
  for (const cond of ["visual", "blueprint"]) {
    let diff = 0;
    let den = 0;
    for (const r of rows.filter((x) => x.condition === cond)) {
      const k = `${r.case_id}#${r.shift}`;
      if (blindMap.has(k)) {
        diff += (r.correct ? 1 : 0) - blindMap.get(k);
        den += 1;
      }
    }
    all.push(makeMetric(`${cond}_minus_blind`, "all_attempts", "paired_multimodal_gain", diff, den));
  }
  return all;
}

async function callClaude(apiKey, model, prompt, imageBase64) {
  const content = [];
  if (imageBase64) {
    content.push({ type: "image", source: { type: "base64", media_type: "image/png", data: imageBase64 } });
  }
  content.push({ type: "text", text: prompt });

  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 300,
        temperature: 0,
        system:
          "You are a strict JSON visual-evaluation endpoint. Respond with ONLY one raw JSON object matching the requested keys—no reasoning prose, no markdown fences, and no trailing text.",
        messages: [{ role: "user", content }],
      }),
    });
    if (res.status === 429 || res.status >= 500) {
      const wait = Math.min(15000, 1000 * 2 ** attempt);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const body = await res.json();
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}: ${JSON.stringify(body)}`);
    const text = (body.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("").trim();
    return { raw: text, finish_reason: body.stop_reason ?? "end_turn", served_model: body.model ?? model };
  }
  throw new Error("Anthropic API failed after 5 retries");
}

async function main() {
  const args = process.argv.slice(2);
  const getArg = (flag, fallback = null) => {
    const idx = args.indexOf(flag);
    return idx >= 0 ? args[idx + 1] : fallback;
  };
  const model = getArg("--model", "claude-haiku-4-5-20251001");
  const outName = getArg("--output", "frontier_claude_haiku45_40case");
  const limitCases = Number(getArg("--limit-cases", "40"));
  const concurrency = Number(getArg("--concurrency", "8"));

  const apiKey = loadApiKey();
  const manifest = JSON.parse(fs.readFileSync(path.join(PACK_DIR, "manifest.json"), "utf8"));
  const caseIds = manifest.case_ids.slice(0, limitCases);
  const cases = caseIds.map((id) => {
    const dir = path.join(PACK_DIR, id);
    return {
      task: JSON.parse(fs.readFileSync(path.join(dir, "task.json"), "utf8")),
      cameraB64: fs.readFileSync(path.join(dir, "view_3d_multiview.png")).toString("base64"),
      blueprintB64: fs.readFileSync(path.join(dir, "view_2d_blueprint.png")).toString("base64"),
    };
  });

  const outDir = path.join(ROOT, "results", outName);
  fs.mkdirSync(outDir, { recursive: true });
  const predPath = path.join(outDir, "predictions.jsonl");

  const existingRows = fs.existsSync(predPath)
    ? fs.readFileSync(predPath, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l))
    : [];
  const doneKeys = new Set(existingRows.map((r) => `${r.case_id}|${r.condition}|${r.shift}`));

  const jobs = [];
  for (const c of cases) {
    for (const condition of ["visual", "blueprint", "blind"]) {
      for (let shift = 0; shift < c.task.choices.length; shift++) {
        const key = `${c.task.case_id}|${condition}|${shift}`;
        if (!doneKeys.has(key)) jobs.push({ c, condition, shift });
      }
    }
  }

  console.log(`Model=${model} | cases=${cases.length} | total=${cases.length * 12} | pending=${jobs.length} | concurrency=${concurrency}`);
  const t0 = Date.now();
  let completed = existingRows.length;
  const totalJobs = cases.length * 12;
  const allRows = [...existingRows];

  let cursor = 0;
  async function worker() {
    while (cursor < jobs.length) {
      const idx = cursor++;
      const { c, condition, shift } = jobs[idx];
      const { prompt, order } = buildPrompt(c.task, shift);
      const img = condition === "visual" ? c.cameraB64 : condition === "blueprint" ? c.blueprintB64 : null;
      const { raw, finish_reason, served_model } = await callClaude(apiKey, model, prompt, img);
      const parsed = parseStrict(raw, order, c.task.choices);
      const row = {
        ...scoreRow(c.task, condition, shift, parsed),
        raw_response: raw,
        finish_reason,
        model,
        served_model,
      };
      fs.appendFileSync(predPath, JSON.stringify(row) + "\n", "utf8");
      allRows.push(row);
      completed += 1;
      if (completed % 24 === 0 || completed === totalJobs) {
        const sec = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`  [${model}] ${completed}/${totalJobs} (${sec}s)`);
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, jobs.length)) }, () => worker()));

  // Build strict & fence-stripped metrics
  const casesById = new Map(cases.map((c) => [c.task.case_id, c.task]));
  const strippedCounts = { visual: 0, blueprint: 0, blind: 0 };
  const normalizedRows = allRows.map((row) => {
    const task = casesById.get(row.case_id);
    const order = displayOrder(task.choices, row.shift);
    const { text, stripped } = stripOuterFence(row.raw_response);
    if (stripped) strippedCounts[row.condition] = (strippedCounts[row.condition] ?? 0) + 1;
    return { ...row, ...scoreRow(task, row.condition, row.shift, parseStrict(text, order, task.choices)) };
  });

  const config = {
    pack_sha256: crypto.createHash("sha256").update(JSON.stringify(caseIds)).digest("hex"),
    scoring_version: 1,
    case_count: cases.length,
    cluster_count: new Set(cases.map((c) => c.task.triplet_id ?? c.task.case_id)).size,
    requests_per_runner: totalJobs,
    occluded_count: cases.filter((c) => c.task.variant === "unanswerable_occluded").length,
    cyclic_shifts: true,
    bootstrap_draws: 0,
    bootstrap_seed: 42,
    backend: "anthropic-messages",
    model,
    revision: null,
  };

  fs.writeFileSync(path.join(outDir, "run_manifest.json"), JSON.stringify(config, null, 2) + "\n");
  fs.writeFileSync(
    path.join(outDir, "model_metrics.json"),
    JSON.stringify({ kind: "real_model_inference", config, metrics: computeAllMetrics(allRows) }, null, 2) + "\n"
  );
  fs.writeFileSync(
    path.join(outDir, "fence_sensitivity.json"),
    JSON.stringify(
      { kind: "fence_stripped_sensitivity", config, stripped_wrappers: strippedCounts, metrics: computeAllMetrics(normalizedRows) },
      null,
      2
    ) + "\n"
  );

  // Print clean summary
  const normM = computeAllMetrics(normalizedRows);
  const strictM = computeAllMetrics(allRows);
  const pick = (arr, cond, metric) => arr.find((m) => m.condition === cond && m.metric === metric);
  console.log(`\n=== SUMMARY: ${model} (${cases.length} cases, ${totalJobs} reqs) ===`);
  for (const cond of ["visual", "blueprint", "blind"]) {
    const sv = pick(strictM, cond, "valid_json_rate");
    const acc = pick(normM, cond, "accuracy");
    const rob = pick(normM, cond, "permutation_robust_accuracy");
    const tc = pick(normM, cond, "triplet_consistency");
    const flip = pick(normM, cond, "flip_rel_given_correct_base");
    const occ = pick(normM, cond, "occluded_explicit_abstention");
    console.log(
      `  ${cond.padEnd(10)} | strict=${sv.numerator}/${sv.denominator} | acc=${(acc.estimate * 100).toFixed(1)}% (${acc.numerator}/${acc.denominator}) | 4-shift=${rob.numerator}/${rob.denominator} | triplet=${tc.numerator}/${tc.denominator} | flip=${flip.numerator}/${flip.denominator} | occ_abstain=${occ.numerator}/${occ.denominator}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
