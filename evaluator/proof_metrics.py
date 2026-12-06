"""Matched response metrics. Cluster all variants and permutations by scene triplet."""
from collections import defaultdict
from math import sqrt

import numpy as np


class ClusterMetrics:
    def __init__(self, draws=2000, seed=42):
        if draws < 1:
            raise ValueError("draws must be positive")
        self.draws = draws
        self.seed = seed
        self.groups = {}

    def plan(self, key):
        """Register even an empty estimand, so unavailable rates remain visible."""
        if key not in self.groups:
            self.groups[key] = (defaultdict(lambda: np.zeros(3)), defaultdict(lambda: np.zeros((10, 3))))
        return self.groups[key]

    def ratio(self, key, cluster, success, eligible=True, *, bounded=True):
        counts, _ = self.plan(key)
        counts[cluster] += (float(success) if eligible else 0.0, float(eligible), float(bounded))

    def calibration(self, key, cluster, score=None, correct=False):
        _, bins = self.plan(key)
        values = bins[cluster]
        if score is not None:
            values[min(int(score * 10), 9)] += (1, float(correct), score)

    def intervals(self):
        rng = np.random.default_rng(self.seed)
        for key, (counts, bins) in sorted(self.groups.items()):
            if bins:
                values = np.stack(list(bins.values()))
                total = values.sum(axis=0)
                n = int(total[:, 0].sum())
                numerator = float(np.abs(total[:, 1] - total[:, 2]).sum())
                ratios = bootstrap(values, self.draws, rng, "ece")
                clusters = int(np.count_nonzero(values[:, :, 0].sum(axis=1)))
                wilson = (None, None)
            elif counts:
                values = np.stack(list(counts.values()))
                numerator, n, _ = values.sum(axis=0)
                n = int(n)
                clusters = int(np.count_nonzero(values[:, 1]))
                ratios = bootstrap(values, self.draws, rng, "ratio")
                wilson = wilson95(numerator, n) if np.all(values[:, 2] >= 1) else (None, None)
            else:
                numerator, n, clusters, ratios, wilson = 0.0, 0, 0, np.array([]), (None, None)
            ci = tuple(map(float, np.quantile(ratios, (0.025, 0.975)))) if clusters >= 2 and len(ratios) else (None, None)
            yield {"condition": key[0], "scope": key[1], "metric": key[2], "numerator": float(numerator),
                   "denominator": n, "eligible_clusters": clusters, "estimate": float(numerator / n) if n else None,
                   "cluster_ci_low": ci[0], "cluster_ci_high": ci[1], "bootstrap_valid_draws": len(ratios) if clusters >= 2 else 0,
                   "wilson_naive_ci_low": wilson[0], "wilson_naive_ci_high": wilson[1]}


def bootstrap(values, draws, rng, kind):
    if len(values) < 2:
        return np.array([])
    # Multinomial multiplicities conserve whole clusters and avoid materializing
    # every draw × case × bin × channel combination.
    table = values.reshape(len(values), -1)
    samples = []
    for start in range(0, draws, 256):
        weights = rng.multinomial(len(values), np.full(len(values), 1 / len(values)), min(256, draws - start))
        sums = weights @ table
        if kind == "ece":
            totals = sums.reshape(len(sums), 10, 3)
            numerator = np.abs(totals[:, :, 1] - totals[:, :, 2]).sum(axis=1)
            denominator = totals[:, :, 0].sum(axis=1)
        else:
            numerator, denominator = sums[:, 0], sums[:, 1]
        samples.append(numerator[denominator > 0] / denominator[denominator > 0])
    return np.concatenate(samples)


def wilson95(k, n):
    if not n:
        return None, None
    z = 1.959963984540054
    p = k / n
    end = 1 + z * z / n
    center = (p + z * z / (2 * n)) / end
    radius = z * sqrt((p * (1 - p) + z * z / (4 * n)) / n) / end
    return max(0.0, center - radius), min(1.0, center + radius)


def audit_metrics(rows, *, draws=2000, seed=42):
    metrics = ClusterMetrics(draws, seed)
    case_groups = defaultdict(list)
    triplets = defaultdict(dict)
    condition_groups = defaultdict(dict)
    for row in rows:
        condition, cluster = row["condition"], row["triplet_id"]
        correct, valid, abstained = row["correct"], row["valid_json"], row["abstained"]
        answered = valid and not abstained
        confidence = row["confidence"]
        high = confidence is not None and confidence >= 0.8
        for scope in ("all_attempts", f"tier_{row['difficulty_level']}", "unpermuted" if row["shift"] == 0 else "permuted"):
            def ratio(name, hit, eligible=True):
                metrics.ratio((condition, scope, name), cluster, hit, eligible)

            ratio("accuracy", correct)
            ratio("valid_json_rate", valid)
            ratio("substantive_answer_rate", answered)
            ratio("explicit_abstention_rate", abstained)
            for label in ("shortcut", "mirror"):
                applicable = row[label] is not None
                error = applicable and not correct
                ratio(f"{label}_error_answer_coverage", answered, error)
                ratio(f"{label}_capture_among_answered_errors", row["prediction"] == row[label], error and answered)
            process_eligible = correct and row["process_expected"]
            ratio("process_missing_given_correct_eligible", not row["process_comparable"], process_eligible)
            ratio("cvmr_given_correct_and_comparable", not row["process_correct"], process_eligible and row["process_comparable"])
            occluded = row["variant"] == "unanswerable_occluded"
            ratio("occluded_hallucination", answered, occluded)
            ratio("occluded_explicit_abstention", abstained, occluded)
            ratio("occluded_invalid_response", not valid, occluded)
            ratio("high_confidence_error_among_high_confidence", not correct, high)
            ratio("high_confidence_error_among_all_attempts", high and not correct)
            metrics.calibration((condition, scope, "ece_all_valid_confidence"), cluster, confidence, correct)
            metrics.calibration((condition, scope, "ece_high_confidence"), cluster, confidence if high else None, correct)
        case_groups[condition, row["case_id"]].append(row)
        if row["variant"] in {"base", "critical_flip", "nuisance_keep"}:
            triplets[condition, cluster, row["shift"]][row["variant"]] = row
        condition_groups[row["case_id"], row["shift"]][condition] = row

    for (condition, _), observations in sorted(case_groups.items()):
        if len(observations) < 2:
            continue
        cluster = observations[0]["triplet_id"]
        available = all(row["valid_json"] for row in observations)
        semantic = {"__abstain__" if row["abstained"] else row["answer_text"] for row in observations}
        metrics.ratio((condition, "case_all_shifts", "permutation_valid_coverage"), cluster, available)
        metrics.ratio((condition, "case_all_shifts", "permutation_invariance"), cluster, len(semantic) == 1, available)
        metrics.ratio((condition, "case_all_shifts", "permutation_robust_accuracy"), cluster,
                      all(row["correct"] for row in observations))

    for (condition, cluster, shift), triple in sorted(triplets.items()):
        if set(triple) != {"base", "critical_flip", "nuisance_keep"}:
            continue
        base, critical, nuisance = (triple[k] for k in ("base", "critical_flip", "nuisance_keep"))
        substantive = lambda row: row["valid_json"] and not row["abstained"]
        comparable_critical = substantive(base) and substantive(critical)
        comparable_nuisance = substantive(base) and substantive(nuisance)
        compare_all = comparable_critical and comparable_nuisance
        critical_changed = base["answer_text"] != critical["answer_text"]
        nuisance_changed = base["answer_text"] != nuisance["answer_text"]
        for scope in ("all_triplets", "unpermuted_triplets" if shift == 0 else "permuted_triplets"):
            def ratio(name, hit, eligible=True):
                metrics.ratio((condition, scope, name), cluster, hit, eligible)

            ratio("triplet_consistency", all(row["correct"] for row in triple.values()))
            ratio("triplet_substantive_coverage", compare_all)
            ratio("critical_comparable_coverage", comparable_critical)
            ratio("critical_answer_change", critical_changed, comparable_critical)
            ratio("flip_rel_given_correct_base", critical["correct"] and critical_changed, base["correct"])
            ratio("nuisance_comparable_coverage", comparable_nuisance)
            ratio("nuisance_invariance", not nuisance_changed, comparable_nuisance)
            ratio("false_flip", nuisance_changed, comparable_nuisance)
            ratio("collapse", not critical_changed and not nuisance_changed, compare_all)

    for _, conditions in sorted(condition_groups.items()):
        if "blind" not in conditions:
            continue
        blind = conditions["blind"]
        for name in ("visual", "blueprint"):
            if name in conditions:
                row = conditions[name]
                change = int(row["correct"]) - int(blind["correct"])
                for scope in ("all_attempts", f"tier_{row['difficulty_level']}",
                              "unpermuted" if row["shift"] == 0 else "permuted"):
                    metrics.ratio((f"{name}_minus_blind", scope, "paired_multimodal_gain"),
                                  row["triplet_id"], change, bounded=False)
    return list(metrics.intervals())
