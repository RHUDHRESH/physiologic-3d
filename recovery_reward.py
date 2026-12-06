"""Local scoring for a prediction in signed world-frame millimeters."""

from collections.abc import Mapping
from math import hypot, isfinite
from numbers import Real

AXES_MM = ('dx_mm', 'dy_mm', 'dz_mm')


def vector_mm(values):
    if not isinstance(values, Mapping) or not all(key in values for key in AXES_MM):
        raise ValueError(f'Expected numeric fields {AXES_MM!r}.')
    coordinates = tuple(values[key] for key in AXES_MM)
    if not all(isinstance(value, Real) and not isinstance(value, bool) for value in coordinates):
        raise ValueError('Recovery components must be real numbers.')
    try:
        coordinates = tuple(map(float, coordinates))
    except OverflowError as exc:
        raise ValueError('Recovery components must fit finite float64.') from exc
    if not all(map(isfinite, coordinates)):
        raise ValueError('Recovery components must be finite.')
    return coordinates


def score_recovery(prediction, target, *, error_scale_mm=10.0):
    """Return None outside Pillar 4, else validity, Euclidean error and bounded reward.

    Invalid predictions get zero reward and have undefined error. The reward for
    valid predictions decays linearly from one to zero at `error_scale_mm`.
    Answer classification and numeric recovery are scored separately.
    """
    if not isfinite(error_scale_mm) or error_scale_mm <= 0:
        raise ValueError('error_scale_mm must be finite and positive.')
    if target['applicable'] is False:
        return None
    if target['applicable'] is not True:
        raise ValueError('Target applicability must be a boolean.')
    expected = vector_mm(target)
    try:
        estimated = vector_mm(prediction)
    except ValueError:
        return {'valid': False, 'error_mm': None, 'reward': 0.0}
    error = hypot(*(a - b for a, b in zip(estimated, expected)))
    if not isfinite(error):
        return {'valid': False, 'error_mm': None, 'reward': 0.0}
    return {'valid': True, 'error_mm': error, 'reward': max(0.0, 1.0 - error / error_scale_mm)}
