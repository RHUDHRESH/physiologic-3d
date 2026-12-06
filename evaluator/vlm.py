"""Optional GPU evaluation and 4-bit PEFT QLoRA using Qwen2.5-VL."""
from __future__ import annotations

from collections import Counter
from hashlib import sha256
from functools import lru_cache
from pathlib import Path
from string import ascii_uppercase
from time import perf_counter
import json

from tqdm.auto import tqdm

from .cpu import write_artifacts
from .protocol import iter_rows, load_png, make_input, parse_answer, prediction_row, validate_population

DEFAULT_MODEL = "Qwen/Qwen2.5-VL-3B-Instruct"


def select_eval_rows(path, per_cell=None):
    """Stable first-N-per-cell pilot, preserving paired task membership."""
    if per_cell is not None and not 1 <= per_cell <= 25:
        raise ValueError("per_cell must be between 1 and 25, or None for full evaluation")
    seen = Counter()
    for row in iter_rows(path):
        cell = row["pillar_id"], row["difficulty_level"]
        seen[cell] += 1
        if seen[cell] <= (25 if per_cell is None else per_cell):
            yield row


def conversation(item, completion=None):
    parts = [{"type": "image"} for _ in item.images]
    dialogue = [{"role": "user", "content": [*parts, {"type": "text", "text": item.prompt}]}]
    if completion is not None:
        dialogue.append({"role": "assistant", "content": [{"type": "text", "text": completion}]})
    return dialogue


def encode(processor, item, *, completion=None, images=None):
    prompt = processor.apply_chat_template(conversation(item, completion), tokenize=False,
                                           add_generation_prompt=completion is None)
    if images is None:
        images = [load_png(payload) for payload in item.images]
    return processor(text=[prompt], images=images or None, return_tensors="pt")


def validate_encoding(processor, item, encoded):
    """Each image must correspond to one contiguous run of visual embedding slots."""
    ids = encoded["input_ids"][0]
    token = processor.tokenizer.convert_tokens_to_ids(processor.image_token)
    visual_mask = ids == token
    starts = visual_mask.clone()
    starts[1:] &= ~visual_mask[:-1]
    if int(starts.sum()) != len(item.images):
        raise ValueError("Image token groups do not match image count")
    if item.images:
        grid = encoded["image_grid_thw"]
        merge_area = processor.image_processor.merge_size ** 2
        if len(grid) != len(item.images) or int(visual_mask.sum()) != int((grid.prod(dim=-1) // merge_area).sum()):
            raise ValueError("Image token count does not match processor grid")
    elif "pixel_values" in encoded or "image_grid_thw" in encoded:
        raise ValueError("Caption-only encoding contains visual inputs")


def encode_supervised(processor, item, answer_index, derivation=None):
    """Mask the user/images/prefix; supervise the letter first, then optional derivation."""
    images = [load_png(payload) for payload in item.images]
    letter = ascii_uppercase[answer_index]
    if derivation is not None:
        derivation = derivation.strip()
        opening = all(tag in derivation for tag in ("<think>", "</think>", "<answer>", "</answer>"))
        if not opening or "<|im_start|>" in derivation or "<|im_end|>" in derivation:
            raise ValueError("Expected schema-validated factual supervision without role markers")
    target = f"{letter}\n{derivation}" if derivation is not None else letter
    prefix = encode(processor, item, images=images)
    complete = encode(processor, item, completion=target, images=images)
    validate_encoding(processor, item, complete)
    width = prefix["input_ids"].shape[1]
    ids = complete["input_ids"]
    if width >= ids.shape[1] or not ids[:, :width].equal(prefix["input_ids"]):
        raise ValueError("Supervised and generation processor prefixes are not exactly aligned")
    if not complete["image_grid_thw"].equal(prefix["image_grid_thw"]):
        raise ValueError("Training and generation image grids diverge")
    decoded = processor.tokenizer.decode(ids[0, width:], skip_special_tokens=True, clean_up_tokenization_spaces=False)
    if parse_answer(decoded, first_line=derivation is not None) != answer_index:
        raise ValueError("Supervised token suffix does not start with its answer letter")
    if derivation is not None and decoded.strip() != target:
        raise ValueError("Factual completion did not survive processor tokenization exactly")
    complete["labels"] = ids.clone()
    complete["labels"][:, :width] = -100
    return dict(complete)


def load_model(model_id=DEFAULT_MODEL, revision=None):
    import torch
    from transformers import AutoProcessor, BitsAndBytesConfig, Qwen2_5_VLForConditionalGeneration

    if not torch.cuda.is_available():
        raise RuntimeError("Connect a Colab GPU runtime before loading the 4-bit VLM")
    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    processor = AutoProcessor.from_pretrained(model_id, revision=revision, use_fast=False,
                                              min_pixels=56 * 56, max_pixels=448 * 448)
    config = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                                bnb_4bit_compute_dtype=dtype)
    model = Qwen2_5_VLForConditionalGeneration.from_pretrained(
        model_id, revision=revision, quantization_config=config, device_map={"": 0},
        torch_dtype=dtype, attn_implementation="sdpa")
    return model, processor


def evaluate(model, processor, path, model_id, conditions, per_cell=None, checkpoint=None, *, explanation=False):
    import torch

    model.eval()
    predictions, metadata = [], []
    expected = 25 if per_cell is None else per_cell
    for row in tqdm(select_eval_rows(path, per_cell), total=20 * expected, desc=f"Evaluating {','.join(conditions)}"):
        metadata.append({key: row[key] for key in ("task_id", "seed", "pillar_id", "difficulty_level",
                                                    "choices", "answer_index")})
        for condition in conditions:
            item = make_input(row, condition, allow_explanation=explanation)
            batch = encode(processor, item)
            validate_encoding(processor, item, batch)
            width = batch["input_ids"].shape[1]
            with torch.inference_mode():
                completion = model.generate(**batch.to(model.device), max_new_tokens=8, do_sample=False,
                                            use_cache=True, temperature=None, top_p=None, top_k=None)
            answer = processor.decode(completion[0, width:], skip_special_tokens=True)
            predictions.append(prediction_row(row, model_id, condition,
                                              parse_answer(answer, first_line=explanation)))
        if checkpoint:
            with Path(checkpoint).open("a") as stream:
                for record in predictions[-len(conditions):]:
                    stream.write(json.dumps(record, sort_keys=True) + "\n")
    validate_population(metadata, expected)
    return predictions


class OverlayDataset:
    """Lazy row-group reads keep full SFT pixels out of resident memory."""
    def __init__(self, path, *, explanation=False):
        from bisect import bisect_right
        from itertools import accumulate
        from pyarrow.parquet import ParquetFile

        self.file = ParquetFile(path)
        self.ends = list(accumulate(self.file.metadata.row_group(i).num_rows for i in range(self.file.num_row_groups)))
        self.bisect_right = bisect_right
        self.columns = ["question", "choices", "som_images", "answer_index"]
        if explanation:
            self.columns.append("completion")

    @lru_cache(maxsize=12)
    def group_rows(self, group):
        return self.file.read_row_group(group, columns=self.columns).to_pylist()

    def __len__(self):
        return self.ends[-1] if self.ends else 0

    def __getitem__(self, idx):
        if not 0 <= idx < len(self):
            raise IndexError(idx)
        group = self.bisect_right(self.ends, idx)
        start = self.ends[group - 1] if group else 0
        return self.group_rows(group)[idx - start]


def check_disjoint(eval_path, sft_path):
    seeds, ids, hashes = set(), set(), set()
    for name, path in (("adaptation", sft_path), ("evaluation", eval_path)):
        with tqdm(iter_rows(path), desc=f"Checking {name} split", unit="task") as rows:
            for row in rows:
                if name == "adaptation":
                    ids.add(row["task_id"])
                    seeds.add(row["seed"])
                    hashes.update(sha256(x).digest() for key in ("raw_images", "som_images") for x in row[key])
                elif row["task_id"] in ids or row["seed"] in seeds or any(
                    sha256(x).digest() in hashes for key in ("raw_images", "som_images") for x in row[key]
                ):
                    raise ValueError("Adaptation and evaluation sets overlap")
                if (name == "adaptation") != (row["seed"] < 10000):
                    raise ValueError("Invalid adaptation/evaluation seed range")


def train_overlay_adapter(model, processor, train_path, output_dir, *, steps=120, explanation=False, log_step=None):
    import torch
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import Trainer, TrainerCallback, TrainingArguments

    class CheckTraining(TrainerCallback):
        def on_log(self, args, state, control, logs=None, **kwargs):
            import math

            if logs and any(key in logs and not math.isfinite(logs[key]) for key in ("loss", "grad_norm")):
                raise FloatingPointError(f"Non-finite training state at optimizer step {state.global_step}")
            if log_step and logs and all(key in logs for key in ("loss", "grad_norm", "learning_rate")):
                log_step(state.global_step, logs)

    dataset = OverlayDataset(train_path, explanation=explanation)
    if not len(dataset):
        raise ValueError("Cannot train without adaptation rows")

    def collate(examples):
        if len(examples) != 1:
            raise ValueError("Use batch size 1 and gradient accumulation for variable image counts")
        row = examples[0]
        item = make_input(row, "C1", allow_explanation=explanation)
        return encode_supervised(processor, item, row["answer_index"], row.get("completion"))

    # Fail before optimizer construction if any of the first eight multimodal examples misalign.
    for i in range(min(8, len(dataset))):
        collate([dataset[i]])
    model.config.use_cache = False
    model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True,
                                            gradient_checkpointing_kwargs={"use_reentrant": False})
    import re

    # The vision tower also has mlp.gate_proj/up_proj/down_proj. PEFT suffix
    # matching on those names alone would tune the vision tower unintentionally.
    targets = (r"model\.(?:language_model\.)?layers\.\d+\."
               r"(?:self_attn\.(?:q_proj|k_proj|v_proj|o_proj)|mlp\.(?:gate_proj|up_proj|down_proj))")
    if not any(re.fullmatch(targets, name) for name, _ in model.named_modules()):
        raise ValueError("No Qwen language projections match the expected module paths")
    model = get_peft_model(model, LoraConfig(r=16, lora_alpha=32, lora_dropout=0.05,
                                           target_modules=targets, bias="none", task_type="CAUSAL_LM"))
    trainable = [name for name, p in model.named_parameters() if p.requires_grad]
    if not trainable or any(".visual." in name or "lora_" not in name for name in trainable):
        raise ValueError("QLoRA expected trainable language LoRA weights only")
    model.print_trainable_parameters()
    use_bf16 = torch.cuda.is_bf16_supported()
    args = TrainingArguments(output_dir=str(output_dir), max_steps=steps, per_device_train_batch_size=1,
                             gradient_accumulation_steps=4, learning_rate=2e-4, warmup_ratio=0.05 if steps > 1 else 0.0,
                             optim="paged_adamw_8bit", bf16=use_bf16, fp16=not use_bf16,
                             gradient_checkpointing=True, gradient_checkpointing_kwargs={"use_reentrant": False},
                             remove_unused_columns=False, logging_steps=1, logging_nan_inf_filter=False,
                             save_steps=30, save_total_limit=2, seed=42, data_seed=42, report_to="none")
    trainer = Trainer(model=model, args=args, train_dataset=dataset, data_collator=collate,
                      processing_class=processor, callbacks=[CheckTraining()])
    started = perf_counter()
    result = trainer.train()
    wall_time = perf_counter() - started
    if result.global_step != steps:
        raise RuntimeError(f"Only completed {result.global_step} optimizer steps, expected {steps}")
    trainer.save_model(str(Path(output_dir) / "final"))
    trainer.state.save_to_json(str(Path(output_dir) / "training_state.json"))
    return model, {"optimizer_steps": result.global_step, "training_wall_seconds": wall_time,
                   "hardware": torch.cuda.get_device_name(),
                   "supervision": "overlay MCQ letter followed by factual completion with privileged measurements"
                   if explanation else "overlay MCQ letter + end-of-turn"}


def run_colab(root, *, model_id=DEFAULT_MODEL, revision=None, per_cell=1, train=False, supervision="derivation"):
    if supervision not in ("answer", "derivation"):
        raise ValueError("Unknown supervision mode")
    explanation = train and supervision == "derivation"
    root = Path(root)
    eval_path = root / "data" / "physiologic_eval_500.parquet"
    sft_path = root / "data" / "physiologic_adaption_sft_1500.parquet"
    tag = model_id.rsplit("/", 1)[-1]
    sample_name = "full" if per_cell is None else f"pilot-{per_cell}"
    output = root / "results" / f"vlm-{tag}-{sample_name}{f'-qlora-{supervision}' if train else ''}"
    output.mkdir(parents=True, exist_ok=False)
    if train:
        check_disjoint(eval_path, sft_path)
    model, processor = load_model(model_id, revision)
    resolved_revision = getattr(model.config, "_commit_hash", revision)
    checkpoint = output / "progress.jsonl"
    rows = evaluate(model, processor, eval_path, model_id, ("A", "B", "C0"), per_cell, checkpoint,
                    explanation=explanation)
    settings = {"model": model_id, "revision": resolved_revision, "eval_split": eval_path.name,
                "population": f"{per_cell} task(s) per pillar × tier" if per_cell else "full 500-task split",
                "first_n_per_cell": per_cell, "abstention": "incorrect; counted separately in coverage",
                "answer_decoding": "strict first answer line; explanation unscored" if explanation else "strict whole response",
                "vgg": "A accuracy minus B accuracy on paired tasks; input contrast, not internal captioning",
                "uncertainty": "paired percentile bootstrap within pillar × tier; conditional on weights",
                "qlora": "not run"}
    write_artifacts(output, rows, settings=settings)
    if train:
        model, tuning = train_overlay_adapter(model, processor, sft_path, output / "adapter",
                                               steps=120, explanation=explanation)
        rows.extend(evaluate(model, processor, eval_path, model_id, ("A1", "C1"), per_cell, checkpoint,
                             explanation=explanation))
        settings["qlora"] = tuning
    if train:
        write_artifacts(output, rows, settings=settings)
    return output
