"""Check actual Qwen multimodal processor alignment without CUDA or model weights."""
from argparse import ArgumentParser
from collections import Counter
from pathlib import Path

from .protocol import DATA_FIELDS, iter_rows, make_input
from .vlm import DEFAULT_MODEL, encode, encode_supervised, validate_encoding


def main():
    from transformers import AutoProcessor

    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--sft", type=Path, default=Path("data/physiologic_adaption_sft_1500.parquet"))
    parser.add_argument("--processor", default=DEFAULT_MODEL)
    parser.add_argument("--per-pillar", type=int, default=3)
    args = parser.parse_args()
    processor = AutoProcessor.from_pretrained(args.processor, local_files_only=True, use_fast=False,
                                              min_pixels=56 * 56, max_pixels=448 * 448)
    pillars = Counter()
    labels = set()
    for row in iter_rows(args.sft, columns=[*DATA_FIELDS, "completion"]):
        pillar = row["pillar_id"]
        if pillars[pillar] >= args.per_pillar:
            continue
        for condition in ("A", "B", "C0"):
            item = make_input(row, condition)
            validate_encoding(processor, item, encode(processor, item))
        overlay = make_input(row, "C1")
        batch = encode_supervised(processor, overlay, row["answer_index"])
        masked = int((batch["labels"] == -100).sum())
        supervised = int((batch["labels"] != -100).sum())
        enhanced = make_input(row, "C1", allow_explanation=True)
        factual = encode_supervised(processor, enhanced, row["answer_index"], row["completion"])
        factual_supervised = int((factual["labels"] != -100).sum())
        print(f"{row['task_id']}: pillar={pillar}, image_pairs={len(overlay.images)}, "
              f"masked_tokens={masked}, answer_supervised={supervised}, derivation_supervised={factual_supervised}")
        pillars[pillar] += 1
        labels.add(row["answer_index"])
        if sum(pillars.values()) >= 4 * args.per_pillar:
            break
    if set(pillars) != set(range(1, 5)) or set(labels) != set(range(4)):
        raise RuntimeError(f"Processor smoke did not cover all pillars and labels: pillars={pillars}, labels={labels}")
    print("Real processor alignment passed for all four pillars and answer labels.")


if __name__ == "__main__":
    main()
