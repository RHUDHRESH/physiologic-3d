# How much does the Sonnet result vary across scenes?

The recorded Sonnet 4.6 responses show a large drop after the physical edit. Its size varies substantially across the twelve scene groups. In seven triplets the original scored higher than the edit, in four it scored lower, and in one the scores tied.

| Paired comparison | Correct on left | Correct on right | Left minus right | 95% cluster bootstrap interval |
|---|---:|---:|---:|---:|
| Original minus physical edit, camera | 40/48 | 25/48 | +31.25 pp | −2.08 to +64.58 pp |
| Original minus lighting edit, camera | 40/48 | 43/48 | −6.25 pp | −18.75 to +6.25 pp |
| Camera minus blind, all cases | 124/160 | 72/160 | +32.50 pp | +21.59 to +45.83 pp |

All differences use percentage points. A positive difference favors the left condition. Both edit intervals include zero. This batch does not establish a consistent physical-edit penalty or prove lighting invariance. The camera advantage remains positive across the central 95% of these resamples.

## Reproduce the results

Run `node stats.mjs` from the release directory. It requires no network, model or external package. It reads [the archived replies](evidence/sonnet.jsonl) and [the case key](evidence/sonnet-key.json), then writes [statistics.json](evidence/statistics.json). The file includes each cluster's correct counts, in the order shown in its cases array, with four responses per case and condition.

The script decodes every raw final answer, reverses the choice rotation, and checks the resulting meaning, answer index and recorded correctness. It verifies 480 unique case, condition and rotation combinations across camera, blueprint and blind conditions. The blueprint replies enter the integrity checks only.

## Sampling unit and weighting

For the edit comparisons, each of twelve triplets contains an original, a physical edit and a lighting edit. Draw twelve triplets with replacement. Each draw preserves all variants and all four answer orders as one block. The statistic for each comparison is the difference in correct counts divided by 48, times 100. The unused variant stays with its triplet. A difference of 15 correct responses is a net change and does not give the number that switched from correct to incorrect.

For camera versus blind, keep those twelve triplets and add the four standalone occlusions as four distinct clusters. Draw sixteen clusters with replacement from this combined pool. A triplet supplies twelve responses per condition, an occlusion supplies four. Pool correct counts on each side and divide their difference by the number of responses per side in that draw, times 100. The mix of triplets and occlusions can vary. This estimates the response-weighted difference shown above. Giving each cluster equal weight in the final average would change that question.

## Exact bootstrap distribution

At each draw, add every possible cluster to every existing pair of accumulated score difference and response count. Combine identical pairs by summing their integer multiplicities. After the final draw, the counts sum to 12¹² or 16¹⁶ ordered resamples. Sort the resulting differences by value and take the smallest values whose cumulative probabilities reach 2.5% and 97.5%.

This calculation needs no random seed. As a cross-check, the script also repeats each comparison with 100,000 Monte Carlo resamples, using Mulberry32 with seed 20261219 and rejection sampling for cluster indices. The stream restarts for each comparison. The two edit intervals match the exact endpoints. For camera minus blind the simulated upper endpoint is 46.05 pp versus 45.83 pp from the full distribution. The table uses the full distribution throughout.

## Limits

The observed scores are fixed for this archive. The intervals describe sensitivity to resampling its clusters under the assumption that those clusters are independent and exchangeable. Four answer rotations reuse a scene, the variants share geometry, and even different clusters share a generator, task templates and model. Resampling preserves dependence inside each block. Dependence across blocks could still make the intervals too narrow.

Exact enumeration removes simulation error from the bootstrap percentiles. It cannot guarantee 95% population coverage with twelve or sixteen selected groups. These are exploratory intervals without adjustment for multiple comparisons. They do not quantify variation across model versions, repeated inference calls, independent generators or customer sites. To assess transfer, repeat the analysis with a new held-out set of independently sampled scene groups.
