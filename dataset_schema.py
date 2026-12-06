"""On-disk dataset contract shared by the compiler and standalone audit."""

import pyarrow as pa

PILLARS = tuple(range(1, 5))
TIERS = tuple(range(1, 6))
CELLS = tuple((pillar, tier) for tier in TIERS for pillar in PILLARS)
FILENAMES = {
    "eval": "physiologic_eval_500.parquet",
    "sft": "physiologic_adaption_sft_1500.parquet",
}
PER_CELL = {"eval": 25, "sft": 75}
EVAL_SEED_START = 10_000
SEED_BOUNDS = {"eval": (EVAL_SEED_START, 2**31), "sft": (0, EVAL_SEED_START)}
FRAME_SIZE = (768, 384)


def nonnull_list(value_type):
    return pa.list_(pa.field("element", value_type, nullable=False))


BASE_SCHEMA = pa.schema([
    pa.field("task_id", pa.string(), nullable=False),
    pa.field("seed", pa.int64(), nullable=False),
    pa.field("pillar_id", pa.int32(), nullable=False),
    pa.field("difficulty_level", pa.int32(), nullable=False),
    pa.field("question", pa.string(), nullable=False),
    pa.field("caption", pa.string(), nullable=False),
    pa.field("choices", nonnull_list(pa.string()), nullable=False),
    pa.field("answer_index", pa.int32(), nullable=False),
    pa.field("measurement", pa.float64(), nullable=False),
    pa.field("unit", pa.string(), nullable=False),
    pa.field("parameters_json", pa.string(), nullable=False),
    pa.field("diagnostics_json", pa.string(), nullable=False),
    pa.field("raw_images", nonnull_list(pa.binary()), nullable=False),
    pa.field("som_images", nonnull_list(pa.binary()), nullable=False),
])
SFT_SCHEMA = BASE_SCHEMA.append(pa.field("prompt", pa.string(), nullable=False)).append(
    pa.field("completion", pa.string(), nullable=False)
)
SCHEMAS = {"eval": BASE_SCHEMA, "sft": SFT_SCHEMA}


def question_prompt(question, choices):
    options = "\n".join(f"{letter}. {choice}" for letter, choice in zip("ABCD", choices))
    return f"{question}\n\n{options}"


def task_id(split, seed):
    return f"{split}-{seed}"
