# Sample outputs, seed 42

Outputs built from the committed seed-42 example batch (`site/evidence/workspace.json`, images in `site/evidence/pack40/`).

| file | made by | notes |
|---|---|---|
| `test-file-first-row.jsonl` | factory page, "Test file (no answers)" | First row only; the full file is 40 rows with embedded PNGs (about 10.6 MB). Byte-identical to the first line of a browser download |
| `answer-key.jsonl` | factory page, "Answer key" | Byte-identical to a browser download |
| `full-training-file.jsonl` | factory page, "Full training file" | Built by `node tests/test_exports_js.mjs` with `EXPORTS_SAMPLES_OUT=samples/seed42`. Identical to a browser download except that image links are relative to `site/` instead of absolute |
| `summary.json` | factory page, "Summary (.json)" | Downloaded from a local server (`python -m http.server` in `site/`). `exports.full_training_file_sha256` describes that download, whose image links start with `http://localhost:8765/`; the test file and answer key hashes do not depend on the host |
| `scores/` | `scripts/score_answers.py --recorded --check-stored` | The two recorded Claude runs, each condition, fence-stripped (`*_normalized`) and Haiku strict. Each `.txt` ends with the comparison against the stored runner metrics |
| `hf/` | `scripts/to_hf_dataset.py --workspace site/evidence/workspace.json` | Dataset card, split report and test-split answer key. The Parquet files are not committed; rebuild them with the command |

The Harbor bundle (about 8.2 MB) is not committed. `tests/test_exports_js.mjs` checks that the browser builder produces the same bytes as `judges/harbor_sample/` for the 12 tasks that folder holds.
