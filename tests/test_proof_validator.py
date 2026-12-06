"""Regression tests for geometry primitives and the released proof-pack contract."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np

from validator.gates import changed_fields, validate_pack
from validator.mutation_audit import plan, run_mutations
from validator.sensor_geometry import SensorFrame, fit_sphere, object_geometry, rigid_camera_pose

PACK = Path(__file__).resolve().parents[1] / "results" / "proof_seed42_release"


class GeometryTest(unittest.TestCase):
    def test_half_pixel_and_axial_backprojection(self):
        sensor = SensorFrame(np.zeros((2, 2, 3), np.uint8), np.array([[7, 0], [0, 0]]),
                             np.full((2, 2), 2.0), np.array([[2., 0., 1.], [0., 2., 1.], [0., 0., 1.]]))
        observation = object_geometry(sensor, 7)
        self.assertEqual(observation["pixels"], 1)
        self.assertEqual(observation["centroid_px"], [0.5, 0.5])
        np.testing.assert_allclose(observation["surface_xyz_m"], [-0.5, -0.5, 2.0])
        self.assertEqual(object_geometry(sensor, 9)["pixels"], 0)

    def test_analytic_sphere_and_nonspherical_cloud(self):
        z = np.linspace(-0.93, 0.93, 20)
        theta = np.linspace(0, 2 * np.pi, len(z), endpoint=False)
        u, w = np.meshgrid(theta, z)
        points = np.column_stack([np.sqrt(1 - w**2).ravel() * np.cos(u).ravel(),
                                  np.sqrt(1 - w**2).ravel() * np.sin(u).ravel(), w.ravel()])
        center = np.array([0.12, -0.05, 0.83])
        fitted, radius, error = fit_sphere(center + 0.032 * points)
        np.testing.assert_allclose(fitted, center, atol=1e-12)
        self.assertAlmostEqual(radius, 0.032)
        self.assertLess(error, 1e-12)
        with self.assertRaisesRegex(ValueError, "do not describe a sphere"):
            fit_sphere(center + [0.032, 0.050, 0.076] * points)

    def test_mirror_is_not_rigid_right_handed(self):
        pose = np.eye(4)
        pose[0, 0] = -1
        with self.assertRaisesRegex(ValueError, "right-handed"):
            rigid_camera_pose(pose)

    def test_one_parameter_change_is_leaf_level(self):
        old = {"height": {"A": 1, "B": 2}, "light": [0, 0, 1]}
        new = {"height": {"A": 3, "B": 2}, "light": [0, 0, 1]}
        self.assertEqual(changed_fields(old, new), {"height.A"})


class ReleaseTest(unittest.TestCase):
    def test_no_pack_is_never_a_pass(self):
        with TemporaryDirectory() as path:
            source = Path(path)
            self.assertFalse(validate_pack(source)["passed"])
            result = run_mutations(source)
            self.assertEqual(result["executed"], 0)
            self.assertEqual(result["killed"], 0)
            self.assertFalse(result["passed"])

    def test_plan_names_and_invariants_are_explicit(self):
        mutants = plan()
        self.assertEqual(len(mutants), 20)
        self.assertEqual(len({m.name for m in mutants}), 20)
        self.assertTrue(all(m.expected_check.startswith("G") for m in mutants))

    @unittest.skipUnless(
        (PACK / "manifest.json").is_file()
        and (PACK / "triplet-000-base" / "sensor" / "exo" / "depth.npy").is_file(),
        "release pack with native .npy sensor buffers not present (regenerate via judges.run_offline_check)",
    )
    def test_real_pack_and_separate_mutations(self):
        gate = validate_pack(PACK)
        self.assertTrue(gate["passed"], [r for r in gate["checks"] if r["status"] in ("reject", "unavailable")])
        result = run_mutations(PACK)
        self.assertTrue(result["passed"], result)
        self.assertEqual(result["killed"], 20)


if __name__ == "__main__":
    unittest.main()
