# Recovery-vector training corpus

Use `data/proof/physiologic_adaption_sft_1500.parquet` for adaptation. It is separate from the legacy `data/physiologic_adaption_sft_1500.parquet` and from the canonical held-out `data/physiologic_eval_500.parquet`. The upgraded corpus uses the legacy scene builders and text compiler. It is a training corpus, with paired 768 × 384 RGB and marked PNGs, rather than the dual-modality proof evaluation pack.

## Allocation and schema

The compiler allocates `110000 <= seed < 130000` to this training split, orders candidates with master seed `42` by default, and excludes the actual seed membership of the canonical evaluation Parquet before rendering. It accepts 75 rows per pillar × difficulty cell, interleaving all 20 cells once per round. It rejects a candidate when any complete paired PNG matches decoded pixels in the canonical evaluation split or a previously accepted training row. The packed-frame check does not guarantee that an isolated camera panel, object layout, or simulation family is unique across splits. Keep proof evaluation generation outside the allocated interval; `audit_recovery.py --proof-eval-dir` tests the actual proof case folders as well as the reserved interval.

The export preserves the legacy fields and adds one Arrow `struct` field named `recovery`, with a non-nullable `applicable: bool` and non-nullable `dx_mm`, `dy_mm`, `dz_mm` of type `float64`. No schema metadata is required. The sign convention is nominal position minus observed position in the world coordinate frame at the first failure. The coordinates come from `diagnostics_json.corrective_translation_mm` without rounding. For a slip, hover or graze the affected position is the payload position; for closure it is the drawer front along the slide axis. For Pillars 1–3 the vector is stored as `(0, 0, 0)` with `applicable=false`; those rows must be excluded from numeric recovery metrics. For Pillar 4 the Euclidean norm equals the exported scalar `measurement` (mm).

The `<think>` and `<answer>` completion is compiled with the original supervision templates, including the exact round-trippable scalar in the answer and a vector rounded to 0.001 mm in the explanation. The full-precision Arrow vector is supervised side data. The scenes have four authored keyframes and model-based checks at those states. The target does not establish a verified continuous trajectory, physical control action, or a new closed-loop outcome. Exact values derive from scene state and need not be uniquely recoverable from RGB.

## Run the compiler and audit

From the project root, install the project dependencies with `mujoco==3.3.7` and system OSMesa (`libosmesa6` on Debian). Set the backend before importing MuJoCo:

```bash
export MUJOCO_GL=osmesa LP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python export_recovery.py --workers 5
python audit_recovery.py --workers 4
python -m unittest discover -s tests -p test_recovery_reward.py
```

Pass `--proof-eval-dir path/to/case-parent` to the auditor when an evaluation case manifest is available. The `.generation.json` ledger reconciles accepted rows and rejection counts per cell. The `.audit.json` report checks row and split membership, decoded PNGs, text recompiled from stored provenance, exact word-unigram TF-IDF cosine p99 over all unordered distinct row pairs, physical-label consistency, recovery applicability, vector sign and magnitude, and exact sampled CPU scene replay. Cross-driver byte equality is outside the replay contract.

## Release verification

The release passed all 30 audit gates, including zero shared seeds with the canonical evaluation Parquet and the proof evaluation release, and zero decoded packed-frame collisions with the canonical evaluation Parquet. The 1,500 prompts were unique, with TF-IDF cosine p99 of 0.70248 against the 0.72 ceiling. The 375 applicable vectors passed the signed-direction and magnitude checks, and all 13 sampled scenes reproduced byte-for-byte under the pinned renderer.

## Colab or other training consumers

Use `prompt` and `completion` as the user/assistant text and preserve every image in ordered `som_images`. Some prompts reference an overlay marker; substituting `raw_images` changes the input. Neither the diagnostic columns nor the recovery vector should enter the user message. The following Colab cell reads a row from the mounted or uploaded corpus without loading the full image column into RAM:

```python
from io import BytesIO
from PIL import Image
import pyarrow.parquet as pq

train = pq.ParquetFile('data/proof/physiologic_adaption_sft_1500.parquet')
columns = ['prompt', 'completion', 'som_images', 'recovery']
row = next(train.iter_batches(batch_size=1, columns=columns)).to_pylist()[0]
frames = [Image.open(BytesIO(png)).convert('RGB') for png in row['som_images']]
messages = [
    {'role': 'user', 'content': [{'type': 'image', 'image': frame} for frame in frames]
     + [{'type': 'text', 'text': row['prompt']}]},
    {'role': 'assistant', 'content': [{'type': 'text', 'text': row['completion']}]},
]
```

Use the model-specific multimodal processor and mask the user and image inputs from the SFT loss. For recovery scoring, instruct the model to output a separate mapping with finite numeric `dx_mm`, `dy_mm`, `dz_mm` in signed world-frame millimeters. `recovery_reward.score_recovery(prediction, row['recovery'])` returns a Euclidean error for valid outputs and a bounded linear reward that reaches zero at 10 mm by default. Invalid outputs receive zero reward and have no numeric error; report their count alongside errors rather than averaging them away. The scorer skips non-applicable rows and does not score multiple-choice verdicts. This is a reward interface for a future training run; no GRPO run, Colab training run on this upgraded artifact, or external Adaption import or score was validated here.
