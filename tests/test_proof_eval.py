"""Unittest fixtures exercise protocol invariants, not model performance."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from evaluator.proof_eval import (ABSTAIN, PROCESS_KEY, make_request, option_order, oracle_response,
                                  parse_response, score, verify_cases)
from evaluator.proof_metrics import audit_metrics


def fixture(variant='base', truth=0, cluster='t0', **more):
    return {'case_id': f'{cluster}-{variant}', 'triplet_id': cluster, 'variant': variant,
            'seed': 1, 'pillar_id': 1, 'difficulty_level': 1, 'choices': ['Marker A', 'Marker B', ABSTAIN],
            'question': 'Which marker is closer?', 'answer_index': truth,
            'process_state': 'A', 'process_state_query': 'Return marker A or B for the higher marker.',
            'process_state_options': ['A', 'B', 'unobservable'], 'called_shot_2d_shortcut': 1 if truth == 0 else None,
            'called_shot_chiral_mirror': None, **more}


def mocked_payload(answer='A', check='A', confidence=80):
    return json.dumps({PROCESS_KEY: check, 'final_answer': answer, 'confidence_0_to_100': confidence})


def response(task, answer='A', check='A', confidence=80, condition='visual', shift=0):
    parsed = parse_response(mocked_payload(answer, check, confidence), option_order(len(task['choices']), shift), task['choices'])
    return score(task, condition, shift, parsed)


def select(rows, scope, metric, condition='visual'):
    return next(r for r in rows if (r['scope'], r['metric'], r['condition']) == (scope, metric, condition))


class ProofAuditTests(unittest.TestCase):
    def test_prompt_only_accepts_public_fields(self):
        task = fixture(private='TRUTH_LEAK', process_state='TRUTH_PROCESS', answer_index=1)
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            (folder / 'view_3d_multiview.png').write_bytes(b'visual-bytes')
            (folder / 'view_2d_blueprint.png').write_bytes(b'blueprint-bytes')
            visual, order = make_request((task, folder), 'visual', 1)
            blueprint, _ = make_request((task, folder), 'blueprint', 1)
            blind, _ = make_request((task, folder), 'blind', 1)
            self.assertEqual(visual.prompt, blueprint.prompt)
            self.assertEqual(visual.prompt, blind.prompt)
            self.assertEqual((visual.png, blueprint.png, blind.png), (b'visual-bytes', b'blueprint-bytes', None))
            self.assertEqual(order, (1, 2, 0))
            self.assertIn('A. Marker B\nB. CANNOT_DETERMINE\nC. Marker A', blind.prompt)
            self.assertNotIn('TRUTH_', blind.prompt)
            self.assertNotIn(task['case_id'], blind.prompt)
            self.assertEqual(blind.prompt, make_request((dict(task, answer_index=0), folder), 'blind', 1)[0].prompt)

    def test_option_inverse_map_and_parser(self):
        task = fixture()
        for shift in range(3):
            order = option_order(3, shift)
            for index in range(3):
                control = oracle_response(dict(task, answer_index=index), order)
                parsed = parse_response(control, order, task['choices'])
                self.assertTrue(parsed.valid)
                self.assertEqual(parsed.prediction, index)
                self.assertEqual(parsed.abstained, index == 2)
        for raw in (f'```json\n{mocked_payload()}\n```', mocked_payload(confidence=True), mocked_payload(confidence=101),
                    mocked_payload(answer='A or B'), mocked_payload(answer='a'),
                    mocked_payload()[:-1] + ', "final_answer":"A"}', mocked_payload(confidence=float('nan')),
                    mocked_payload(check={'overflow': float('inf')}), mocked_payload() + '\nextras'):
            self.assertFalse(parse_response(raw, (0, 1, 2), task['choices']).valid, raw)

    def test_cvmr_and_missingness_denominators(self):
        task = fixture()
        rows = [response(task, check='B'), response(task, check=None), response(task, answer='B'), response(task)]
        metrics = audit_metrics(rows, draws=50)
        cvmr = select(metrics, 'all_attempts', 'cvmr_given_correct_and_comparable')
        missing = select(metrics, 'all_attempts', 'process_missing_given_correct_eligible')
        shortcut = select(metrics, 'all_attempts', 'shortcut_capture_among_answered_errors')
        self.assertEqual((cvmr['numerator'], cvmr['denominator']), (1, 2))
        self.assertEqual((missing['numerator'], missing['denominator']), (1, 3))
        self.assertEqual((shortcut['numerator'], shortcut['denominator']), (1, 1))
        self.assertIsNone(cvmr['cluster_ci_low'])

    def test_ece_keeps_correct_responses_and_occlusion_distinctions(self):
        task = fixture()
        occluded = fixture('unanswerable_occluded', 2, process_state=None)
        invalid = score(occluded, 'visual', 0, parse_response('', (0, 1, 2), occluded['choices']))
        rows = [response(task, confidence=80), response(task, answer='B', confidence=80),
                response(occluded, answer=ABSTAIN, confidence=80), invalid]
        metrics = audit_metrics(rows, draws=50)
        ece = select(metrics, 'all_attempts', 'ece_all_valid_confidence')
        self.assertEqual(ece['denominator'], 3)
        self.assertAlmostEqual(ece['estimate'], abs(2 / 3 - 0.8))
        error = select(metrics, 'all_attempts', 'high_confidence_error_among_high_confidence')
        self.assertEqual((error['numerator'], error['denominator']), (1, 3))
        self.assertEqual(select(metrics, 'all_attempts', 'occluded_hallucination')['estimate'], 0.0)
        self.assertEqual(select(metrics, 'all_attempts', 'occluded_explicit_abstention')['estimate'], 0.5)
        self.assertEqual(select(metrics, 'all_attempts', 'occluded_invalid_response')['estimate'], 0.5)

    def test_scene_triplet_bootstrap_and_permutation_metrics(self):
        rows = []
        for cluster in ('t0', 't1'):
            base = fixture(cluster=cluster)
            critical = fixture('critical_flip', 1, cluster)
            nuisance = fixture('nuisance_keep', 0, cluster)
            rows.extend((response(base), response(critical, answer='B'),
                         response(nuisance, answer='B' if cluster == 't1' else 'A')))
            rows.extend((response(base, answer='C', shift=1), response(critical, shift=1),
                         response(nuisance, answer='A' if cluster == 't1' else 'C', shift=1)))
        metrics = audit_metrics(rows, draws=100)
        false_flip = select(metrics, 'all_triplets', 'false_flip')
        self.assertEqual((false_flip['estimate'], false_flip['denominator'], false_flip['eligible_clusters']), (0.5, 4, 2))
        self.assertEqual((false_flip['cluster_ci_low'], false_flip['cluster_ci_high']), (0.0, 1.0))
        self.assertEqual(select(metrics, 'all_triplets', 'flip_rel_given_correct_base')['estimate'], 1.0)
        self.assertEqual(select(metrics, 'case_all_shifts', 'permutation_invariance')['estimate'], 1.0)

    def test_occlusion_text_can_not_reveal_slice_membership(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for variant, truth in (('base', 0), ('critical_flip', 1), ('nuisance_keep', 0), ('unanswerable_occluded', 2)):
                task = fixture(variant, truth)
                if variant.startswith('unanswerable'):
                    task['question'] += ' The answer is hidden.'
                directory = root / task['case_id']
                directory.mkdir()
                (directory / 'task.json').write_text(json.dumps(task))
                for name in ('view_3d_multiview.png', 'view_2d_blueprint.png'):
                    (directory / name).write_bytes(b'\x89PNG\r\n\x1a\n')
            with self.assertRaisesRegex(ValueError, 'distinguishable public prompt'):
                verify_cases(root)


if __name__ == '__main__':
    unittest.main()
