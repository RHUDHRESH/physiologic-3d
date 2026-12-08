"""The "objects" recipe option: ball size and colours, pillar shape and colour.

classic (or omitted) must leave every written byte unchanged; varied draws a look per question set from
its own random stream; custom takes the look from the request. Every look must still pass all gates.

Rendering tests need MuJoCo with an offscreen GL (MUJOCO_GL=egl, osmesa or glfw).
"""

import contextlib
import hashlib
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import mujoco
import numpy as np

from proof import objects, scenes, sensor_views
from proof.generate import QUESTIONS, ROUTES, build_pack, is_default_recipe, normalize_recipe
from validator.gates import validate_pack
from validator.mutation_audit import run_mutations

CLASSIC_NAMES = 'Marker A is the orange sphere and marker B is the teal sphere. '
BLOCK_KEYS = {'style', 'ball_radius_m', 'ball_colors', 'pillar_shape', 'pillar_color'}
FIELDS = ('objects', 'style', 'ball_radius_mm', 'ball_a', 'ball_b', 'pillar_shape', 'pillar_color')
CUSTOM_BIG = {'style': 'custom', 'ball_radius_mm': 36, 'pillar_shape': 'square', 'ball_a': 'yellow',
              'ball_b': 'blue', 'pillar_color': 'clay'}
INVALID = (
    {'style': 'custom', 'size': 30},                                   # unknown key
    {'style': 'custom', 'ball_a': 'purple'},                           # unknown ball colour
    {'style': 'custom', 'pillar_color': 'gold'},                       # unknown pillar colour
    {'style': 'custom', 'pillar_shape': 'hexagon'},                    # unknown shape
    {'style': 'custom', 'ball_radius_mm': 40},                         # radius out of range
    {'style': 'custom', 'ball_radius_mm': 25.9},
    {'style': 'custom', 'ball_a': 'teal', 'ball_b': 'teal'},           # same colour twice
    {'style': 'custom', 'ball_a': 'orange', 'ball_b': 'red'},          # too alike (distance 0.25)
    {'style': 'custom', 'ball_b': 'orange'},                           # default ball_a is orange too
    {'ball_a': 'yellow'},                                              # custom keys without style
    {'style': 'varied'},
    'fancy',
)
WRONG_TYPE = (5, ['varied'], True, {'style': 'custom', 'ball_radius_mm': '30'},
              {'style': 'custom', 'ball_radius_mm': True}, {'style': 'custom', 'ball_a': 3})


def hashes(root):
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(Path(root).rglob('*')) if p.is_file()}


def quiet_build(root, seed, triplets, **recipe):
    with contextlib.redirect_stdout(io.StringIO()):
        return build_pack(root, seed, triplets, **recipe)


def tasks(root):
    return {p.parent.name: json.loads(p.read_text()) for p in sorted(Path(root).glob('*/task.json'))}


def failures(report):
    return [r for r in report['checks'] if r['status'] in ('reject', 'unavailable')]


class ObjectsSpecTest(unittest.TestCase):
    def test_palettes_rules_and_classic_look_are_importable_constants(self):
        self.assertEqual(objects.BALL_COLORS, {
            'orange': (1.0, .30, .07), 'teal': (.07, .78, .65), 'yellow': (.95, .80, .10),
            'magenta': (.85, .15, .60), 'blue': (.15, .40, .95), 'red': (.85, .10, .10),
            'green': (.20, .70, .20), 'white': (.92, .92, .92)})
        self.assertEqual(objects.PILLAR_COLORS, {'slate': (.46, .56, .69), 'sand': (.72, .64, .50),
                                                 'stone': (.55, .55, .55), 'clay': (.62, .42, .36)})
        self.assertEqual(objects.PILLAR_SHAPES, ('round', 'square'))
        self.assertEqual(objects.RADIUS_MM, (26, 36))
        self.assertEqual((objects.MIN_BALL_BALL, objects.MIN_BALL_PILLAR), (.45, .30))
        self.assertEqual(objects.CLASSIC, {'ball_radius_mm': 32, 'ball_a': 'orange', 'ball_b': 'teal',
                                           'pillar_shape': 'round', 'pillar_color': 'slate'})
        # The classic look is exactly what the scenes have always used.
        from proof import optical
        self.assertEqual(objects.BALL_COLORS['orange'], optical.COLORS['A'])
        self.assertEqual(objects.BALL_COLORS['teal'], optical.COLORS['B'])
        self.assertEqual(objects.CLASSIC['ball_radius_mm'] / 1000, scenes.RADIUS)

    def test_classic_spellings_mean_no_change(self):
        self.assertIsNone(objects.normalize_objects(None))
        self.assertIsNone(objects.normalize_objects('classic'))
        self.assertEqual(normalize_recipe(2, objects='classic'), normalize_recipe(2))
        self.assertEqual(normalize_recipe(4, objects=None), (ROUTES, None, 2))
        self.assertTrue(is_default_recipe(2, ROUTES, None, 1))
        self.assertTrue(is_default_recipe(2, ROUTES, None, 1, objects=None))
        self.assertFalse(is_default_recipe(2, ROUTES, None, 1, objects='varied'))
        self.assertFalse(is_default_recipe(2, ROUTES, None, 1, objects=objects.normalize_objects({'style': 'custom'})))

    def test_custom_fills_omitted_keys_with_the_classic_values(self):
        self.assertEqual(objects.normalize_objects({'style': 'custom'}),
                         {'style': 'custom', **objects.CLASSIC})
        self.assertEqual(objects.normalize_objects({'style': 'custom', 'ball_radius_mm': 30.0, 'ball_b': 'white'}),
                         {'style': 'custom', 'ball_radius_mm': 30, 'ball_a': 'orange', 'ball_b': 'white',
                          'pillar_shape': 'round', 'pillar_color': 'slate'})
        self.assertEqual(objects.normalize_objects({'style': 'custom', 'ball_radius_mm': 26.5})['ball_radius_mm'], 26.5)
        self.assertEqual(objects.normalize_objects('varied'), 'varied')

    def test_invalid_specs_raise_value_error_naming_the_field(self):
        for spec in INVALID:
            with self.subTest(spec=spec), self.assertRaises(ValueError):
                normalize_recipe(2, objects=spec)
        with self.assertRaises(ValueError) as caught:
            normalize_recipe(2, objects={'style': 'custom', 'ball_a': 'orange', 'ball_b': 'red'})
        self.assertIn('ball_a and ball_b are too alike to tell apart: orange and red', str(caught.exception))
        with self.assertRaises(ValueError) as caught:
            normalize_recipe(2, objects={'style': 'custom', 'ball_radius_mm': 40})
        self.assertIn('ball_radius_mm', str(caught.exception))
        with self.assertRaises(ValueError) as caught:
            normalize_recipe(2, objects={'style': 'custom', 'ball_a': 'purple'})
        self.assertIn('ball_a', str(caught.exception))
        with self.assertRaises(ValueError) as caught:
            normalize_recipe(2, objects={'style': 'custom', 'size': 30})
        self.assertIn('size', str(caught.exception))

    def test_wrong_types_raise_type_error(self):
        for spec in WRONG_TYPE:
            with self.subTest(spec=spec), self.assertRaises(TypeError):
                normalize_recipe(2, objects=spec)

    def test_ball_to_pillar_rule(self):
        # No named palette pair breaks the pillar rule today, so check the rule on a palette that does.
        balls = {'ink': (.10, .10, .10), 'snow': (.95, .95, .95)}
        pillars = {'charcoal': (.20, .20, .20), 'stone': (.55, .55, .55)}
        self.assertIsNone(objects.look_problem('ink', 'snow', 'stone', balls, pillars))
        problem = objects.look_problem('ink', 'snow', 'charcoal', balls, pillars)
        self.assertIn('pillar_color', problem)
        self.assertIn('charcoal', problem)

    def test_varied_draws_are_reproducible_and_follow_every_rule(self):
        draws = [objects.resolve_objects('varied', 1000 + i, i % 7) for i in range(300)]
        self.assertEqual(draws[:20], [objects.resolve_objects('varied', 1000 + i, i % 7) for i in range(20)])
        for look in draws:
            self.assertEqual(set(look), BLOCK_KEYS)
            self.assertEqual(look['style'], 'varied')
            self.assertTrue(.026 <= look['ball_radius_m'] <= .036, look)
            a, b = look['ball_colors']['A'], look['ball_colors']['B']
            self.assertNotEqual(a, b)
            self.assertIsNone(objects.look_problem(a, b, look['pillar_color']), look)
            self.assertIn(look['pillar_shape'], objects.PILLAR_SHAPES)
        self.assertEqual({look['pillar_shape'] for look in draws}, set(objects.PILLAR_SHAPES))
        self.assertEqual({look['pillar_color'] for look in draws}, set(objects.PILLAR_COLORS))
        self.assertEqual({look['ball_colors']['A'] for look in draws}, set(objects.BALL_COLORS))
        self.assertGreater(len({look['ball_radius_m'] for look in draws}), 50)
        self.assertNotIn(('orange', 'red'), {(look['ball_colors']['A'], look['ball_colors']['B']) for look in draws})

    def test_custom_and_classic_resolve_without_randomness(self):
        self.assertIsNone(objects.resolve_objects(None, 5, 5))
        self.assertEqual(objects.resolve_objects(objects.normalize_objects(CUSTOM_BIG), 5, 5),
                         {'style': 'custom', 'ball_radius_m': .036, 'ball_colors': {'A': 'yellow', 'B': 'blue'},
                          'pillar_shape': 'square', 'pillar_color': 'clay'})

    def test_listing_for_the_web_form(self):
        listing = objects.listing()
        self.assertEqual(listing['balls']['orange'], '#ff4c12')
        self.assertEqual(listing['pillars']['slate'], '#758fb0')
        self.assertEqual(set(listing['balls']), set(objects.BALL_COLORS))
        self.assertEqual(listing['radius_mm'], [26, 36])
        self.assertEqual(listing['shapes'], ['round', 'square'])
        self.assertEqual(listing['rules'], {'ball_ball': .45, 'ball_pillar': .30})
        self.assertEqual(listing['classic'], objects.CLASSIC)
        self.assertEqual(listing['styles'], ['classic', 'varied', 'custom'])
        json.dumps(listing)

    def test_scene_reads_the_look(self):
        from proof.generate import make_parameters
        params = make_parameters(9, 0, ROUTES[1]) | {'occluded': True}
        params['objects'] = objects.resolve_objects(objects.normalize_objects(CUSTOM_BIG), 9, 0)
        model = scenes.model_for(params)
        marker = model.geom('marker_A')
        self.assertAlmostEqual(float(marker.size[0]), .036)
        np.testing.assert_allclose(model.geom_rgba[marker.id][:3], objects.BALL_COLORS['yellow'])
        np.testing.assert_allclose(model.geom_rgba[model.geom('marker_B').id][:3], objects.BALL_COLORS['blue'])
        pedestal = model.geom('pedestal_B')
        self.assertEqual(model.geom_type[pedestal.id], mujoco.mjtGeom.mjGEOM_BOX)
        np.testing.assert_allclose(model.geom_size[pedestal.id][:2], [.059, .059])
        np.testing.assert_allclose(model.geom_rgba[pedestal.id][:3], objects.PILLAR_COLORS['clay'])
        state = scenes.settle(model)
        resting_b = params['height']['B'] + .036
        self.assertAlmostEqual(float(state.geom_xpos[marker.id][2] - params['height']['A']), .036, places=3)
        self.assertAlmostEqual(float(state.geom_xpos[model.geom('marker_B').id][2]), resting_b, places=3)
        # The sleeve covers ball A with margin in both worlds (the alternative mirrors A's stand about B's).
        sleeve = model.geom('sleeve')
        half_x, half_y, half_z = model.geom_size[sleeve.id]
        stands = (params['height']['A'], 2 * params['height']['B'] - params['height']['A'])
        self.assertGreaterEqual(min(half_x, half_y), max(.059, .036) + .019 - 1e-12)
        self.assertGreaterEqual(2 * half_z, max(stands) + 2 * .036 + .015 + .01 - 1e-12)
        self.assertAlmostEqual(float(model.geom_pos[sleeve.id][2]), float(half_z))

    def test_classic_scene_keeps_the_classic_sleeve(self):
        from proof.generate import make_parameters
        params = make_parameters(9, 0, ROUTES[1]) | {'occluded': True}
        model = scenes.model_for(params)
        sleeve = model.geom('sleeve')
        np.testing.assert_allclose(model.geom_size[sleeve.id], [.078, .080, .153])
        self.assertEqual(model.geom_type[model.geom('pedestal_A').id], mujoco.mjtGeom.mjGEOM_CYLINDER)


class ClassicIdentityTest(unittest.TestCase):
    def test_classic_and_omitted_write_identical_bytes(self):
        with TemporaryDirectory() as work:
            runs = {}
            for name, recipe in (('omitted', {}), ('none', {'objects': None}), ('classic', {'objects': 'classic'})):
                ids, generation = quiet_build(Path(work) / name, 7, 1, **recipe)
                runs[name] = (hashes(Path(work) / name), generation)
            self.assertEqual(len(ids), 4)
            omitted, generation = runs['omitted']
            for name in ('none', 'classic'):
                self.assertEqual(runs[name][0], omitted, name)
                self.assertEqual(runs[name][1], generation, name)
            self.assertNotIn('objects', generation['recipe'])
            self.assertTrue(generation['default_recipe'])
            self.assertTrue(all('objects' not in params for params in generation['parameters'].values()))
            for task in tasks(Path(work) / 'classic').values():
                self.assertNotIn('objects', task['proof']['parameters'])
                self.assertIn(CLASSIC_NAMES, task['question'])
            self.assertNotIn('recipe', json.loads((Path(work) / 'classic' / 'manifest.json').read_text()))


class VariedPackTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.work = TemporaryDirectory(prefix='objects-varied-')
        cls.root = Path(cls.work.name) / 'pack'
        cls.ids, cls.generation = quiet_build(cls.root, 3, 4, objects='varied')
        cls.tasks = tasks(cls.root)

    @classmethod
    def tearDownClass(cls):
        cls.work.cleanup()

    def test_layout_and_answer_shuffle_are_the_classic_draws(self):
        """The look comes from its own random stream: positions, heights, camera turn and choices are unchanged."""
        classic_root = Path(self.work.name) / 'classic'
        _, classic_generation = quiet_build(classic_root, 3, 4)
        classic = tasks(classic_root)
        compared = 0
        for case_id, task in self.tasks.items():
            if self.generation['parameters'][case_id]['attempt'] != classic_generation['parameters'][case_id]['attempt']:
                continue
            params = dict(task['proof']['parameters'])
            params.pop('objects')
            self.assertEqual(params, classic[case_id]['proof']['parameters'], case_id)
            self.assertEqual(task['choices'], classic[case_id]['choices'], case_id)
            compared += 1
        self.assertGreaterEqual(compared, 10)

    def test_rebuild_is_byte_identical(self):
        again = Path(self.work.name) / 'again'
        quiet_build(again, 3, 4, objects='varied')
        self.assertEqual(hashes(again), hashes(self.root))

    def test_pack_passes_every_gate(self):
        report = validate_pack(self.root)
        self.assertTrue(report['passed'], failures(report))
        self.assertEqual(report['n_cases'], 14)

    def test_mutation_audit_kills_all_twenty(self):
        audit = run_mutations(self.root)
        self.assertTrue(audit['passed'], audit)
        self.assertEqual((audit['killed'], audit['executed'], audit['total']), (20, 20, 20))

    def test_recipe_is_recorded(self):
        manifest = json.loads((self.root / 'manifest.json').read_text())
        self.assertEqual(manifest['recipe']['objects'], 'varied')
        self.assertEqual(self.generation['recipe']['objects'], 'varied')
        self.assertFalse(self.generation['default_recipe'])

    def test_each_set_shares_one_look_and_the_looks_vary(self):
        looks = {}
        for case_id, task in self.tasks.items():
            look = task['proof']['parameters']['objects']
            self.assertEqual(set(look), BLOCK_KEYS)
            self.assertEqual(look['style'], 'varied')
            self.assertEqual(self.generation['parameters'][case_id]['objects'], look)
            group = task['triplet_id'] or case_id
            looks.setdefault(group, []).append(look)
            if task['variant'] == 'unanswerable_occluded':
                self.assertEqual(task['proof']['occlusion_equivalence']['alternate_params']['objects'], look)
        triplets = [group for group in looks if group.startswith('triplet-')]
        self.assertEqual(len(triplets), 4)
        for group in triplets:
            self.assertEqual(len(looks[group]), 3)
            self.assertTrue(all(look == looks[group][0] for look in looks[group]), group)
        distinct = {json.dumps(looks[group][0], sort_keys=True) for group in triplets}
        self.assertGreater(len(distinct), 1, 'every set drew the same look')

    def test_question_names_the_drawn_colours(self):
        for task in self.tasks.values():
            look = task['proof']['parameters']['objects']
            a, b = look['ball_colors']['A'], look['ball_colors']['B']
            route = task['proof']['route'].removeprefix('occluded_')
            names = f'Marker A is the {a} sphere and marker B is the {b} sphere. '
            self.assertEqual(task['question'], QUESTIONS[route].replace(CLASSIC_NAMES, names))

    def test_fitted_radius_matches_the_drawn_radius(self):
        for case_id, task in self.tasks.items():
            radius = task['proof']['parameters']['objects']['ball_radius_m']
            for view, fits in task['proof']['optical_centers'].items():
                for tag, fit in fits.items():
                    with self.subTest(case=case_id, view=view, ball=tag):
                        self.assertLess(abs(fit['radius_m'] - radius), .0008)

    def test_colour_check_accepts_each_ball_and_refuses_swapped_labels(self):
        """The checker's colour/ID sanity test must hold for the drawn colours and catch a swapped ball."""
        from proof import optical
        checked = 0
        for case_id, task in self.tasks.items():
            look = task['proof']['parameters']['objects']
            for view in sensor_views.VIEWS:
                rgb, seg, _, _ = sensor_views.read_view(self.root / case_id, view)
                for tag, gid in task['proof']['target_ids'].items():
                    mask = seg == gid
                    if mask.sum() < 80:
                        continue
                    mean = rgb[mask].mean(axis=0)
                    other = 'B' if tag == 'A' else 'A'
                    with self.subTest(case=case_id, view=view, ball=tag, look=look['ball_colors']):
                        self.assertTrue(optical.colour_matches(tag, mean, look))
                        self.assertFalse(optical.colour_matches(other, mean, look))
                    checked += 1
        self.assertGreater(checked, 40)
        # A colour check that disagreed with the drawn colours would show up as rejected attempts instead.
        self.assertNotIn('rgb_segmentation_mismatch', self.generation['rejections']['by_reason'])

    def test_hidden_world_is_identical_to_every_camera(self):
        hidden = [case_id for case_id in self.ids if case_id.startswith('occluded-')]
        self.assertEqual(len(hidden), 2)
        for case_id in hidden:
            for view, kinds in sensor_views.hidden_world_match(self.root / case_id).items():
                self.assertEqual(kinds, {'rgb': 0, 'depth': 0, 'segmentation': 0}, (case_id, view))


class CustomPackTest(unittest.TestCase):
    def check_pack(self, spec, seed):
        with TemporaryDirectory() as work:
            root = Path(work)
            ids, generation = quiet_build(root, seed, 1, objects=spec)
            self.assertEqual(len(ids), 4)
            report = validate_pack(root)
            self.assertTrue(report['passed'], failures(report))
            expected = objects.resolve_objects(objects.normalize_objects(spec), 0, 0)
            for case_id, task in tasks(root).items():
                self.assertEqual(task['proof']['parameters']['objects'], expected, case_id)
                self.assertEqual(generation['parameters'][case_id]['objects'], expected, case_id)
                a, b = expected['ball_colors']['A'], expected['ball_colors']['B']
                self.assertIn(f'Marker A is the {a} sphere and marker B is the {b} sphere. ', task['question'])
                for fits in task['proof']['optical_centers'].values():
                    for fit in fits.values():
                        self.assertLess(abs(fit['radius_m'] - expected['ball_radius_m']), .0008, case_id)
            match = sensor_views.hidden_world_match(root / 'occluded-000')
            for view, kinds in match.items():
                self.assertEqual(kinds, {'rgb': 0, 'depth': 0, 'segmentation': 0}, view)
            self.assertEqual(generation['recipe']['objects'], objects.normalize_objects(spec))
            return tasks(root)

    def test_big_yellow_and_blue_on_square_clay_pillars(self):
        built = self.check_pack(CUSTOM_BIG, 4)
        self.assertEqual(built['triplet-000-base']['proof']['parameters']['objects']['ball_radius_m'], .036)

    def test_checker_follows_the_recorded_colours_not_the_classic_ones(self):
        # The classic checker hard-coded A = reddish and B = greenish; swapped colours must still pass.
        built = self.check_pack({'style': 'custom', 'ball_a': 'teal', 'ball_b': 'orange'}, 8)
        self.assertIn('Marker A is the teal sphere and marker B is the orange sphere. ', built['triplet-000-base']['question'])

    def test_smallest_radius(self):
        built = self.check_pack({'style': 'custom', 'ball_radius_mm': 26}, 6)
        look = built['occluded-000']['proof']['parameters']['objects']
        self.assertEqual((look['ball_radius_m'], look['ball_colors']), (.026, {'A': 'orange', 'B': 'teal'}))


class ObjectsAPITest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient
        from demo.server import app
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()

    def test_invalid_objects_are_rejected_with_a_plain_reason(self):
        for spec in (*INVALID, *WRONG_TYPE):
            with self.subTest(spec=spec):
                response = self.client.post('/api/factory', json={'seed': 1, 'objects': spec})
                self.assertEqual(response.status_code, 422, response.text[:300])
                detail = response.json()['detail']
                self.assertIsInstance(detail, str)
                self.assertTrue(any(field in detail for field in FIELDS), detail)
        response = self.client.post('/api/factory', json={'seed': 1, 'objects': {
            'style': 'custom', 'ball_a': 'orange', 'ball_b': 'red'}})
        self.assertIn('ball_a and ball_b are too alike to tell apart: orange and red', response.json()['detail'])
        response = self.client.post('/api/factory', json={'seed': 1, 'objects': {'style': 'custom', 'ball_radius_mm': 40}})
        self.assertIn('ball_radius_mm', response.json()['detail'])

    def test_canonical_recipe_and_cache_identity(self):
        from demo.server import FactoryInput
        classic = FactoryInput(seed=3, objects='classic')
        self.assertEqual(classic.recipe(), FactoryInput(seed=3).recipe())
        self.assertNotIn('objects', classic.recipe())
        custom = FactoryInput(seed=3, objects={'style': 'custom', 'ball_b': 'white'})
        self.assertEqual(custom.recipe()['objects'], objects.normalize_objects({'style': 'custom', 'ball_b': 'white'}))
        self.assertEqual(FactoryInput(seed=3, objects='varied').recipe()['objects'], 'varied')

    def test_default_has_no_objects_and_varied_does(self):
        plain = self.client.post('/api/factory', json={'seed': 7, 'triplets': 1, 'include_images': False})
        self.assertEqual(plain.status_code, 200, plain.text[:300])
        body = plain.json()
        self.assertNotIn('objects', body['recipe'])
        self.assertTrue(all('objects' not in case['parameters'] for case in body['cases']))
        self.assertTrue(all('objects' not in params for params in body['generation']['parameters'].values()))
        self.assertTrue(all(CLASSIC_NAMES in case['question'] for case in body['cases']))

        varied = self.client.post('/api/factory', json={'seed': 7, 'triplets': 1, 'include_images': False,
                                                        'objects': 'varied'})
        self.assertEqual(varied.status_code, 200, varied.text[:300])
        body = varied.json()
        self.assertTrue(body['summary']['passed'])
        self.assertEqual(body['recipe']['objects'], 'varied')
        self.assertEqual(body['harbor_manifest']['recipe']['objects'], 'varied')
        for case in body['cases']:
            self.assertEqual(case['parameters']['objects']['style'], 'varied')
            self.assertEqual(case['parameters'], body['generation']['parameters'][case['id']])

    def test_object_palettes_listing(self):
        response = self.client.get('/api/objects')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), objects.listing())


if __name__ == '__main__':
    unittest.main()
