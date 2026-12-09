"""Recipe controls for the proof factory: argument validation, default identity, non-default packs, API.

Rendering tests need MuJoCo with an offscreen GL (MUJOCO_GL=osmesa or egl).
"""

import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import platform
from tempfile import TemporaryDirectory
import unittest

import mujoco
from PIL import __version__ as PIL_VERSION

from proof import generate as factory
from proof.generate import ROUTES, build_pack, generate, make_parameters, normalize_recipe
from validator.gates import validate_pack
from validator.mutation_audit import plan, run_mutations

REPO = Path(__file__).resolve().parents[1]
BASELINE = REPO / 'scripts' / 'default_identity_baseline_seed42_t12.json'


def hashes(root):
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(Path(root).rglob('*')) if p.is_file()}


def quiet_build(root, seed, triplets, **recipe):
    with contextlib.redirect_stdout(io.StringIO()):
        return build_pack(root, seed, triplets, **recipe)


class RecipeValidationTest(unittest.TestCase):
    def test_defaults(self):
        self.assertEqual(normalize_recipe(1), (ROUTES, None, 1))
        self.assertEqual(normalize_recipe(3), (ROUTES, None, 1))
        self.assertEqual(normalize_recipe(4), (ROUTES, None, 2))
        self.assertEqual(normalize_recipe(12), (ROUTES, None, 4))

    def test_valid_values(self):
        self.assertEqual(normalize_recipe(2, 'world_height_order')[0], ('world_height_order',))
        self.assertEqual(normalize_recipe(2, ['world_height_order', 'wrist_horizontal_order'])[0],
                         ('world_height_order', 'wrist_horizontal_order'))
        for tier in range(1, 6):
            self.assertEqual(normalize_recipe(2, tier=tier)[1], tier)
        for occluded in (0, 4, 9):
            self.assertEqual(normalize_recipe(2, occluded=occluded)[2], occluded)

    def test_invalid_values(self):
        for routes in ([], ['nope'], ['world_height_order', 'world_height_order'], ('occluded_world_height_order',)):
            with self.subTest(routes=routes), self.assertRaises(ValueError):
                normalize_recipe(2, routes)
        with self.assertRaises(TypeError):
            normalize_recipe(2, 5)
        for tier in (0, 6, -1):
            with self.subTest(tier=tier), self.assertRaises(ValueError):
                normalize_recipe(2, tier=tier)
        for tier in (True, 2.0, '3'):
            with self.subTest(tier=tier), self.assertRaises(TypeError):
                normalize_recipe(2, tier=tier)
        with self.assertRaises(ValueError):
            normalize_recipe(2, occluded=-1)
        for occluded in (False, 1.5, '2'):
            with self.subTest(occluded=occluded), self.assertRaises(TypeError):
                normalize_recipe(2, occluded=occluded)

    def test_generate_rejects_before_touching_disk(self):
        with TemporaryDirectory() as work:
            target = Path(work) / 'pack'
            with self.assertRaises(ValueError):
                generate(target, 1, 1, tier=7)
            self.assertFalse(target.exists())

    def test_cli_errors(self):
        for argv in (['--tier', '6'], ['--occluded', '-1'], ['--routes', 'nope'],
                     ['--routes', 'world_height_order', 'world_height_order']):
            with self.subTest(argv=argv), contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                factory.main(['--output', '/nonexistent/never-created', *argv])

    def test_default_parameters_unchanged(self):
        """tier=None reproduces the original cycling formula, so every RNG draw and value is unchanged."""
        for route in ROUTES:
            for ordinal in range(60):
                implicit = make_parameters(1234, ordinal, route)
                explicit = make_parameters(1234, ordinal, route, ordinal % 5 + 1)
                self.assertEqual(implicit, explicit)
                tier = ordinal % 5 + 1
                gap = abs(implicit['height']['A'] - implicit['height']['B'])
                self.assertAlmostEqual(gap, .105 - .014 * (tier - 1), places=12)
                if route == ROUTES[0]:
                    self.assertAlmostEqual(abs(implicit['wrist_azimuth_deg']), 43 - 4 * (tier - 1))

    def test_fixed_tier_changes_only_gap_and_turn(self):
        for ordinal in range(20):
            base = make_parameters(7, ordinal, ROUTES[0])
            hard = make_parameters(7, ordinal, ROUTES[0], 5)
            self.assertEqual(base['xy'], hard['xy'])
            self.assertEqual(base['light_position'], hard['light_position'])
            self.assertAlmostEqual(abs(hard['height']['A'] - hard['height']['B']), .049)
            self.assertEqual(abs(hard['wrist_azimuth_deg']), 27.)
            self.assertEqual(hard['wrist_azimuth_deg'] > 0, base['wrist_azimuth_deg'] > 0)


class DefaultIdentityTest(unittest.TestCase):
    def test_explicit_defaults_write_identical_bytes(self):
        with TemporaryDirectory() as work:
            implicit, explicit = Path(work) / 'implicit', Path(work) / 'explicit'
            with contextlib.redirect_stdout(io.StringIO()):
                ids = generate(implicit, 42, 1)
                generate(explicit, 42, 1, routes=list(ROUTES), tier=None, occluded=1)
            self.assertEqual(len(ids), 4)
            self.assertEqual(hashes(implicit), hashes(explicit))
            self.assertNotIn('recipe', json.loads((implicit / 'manifest.json').read_text()))

    @unittest.skipUnless(BASELINE.is_file(), 'recorded baseline json not present')
    def test_seed42_twelve_triplets_match_recorded_baseline(self):
        meta = json.loads(BASELINE.read_text())
        recorded = meta['baseline_sha256']
        env = meta.get('environment', {})
        exact_stack = (
            env.get('mujoco') == mujoco.__version__
            and env.get('PIL') == PIL_VERSION
            and env.get('MUJOCO_GL') == os.environ.get('MUJOCO_GL')
            and env.get('platform') == platform.platform()
        )
        with TemporaryDirectory() as work, contextlib.redirect_stdout(io.StringIO()):
            generate(Path(work), 42, 12)
            actual = hashes(work)
            self.assertEqual(set(actual.keys()), set(recorded.keys()))
            if exact_stack:
                self.assertEqual(actual, recorded)


class NonDefaultPackTest(unittest.TestCase):
    def test_height_only_tier5_no_hidden_pack_passes_gates_and_mutations(self):
        with TemporaryDirectory() as work:
            root = Path(work)
            ids, generation = quiet_build(root, 5, 2, routes=['world_height_order'], tier=5, occluded=0)
            self.assertEqual(len(ids), 6)
            manifest = json.loads((root / 'manifest.json').read_text())
            self.assertEqual(manifest['recipe'], {'seed': 5, 'triplets': 2, 'routes': ['world_height_order'],
                                                  'tier': 5, 'occluded': 0})
            self.assertEqual(manifest['counts']['accepted_occluded'], 0)
            self.assertFalse(generation['default_recipe'])
            self.assertEqual(set(generation['parameters']), set(ids))
            for case_id in ids:
                task = json.loads((root / case_id / 'task.json').read_text())
                self.assertEqual(task['difficulty_level'], 5)
                self.assertEqual(task['proof']['route'], 'world_height_order')
                self.assertAlmostEqual(task['proof']['margin_m'], .049, places=6)
                self.assertEqual(generation['parameters'][case_id]['tier'], 5)
            gate = validate_pack(root)
            self.assertTrue(gate['passed'], [r for r in gate['checks'] if r['status'] in ('reject', 'unavailable')])
            audit = run_mutations(root)
            self.assertEqual(audit['fixture_route'], 'world_height_order')
            self.assertTrue(audit['passed'], audit)
            self.assertEqual(audit['killed'], 20)

            # Older or third-party manifests drop zero tallies entirely; that still means zero.
            for key in ('accepted_occluded', 'occluded_attempts'):
                del manifest['counts'][key]
            (root / 'manifest.json').write_text(json.dumps(manifest))
            self.assertTrue(validate_pack(root)['passed'])

    def test_wrist_only_with_four_hidden(self):
        with TemporaryDirectory() as work:
            root = Path(work)
            ids, generation = quiet_build(root, 3, 1, routes='wrist_horizontal_order', occluded=4)
            self.assertEqual(len(ids), 7)
            self.assertEqual(sum(case.startswith('occluded-') for case in ids), 4)
            self.assertEqual([t['route'] for t in generation['attempts']['triplets']], ['wrist_horizontal_order'])
            self.assertEqual(len(generation['attempts']['occluded']), 4)
            self.assertTrue(validate_pack(root)['passed'])

    def test_generation_log_shape(self):
        with TemporaryDirectory() as work:
            log = Path(work) / 'log' / 'generation.json'
            with contextlib.redirect_stdout(io.StringIO()):
                generate(Path(work) / 'pack', 12, 2, generation_log=log)
            generation = json.loads(log.read_text())
            # Seed 12 rejects one attempt of triplet-001 (measured), so the log has a real entry.
            self.assertEqual(generation['rejections']['total'], 1)
            self.assertEqual(generation['rejections']['by_reason'], {'native_optical_verdict_or_margin_failed': 1})
            second = generation['attempts']['triplets'][1]
            self.assertEqual((second['attempts'], second['rejected']),
                             (2, [{'attempt': 1, 'reason': 'native_optical_verdict_or_margin_failed'}]))
            self.assertEqual(generation['attempts']['total'], 4)
            manifest = json.loads((Path(work) / 'pack' / 'manifest.json').read_text())
            self.assertEqual(manifest['rejections'], generation['rejections']['by_route_and_reason'])
            params = generation['parameters']['triplet-001-critical_flip']
            self.assertEqual(params['attempt'], 2)
            self.assertEqual(set(params), {'tier', 'attempt', 'attempt_seed', 'ordinal', 'route', 'xy_m',
                                           'pedestal_height_m', 'height_gap_m', 'wrist_azimuth_deg',
                                           'light_position_m', 'occluded', 'variant', 'triplet_id'})

    def test_mutation_plan_is_route_aware(self):
        for route in ROUTES:
            mutants = plan(route)
            self.assertEqual(len(mutants), 20)
            self.assertEqual(len({m.name for m in mutants}), 20)


class FactoryAPITest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient
        from demo.server import app
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()

    def test_invalid_recipes_are_rejected(self):
        for spec in ({'seed': 1, 'routes': []}, {'seed': 1, 'routes': ['nope']},
                     {'seed': 1, 'routes': ['world_height_order', 'world_height_order']},
                     {'seed': 1, 'routes': 'world_height_order'}, {'seed': 1, 'tier': 0}, {'seed': 1, 'tier': 6},
                     {'seed': 1, 'tier': '3'}, {'seed': 1, 'tier': 2.5}, {'seed': 1, 'tier': True},
                     {'seed': 1, 'occluded': -1}, {'seed': 1, 'occluded': 5}, {'seed': 1, 'occluded': '1'},
                     {'seed': 1, 'difficulty': 3}):
            with self.subTest(spec=spec):
                self.assertEqual(self.client.post('/api/factory', json=spec).status_code, 422)

    def test_equal_recipes_share_one_canonical_form(self):
        from demo.server import FactoryInput
        implicit = FactoryInput(seed=3, triplets=4)
        explicit = FactoryInput(seed=3, triplets=4, routes=list(ROUTES), tier=None, occluded=2)
        self.assertEqual(implicit.recipe(), explicit.recipe())
        self.assertNotEqual(implicit.recipe(), FactoryInput(seed=3, triplets=4, occluded=1).recipe())

    def test_recipe_round_trip(self):
        legacy = self.client.post('/api/factory', json={'seed': 12, 'triplets': 2, 'include_images': False})
        self.assertEqual(legacy.status_code, 200, legacy.text[:300])
        body = legacy.json()
        # Every field the old response had is still there; new fields are additive.
        self.assertTrue({'seed', 'triplets', 'cases', 'summary', 'mutation', 'harbor_manifest',
                         'eval_jsonl_rows'} <= set(body))
        self.assertEqual(body['recipe'], {'seed': 12, 'triplets': 2, 'routes': list(ROUTES), 'tier': None, 'occluded': 1})
        self.assertEqual(body['generation']['rejections']['total'], 1)
        self.assertEqual(len(body['cases']), 7)
        for case, row in zip(body['cases'], body['eval_jsonl_rows']):
            self.assertEqual(case['parameters'], row['parameters'])
            self.assertEqual(case['parameters'], body['generation']['parameters'][case['id']])

        custom = self.client.post('/api/factory', json={'seed': 12, 'triplets': 1, 'include_images': False,
                                                        'routes': ['world_height_order'], 'tier': 4, 'occluded': 0})
        self.assertEqual(custom.status_code, 200, custom.text[:300])
        body = custom.json()
        self.assertTrue(body['summary']['passed'])
        self.assertEqual([c['route'] for c in body['cases']], ['world_height_order'] * 3)
        self.assertEqual({c['tier'] for c in body['cases']}, {4})
        self.assertEqual(body['harbor_manifest']['recipe']['tier'], 4)
        self.assertEqual(body['generation']['tier_guide']['4'], {'height_gap_mm': 63.0, 'wrist_turn_deg': 31.0})


if __name__ == '__main__':
    unittest.main()
