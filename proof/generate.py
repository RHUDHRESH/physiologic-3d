"""Generate checked v2 scenes without accessing the legacy dataset or VLM files."""

import argparse
from collections import Counter
from numbers import Integral
from copy import deepcopy
from dataclasses import dataclass
import hashlib
import json
from math import ceil
from pathlib import Path

import numpy as np
from PIL import Image

from . import optical, scenes
from .objects import normalize_objects, resolve_objects

ROUTES = ('wrist_horizontal_order', 'world_height_order')
VARIANTS = ('base', 'critical_flip', 'nuisance_keep')
CHOICES = ('A', 'B', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE')
GRID_SENTENCE = 'The tabletop displays a calibrated 2 cm square grid. '
NAMES_SENTENCE = 'Marker A is the {a} sphere and marker B is the {b} sphere. '
ASKS = {
    ROUTES[0]: 'Which marker center is farther right along the horizontal axis of the wrist camera coordinate frame? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.',
    ROUTES[1]: 'Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.',
}
PREFIX = GRID_SENTENCE + NAMES_SENTENCE.format(a='orange', b='teal')
QUESTIONS = {route: PREFIX + ask for route, ask in ASKS.items()}
PROCESS = {
    ROUTES[0]: 'Return the label A or B of the marker whose center is higher along world +Z as a JSON string.',
    ROUTES[1]: 'Return the label A or B of the marker whose center has the larger world +X coordinate as a JSON string.',
}


@dataclass
class SceneCase:
    task: dict
    capture: dict
    blueprint: Image.Image
    alternative: dict | None = None
    alternative_blueprint: Image.Image | None = None


TIERS = (1, 2, 3, 4, 5)
REJECTION_REASONS = {
    'physical_label_or_margin_failed': 'too close to call in the physics check',
    'unstable_settle': 'balls did not settle on their stands',
    'native_optical_verdict_or_margin_failed': 'camera reading disagreed or was too close to call',
    'native_visibility_floor_failed': 'ball not visible enough',
    'native_process_state_disagreement': 'depth reading disagreed with the physics',
    'occluded_alternative_not_observationally_equivalent': 'hidden ball was not fully hidden',
    'occluded_blueprint_leaks': 'blueprint gave the hidden ball away',
    'matched_triplet_label_failed': 'the flip edit did not reverse the answer',
    'nuisance_edit_changed_native_geometry': 'the lighting edit changed the geometry',
    'nuisance_edit_not_rgb_only': 'the lighting edit was not a pure lighting change',
    'critical_edit_not_visible_in_both_modalities': 'the flip edit was not visible in both pictures',
}


def tier_for(ordinal, tier=None):
    """Difficulty tier: cycles 1-5 with the scene ordinal unless a fixed tier is given."""
    return ordinal % 5 + 1 if tier is None else tier


def height_gap_m(tier):
    """Vertical distance between the two pedestal tops (and so the ball centers) in meters."""
    return .105-.014*(tier-1)


def wrist_turn_deg(tier):
    """Absolute azimuth of the wrist camera for the left-right question, in degrees."""
    return 43.-4*(tier-1)


def default_occluded(triplets):
    return ceil(triplets/3)


def question_for(route, look=None):
    """Question text for a route; a non-classic look names its own ball colours in the same template."""
    if look is None:
        return QUESTIONS[route]
    names = look['ball_colors']
    return GRID_SENTENCE + NAMES_SENTENCE.format(a=names['A'], b=names['B']) + ASKS[route]


def normalize_recipe(triplets, routes=None, tier=None, occluded=None, *, objects=None):
    """Validate the optional recipe controls and return (routes, tier, occluded) in canonical form.

    routes: None (both skills, alternating wrist then height), one route name, or a sequence of
            distinct route names; triplet i uses routes[i % len(routes)].
    tier:   None (cycle 1-5 by scene ordinal) or a fixed integer 1-5.
    occluded: None (ceil(triplets / 3)) or a nonnegative integer count of hidden-ball puzzles.
    objects: None or "classic", "varied", or a custom look (see proof.objects). It is checked here
             (TypeError / ValueError) but not returned; proof.objects.normalize_objects gives its canonical form.
    """
    normalize_objects(objects)
    if routes is None:
        routes = ROUTES
    elif isinstance(routes, str):
        routes = (routes,)
    try:
        routes = tuple(routes)
    except TypeError:
        raise TypeError('routes must be a route name or a sequence of route names') from None
    if not routes:
        raise ValueError('routes must name at least one route')
    unknown = [route for route in routes if route not in ROUTES]
    if unknown:
        raise ValueError(f'unknown route(s) {unknown}; choose from {list(ROUTES)}')
    if len(set(routes)) != len(routes):
        raise ValueError('routes must not repeat a route')
    if tier is not None:
        if isinstance(tier, bool) or not isinstance(tier, Integral):
            raise TypeError('tier must be None or an integer from 1 to 5')
        if tier not in TIERS:
            raise ValueError('tier must be None or an integer from 1 to 5')
        tier = int(tier)
    if occluded is None:
        occluded = default_occluded(triplets)
    elif isinstance(occluded, bool) or not isinstance(occluded, Integral):
        raise TypeError('occluded must be None or a nonnegative integer')
    elif occluded < 0:
        raise ValueError('occluded must be nonnegative')
    return routes, tier, int(occluded)


def is_default_recipe(triplets, routes, tier, occluded, objects=None):
    return (tuple(routes) == ROUTES and tier is None and occluded == default_occluded(triplets)
            and normalize_objects(objects) is None)


def make_parameters(seed, ordinal, route, tier=None):
    rng = np.random.default_rng([seed, ordinal, ROUTES.index(route)])
    tier = tier_for(ordinal, tier)
    x_a = rng.uniform(.11,.145)
    x_b = rng.uniform(-.145,-.11)
    if (ordinal//2) % 2:
        x_a,x_b = -x_a,-x_b
    y = rng.uniform(.007,.031, size=2) * rng.choice([-1,1])
    y[0] *= -1
    high_a = (ordinal//2 + int(route == ROUTES[1])) % 2 == 0
    gap = height_gap_m(tier)
    height_a = .12+gap if high_a else .12-gap
    yaw = wrist_turn_deg(tier) * (-1 if (ordinal//4)%2 else 1)
    return {'xy': {'A': [float(x_a),float(y[0])], 'B': [float(x_b),float(y[1])]},
            'height': {'A': height_a, 'B': .12},
            'wrist_azimuth_deg': yaw if route == ROUTES[0] else -56.,
            'light_position': [-.33,-.28,.72], 'occluded': False}


def physical(route, params, choices):
    model, state = {}, {}
    labels, centers, margins, camera = {}, {}, {}, {}
    for dt in (.002,.001):
        key = str(dt)
        model[key] = scenes.model_for(params, dt)
        state[key] = scenes.settle(model[key])
        centers[key] = scenes.center_measurements(model[key], state[key])
        camera[key] = scenes.camera_metadata(model[key], state[key], 'wrist')
        difference = scenes.difference(route, centers[key], np.array(camera[key]['world_from_optical']))
        labels[key] = optical.answer_from_difference(difference, choices)
        margins[key] = abs(difference)
    if len(set(labels.values())) != 1 or min(margins.values()) < .025:
        raise ValueError('physical_label_or_margin_failed')
    m, d = model['0.002'], state['0.002']
    # Require actual support and a stationary endpoint, not a merely initial pose comparison.
    if d.ncon < 2 or np.max(np.abs(d.qvel)) > .003:
        raise ValueError('unstable_settle')
    metadata = {'labels_by_dt': labels, 'margin_m': float(min(margins.values())),
                'margins_by_dt_m': margins, 'gravity_m_s2': m.opt.gravity.tolist(), 'settled_contact_count': int(d.ncon),
                'run': {'coarse_dt_s': .002, 'fine_dt_s': .001, 'duration_s': .2, 'steps': {'0.002': 100, '0.001': 200}},
                'centers_by_dt_m': {dt: {tag: values.tolist() for tag,values in coords.items()} for dt, coords in centers.items()}}
    return m,d,camera['0.002'],centers['0.002'],metadata


def digest_image(image):
    return hashlib.sha256(np.asarray(image).tobytes()).hexdigest()


def nuisance_or_critical(route, params, variant):
    result = deepcopy(params)
    if variant == 'critical_flip':
        if route == ROUTES[0]:
            result['wrist_azimuth_deg'] *= -1
        else:
            result['height']['A'] = 2*result['height']['B'] - result['height']['A']
    elif variant == 'nuisance_keep':
        result['light_position'] = [.31,.25,.67]
    return result


def make_case(seed, ordinal, route, choices, params, variant, triplet_id, tier=None):
    model, state, camera, centers, proof = physical(route, params, choices)
    target_ids = {tag: int(model.geom('marker_'+tag).id) for tag in optical.COLORS}
    capture, references = scenes.capture(model, state, target_ids)
    hidden = variant == 'unanswerable_occluded'
    optical_route = 'occluded_world_height_order' if hidden else route
    pixel = optical.reconstruct(capture, optical_route, target_ids, choices, params.get('objects'))
    answer = choices.index('CANNOT_DETERMINE') if hidden else proof['labels_by_dt']['0.002']
    if pixel['answer_index'] != answer or (not hidden and (pixel['margin_px'] < 12 or pixel['margin_m'] < .024)):
        raise ValueError('native_optical_verdict_or_margin_failed')
    for view in optical.VIEWS:
        for tag in target_ids:
            if hidden and tag == 'A':
                continue
            exposed = pixel['visible_pixels'][view][tag]
            if exposed < 250 or references[view][tag] < 1 or exposed/references[view][tag] < .25:
                raise ValueError('native_visibility_floor_failed')
    blueprint = scenes.blueprint(params, centers, camera)
    alt = None
    alternate_blueprint = None
    if hidden:
        changed = nuisance_or_critical(route, params, 'critical_flip')
        mm, dd, other_camera, other_centers, other_proof = physical(route, changed, choices)
        alt, _ = scenes.capture(mm, dd, target_ids, reference=False)
        other_answer = other_proof['labels_by_dt']['0.002']
        if other_answer == proof['labels_by_dt']['0.002'] or not all(np.array_equal(a,b) for view in optical.VIEWS for a,b in zip(capture[view][:3],alt[view][:3])):
            raise ValueError('occluded_alternative_not_observationally_equivalent')
        alternate_blueprint = scenes.blueprint(changed, other_centers, other_camera)
        if digest_image(blueprint) != digest_image(alternate_blueprint):
            raise ValueError('occluded_blueprint_leaks')
        proof['occlusion_equivalence'] = {'alternate_params': changed, 'alternate_labels_by_dt': other_proof['labels_by_dt'],
                                          'alternate_centers_by_dt_m': other_proof['centers_by_dt_m'], 'native_arrays_match': True,
                                          'blueprint_pixels_match': True}
    shortcut, mirror = None, None
    if not hidden:
        exo = pixel['observed_xy_px']['exo']
        heuristic = exo['A'][0]-exo['B'][0] if route == ROUTES[0] else exo['B'][1]-exo['A'][1]
        if heuristic != 0:
            candidate = optical.answer_from_difference(heuristic, choices)
            if candidate != answer:
                shortcut = candidate
        if route == ROUTES[0]:
            mirror = choices.index('B' if choices[answer]=='A' else 'A')
    process_state = None
    if not hidden:
        axis = 2 if route == ROUTES[0] else 0
        process_state = 'A' if centers['A'][axis] > centers['B'][axis] else 'B'
        reconstructed = pixel['centers']['exo']
        from_depth = 'A' if reconstructed['A']['world_m'][axis] > reconstructed['B']['world_m'][axis] else 'B'
        if process_state != from_depth:
            raise ValueError('native_process_state_disagreement')
    proof.update({'route': optical_route, 'target_ids': target_ids, 'pixel_answer_index': pixel['answer_index'],
                  'margin_px': pixel['margin_px'], 'pixel_margin_m': pixel['margin_m'], 'reference_pixels': references,
                  'visible_pixels': pixel['visible_pixels'], 'parameters': params, 'optical_centers': pixel['centers'],
                  'shortcut_rule': 'exo_centroid_x_right' if route == ROUTES[0] else 'exo_centroid_y_up',
                  'mirror_rule': 'reverse_wrist_right_left' if route == ROUTES[0] else None})
    case_id = f'{triplet_id}-{variant}' if triplet_id else f'occluded-{ordinal:03d}'
    task = {'case_id':case_id,'triplet_id':triplet_id,'variant':variant,'question':question_for(route, params.get('objects')),
            'choices':choices,'answer_index':answer,'seed':seed,'pillar_id':1,'difficulty_level':tier_for(ordinal, tier),
            'called_shot_2d_shortcut': shortcut,'called_shot_chiral_mirror':mirror,
            'process_state':process_state, 'process_state_query': PROCESS[route] + ' Use "unobservable" if the evidence is missing.',
            'process_state_options': ['A','B','unobservable'], 'proof':proof}
    return SceneCase(task, capture, blueprint, alt, alternate_blueprint)


def write_json(path, data):
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True, allow_nan=False) + '\n')


def write_sensors(directory, capture):
    for view, (rgb, seg, depth, camera) in capture.items():
        target = directory / view
        target.mkdir(parents=True)
        Image.fromarray(rgb).save(target/'rgb.png')
        np.save(target/'seg_id.npy', seg, allow_pickle=False)
        np.save(target/'depth.npy', depth, allow_pickle=False)
        write_json(target/'camera.json', camera)


def save_case(root, case):
    directory = root/case.task['case_id']
    directory.mkdir()
    write_json(directory/'task.json', case.task)
    write_sensors(directory/'sensor', case.capture)
    scenes.rgb_pair(case.capture).save(directory/'view_3d_multiview.png')
    case.blueprint.save(directory/'view_2d_blueprint.png')
    if case.alternative is not None:
        write_sensors(directory/'verification'/'alternative_sensor', case.alternative)
        case.alternative_blueprint.save(directory/'verification'/'alternative_blueprint.png')
    checked = optical.reconstruct_case(directory)
    if checked['answer_index'] != case.task['answer_index']:
        raise RuntimeError('saved_native_verdict_disagrees')
    return case.task['case_id']


def validate_triplet(cases):
    a,b,c = cases
    assert all(v.task['question']==a.task['question'] and v.task['choices']==a.task['choices'] for v in cases)
    if a.task['answer_index']==b.task['answer_index'] or a.task['answer_index']!=c.task['answer_index']:
        raise ValueError('matched_triplet_label_failed')
    if not all(np.array_equal(a.capture[v][i], c.capture[v][i]) for v in optical.VIEWS for i in (1,2)):
        raise ValueError('nuisance_edit_changed_native_geometry')
    if np.array_equal(a.capture['wrist'][0], c.capture['wrist'][0]) or digest_image(a.blueprint) != digest_image(c.blueprint):
        raise ValueError('nuisance_edit_not_rgb_only')
    if np.array_equal(a.capture['wrist'][0], b.capture['wrist'][0]) or digest_image(a.blueprint)==digest_image(b.blueprint):
        raise ValueError('critical_edit_not_visible_in_both_modalities')


def case_parameters(params, *, tier, attempt, attempt_seed, ordinal, route):
    """Flat, JSON-ready record of the physical knobs used to build one accepted case.

    Only a non-classic look adds an 'objects' entry, so classic records are unchanged.
    """
    record = {'tier': tier, 'attempt': attempt, 'attempt_seed': attempt_seed, 'ordinal': ordinal, 'route': route,
              'xy_m': deepcopy(params['xy']), 'pedestal_height_m': deepcopy(params['height']),
              'height_gap_m': abs(params['height']['A'] - params['height']['B']),
              'wrist_azimuth_deg': params['wrist_azimuth_deg'], 'light_position_m': list(params['light_position']),
              'occluded': bool(params['occluded'])}
    if params.get('objects') is not None:
        record['objects'] = deepcopy(params['objects'])
    return record


def with_look(params, objects, attempt_seed, ordinal):
    """Attach the question set's look to its parameters; the classic look attaches nothing."""
    look = resolve_objects(objects, attempt_seed, ordinal)
    if look is not None:
        params['objects'] = look
    return params


def reason_of(key):
    return key.split(':', 1)[1] if ':' in key else key


def summarize_rejections(errors):
    by_reason = Counter()
    for key, count in errors.items():
        by_reason[reason_of(key)] += count
    return {'total': sum(errors.values()), 'by_route_and_reason': dict(errors), 'by_reason': dict(by_reason),
            'descriptions': {reason: REJECTION_REASONS.get(reason, reason) for reason in by_reason}}


def build_pack(output, seed, triplets, *, routes=None, tier=None, occluded=None, objects=None):
    """Generate a checked pack and return (case_ids, generation log).

    The generation log records the recipe, every rejected attempt with its reason, the
    attempts used per triplet and per hidden-ball puzzle, and the physical parameters of
    every accepted case. With the default recipe the files written are byte-identical to
    the generator before these controls existed (scripts/check_default_identity.py).
    objects picks the ball and pillar look (proof.objects); a varied or custom look is shared by the
    three versions of a question set and by a hidden-ball puzzle's alternative world.
    """
    if seed < 0 or triplets < 1:
        raise ValueError('seed must be nonnegative and triplets must be positive')
    routes, tier, occluded = normalize_recipe(triplets, routes, tier, occluded, objects=objects)
    objects = normalize_objects(objects)
    output = Path(output)
    output.mkdir(parents=True,exist_ok=True)
    if any(output.iterdir()):
        raise ValueError('choose an empty output directory')
    case_ids, counts, answers, route_counts, errors = [], Counter(), Counter(), Counter(), Counter()
    attempt_log = {'triplets': [], 'occluded': []}
    parameters = {}
    for group in range(triplets):
        route = routes[group % len(routes)]
        triplet_id = f'triplet-{group:03d}'
        rejected = []
        for attempt in range(24):
            ordinal = group + attempt * 10
            attempt_seed = seed + group + 200000 + 4001*attempt
            rng = np.random.default_rng([attempt_seed,ordinal,1231])
            choices = rng.permutation(CHOICES).tolist()
            params = with_look(make_parameters(attempt_seed, ordinal, route, tier), objects, attempt_seed, ordinal)
            try:
                cases = [make_case(attempt_seed, ordinal, route, choices, nuisance_or_critical(route,params,v), v,
                                   triplet_id, tier) for v in VARIANTS]
                validate_triplet(cases)
                break
            except ValueError as err:
                errors[f'{route}:{err}'] += 1
                rejected.append({'attempt': attempt+1, 'reason': str(err)})
        else:
            raise RuntimeError(f'could not accept {triplet_id}: {errors}')
        for case in cases:
            case_ids.append(save_case(output,case))
            answers[case.task['choices'][case.task['answer_index']]] += 1
            parameters[case.task['case_id']] = case_parameters(
                case.task['proof']['parameters'], tier=case.task['difficulty_level'], attempt=attempt+1,
                attempt_seed=attempt_seed, ordinal=ordinal, route=route) | {'variant': case.task['variant'],
                                                                            'triplet_id': triplet_id}
        route_counts[route] += 3
        counts['accepted_triplets'] += 1
        counts['triplet_attempts'] += attempt+1
        attempt_log['triplets'].append({'triplet_id': triplet_id, 'route': route, 'attempts': attempt+1,
                                        'tier': tier_for(ordinal, tier), 'rejected': rejected})
        print(f'{triplet_id}: {route} / accepted attempt {attempt+1}', flush=True)
    for group in range(occluded):
        rejected = []
        for attempt in range(24):
            ordinal = group + attempt*10
            attempt_seed = seed + group + 400000 + 4001*attempt
            rng = np.random.default_rng([attempt_seed,ordinal,3021])
            choices = rng.permutation(CHOICES).tolist()
            params = with_look(make_parameters(attempt_seed, ordinal, ROUTES[1], tier), objects, attempt_seed, ordinal)
            params['occluded'] = True
            try:
                scene = make_case(attempt_seed, ordinal, ROUTES[1], choices, params, 'unanswerable_occluded', None, tier)
                break
            except ValueError as err:
                errors[f'occluded:{err}'] += 1
                rejected.append({'attempt': attempt+1, 'reason': str(err)})
        else:
            raise RuntimeError(f'could not accept occluded scene: {errors}')
        case_ids.append(save_case(output,scene))
        counts['accepted_occluded'] += 1
        counts['occluded_attempts'] += attempt+1
        answers['CANNOT_DETERMINE'] += 1
        route_counts['occluded_world_height_order'] += 1
        case_id = scene.task['case_id']
        parameters[case_id] = case_parameters(params, tier=scene.task['difficulty_level'], attempt=attempt+1,
                                              attempt_seed=attempt_seed, ordinal=ordinal, route=ROUTES[1]) | {
            'variant': 'unanswerable_occluded', 'triplet_id': None}
        attempt_log['occluded'].append({'case_id': case_id, 'route': ROUTES[1], 'attempts': attempt+1,
                                        'tier': tier_for(ordinal, tier), 'rejected': rejected})
        print(f'{case_id}: accepted attempt {attempt+1}',flush=True)
    for key in ('accepted_triplets', 'triplet_attempts', 'accepted_occluded', 'occluded_attempts'):
        # Explicit zeros (only possible with occluded=0) keep the manifest self-describing.
        # Default packs always have every tally above zero, so their bytes do not change.
        counts.setdefault(key, 0)
    recipe = {'seed': seed, 'triplets': triplets, 'routes': list(routes), 'tier': tier, 'occluded': occluded}
    if objects is not None:
        recipe['objects'] = deepcopy(objects)
    manifest = {'case_ids':case_ids,'counts':dict(counts),'routes':dict(route_counts),'rejections':dict(errors),
                'answer_counts':dict(answers),'seed':seed,'schema_version':1}
    if not is_default_recipe(triplets, routes, tier, occluded, objects):
        # Only non-default packs carry the recipe, so default packs stay byte-identical to earlier releases.
        manifest['recipe'] = recipe
    write_json(output/'manifest.json', manifest)
    attempts = {'triplets': attempt_log['triplets'], 'occluded': attempt_log['occluded'],
                'total': counts['triplet_attempts'] + counts['occluded_attempts'],
                'accepted': counts['accepted_triplets'] + counts['accepted_occluded']}
    generation = {'recipe': recipe, 'default_recipe': 'recipe' not in manifest,
                  'rejections': summarize_rejections(errors), 'attempts': attempts, 'parameters': parameters}
    return case_ids, generation


def generate(output, seed, triplets, *, routes=None, tier=None, occluded=None, objects=None, generation_log=None):
    """Generate a checked pack in an empty directory and return its case IDs.

    Optional recipe controls (defaults reproduce the original packs byte for byte):
      routes   which skills to test: None for both (alternating), a route name, or a list of names
      tier     None to cycle difficulty 1-5, or a fixed tier 1 (easiest) to 5 (hardest)
      occluded number of hidden-ball puzzles; None means ceil(triplets / 3)
      objects  ball and pillar look: None or "classic", "varied", or a custom dict (see proof.objects)
    generation_log: optional path for a JSON file with the rejection log, attempts and per-case
    parameters (see build_pack). Use build_pack to receive the same log as a dict.
    """
    case_ids, generation = build_pack(output, seed, triplets, routes=routes, tier=tier, occluded=occluded,
                                      objects=objects)
    if generation_log is not None:
        path = Path(generation_log)
        path.parent.mkdir(parents=True, exist_ok=True)
        write_json(path, generation)
    return case_ids


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--seed',type=int,default=42)
    parser.add_argument('--triplets',type=int,default=12)
    parser.add_argument('--routes', nargs='+', choices=ROUTES, metavar='ROUTE',
                        help=f'skills to test, in rotation order (default: both, {" then ".join(ROUTES)})')
    parser.add_argument('--tier', type=int, choices=TIERS,
                        help='fix the difficulty tier, 1 easiest to 5 hardest (default: cycle 1-5)')
    parser.add_argument('--occluded', type=int, metavar='N',
                        help='number of hidden-ball puzzles (default: ceil(triplets / 3))')
    parser.add_argument('--generation-log', type=Path, metavar='PATH',
                        help='write the rejection log, attempts and per-case parameters as JSON')
    args = parser.parse_args(argv)
    try:
        normalize_recipe(args.triplets, args.routes, args.tier, args.occluded)
    except (TypeError, ValueError) as error:
        parser.error(str(error))
    generate(args.output,args.seed,args.triplets, routes=args.routes, tier=args.tier, occluded=args.occluded,
             generation_log=args.generation_log)


if __name__ == '__main__':
    main()
