"""The web form's balls-and-stands palette must equal the engine's, or the form would offer looks the engine
refuses (or name a colour in the preview that renders differently). site/factory.js keeps a copy so the page
works without an extra request; this test reads that copy and compares it with proof/objects.py."""

from pathlib import Path
import re
import unittest

from proof import objects

FACTORY_JS = Path(__file__).resolve().parents[1] / 'site' / 'factory.js'


def js_block(source, name):
    """The text of `name: { ... }` inside the OBJECTS constant, braces balanced."""
    start = source.index('const OBJECTS = {')
    at = source.index(f'{name}:', start)
    open_at = source.index('{', at)
    depth = 0
    for i in range(open_at, len(source)):
        depth += {'{': 1, '}': -1}.get(source[i], 0)
        if depth == 0:
            return source[open_at + 1:i]
    raise ValueError(f'unbalanced braces in OBJECTS.{name}')


def colours(block):
    return {name: tuple(float(v) for v in values.split(','))
            for name, values in re.findall(r'(\w+):\s*\[([^\]]+)\]', block)}


class SitePaletteTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.source = FACTORY_JS.read_text(encoding='utf-8')

    def test_ball_and_pillar_colours_match(self):
        self.assertEqual(colours(js_block(self.source, 'balls')), {k: tuple(v) for k, v in objects.BALL_COLORS.items()})
        self.assertEqual(colours(js_block(self.source, 'pillars')), {k: tuple(v) for k, v in objects.PILLAR_COLORS.items()})

    def test_rules_ranges_and_classic_match(self):
        block = self.source[self.source.index('const OBJECTS = {'):]
        radius = re.search(r'radius:\s*\[(\d+),\s*(\d+)\]', block)
        self.assertEqual((int(radius[1]), int(radius[2])), tuple(objects.RADIUS_MM))
        shapes = re.search(r'shapes:\s*\[([^\]]+)\]', block)
        self.assertEqual(tuple(re.findall(r'"(\w+)"', shapes[1])), tuple(objects.PILLAR_SHAPES))
        self.assertEqual(float(re.search(r'ballBall:\s*([\d.]+)', block)[1]), objects.MIN_BALL_BALL)
        self.assertEqual(float(re.search(r'ballPillar:\s*([\d.]+)', block)[1]), objects.MIN_BALL_PILLAR)
        classic = js_block(self.source, 'classic')
        parsed = dict(re.findall(r'(\w+):\s*"?([\w.]+)"?', classic))
        parsed['ball_radius_mm'] = int(parsed['ball_radius_mm'])
        self.assertEqual(parsed, objects.CLASSIC)


if __name__ == '__main__':
    unittest.main()
