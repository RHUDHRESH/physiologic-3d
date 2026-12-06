import json
import unittest

from evaluator.protocol import make_input, paired_contrasts, parse_answer, prediction_row, summarize, validate_population
from evaluator.strata import select_bin


def sample(task_id='only', label=2):
    return {'task_id': task_id, 'seed': 10000 + len(task_id), 'pillar_id': 1, 'difficulty_level': 1,
            'question': 'Which object moved?', 'choices': ['cube', 'cone', 'sphere', 'prism'],
            'caption': 'Caption only inventory', 'raw_images': [b'raw-only'], 'som_images': [b'overlay-only'],
            'answer_index': label, 'parameters_json': json.dumps({'hidden': 'secret-parameter'}),
            'measurement': 'secret-measurement', 'diagnostics_json': json.dumps({'hidden': 'secret-diagnostic'}),
            'prompt': 'secret-SFT-prompt', 'completion': 'secret-completion'}


class EvaluationProtocolTests(unittest.TestCase):
    def test_allowlist_and_modality_pairs(self):
        row = sample()
        inputs = {condition: make_input(row, condition) for condition in ('A', 'B', 'C0', 'A1', 'C1')}
        self.assertEqual(inputs['A'], inputs['A1'])
        self.assertEqual(inputs['C0'], inputs['C1'])
        self.assertEqual(inputs['A'].prompt, inputs['C0'].prompt)
        self.assertEqual(inputs['A'].images, (b'raw-only',))
        self.assertEqual(inputs['C0'].images, (b'overlay-only',))
        self.assertEqual(inputs['B'].images, ())
        self.assertIn(row['caption'], inputs['B'].prompt)
        for condition, item in inputs.items():
            self.assertNotIn('secret-', item.prompt)
            if condition != 'B':
                self.assertNotIn(row['caption'], item.prompt)
            self.assertEqual(item, make_input(sample(label=0), condition))

    def test_answer_parser_rejects_unscorable_outputs(self):
        self.assertEqual([parse_answer(letter) for letter in 'ABCD'], [0, 1, 2, 3])
        self.assertEqual(parse_answer(' Answer: b. '), 1)
        self.assertEqual(parse_answer('A\n<derivation>Factual rationale</derivation>', first_line=True), 0)
        self.assertIsNone(parse_answer('A or B\n<derivation>Ambiguous</derivation>', first_line=True))
        self.assertIsNone(parse_answer('A\nA rationale'))
        for text in ('', 'A or B', 'C because the cube moved', 'AB', '0', 'E', 'I abstain'):
            self.assertIsNone(parse_answer(text))

    def test_task_and_label_validation(self):
        rows = [sample('a' * (i + 1), i) for i in range(4)]
        self.assertEqual(len(validate_population(rows)[0]), 4)
        with self.assertRaisesRegex(ValueError, 'Invalid answer index'):
            validate_population([sample(label=4)])
        with self.assertRaisesRegex(ValueError, 'Duplicate task'):
            validate_population(rows + rows[:1])

    def test_paired_estimands_keep_abstentions(self):
        rows = [prediction_row(task, 'model', condition, answers[i])
                for condition, answers in {'A': [2, 2], 'B': [None, 2], 'C0': [2, 0],
                                           'A1': [2, 0], 'C1': [2, 2]}.items()
                for i, task in enumerate([sample('a'), sample('bb')])]
        summary = {r['condition']: r for r in summarize(rows) if r['pillar_id'] == r['difficulty_level'] == 0}
        self.assertEqual(summary['B']['coverage'], 0.5)
        self.assertEqual(summary['B']['accuracy'], 0.5)
        contrasts = {r['contrast']: r for r in paired_contrasts(rows, draws=100) if r['pillar_id'] == 0}
        self.assertEqual(contrasts['raw_minus_caption']['estimate'], 0.5)
        self.assertEqual(contrasts['difference_in_differences']['estimate'], 1.0)
        with self.assertRaisesRegex(ValueError, 'Task populations differ'):
            paired_contrasts(rows[:-1], draws=100)

    def test_physical_strata_edges(self):
        self.assertEqual(select_bin(0, (-8, 0, 12, 25)), '[0,12)')
        self.assertEqual(select_bin(25, (-8, 0, 12, 25)), '[12,25]')
        self.assertEqual(select_bin(26, (-8, 0, 12, 25)), 'outside_declared_range')
        self.assertIsNone(select_bin(None, (-8, 0, 12, 25)))


if __name__ == '__main__':
    unittest.main()
