"""Audit structured responses on proof triplets, without changing the v1 evaluator."""
from argparse import ArgumentParser
from base64 import b64encode
from collections import defaultdict
from dataclasses import dataclass
from hashlib import sha256
from itertools import product
from pathlib import Path
from string import ascii_uppercase
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import json
import os

from tqdm.auto import tqdm

from .proof_metrics import audit_metrics

IMAGES = {"visual": "view_3d_multiview.png", "blueprint": "view_2d_blueprint.png", "blind": None}
TRIPLET = ("base", "critical_flip", "nuisance_keep")
OCCLUDED = "unanswerable_occluded"
PROCESS_KEY = "ego_quadrant_or_contact_check"
ABSTAIN = "CANNOT_DETERMINE"
SCORING_VERSION = 1


@dataclass(frozen=True)
class PublicRequest:
    prompt: str
    png: bytes | None


@dataclass(frozen=True)
class Parsed:
    valid: bool
    prediction: int | None = None
    abstained: bool = False
    process: object = None
    confidence: float | None = None
    error: str | None = None


def no_duplicates(pairs):
    parsed = {}
    for key, value in pairs:
        if key in parsed:
            raise ValueError("duplicate_key")
        parsed[key] = value
    return parsed


def reject_constant(_):
    raise ValueError("nonfinite_number")


def canonical_json(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def abstention_index(choices):
    normalized = ["_".join(choice.upper().replace("_", " ").split()).rstrip(".") for choice in choices]
    matches = [index for index, choice in enumerate(normalized) if choice == ABSTAIN]
    if len(matches) > 1:
        raise ValueError("Ambiguous abstention options")
    return matches[0] if matches else None


def option_order(size, shift):
    if not 2 <= size <= len(ascii_uppercase) or not 0 <= shift < size:
        raise ValueError("Invalid option count or cyclic shift")
    return tuple((shift + i) % size for i in range(size))


def display_order(choices, shift):
    cannot = abstention_index(choices)
    source_indices = sorted(range(len(choices)), key=lambda i: (i == cannot, choices[i]))
    return tuple(source_indices[i] for i in option_order(len(choices), shift))


def make_request(case, condition, shift):
    """Allowlist public language and only the selected image bytes."""
    task, directory = case
    choices = task["choices"]
    order = display_order(choices, shift)
    options = "\n".join(f"{ascii_uppercase[j]}. {choices[i]}" for j, i in enumerate(order))
    process_query = task.get("process_state_query") or "No intermediate check is specified; use JSON null for this field."
    allowed = f"A through {ascii_uppercase[len(choices) - 1]}"
    instruction = (f"Return only one JSON object with exactly these keys: \"{PROCESS_KEY}\", \"final_answer\", "
                   f"\"confidence_0_to_100\". In final_answer use the displayed option letter ({allowed}), or the "
                   f"literal \"{ABSTAIN}\" when the evidence is insufficient. Use a number from 0 to 100 for confidence. "
                   "Intermediate marker names, when requested, are fixed to the images and are not option letters.")
    prompt = f"{task['question']}\n\n{options}\n\nIntermediate check: {process_query}\n\n{instruction}"
    image = IMAGES[condition]
    return PublicRequest(prompt, (directory / image).read_bytes() if image else None), order


def parse_response(text, order, choices):
    """Require one unadorned JSON object with exact keys and a valid answer/confidence."""
    try:
        payload = json.loads(text, object_pairs_hook=no_duplicates, parse_constant=reject_constant)
        canonical_json(payload)  # Also rejects float overflow inside a nested process value.
    except (TypeError, ValueError, RecursionError):
        return Parsed(False, error="invalid_json")
    if not isinstance(payload, dict) or set(payload) != {PROCESS_KEY, "final_answer", "confidence_0_to_100"}:
        return Parsed(False, error="invalid_fields")
    confidence = payload["confidence_0_to_100"]
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float)) or not 0 <= confidence <= 100:
        return Parsed(False, error="invalid_confidence")
    final = payload["final_answer"]
    cannot = abstention_index(choices)
    if final == ABSTAIN:
        return Parsed(True, cannot, True, payload[PROCESS_KEY], confidence / 100)
    labels = ascii_uppercase[:len(order)]
    if not isinstance(final, str) or len(final) != 1 or final not in labels:
        return Parsed(False, error="invalid_final_answer")
    prediction = order[labels.index(final)]
    return Parsed(True, prediction, prediction == cannot, payload[PROCESS_KEY], confidence / 100)


def comparable_process(prediction, truth, public_options=None):
    if prediction is None or truth is None or (prediction == "unobservable" and truth != "unobservable"):
        return False
    if public_options is not None:
        return canonical_json(prediction) in {canonical_json(value) for value in public_options}
    if isinstance(truth, str):
        return isinstance(prediction, str) and bool(prediction.strip())
    return type(prediction) is type(truth)


def score(task, condition, shift, parsed):
    truth = task["process_state"]
    compare = comparable_process(parsed.process, truth, task.get("process_state_options"))
    pred = parsed.prediction
    return {**{k: task[k] for k in ("case_id", "triplet_id", "variant", "seed", "pillar_id", "difficulty_level")},
            "condition": condition, "shift": shift, "answer_index": task["answer_index"], "prediction": pred,
            "answer_text": task["choices"][pred] if pred is not None else None,
            "valid_json": parsed.valid, "correct": parsed.valid and pred == task["answer_index"],
            "abstained": parsed.abstained, "confidence": parsed.confidence, "parse_error": parsed.error,
            "shortcut": task["called_shot_2d_shortcut"], "mirror": task["called_shot_chiral_mirror"],
            "process_expected": truth is not None, "process_comparable": compare,
            "process_correct": compare and canonical_json(parsed.process) == canonical_json(truth),
            "process_reported": parsed.process}


def verify_cases(root):
    cases = []
    with os.scandir(root) as listing:
        directories = sorted(Path(entry.path) for entry in listing if entry.is_dir(follow_symlinks=False))
    clusters = defaultdict(dict)
    for directory in directories:
        metadata = directory / "task.json"
        if not metadata.is_file():
            continue
        if metadata.is_symlink():
            raise ValueError(f"Linked case metadata is not allowed: {directory.name}")
        task = json.loads(metadata.read_text(), object_pairs_hook=no_duplicates, parse_constant=reject_constant)
        case_id = task["case_id"]
        if task["variant"] == OCCLUDED and task["triplet_id"] is None:
            task = {**task, "triplet_id": f"standalone-{case_id}"}
        if case_id != directory.name or not isinstance(task["triplet_id"], str) or not task["triplet_id"]:
            raise ValueError(f"Invalid case identity: {directory.name}")
        variants = clusters[task["triplet_id"]]
        variant = task["variant"]
        if variant in variants or variant not in (*TRIPLET, OCCLUDED):
            raise ValueError(f"Invalid or duplicated variant: {case_id}")
        variants[variant] = task
        choices = task["choices"]
        if (not isinstance(choices, list) or not all(isinstance(c, str) and c.strip() for c in choices)
                or len(choices) != len(set(choices)) or not 2 <= len(choices) <= len(ascii_uppercase)):
            raise ValueError(f"Invalid options: {case_id}")
        if not isinstance(task["question"], str) or not task["question"].strip():
            raise ValueError(f"Invalid question: {case_id}")
        if type(task["difficulty_level"]) is not int or not 1 <= task["difficulty_level"] <= 5:
            raise ValueError(f"Invalid tier: {case_id}")
        index = task["answer_index"]
        if type(index) is not int or index not in range(len(choices)):
            raise ValueError(f"Invalid answer: {case_id}")
        if (variant == OCCLUDED) != (abstention_index(choices) == index):
            raise ValueError(f"Occluded truth disagrees with abstention option: {case_id}")
        for field in ("called_shot_2d_shortcut", "called_shot_chiral_mirror"):
            value = task[field]
            if value is not None and (type(value) is not int or value not in range(len(choices)) or value == index):
                raise ValueError(f"Preregistered shortcut is not a distinct wrong option: {case_id} {field}")
        if task["process_state"] is not None and not task.get("process_state_query"):
            raise ValueError(f"Missing public process-state prompt: {case_id}")
        public_options = task.get("process_state_options")
        if public_options is not None and task["process_state"] is not None and task["process_state"] not in public_options:
            raise ValueError(f"Process truth outside declared public vocabulary: {case_id}")
        canonical_json(task)
        for image in filter(None, IMAGES.values()):
            path = directory / image
            if path.is_symlink() or not path.is_file():
                raise ValueError(f"Expected an ordinary image file: {case_id} {image}")
            with path.open("rb") as file:
                if file.read(8) != b"\x89PNG\r\n\x1a\n":
                    raise ValueError(f"Missing PNG signature: {case_id} {image}")
        cases.append((task, directory))
    if not cases:
        raise ValueError(f"No proof cases in {root}")
    public_signatures = {(task["question"], tuple(sorted(task["choices"])), task.get("process_state_query"),
                          canonical_json(task.get("process_state_options")))
                         for task, _ in cases if task["variant"] != OCCLUDED}
    for task, _ in cases:
        if task["variant"] == OCCLUDED:
            signature = (task["question"], tuple(sorted(task["choices"])), task.get("process_state_query"),
                         canonical_json(task.get("process_state_options")))
            if signature not in public_signatures:
                raise ValueError(f"Occluded case has a distinguishable public prompt: {task['case_id']}")
    for cluster, variants in clusters.items():
        if set(variants) == {OCCLUDED}:
            continue
        if not set(TRIPLET) <= variants.keys():
            raise ValueError(f"Partial triplet: {cluster}")
        base, critical, nuisance = (variants[name] for name in TRIPLET)
        if len({t["question"] for t in (base, critical, nuisance)}) != 1:
            raise ValueError(f"Matched triplet has different questions: {cluster}")
        if any(set(t["choices"]) != set(base["choices"]) for t in (critical, nuisance)):
            raise ValueError(f"Matched triplet has different semantic options: {cluster}")
        if any((t["pillar_id"], t["difficulty_level"], t.get("process_state_query")) !=
               (base["pillar_id"], base["difficulty_level"], base.get("process_state_query")) for t in (critical, nuisance)):
            raise ValueError(f"Matched triplet shifts condition metadata: {cluster}")
        a, b, c = (t["choices"][t["answer_index"]] for t in (base, critical, nuisance))
        if a == b or a != c:
            raise ValueError(f"Physical answer did not satisfy requested triplet pattern: {cluster}")
    return cases


def oracle_response(task, order):
    index = task["answer_index"]
    final = ABSTAIN if index == abstention_index(task["choices"]) else ascii_uppercase[order.index(index)]
    return canonical_json({PROCESS_KEY: task["process_state"], "final_answer": final, "confidence_0_to_100": 100})


def openai_response(request, model):
    """Direct VLM inference with no tools; only public prompt and image enter body."""
    parts = [{"type": "text", "text": request.prompt}]
    if request.png is not None:
        encoded = b64encode(request.png).decode("ascii")
        parts.append({"type": "image_url", "image_url": {"url": f"data:image/png;base64,{encoded}"}})
    payload = {"model": model, "messages": [{"role": "user", "content": parts}],
               "response_format": {"type": "json_object"}, "max_completion_tokens": 300}
    headers = {"Authorization": "Bearer " + os.environ["OPENAI_API_KEY"], "Content-Type": "application/json"}
    request = Request("https://api.openai.com/v1/chat/completions", canonical_json(payload).encode(), headers)
    with urlopen(request, timeout=60) as response:
        body = json.load(response)
    candidate = body["choices"][0]
    message = candidate["message"]
    return message.get("content") or message.get("refusal") or "", candidate.get("finish_reason"), body.get("model")


def qwen_runner(model_id, revision):
    import torch
    from .protocol import ModelInput
    from .vlm import encode, load_model, validate_encoding

    model, processor = load_model(model_id, revision)
    model.eval()
    served = getattr(model.config, "_commit_hash", None) or revision or model_id

    def respond(request):
        item = ModelInput(request.prompt, (request.png,) if request.png is not None else ())
        encoded = encode(processor, item)
        validate_encoding(processor, item, encoded)
        width = encoded["input_ids"].shape[1]
        with torch.inference_mode():
            completion = model.generate(**encoded.to(model.device), max_new_tokens=160, do_sample=False,
                                        temperature=None, top_p=None, top_k=None)
        tokens = completion[0, width:]
        text = processor.decode(tokens, skip_special_tokens=True, clean_up_tokenization_spaces=False)
        return text, "length" if len(tokens) == 160 else "stop", served

    return respond


def smolvlm_runner(model_id, revision):
    import torch
    from transformers import AutoModelForImageTextToText, AutoProcessor
    from .protocol import load_png

    if not torch.cuda.is_available():
        raise RuntimeError("SmolVLM pilot requires the existing authorized CUDA runtime")
    dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    processor = AutoProcessor.from_pretrained(model_id, revision=revision, local_files_only=True, use_fast=False)
    model = AutoModelForImageTextToText.from_pretrained(
        model_id, revision=revision, local_files_only=True, torch_dtype=dtype,
        attn_implementation="sdpa", device_map={"": 0},
    )
    model.eval()
    served = getattr(model.config, "_commit_hash", None) or revision or model_id

    def respond(request):
        parts = ([{"type": "image"}] if request.png is not None else []) + [{"type": "text", "text": request.prompt}]
        prompt = processor.apply_chat_template([{"role": "user", "content": parts}],
                                               tokenize=False, add_generation_prompt=True)
        images = [[load_png(request.png)]] if request.png is not None else None
        encoded = processor(text=[prompt], images=images, return_tensors="pt")
        if ("pixel_values" in encoded) != (request.png is not None):
            raise ValueError("SmolVLM image encoding does not match the requested modality")
        width = encoded["input_ids"].shape[1]
        with torch.inference_mode():
            outputs = model.generate(**encoded.to(model.device, dtype), max_new_tokens=160, do_sample=False,
                                     temperature=None, top_p=None, top_k=None)
        tokens = outputs[0, width:]
        decoded = processor.decode(tokens, skip_special_tokens=True, clean_up_tokenization_spaces=False)
        return decoded, "length" if len(tokens) == 160 else "stop", served

    return respond


def fingerprint(cases):
    digest = sha256()
    for task, directory in cases:
        digest.update(canonical_json(task).encode())
        for image in filter(None, IMAGES.values()):
            digest.update(sha256((directory / image).read_bytes()).digest())
    return digest.hexdigest()


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--cases", type=Path)
    parser.add_argument("--output", type=Path, default=Path("results/proof_evaluation"))
    parser.add_argument("--backend", choices=("controls", "openai", "local-qwen", "local-smolvlm"), default="controls")
    parser.add_argument("--model", help="Exact model ID; OpenAI requests may incur charges")
    parser.add_argument("--revision", help="Optional local Qwen revision")
    parser.add_argument("--check-backends", action="store_true", help="Display credential presence only")
    parser.add_argument("--limit-clusters", type=int, help="Select the first complete visible triplets in sorted order")
    parser.add_argument("--limit-occluded", type=int, help="Select the first N occluded cases; default 0 for a triplet pilot")
    parser.add_argument("--identity-only", action="store_true", help="Restrict option order to the identity permutation")
    parser.add_argument("--max-calls", "--max-api-calls", type=int, default=60,
                        help="Bound total real generations, including previously saved responses")
    parser.add_argument("--draws", type=int, default=2000)
    args = parser.parse_args()
    present = bool(os.getenv("OPENAI_API_KEY"))
    if args.check_backends:
        print(f"OPENAI_API_KEY present: {present}")
        return
    if not args.cases or args.draws < 1 or args.max_calls < 1:
        parser.error("Provide --cases and positive generation/bootstrap counts")
    if any(limit is not None and limit < 0 for limit in (args.limit_clusters, args.limit_occluded)):
        parser.error("Pilot selection limits must be nonnegative")
    if args.backend == "openai" and (not present or not args.model):
        parser.error("Real OpenAI inference requires OPENAI_API_KEY and an explicit --model; no calls were made")
    if args.backend in {"local-qwen", "local-smolvlm"} and not args.model:
        parser.error("Local inference requires an explicit --model; no model was loaded")
    cases = verify_cases(args.cases)
    if args.limit_clusters is not None or args.limit_occluded is not None:
        visible = sorted({t["triplet_id"] for t, _ in cases if t["variant"] != OCCLUDED})
        hidden = [case for case in cases if case[0]["variant"] == OCCLUDED]
        chosen = set(visible[:args.limit_clusters])
        selected = [case for case in cases if case[0]["variant"] != OCCLUDED and case[0]["triplet_id"] in chosen]
        cases = [*selected, *hidden[:args.limit_occluded or 0]]
        if not cases:
            parser.error("Pilot selection produced no cases")
    pack = fingerprint(cases)
    jobs = [(case, condition, shift) for case in cases for condition, shift in
            product(IMAGES, range(1 if args.identity_only else len(case[0]["choices"])))]
    if args.backend != "controls" and len(jobs) > args.max_calls:
        parser.error(f"Planned generation count {len(jobs)} exceeds the cap of {args.max_calls}; no calls were made")
    args.output.mkdir(parents=True, exist_ok=True)
    config = {"pack_sha256": pack, "scoring_version": SCORING_VERSION, "case_count": len(cases),
              "cluster_count": len({task["triplet_id"] for task, _ in cases}), "requests_per_runner": len(jobs),
              "occluded_count": sum(task["variant"] == OCCLUDED for task, _ in cases),
              "cyclic_shifts": not args.identity_only, "bootstrap_draws": args.draws, "bootstrap_seed": 42}
    by_runner = {}
    if args.backend == "controls":
        for control in ("oracle", "nop"):
            rows = []
            for case, condition, shift in tqdm(jobs, desc=f"Checking {control}", unit="request"):
                task, _ = case
                _, order = make_request(case, condition, shift)
                raw = oracle_response(task, order) if control == "oracle" else ""
                rows.append(score(task, condition, shift, parse_response(raw, order, task["choices"])))
            by_runner[control] = audit_metrics(rows, draws=args.draws)
        artifact = {"kind": "protocol_controls_not_model_inference", "config": config, "metrics": by_runner}
        name = "protocol_controls.json"
    else:
        config.update(backend=args.backend, model=args.model, revision=args.revision)
        manifest = args.output / "run_manifest.json"
        predictions = args.output / "predictions.jsonl"
        if manifest.is_file() and json.loads(manifest.read_text()) != config:
            parser.error("Output folder belongs to another evaluation configuration; use a new folder")
        if not manifest.is_file() and predictions.exists():
            parser.error("Unversioned predictions in output folder; use a new folder")
        manifest.write_text(json.dumps(config, indent=2) + "\n")
        rows = [json.loads(line) for line in predictions.read_text().splitlines()] if predictions.is_file() else []
        keys = {(row["case_id"], row["condition"], row["shift"]) for row in rows}
        expected = {(task["case_id"], cond, shift) for (task, _), cond, shift in jobs}
        if len(keys) != len(rows) or not keys <= expected:
            parser.error("Saved responses contain duplicate or unexpected request keys")
        sources = {task["case_id"]: task for task, _ in cases}
        for logged in rows:
            source = sources[logged["case_id"]]
            shift = logged["shift"]
            choices = source["choices"]
            parsed = parse_response(logged["raw_response"], display_order(choices, shift), choices)
            recomputed = score(source, logged["condition"], shift, parsed)
            if logged["model"] != args.model or any(logged.get(key) != value for key, value in recomputed.items()):
                parser.error(f"Saved score does not match the raw response and source case: {logged['case_id']}")
        pending = [job for job in jobs if (job[0][0]["case_id"], job[1], job[2]) not in keys]
        respond = None
        local_runners = {"local-qwen": qwen_runner, "local-smolvlm": smolvlm_runner}
        if pending and args.backend in local_runners:
            respond = local_runners[args.backend](args.model, args.revision)
        with predictions.open("a", buffering=1) as log:
            for case, condition, shift in tqdm(pending, desc=f"Running {args.backend} inference", unit="request"):
                task, _ = case
                request, order = make_request(case, condition, shift)
                try:
                    raw, reason, served_model = respond(request) if respond is not None else openai_response(request, args.model)
                except (HTTPError, URLError, TimeoutError, KeyError, ValueError) as error:
                    code = f" HTTP {error.code}" if isinstance(error, HTTPError) else ""
                    parser.exit(2, f"Inference request failed ({type(error).__name__}{code}); saved responses remain resumable.\n")
                row = score(task, condition, shift, parse_response(raw, order, task["choices"]))
                row.update(raw_response=raw, finish_reason=reason, model=args.model, served_model=served_model)
                log.write(canonical_json(row) + "\n")
                rows.append(row)
        artifact = {"kind": "real_model_inference", "config": config, "metrics": audit_metrics(rows, draws=args.draws)}
        name = "model_metrics.json"
    (args.output / name).write_text(json.dumps(artifact, indent=2, allow_nan=False) + "\n")
    print({"kind": artifact["kind"], "cases": len(cases), "requests_per_runner": len(jobs), "output": str(args.output / name)})


if __name__ == "__main__":
    main()
