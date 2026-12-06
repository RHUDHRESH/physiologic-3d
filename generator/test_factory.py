"""Focused integration tests; run ``python -m unittest generator.test_factory``."""

import unittest

from .scene_composer import RejectedScene, generate_task


class SceneFactoryTest(unittest.TestCase):
    def test_paired_frames_and_physical_outcomes(self):
        for pillar in range(1, 5):
            with self.subTest(pillar=pillar):
                choices = set()
                interesting_contacts = False
                for seed in range(40, 65):
                    try:
                        row = generate_task(seed, pillar, 1 + seed % 5)
                    except RejectedScene:
                        continue
                    expected = 4 if pillar == 4 else 1
                    self.assertEqual(len(row['raw_frames']), expected)
                    self.assertEqual(len(row['som_frames']), expected)
                    self.assertEqual(len(row['choices']), 4)
                    self.assertIn(row['answer_index'], range(4))
                    self.assertEqual(len(row['diagnostics']['view_exposure']), expected)
                    self.assertTrue(all(im.size == (768, 384) and im.mode == 'RGB'
                                        for im in (*row['raw_frames'], *row['som_frames'])))
                    self.assertTrue(all(raw.tobytes() != marked.tobytes()
                                        for raw, marked in zip(row['raw_frames'], row['som_frames'])))
                    choices.add(row['choices'][row['answer_index']])
                    if pillar == 3:
                        interesting_contacts |= any(row['diagnostics']['contact_normals'].values())
                    if pillar == 4:
                        interesting_contacts |= bool(row['diagnostics']['obstacle_contact_normals'])
                self.assertGreaterEqual(len(choices), 2)
                if pillar in (3, 4):
                    self.assertEqual(len(choices), 4)
                    self.assertTrue(interesting_contacts)

    def test_reproducible_joint_yaw_occlusion_and_invalid_override(self):
        options = {'yaw_deg': 15, 'occlusion_pct': 65}
        a = generate_task(42, 3, 3, options)
        b = generate_task(42, 3, 3, options)
        self.assertEqual(a['choices'], b['choices'])
        self.assertEqual(a['measurement'], b['measurement'])
        self.assertEqual(a['raw_frames'][0].tobytes(), b['raw_frames'][0].tobytes())
        self.assertEqual(a['som_frames'][0].tobytes(), b['som_frames'][0].tobytes())
        self.assertGreater(a['diagnostics']['occlusion_pct_realized'], 50)
        with self.assertRaisesRegex(RejectedScene, '^override_out_of_range$'):
            generate_task(42, 3, 3, {'clearance_mm': -9})

    def test_rollout_override_changes_only_slip_frames(self):
        a = generate_task(42, 4, 3, {'slip_mm': 8})
        b = generate_task(42, 4, 3, {'slip_mm': 35})
        self.assertAlmostEqual(a['measurement'], 8)
        self.assertAlmostEqual(b['measurement'], 35)
        self.assertEqual(a['diagnostics']['first_failure_frame'], 2)
        self.assertEqual(b['diagnostics']['first_failure_frame'], 2)
        changed = [raw.tobytes() != other.tobytes() for raw, other in zip(a['raw_frames'], b['raw_frames'])]
        self.assertEqual(changed, [False, True, False, False])
