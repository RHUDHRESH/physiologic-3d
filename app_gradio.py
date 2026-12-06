"""Explore deterministic scenes and their recorded evaluation predictions."""

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PREDICTIONS = ROOT / "results" / "predictions.jsonl"
LETTERS = "ABCD"
CONDITIONS = {
    "A": "Raw images (base)", "B": "Caption only", "C0": "Set-of-marks (base)",
    "A1": "Raw images (tuned)", "C1": "Set-of-marks (tuned)",
}
MODELS = {
    "uniform_chance_seed42": "Uniform chance",
    "cpu_joint_logistic_probe": "CPU logistic probe",
}
KNOB_LABELS = {
    "yaw_deg": "Rotation angle (°)",
    "overhang_ratio": "Overhang ratio",
    "clutter_count": "Clutter count",
    "clearance_mm": "Clearance (mm)",
    "slip_mm": "Kinematic slip (mm)",
}


def prediction_rows(path=PREDICTIONS):
    if not path.is_file():
        return []
    with path.open(encoding="utf-8") as source:
        return [json.loads(line) for line in source if line.strip()]


def evaluated_seed(pillar, tier, predictions_path=PREDICTIONS):
    candidates = [
        row["seed"] for row in prediction_rows(predictions_path)
        if (row["pillar_id"], row["difficulty_level"]) == (pillar, tier)
    ]
    return min(candidates) if candidates else None


def answer_label(index, choices):
    if index is None:
        return "Abstained"
    if isinstance(index, int) and 0 <= index < len(choices):
        return f"{LETTERS[index]}. {choices[index]}"
    return "Invalid prediction"


def compare_predictions(scene, overrides, rows):
    if overrides:
        return "No recorded predictions shown for an overridden scene.", []
    key = (scene["seed"], scene["pillar_id"], scene["difficulty_level"])
    matched = [
        row for row in rows
        if (row["seed"], row["pillar_id"], row["difficulty_level"]) == key
        and row["answer_index"] == scene["answer_index"]
        and row["parameters"] == scene["parameters"]
    ]
    if not matched:
        return "No recorded predictions match this scene. No model was called.", []
    report = []
    for row in sorted(matched, key=lambda item: (item["model"], item["condition"])):
        model = MODELS.get(row["model"], row["model"])
        condition = row["condition"]
        label = f"{condition} · {CONDITIONS[condition]}" if condition in CONDITIONS else condition
        outcome = "Abstained" if row["prediction"] is None else ("Correct" if row["correct"] else "Incorrect")
        report.append([model, label, answer_label(row["prediction"], scene["choices"]), outcome])
    ids = ", ".join(sorted({str(row["task_id"]) for row in matched}))
    return f"Recorded evaluation rows for task `{ids}`. No model was called.", report


def inspect_scene(seed, pillar, tier, overrides=None, predictions_path=PREDICTIONS):
    """Return values in the order of the Gradio render outputs."""
    from generator.scene_composer import RejectedScene, generate_task

    if seed is None or int(seed) != seed or not 0 <= seed <= 2**32 - 1:
        return [], [], "", "Enter a whole-number seed from 0 to 4,294,967,295.", {}, "", []
    try:
        scene = generate_task(int(seed), int(pillar), int(tier), overrides=overrides)
    except RejectedScene as error:
        return [], [], "", f"**Scene rejected:** {error}. Try another seed or slider value.", {}, "", []
    choices = "\n".join(f"- {letter}. {choice}" for letter, choice in zip(LETTERS, scene["choices"]))
    prompt = f"### {scene['question']}\n\n{choices}\n\n**Caption:** {scene['caption']}"
    answer = answer_label(scene["answer_index"], scene["choices"])
    measurement = f"{scene['measurement']:.4g} {scene['unit']}".strip()
    measurement_name = scene.get("measurement_name", "Physical measurement").capitalize()
    verdict = f"### Verified answer: {answer}\n\n**{measurement_name}:** {measurement}\n\n{scene['verdict_explanation']}"
    labels = {**KNOB_LABELS, "occlusion_pct": "Requested occlusion (%)"}
    settings = [f"{label}: {scene['parameters'][key]:.3g}" for key, label in labels.items()
                if key in scene["parameters"]]
    for key, label in (("occlusion_pct_realized", "Realized wrist-view occlusion (%)"),
                       ("overhang_ratio_realized", "Realized overhang ratio")):
        if key in scene["diagnostics"]:
            settings.append(f"{label}: {scene['diagnostics'][key]:.3g}")
    if settings:
        verdict += "\n\n**Scene settings:** " + "; ".join(settings)
    context = {key: scene[key] for key in ("seed", "pillar_id", "difficulty_level", "parameters", "diagnostics")}
    context["requested_overrides"] = overrides or {}
    provenance, report = compare_predictions(scene, overrides, prediction_rows(predictions_path))
    raw = [(image, f"View pair {index}") for index, image in enumerate(scene["raw_frames"], 1)]
    som = [(image, f"View pair {index}") for index, image in enumerate(scene["som_frames"], 1)]
    return raw, som, prompt, verdict, context, provenance, report


def build_demo(predictions_path=None):
    import gradio as gr
    from generator.scene_composer import OVERRIDE_SPECS

    predictions_source = Path(predictions_path) if predictions_path is not None else PREDICTIONS

    pillars = [(f"{index} · {name}", index) for index, name in PILLAR_LABELS.items()]
    specs_by_knob = {knob: spec for specs in OVERRIDE_SPECS.values() for knob, spec in specs.items()}
    sliders_by_knob = {knob: specs_by_knob[knob] for knob in KNOB_LABELS if knob in specs_by_knob}
    initial_pillar, initial_tier = pillars[0][1], 1
    initial_evaluated = evaluated_seed(initial_pillar, initial_tier, predictions_source)
    initial_seed = initial_evaluated if initial_evaluated is not None else 42

    def slider_spec(pillar, knob):
        spec = OVERRIDE_SPECS.get(pillar, {}).get(knob, sliders_by_knob[knob])
        increments = round((spec["max"] - spec["min"]) / (2 * spec["step"]))
        midpoint = spec["min"] + increments * spec["step"]
        return dict(minimum=spec["min"], maximum=spec["max"], step=spec["step"], value=spec.get("default", midpoint))

    def show_sliders(pillar, enabled):
        return [gr.update(**slider_spec(pillar, knob), visible=enabled and knob in OVERRIDE_SPECS.get(pillar, {}))
                for knob in sliders_by_knob]

    def render(seed, pillar, tier, enabled, *values):
        allowed = OVERRIDE_SPECS.get(pillar, {})
        overrides = {knob: value for knob, value in zip(sliders_by_knob, values) if knob in allowed}
        return inspect_scene(seed, pillar, tier, overrides if enabled else None, predictions_source)

    def load_evaluated(pillar, tier):
        seed = evaluated_seed(pillar, tier, predictions_source)
        if seed is None:
            return gr.update(), "No recorded evaluation seed for this pillar and tier."
        return seed, f"Selected evaluated seed `{seed}`. Disable overrides and render to compare predictions."

    with gr.Blocks(title="PhysioLogic-3D explorer", analytics_enabled=False) as demo:
        gr.Markdown("# PhysioLogic-3D explorer\nInspect rendered views, physical measurements, and saved predictions for a scene.")
        with gr.Row():
            with gr.Column(scale=1, min_width=250):
                pillar = gr.Dropdown(pillars, value=initial_pillar, label="Pillar")
                tier = gr.Radio([("Tier " + str(level), level) for level in range(1, 6)], value=initial_tier, label="Difficulty")
                seed = gr.Number(value=initial_seed, precision=0, label="Scene seed")
                choose = gr.Button("Choose an evaluated seed")
                seed_message = gr.Markdown()
                enabled = gr.Checkbox(label="Override physical settings", value=False)
                sliders = [gr.Slider(**slider_spec(initial_pillar, knob), label=KNOB_LABELS[knob], visible=False)
                           for knob in sliders_by_knob]
                render_button = gr.Button("Render scene", variant="primary")
                with gr.Accordion("Slider walkthrough", open=False):
                    gr.Markdown("For stack stability, use seed **40**, tier **3**, and compare overhang **0.15** with **0.55**. "
                                "For rollout slip, use seed **42**, tier **3**, and compare **8 mm** with **35 mm**. "
                                "When overrides are enabled, all visible sliders are applied. Some settings can fail validation.")
            with gr.Column(scale=3, min_width=320):
                with gr.Row():
                    raw = gr.Gallery(label="Raw views", columns=1, height=290, object_fit="contain")
                    som = gr.Gallery(label="Set-of-marks views", columns=1, height=290, object_fit="contain")
                prompt = gr.Markdown()
                verdict = gr.Markdown()
                with gr.Accordion("Scene parameters and diagnostics", open=False):
                    context = gr.JSON()
                gr.Markdown("### Prediction comparison")
                provenance = gr.Markdown()
                report = gr.Dataframe(value=[], row_count=1, headers=["Model", "Condition", "Prediction", "Outcome"],
                                      interactive=False, wrap=True, show_label=False)
        pillar.change(show_sliders, inputs=[pillar, enabled], outputs=sliders)
        enabled.change(show_sliders, inputs=[pillar, enabled], outputs=sliders)
        choose.click(load_evaluated, inputs=[pillar, tier], outputs=[seed, seed_message])
        inputs = [seed, pillar, tier, enabled, *sliders]
        outputs = [raw, som, prompt, verdict, context, provenance, report]
        render_button.click(render, inputs=inputs, outputs=outputs)
        demo.load(render, inputs=inputs, outputs=outputs)
    return demo


PILLAR_LABELS = {
    1: "Exo-to-ego frame discrepancy",
    2: "Counterfactual stack stability",
    3: "Cluttered grasp affordance",
    4: "Rollout failure localization",
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--share", action="store_true", help="Opt into a public Gradio share link")
    parser.add_argument("--port", type=int, default=7860, help="Local server port")
    parser.add_argument("--predictions", type=Path, default=PREDICTIONS, help="Saved JSONL predictions")
    args = parser.parse_args()
    build_demo(predictions_path=args.predictions).launch(server_name="127.0.0.1", server_port=args.port, share=args.share)


if __name__ == "__main__":
    main()
