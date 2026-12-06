"""Test scene rendering, exact-match prediction handling and missing artifacts."""

import asyncio
from pathlib import Path
import unittest

from app_gradio import build_demo, inspect_scene, prediction_rows
from generator.scene_composer import RejectedScene, generate_task
from plot_results import PlotUnavailable, sft_contrast, tier_accuracy, yaw_occlusion_accuracy, yaw_occlusion_coverage


class ExplorerTests(unittest.TestCase):
    def test_gradio_components(self):
        demo = build_demo()
        sliders = [component for component in demo.config["components"] if component["type"] == "slider"]
        self.assertEqual({item["props"]["label"] for item in sliders}, {
            "Rotation angle (°)", "Overhang ratio", "Clutter count", "Clearance (mm)", "Kinematic slip (mm)"
        })
        galleries = [component for component in demo.config["components"] if component["type"] == "gallery"]
        self.assertEqual(len(galleries), 2)

    def test_gradio_render_endpoint_serializes_images(self):
        demo = build_demo()
        callback = next(fn for fn in demo.fns.values() if fn.api_name == "render")
        inputs = [component.value for component in callback.inputs]
        result = asyncio.run(demo.process_api(callback, inputs))
        frames = [result["data"][i][0]["image"]["path"] for i in (0, 1)]
        self.assertTrue(all(Path(frame).is_file() for frame in frames))
        self.assertIn("Verified answer", result["data"][3])

    def test_real_paired_images(self):
        predictions = prediction_rows()
        for pillar in range(1, 5):
            with self.subTest(pillar=pillar):
                self.check_pillar(pillar, predictions)

    def check_pillar(self, pillar, predictions):
        rows = [record for record in predictions if record["pillar_id"] == pillar and record["difficulty_level"] == 1]
        candidates = [rows[0]["seed"]] if rows else range(42, 62)
        for seed in candidates:
            try:
                scene = generate_task(seed, pillar, 1)
            except RejectedScene:
                continue
            break
        else:
            self.fail(f"No valid test scene for pillar {pillar} at tier 1")
        raw, som, prompt, verdict, context, provenance, report = inspect_scene(seed, pillar, 1)
        self.assertTrue(raw)
        self.assertEqual(len(raw), len(som))
        self.assertEqual(len(raw), len(scene["raw_frames"]))
        self.assertTrue(all(image.mode == "RGB" and image.size == (768, 384) for image, _ in [*raw, *som]))
        self.assertTrue(any(a.tobytes() != b.tobytes() for (a, _), (b, _) in zip(raw, som)))
        self.assertIn(scene["question"], prompt)
        self.assertIn("Verified answer", verdict)
        self.assertEqual(context["parameters"], scene["parameters"])
        if rows:
            expected = [row for row in rows if row["seed"] == seed]
            self.assertIn("Recorded evaluation rows", provenance)
            self.assertEqual(len(report), len(expected))

    def test_overridden_scenes_do_not_reuse_predicted_answers(self):
        low = inspect_scene(40, 2, 3, {"overhang_ratio": 0.15})
        high = inspect_scene(40, 2, 3, {"overhang_ratio": 0.55})
        self.assertTrue(low[0] and high[0])
        self.assertNotEqual(low[0][0][0].tobytes(), high[0][0][0].tobytes())
        for output in (low, high):
            self.assertEqual(output[5], "No recorded predictions shown for an overridden scene.")
            self.assertFalse(output[6])

    def test_plotters_skip_missing_predictions(self):
        for make_plot in (tier_accuracy, yaw_occlusion_accuracy, yaw_occlusion_coverage, sft_contrast):
            with self.subTest(plot=make_plot.__name__):
                with self.assertRaises(PlotUnavailable):
                    make_plot([])
