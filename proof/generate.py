"""Generate checked v2 scenes without accessing the legacy dataset or VLM files."""

import argparse
from collections import Counter
from copy import deepcopy
from dataclasses import dataclass
import hashlib
import json
from math import ceil
from pathlib import Path

import numpy as np
from PIL import Image

from . import optical, scenes

ROUTES = ('wrist_horizontal_order', 'world_height_order')
VARIANTS = ('base', 'critical_flip', 'nuisance_keep')
CHOICES = ('A', 'B', 'SAME_WITHIN_25_MM', 'CANNOT_DETERMINE')
PREFIX = ('The tabletop displays a calibrated 2 cm square grid. '
          'Marker A is the orange sphere and marker B is the teal sphere. ')
QUESTIONS = {
    ROUTES[0]: PREFIX + 'Which marker center is farther right along the horizontal axis of the wrist camera coordinate frame? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.',
    ROUTES[1]: PREFIX + 'Which marker center is higher along world +Z? Answer CANNOT_DETERMINE if a marker needed for the comparison is hidden.',
}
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


def make_parameters(seed, ordinal, route):
    rng = np.random.default_rng([seed, ordinal, ROUTES.index(route)])
    tier = ordinal % 5 + 1
    x_a = rng.uniform(.11,.145)
    x_b = rng.uniform(-.145,-.11)
    if (ordinal//2) % 2:
        x_a,x_b = -x_a,-x_b
    y = rng.uniform(.007,.031, size=2) * rng.choice([-1,1])
    y[0] *= -1
    high_a = (ordinal//2 + int(route == ROUTES[1])) % 2 == 0
    gap = .105-.014*(tier-1)
    height_a = .12+gap if high_a else .12-gap
    yaw = (43.-4*(tier-1)) * (-1 if (ordinal//4)%2 else 1)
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


def make_case(seed, ordinal, route, choices, params, variant, triplet_id):
    model, state, camera, centers, proof = physical(route, params, choices)
    target_ids = {tag: int(model.geom('marker_'+tag).id) for tag in optical.COLORS}
    capture, references = scenes.capture(model, state, target_ids)
    hidden = variant == 'unanswerable_occluded'
    optical_route = 'occluded_world_height_order' if hidden else route
    pixel = optical.reconstruct(capture, optical_route, target_ids, choices)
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
    task = {'case_id':case_id,'triplet_id':triplet_id,'variant':variant,'question':QUESTIONS[route],
            'choices':choices,'answer_index':answer,'seed':seed,'pillar_id':1,'difficulty_level':ordinal%5+1,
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


def generate(output, seed, triplets):
    if seed < 0 or triplets < 1:
        raise ValueError('seed must be nonnegative and triplets must be positive')
    output = Path(output)
    output.mkdir(parents=True,exist_ok=True)
    if any(output.iterdir()):
        raise ValueError('choose an empty output directory')
    case_ids, counts, answers, routes, errors = [], Counter(), Counter(), Counter(), Counter()
    for group in range(triplets):
        route = ROUTES[group % len(ROUTES)]
        for attempt in range(24):
            ordinal = group + attempt * 10
            attempt_seed = seed + group + 200000 + 4001*attempt
            rng = np.random.default_rng([attempt_seed,ordinal,1231])
            choices = rng.permutation(CHOICES).tolist()
            params = make_parameters(attempt_seed, ordinal, route)
            triplet_id = f'triplet-{group:03d}'
            try:
                cases = [make_case(attempt_seed, ordinal, route, choices, nuisance_or_critical(route,params,v), v, triplet_id) for v in VARIANTS]
                validate_triplet(cases)
                break
            except ValueError as err:
                errors[f'{route}:{err}'] += 1
        else:
            raise RuntimeError(f'could not accept {triplet_id}: {errors}')
        for case in cases:
            case_ids.append(save_case(output,case))
            answers[case.task['choices'][case.task['answer_index']]] += 1
        routes[route] += 3
        counts['accepted_triplets'] += 1
        counts['triplet_attempts'] += attempt+1
        print(f'{triplet_id}: {route} / accepted attempt {attempt+1}', flush=True)
    for group in range(ceil(triplets/3)):
        for attempt in range(24):
            ordinal = group + attempt*10
            attempt_seed = seed + group + 400000 + 4001*attempt
            rng = np.random.default_rng([attempt_seed,ordinal,3021])
            choices = rng.permutation(CHOICES).tolist()
            params = make_parameters(attempt_seed, ordinal, ROUTES[1])
            params['occluded'] = True
            try:
                scene = make_case(attempt_seed, ordinal, ROUTES[1], choices, params, 'unanswerable_occluded', None)
                break
            except ValueError as err:
                errors[f'occluded:{err}'] += 1
        else:
            raise RuntimeError(f'could not accept occluded scene: {errors}')
        case_ids.append(save_case(output,scene))
        counts['accepted_occluded'] += 1
        counts['occluded_attempts'] += attempt+1
        answers['CANNOT_DETERMINE'] += 1
        routes['occluded_world_height_order'] += 1
        print(f'{scene.task["case_id"]}: accepted attempt {attempt+1}',flush=True)
    write_json(output/'manifest.json', {'case_ids':case_ids,'counts':dict(counts),'routes':dict(routes),'rejections':dict(errors),
                                        'answer_counts':dict(answers),'seed':seed,'schema_version':1})
    return case_ids


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--seed',type=int,default=42)
    parser.add_argument('--triplets',type=int,default=12)
    args = parser.parse_args()
    generate(args.output,args.seed,args.triplets)


if __name__ == '__main__':
    main()
