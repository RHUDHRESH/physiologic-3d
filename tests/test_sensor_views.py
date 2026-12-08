"""Sensor pictures behind the Data Lab: the numbers they show must match the raw arrays.

These build a real one-set pack (MuJoCo with an offscreen GL: MUJOCO_GL=egl, osmesa or glfw) and check the
claims the site makes in words: every pixel is accounted for in the object legend, the lighting edit leaves
depth and objects untouched, the flip edit is seen by some camera, and the hidden-ball puzzle's second world
looks identical to every camera.
"""

import contextlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from fastapi.testclient import TestClient
import numpy as np

from proof import optical, scenes, sensor_views
from proof.generate import build_pack
from demo.server import app

PIXELS = 512 * 512


class SensorViewsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work = TemporaryDirectory(prefix='sensor-views-test-')
        cls.root = Path(cls.work.name)
        with contextlib.redirect_stdout(io.StringIO()):
            cls.case_ids, _ = build_pack(cls.root, 7, 1)

    @classmethod
    def tearDownClass(cls):
        cls.work.cleanup()

    def load(self, case_id):
        folder = self.root / case_id
        task = json.loads((folder / 'task.json').read_text(encoding='utf-8'))
        names = sensor_views.geom_names(scenes.model_for(task['proof']['parameters']))
        return folder, task, names

    def test_pack_has_one_set_and_one_hidden_puzzle(self):
        self.assertEqual(self.case_ids, ['triplet-000-base', 'triplet-000-critical_flip',
                                         'triplet-000-nuisance_keep', 'occluded-000'])

    def test_object_legend_accounts_for_every_pixel(self):
        for case_id in self.case_ids:
            views = sensor_views.case_views(*self.load(case_id))
            for view, data in views.items():
                with self.subTest(case=case_id, view=view):
                    legend = data['stats']['segments']
                    self.assertEqual(sum(row['pixels'] for row in legend), PIXELS)
                    self.assertEqual(len({row['name'] for row in legend}), len(legend), 'names are grouped')
                    raw = np.load(self.root / case_id / 'sensor' / view / 'seg_id.npy')
                    self.assertEqual(sum(row['pixels'] for row in legend if row['name'] == 'empty space'),
                                     int(np.count_nonzero(raw == -1)))

    def test_ball_pixel_counts_match_the_checker(self):
        folder, task, names = self.load('triplet-000-base')
        views = sensor_views.case_views(folder, task, names)
        measured = optical.reconstruct_case(folder)
        for view, data in views.items():
            legend = {row['name']: row['pixels'] for row in data['stats']['segments']}
            for tag in ('A', 'B'):
                with self.subTest(view=view, ball=tag):
                    self.assertEqual(legend[f'marker_{tag} (ball {tag})'], measured['visible_pixels'][view][tag])

    def test_lighting_edit_changes_photo_only_and_flip_is_seen(self):
        folders = {v: self.root / f'triplet-000-{v}' for v in ('base', 'critical_flip', 'nuisance_keep')}
        counts = sensor_views.triplet_change_counts(folders)
        for view in sensor_views.VIEWS:
            keep = counts['nuisance_keep'][view]
            self.assertEqual((keep['depth'], keep['segmentation']), (0, 0), view)
            self.assertGreater(keep['rgb'], 0, f'the light moved, so the {view} photo should change')
        flip_total = sum(sum(counts['critical_flip'][view].values()) for view in sensor_views.VIEWS)
        self.assertGreater(flip_total, 0)
        images = sensor_views.triplet_changes(folders)
        for variant in counts:
            for view in counts[variant]:
                for kind, (_, changed) in images[variant][view].items():
                    with self.subTest(variant=variant, view=view, kind=kind):
                        self.assertEqual(changed, counts[variant][view][kind], 'picture and count agree')

    def test_hidden_world_is_identical_to_every_camera(self):
        match = sensor_views.hidden_world_match(self.root / 'occluded-000')
        self.assertEqual(set(match), set(sensor_views.VIEWS))
        for view, kinds in match.items():
            self.assertEqual(kinds, {'rgb': 0, 'depth': 0, 'segmentation': 0}, view)

    def test_preview_is_small_and_complete(self):
        out = sensor_views.preview(*self.load('triplet-000-base'))
        for view in sensor_views.VIEWS:
            for kind in ('depth', 'segmentation', 'checker'):
                self.assertTrue(out[view][kind].startswith('data:image/webp;base64,'))
                self.assertLess(len(out[view][kind]), 60_000, f'{view} {kind} preview too large')
            self.assertEqual(set(out[view]['camera']), set(json.loads(
                (self.root / 'triplet-000-base' / 'sensor' / view / 'camera.json').read_text(encoding='utf-8'))))


class FactorySensorsAPITest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()

    def test_sensors_only_when_asked(self):
        body = {'seed': 11, 'triplets': 1, 'audit': False, 'include_images': False}
        plain = self.client.post('/api/factory', json=body)
        self.assertEqual(plain.status_code, 200, plain.text[:300])
        self.assertNotIn('sensor_summary', plain.json())
        self.assertTrue(all('sensors' not in case for case in plain.json()['cases']))

        rich = self.client.post('/api/factory', json={**body, 'include_sensors': True})
        self.assertEqual(rich.status_code, 200, rich.text[:300])
        data = rich.json()
        self.assertEqual(data['sensor_summary']['pixels_per_picture'], PIXELS)
        self.assertIn('triplet-000', data['sensor_summary']['triplet_changes'])
        hidden = data['sensor_summary']['hidden_world_differing_pixels']['occluded-000']
        self.assertTrue(all(v == 0 for kinds in hidden.values() for v in kinds.values()))
        for case in data['cases']:
            self.assertEqual(set(case['sensors']), set(sensor_views.VIEWS), case['id'])

    def test_include_sensors_must_be_a_boolean(self):
        body = {'seed': 11, 'triplets': 1, 'audit': False, 'include_sensors': 'yes'}
        self.assertEqual(self.client.post('/api/factory', json=body).status_code, 422)


if __name__ == '__main__':
    unittest.main()
