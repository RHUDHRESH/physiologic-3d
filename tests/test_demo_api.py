"""Integration checks for real renders and the HTTP contract, with no model mocks."""

from base64 import b64decode
from io import BytesIO
import unittest

from fastapi.testclient import TestClient
from PIL import Image

from demo.server import RUN_LOCK, app


class DemoAPITest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    @classmethod
    def tearDownClass(cls):
        cls.client.close()

    def check_png(self, uri):
        self.assertTrue(uri.startswith('data:image/png;base64,'))
        with Image.open(BytesIO(b64decode(uri.split(',', 1)[1], validate=True))) as image:
            self.assertEqual((image.format, image.mode, image.size), ('PNG', 'RGB', (1024, 512)))
            image.load()

    def test_fresh_generation_and_counterfactual_contract(self):
        runs = [self.client.post('/api/run', json={'seed': seed}) for seed in (42, 42, 1701)]
        for response in runs:
            self.assertEqual(response.status_code, 200, response.text[:300])
            self.assertIn('img-src', response.headers['Content-Security-Policy'])
        original, repeated, changed = [run.json() for run in runs]
        self.assertEqual(original['cases'], repeated['cases'])
        self.assertNotEqual(original['cases'][0]['camera'], changed['cases'][0]['camera'])
        for run in (original, changed):
            self.assertTrue(run['summary']['passed'])
            self.assertEqual(run['summary']['cases'], 4)
            rows = {row['variant']: row for row in run['cases']}
            base, flip, keep, hidden = [rows[k] for k in ('base', 'critical_flip', 'nuisance_keep', 'unanswerable_occluded')]
            self.assertEqual(base['question'], flip['question'])
            self.assertEqual(base['choices'], keep['choices'])
            self.assertNotEqual(base['answer'], flip['answer'])
            self.assertEqual(base['answer'], keep['answer'])
            self.assertEqual(base['blueprint'], keep['blueprint'])
            self.assertNotEqual(base['camera'], keep['camera'])
            self.assertEqual(hidden['answer'], 'CANNOT_DETERMINE')
            for case in rows.values():
                self.assertIn(case['answer'], case['choices'])
                for view in ('camera', 'blueprint'):
                    self.check_png(case[view])

    def test_registered_mutations_run_live(self):
        response = self.client.post('/api/run', json={'seed': 42, 'audit': True})
        self.assertEqual(response.status_code, 200, response.text[:300])
        result = response.json()['mutation']
        self.assertTrue(result['passed'])
        self.assertEqual(result['total'], result['executed'])
        self.assertEqual(result['executed'], result['killed'])
        self.assertEqual(result['killed'], len(result['mutations']))
        self.assertTrue(all(row['expected_gate'] and row['killed'] for row in result['mutations']))

    def test_invalid_input_and_busy_state(self):
        for spec in ({'seed': -1}, {'seed': True}, {'seed': '42'}, {'seed': 1_000_000},
                     {'seed': 42, 'audit': 'yes'}, {'seed': 42, 'triplets': 10000}):
            self.assertEqual(self.client.post('/api/run', json=spec).status_code, 422)
        self.assertEqual(self.client.post('/api/run', content='{}').status_code, 415)
        oversized = self.client.post('/api/run', json={'seed': 42, 'extra': 'x' * 2000})
        self.assertEqual(oversized.status_code, 413)
        with RUN_LOCK:
            busy = self.client.post('/api/run', json={'seed': 42})
        self.assertEqual(busy.status_code, 429)
        self.assertEqual(busy.headers['Retry-After'], '3')


if __name__ == '__main__':
    unittest.main()
