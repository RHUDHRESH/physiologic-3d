"""Image-grounded prompts and explicitly privileged physical derivation targets."""

from dataset_schema import question_prompt
from sft_templates import restate

# The prompt context varies which legitimate evidence to attend to, without
# encoding either the answer or a hidden physical quantity. The task question
# remains intact to preserve variable target IDs and intervention wording.
CONTEXTS = {
    1: (
        "Match the marked landmarks between perspectives before interpreting their arrangement.",
        "Judge the spatial relationship in the frame specified by the question.",
        "The two panels observe a common scene; use changes in apparent orientation to establish the viewpoint.",
        "Start from the camera axes. Keep relative position separate from the absolute position of a landmark.",
        "Read the corresponding object markers as a registration problem between views.",
        "Choose the spatial statement consistent with the relevant perspective, even if the other camera suggests a different direction.",
        "Use the shared objects to track the viewpoint change, and evaluate the candidate directions in that view.",
        "Resolve the coordinate convention before selecting among the proposed relations.",
    ),
    2: (
        "Inspect the support path through the stack and compare the two available viewpoints.",
        "Treat the proposed change as a counterfactual; distinguish current balance from what would remain after removal.",
        "Follow the contact chain around the block named in the question.",
        "Use the vertical overlap between neighboring bodies to reason about the remaining support.",
        "Compare where the bodies sit relative to the support boundary; don't classify by appearance alone.",
        "Use the scene geometry to judge the consequence of removing the stated object.",
        "Consider which neighboring objects would still have a load path after the intervention.",
        "Read the change in support rather than inferring motion from the initial pose.",
    ),
    3: (
        "Check the approach corridor before judging jaw closure at the target.",
        "Separate the usable opening from clearance around nearby distractors.",
        "Use the second perspective to check for objects hidden behind the target silhouette.",
        "Treat each candidate as a motion through clutter rather than a single final pose.",
        "Read the jaw direction in relation to the target boundaries and the neighboring obstacles.",
        "Look for obstructions that would prevent the gripper from reaching closure.",
        "Compare available free space near the grasp and along the access side.",
        "A target can be visible and still hard to grasp; use the collision geometry as well as visibility.",
    ),
    4: (
        "Read the frames in order and distinguish the earliest error from its later consequences.",
        "Identify which action phase first becomes inconsistent with the intended rollout.",
        "Track the relative positions across time before selecting the failure description.",
        "Compare each state with a nominal pick, insert, or close operation at the corresponding stage.",
        "Use the first clear deviation as the localization cue, rather than the size of the final error alone.",
        "Connect the observed geometry to a corrective direction while keeping timing and failure class distinct.",
        "Use the sequence to tell object motion apart from motion of the manipulator.",
        "Inspect the handoff from approach to contact, then check what changed in the later frames.",
    ),
}

DERIVATION = {
    1: (
        "I associate corresponding landmarks across the two displayed views. Each view depicts the same arrangement, so a change in apparent direction can follow from the camera orientation rather than motion of either object. I use the camera named in the question as the reference.",
        "I use the calibrated rigid transform as a privileged measurement for training. For points in a common world frame, I subtract the reference point from the target point before applying the inverse camera rotation; translation cancels for a relative vector. I keep a local component distinct from its image-plane projection.",
        "I compare that signed local measurement with the coordinate relations described by the options. A direction stated in world axes cannot automatically serve as the counterpart in wrist axes. I keep the roles of the target and reference fixed when deciding which option fits.",
    ),
    2: (
        "I read the two perspectives to identify the current arrangement and which body the question proposes removing. The starting geometry shows possible support paths; it does not include the motion after changing the support. I separate what I can inspect from the counterfactual outcome.",
        "I evaluate matched initial states, leaving one unchanged as a reference and removing the stated body from the other. I use the privileged post-intervention positions and orientations to compare against the original arrangement. I do not claim to see those numerical changes in the input images.",
        "I use the displacement criterion for motion together with the rotation/topple criterion as applicable. A visibly long lever arm is evidence for considering instability, but it does not give the magnitude of motion. I use the realized response to distinguish the answer choices.",
    ),
    3: (
        "I identify the target and read the neighboring occupied space in both panels. Visibility by itself does not establish a feasible grasp: the jaws still have to reach the target and close without crossing nearby geometry. I distinguish the displayed scene from the set of evaluated approach candidates.",
        "I evaluate the candidate family specified by the question, checking space around the approaching gripper and its closing geometry. I use a privileged clearance estimate to resolve the boundary, since the images do not directly expose the exact geometry of hidden surfaces or clearances in millimeters.",
        "I compare the proposed alternatives under the collision criterion, distinguishing an admissible approach from one that intersects clutter or cannot accommodate the target. My conclusion applies to the tested candidate family, and does not rule out arbitrary untested motions.",
    ),
    4: (
        "I read the sequence in temporal order and compare the relation between the manipulator, object, and receptacle at each stage. I follow the first departure from the intended action, since an earlier error can produce several later changes in relative pose.",
        "I use the recorded pose or contact condition for each stage as privileged supervision. I distinguish contact, geometric gap, and joint completion where they apply. I do not infer an exact millimeter measurement or an unshown event directly from the projected pixels.",
        "I associate the first qualifying deviation with its failure class and read the correction in the displacement convention of the rollout. I keep that correction separate from what a general-purpose motion planner might do after the failure and compare the available choices.",
    ),
}


ANCHORS = {
    1: (("A", "orange reference block"), ("B", "teal destination block")),
    2: (("P", "yellow prop"), ("B", "blue pedestal"), ("T", "orange beam")),
    3: (("D1", "first distractor"), ("D2", "second distractor"), ("T", "teal target")),
    4: (("T", "tray"), ("O", "tray-side obstacle")),
}


def anchor_sentence(task, pillar, variant):
    """Transcribe one marker already present in the SoM, without giving a relative answer cue."""
    frames = task.get("prompt_context", {}).get("visible_marks", [])
    if not frames:
        return ""
    prefer_wrist = pillar == 4 or (variant // 256) % 2 == 0
    views = ("wrist", "exo") if prefer_wrist else ("exo", "wrist")
    anchors = ANCHORS[pillar]
    anchor_offset = (variant // 907) % len(anchors)
    ordered_anchors = anchors[anchor_offset:] + anchors[:anchor_offset]
    for view in views:
        visible = frames[0].get(view, {})
        for marker, role in ordered_anchors:
            if marker not in visible:
                continue
            x, y = visible[marker]
            panel = "wrist panel" if view == "wrist" else "left exocentric panel"
            when = " of frame 1" if pillar == 4 else ""
            sentences = (
                f"Use {marker}, the {role} at ({x}, {y}) in the {panel}{when}, as a visual reference.",
                f"The {role} carries marker {marker} at pixel ({x}, {y}) in the {panel}{when}.",
                f"Locate the {role} by its {marker} annotation in the {panel}{when}: column {x}, row {y}.",
                f"In the {panel}{when} the coordinates printed by the {role} are ({x}, {y}); its marker is {marker}.",
            )
            return sentences[(variant // 512) % len(sentences)]
    return ""


def numeric_evidence(pillar, diagnostics):
    if pillar == 1 and "wrist_local_relative_mm" in diagnostics:
        x, y, z = diagnostics["wrist_local_relative_mm"]
        return f" The transformed center-to-center vector is ({x:.3f}, {y:.3f}, {z:.3f}) mm in wrist coordinates."
    if pillar == 2 and "duration_s" in diagnostics:
        return f" I use the maximum rather than the endpoint over {diagnostics['duration_s']:.3f} seconds."
    if pillar == 3 and "collision_free_approaches" in diagnostics:
        directions = diagnostics["collision_free_approaches"]
        return f" I count the directions that pass both checks ({', '.join(directions) if directions else 'none'})."
    if pillar == 4 and "corrective_translation_mm" in diagnostics:
        x, y, z = diagnostics["corrective_translation_mm"]
        return f" The nominal correction vector is ({x:.3f}, {y:.3f}, {z:.3f}) mm in world coordinates."
    return ""


def compile_sft(task, row, variant):
    pillar = row["pillar_id"]
    selected = row["answer_index"]
    choice = row["choices"][selected]
    phrasing, aliases = restate(row["question"], row["choices"], pillar, variant)
    question = question_prompt(phrasing, aliases)
    context = CONTEXTS[pillar][(variant // 32) % len(CONTEXTS[pillar])]
    anchor = anchor_sentence(task, pillar, variant)
    if anchor:
        context = f"{anchor} {context}"
    explanation = task["verdict_explanation"].strip()
    measurement_name = task.get("measurement_name", "reported measurement")
    quantity = f"{row['measurement']} {row['unit']}"
    detail = numeric_evidence(pillar, task.get("diagnostics", {}))
    evidence = explanation[0].lower() + explanation[1:] + detail
    first, second, third = DERIVATION[pillar]
    completion = (
        f"<think>\n1. {first}\n2. {second}\n3. {third}\n"
        f"4. I use this recorded result to select the verdict: {evidence}\n</think>\n"
        f"<answer>{'ABCD'[selected]}. {choice} {measurement_name.capitalize()}: {quantity}.</answer>"
    )
    return {"prompt": f"{context}\n\n{question}", "completion": completion}


def compile_unique_sft(row, seen):
    import json

    diagnostics = json.loads(row["diagnostics_json"])
    provenance = {**diagnostics["supervision"], "diagnostics": diagnostics}
    for attempt in range(64):
        # Change question, context, and option phrasing without writing IDs or filler.
        text = compile_sft(provenance, row, row["seed"] + attempt * 137)
        if text["prompt"] not in seen:
            seen.add(text["prompt"])
            return text
    raise ValueError(f"No unique semantically equivalent prompt for {row['task_id']}")


def refresh_file(path):
    """Regenerate text from saved scene provenance without modifying any image or label."""
    from hashlib import sha256
    import json
    from pathlib import Path
    import pyarrow as pa
    import pyarrow.parquet as pq
    from tqdm import tqdm
    from dataset_schema import SFT_SCHEMA

    seen = set()
    staging = path.with_suffix(".parquet.text-part")
    try:
        existing = pq.ParquetFile(path)
        if not existing.schema_arrow.equals(SFT_SCHEMA, check_metadata=True):
            raise ValueError("Expected canonical SFT schema")
        with pq.ParquetWriter(staging, SFT_SCHEMA, compression="zstd", compression_level=3,
                              use_dictionary=False) as writer:
            for batch in tqdm(existing.iter_batches(batch_size=20), desc="Refreshing SFT text"):
                rows = batch.to_pylist()
                for row in rows:
                    row.update(compile_unique_sft(row, seen))
                writer.write_table(pa.Table.from_pylist(rows, schema=SFT_SCHEMA))
        staging.replace(path)
        ledger_path = path.parent / "generation_audit.json"
        if ledger_path.exists():
            ledger = json.loads(ledger_path.read_text())
            source_dir = Path(__file__).resolve().parent
            ledger["splits"]["sft"]["text_refresh"] = {
                "modified_columns": ["prompt", "completion"],
                "source_sha256": {name: sha256((source_dir / name).read_bytes()).hexdigest()
                                  for name in ("sft_supervision.py", "sft_templates.py")},
            }
            ledger_path.write_text(json.dumps(ledger, indent=2, sort_keys=True) + "\n")
    finally:
        staging.unlink(missing_ok=True)


if __name__ == "__main__":
    import argparse
    from pathlib import Path

    parser = argparse.ArgumentParser(description=refresh_file.__doc__)
    parser.add_argument("path", type=Path)
    refresh_file(parser.parse_args().path)
