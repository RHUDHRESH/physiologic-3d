"""How the two balls and their pillars look: palettes, the tell-apart rule, and the recipe's "objects" option.

objects is one of
  None or "classic"  the original look (32 mm orange A, teal B, round slate pillars); packs are byte-identical
                     to the factory before this option existed
  "varied"           a fresh look per question set, drawn from its own random stream so every other draw
                     (layout, answer shuffle) is unchanged
  {"style": "custom", "ball_radius_mm": 26-36, "ball_a": name, "ball_b": name,
   "pillar_shape": "round" | "square", "pillar_color": name}
                     omitted keys take the classic value

Colours are RGB in 0-1; the names are the words the question uses. Two balls must be at least MIN_BALL_BALL
apart (Euclidean RGB distance) and each ball at least MIN_BALL_PILLAR from the pillar colour, so a reader can
tell every object apart. This module has no MuJoCo dependency so the web form, the scenes and the checker can
all import it.
"""

from numbers import Real

import numpy as np

BALL_COLORS = {
    'orange': (1.0, .30, .07), 'teal': (.07, .78, .65), 'yellow': (.95, .80, .10), 'magenta': (.85, .15, .60),
    'blue': (.15, .40, .95), 'red': (.85, .10, .10), 'green': (.20, .70, .20), 'white': (.92, .92, .92),
}
PILLAR_COLORS = {'slate': (.46, .56, .69), 'sand': (.72, .64, .50), 'stone': (.55, .55, .55), 'clay': (.62, .42, .36)}
PILLAR_SHAPES = ('round', 'square')
RADIUS_MM = (26, 36)
MIN_BALL_BALL = .45
MIN_BALL_PILLAR = .30
STYLES = ('classic', 'varied', 'custom')
CLASSIC = {'ball_radius_mm': 32, 'ball_a': 'orange', 'ball_b': 'teal', 'pillar_shape': 'round', 'pillar_color': 'slate'}
CUSTOM_KEYS = ('style', *CLASSIC)
# Half-width of a pillar: the cylinder radius, and the half side of a square pillar.
PILLAR_HALF_WIDTH_M = .059
# Separate stream tag for the varied draw; the layout and answer-shuffle streams use other tags.
VARIED_STREAM = 5150
SHAPE_HELP = 'objects must be null, "classic", "varied" or an object with "style": "custom"'


def distance(first, second):
    """Euclidean distance between two RGB colours (0-1 per channel)."""
    return float(np.linalg.norm(np.subtract(first, second)))


def look_problem(ball_a, ball_b, pillar_color, balls=BALL_COLORS, pillars=PILLAR_COLORS):
    """Why two ball colours and a pillar colour cannot be told apart, or None if they can.

    Names must already be in the palettes. The palettes are parameters so the rule can be exercised on
    colours the shipped palettes do not contain.
    """
    if ball_a == ball_b:
        return f'ball_a and ball_b must be different colours; both are {ball_a}'
    gap = distance(balls[ball_a], balls[ball_b])
    if gap < MIN_BALL_BALL:
        return (f'ball_a and ball_b are too alike to tell apart: {ball_a} and {ball_b} '
                f'(colour distance {gap:.2f}; at least {MIN_BALL_BALL:.2f} needed)')
    for field, ball in (('ball_a', ball_a), ('ball_b', ball_b)):
        gap = distance(balls[ball], pillars[pillar_color])
        if gap < MIN_BALL_PILLAR:
            return (f'pillar_color is too alike to {field} to tell apart: {pillar_color} and {ball} '
                    f'(colour distance {gap:.2f}; at least {MIN_BALL_PILLAR:.2f} needed)')
    return None


def _name(spec, field, palette):
    value = spec[field]
    if not isinstance(value, str):
        raise TypeError(f'{field} must be a colour name: one of {", ".join(palette)}')
    if value not in palette:
        raise ValueError(f'{field} must be one of {", ".join(palette)}; got "{value}"')
    return value


def normalize_objects(objects):
    """Validate the objects option and return its canonical form: None (classic), "varied", or a full custom dict.

    Raises TypeError for a value of the wrong type and ValueError for an unknown key, name or style, a radius
    outside 26-36 mm, or colours that break the tell-apart rule; every message names the field.
    """
    if objects is None or objects == 'classic':
        return None
    if isinstance(objects, str):
        if objects == 'varied':
            return 'varied'
        raise ValueError(f'{SHAPE_HELP}; got "{objects}"')
    if not isinstance(objects, dict):
        raise TypeError(SHAPE_HELP)
    unknown = sorted(str(key) for key in objects if key not in CUSTOM_KEYS)
    if unknown:
        raise ValueError(f'objects has unknown key(s) {", ".join(unknown)}; allowed keys are {", ".join(CUSTOM_KEYS)}')
    if objects.get('style') != 'custom':
        raise ValueError('objects.style must be "custom" when objects is an object '
                         '(use the strings "classic" or "varied" for the other styles)')
    spec = CLASSIC | {key: value for key, value in objects.items() if key != 'style'}
    radius = spec['ball_radius_mm']
    if isinstance(radius, bool) or not isinstance(radius, Real):
        raise TypeError(f'ball_radius_mm must be a number from {RADIUS_MM[0]} to {RADIUS_MM[1]}')
    if not RADIUS_MM[0] <= radius <= RADIUS_MM[1]:
        raise ValueError(f'ball_radius_mm must be from {RADIUS_MM[0]} to {RADIUS_MM[1]} (millimetres); got {radius}')
    radius = int(radius) if float(radius).is_integer() else float(radius)
    ball_a, ball_b = _name(spec, 'ball_a', BALL_COLORS), _name(spec, 'ball_b', BALL_COLORS)
    shape = spec['pillar_shape']
    if not isinstance(shape, str):
        raise TypeError('pillar_shape must be "round" or "square"')
    if shape not in PILLAR_SHAPES:
        raise ValueError(f'pillar_shape must be "round" or "square"; got "{shape}"')
    pillar = _name(spec, 'pillar_color', PILLAR_COLORS)
    problem = look_problem(ball_a, ball_b, pillar)
    if problem:
        raise ValueError(problem)
    return {'style': 'custom', 'ball_radius_mm': radius, 'ball_a': ball_a, 'ball_b': ball_b,
            'pillar_shape': shape, 'pillar_color': pillar}


def _valid_looks():
    """Every (ball_a, ball_b) ordered pair that passes the rule with at least one pillar, and those pillars."""
    looks = []
    for ball_a in BALL_COLORS:
        for ball_b in BALL_COLORS:
            if ball_a == ball_b or distance(BALL_COLORS[ball_a], BALL_COLORS[ball_b]) < MIN_BALL_BALL:
                continue
            pillars = [name for name in PILLAR_COLORS if look_problem(ball_a, ball_b, name) is None]
            if pillars:
                looks.append((ball_a, ball_b, pillars))
    return looks


VALID_LOOKS = _valid_looks()


def resolve_objects(objects, attempt_seed, ordinal):
    """The look one question set uses, as recorded in its parameters, or None for the classic look.

    objects must be canonical (see normalize_objects). A varied look is drawn from
    default_rng([attempt_seed, ordinal, VARIED_STREAM]): radius uniform 26-36 mm (kept to 0.1 mm), then a
    ball pair uniformly from the pairs that pass the rule, a pillar shape, and a pillar colour that passes
    the rule against both balls.
    """
    if objects is None:
        return None
    if objects == 'varied':
        rng = np.random.default_rng([attempt_seed, ordinal, VARIED_STREAM])
        radius_m = round(float(rng.uniform(*RADIUS_MM)) / 1000, 4)
        ball_a, ball_b, pillars = VALID_LOOKS[int(rng.integers(len(VALID_LOOKS)))]
        shape = PILLAR_SHAPES[int(rng.integers(len(PILLAR_SHAPES)))]
        pillar = pillars[int(rng.integers(len(pillars)))]
        return {'style': 'varied', 'ball_radius_m': radius_m, 'ball_colors': {'A': ball_a, 'B': ball_b},
                'pillar_shape': shape, 'pillar_color': pillar}
    return {'style': 'custom', 'ball_radius_m': round(objects['ball_radius_mm'] / 1000, 7),
            'ball_colors': {'A': objects['ball_a'], 'B': objects['ball_b']},
            'pillar_shape': objects['pillar_shape'], 'pillar_color': objects['pillar_color']}


def to_hex(rgb):
    return '#%02x%02x%02x' % tuple(round(value * 255) for value in rgb)


def listing():
    """Everything a form needs to offer the option: palettes as hex, limits, the rule, and the classic look."""
    return {'styles': list(STYLES),
            'balls': {name: to_hex(rgb) for name, rgb in BALL_COLORS.items()},
            'pillars': {name: to_hex(rgb) for name, rgb in PILLAR_COLORS.items()},
            'radius_mm': list(RADIUS_MM), 'shapes': list(PILLAR_SHAPES),
            'rules': {'ball_ball': MIN_BALL_BALL, 'ball_pillar': MIN_BALL_PILLAR},
            'classic': dict(CLASSIC)}
