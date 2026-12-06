import unittest

from recovery_reward import score_recovery


class RecoveryRewardTest(unittest.TestCase):
    target = {'applicable': True, 'dx_mm': 0., 'dy_mm': -24., 'dz_mm': 0.}

    def test_exact_and_partial_reward(self):
        self.assertEqual(score_recovery(self.target, self.target),
                         {'valid': True, 'error_mm': 0., 'reward': 1.})
        pred = dict(self.target, dx_mm=3., dz_mm=4.)
        self.assertEqual(score_recovery(pred, self.target),
                         {'valid': True, 'error_mm': 5., 'reward': .5})

    def test_mirrored_prediction_does_not_match(self):
        pred = dict(self.target, dy_mm=24.)
        self.assertEqual(score_recovery(pred, self.target),
                         {'valid': True, 'error_mm': 48., 'reward': 0.})

    def test_bad_outputs_are_invalid(self):
        for pred in ({}, [0., -24., 0.], dict(self.target, dy_mm='-24'),
                     dict(self.target, dy_mm=float('nan')), dict(self.target, dy_mm=True)):
            with self.subTest(prediction=pred):
                self.assertEqual(score_recovery(pred, self.target),
                                 {'valid': False, 'error_mm': None, 'reward': 0.})

    def test_nonapplicable_is_not_a_zero_vector_prediction(self):
        inactive = {'applicable': False, 'dx_mm': 0., 'dy_mm': 0., 'dz_mm': 0.}
        self.assertIsNone(score_recovery({}, inactive))
