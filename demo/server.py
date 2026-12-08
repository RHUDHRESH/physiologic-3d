"""Serve a bounded, same-origin demo of the actual PhysioLogic proof factory."""

from base64 import b64encode
from collections import OrderedDict
from copy import deepcopy
import json
import logging
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Lock
from time import perf_counter
from typing import Annotated, Any, Literal

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, StrictBool, ValidationError, field_validator

from proof import scenes, sensor_views
from proof.generate import ROUTES, VARIANTS, build_pack, default_occluded, generate, height_gap_m, wrist_turn_deg
from proof.objects import listing as object_listing, normalize_objects
from validator.gates import validate_pack
from validator.mutation_audit import run_mutations

STATIC = Path(__file__).resolve().with_name('static')
MAX_REQUEST_BYTES = 1_024
RUN_LOCK = Lock()
CACHE_LOCK = Lock()
RESULT_CACHE = OrderedDict()
MAX_CACHE_ENTRIES = 16
LOGGER = logging.getLogger('uvicorn.error')
NOTES = {
    'base': 'Reference geometry before an edit.',
    'critical_flip': 'A physical parameter changed. The correct answer must reverse.',
    'nuisance_keep': 'Only the lighting changed. The correct answer must stay the same.',
    'unanswerable_occluded': 'The checker compares a second physical scene with a different hidden answer. Both produce the same public views.',
}


class RunInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    seed: Annotated[int, Field(strict=True, ge=0, le=999_999)]
    audit: StrictBool = False


Route = Literal['wrist_horizontal_order', 'world_height_order']


class FactoryInput(BaseModel):
    """One factory recipe. Every field is optional except seed; omitted fields keep the original behavior."""
    model_config = ConfigDict(extra='forbid')
    seed: Annotated[int, Field(strict=True, ge=0, le=999_999)]
    triplets: Annotated[int, Field(strict=True, ge=1, le=4)] = 2
    audit: StrictBool = False
    include_images: StrictBool = True
    # Small depth, segmentation and checker pictures per camera, plus what each edit changed. Off by default.
    include_sensors: StrictBool = False
    # Skills to test, in rotation order: triplet i asks routes[i % len(routes)].
    routes: Annotated[list[Route], Field(min_length=1, max_length=2)] = list(ROUTES)
    # None cycles difficulty 1-5 across scenes; 1 (easiest) to 5 (hardest) fixes it.
    tier: Annotated[int, Field(strict=True, ge=1, le=5)] | None = None
    # Hidden-ball puzzles; None means one per three triplets, rounded up.
    occluded: Annotated[int, Field(strict=True, ge=0, le=4)] | None = None
    # Ball and pillar look: None or "classic" (original), "varied" (new look per question set) or
    # {"style": "custom", ...}; see proof/objects.py and GET /api/objects. Stored in canonical form.
    objects: Any = None

    @field_validator('routes')
    @classmethod
    def distinct_routes(cls, routes):
        if len(set(routes)) != len(routes):
            raise ValueError('routes must not repeat a route')
        return routes

    @field_validator('objects')
    @classmethod
    def known_look(cls, objects):
        try:
            return normalize_objects(objects)
        except TypeError as error:  # pydantic only turns ValueError into a validation error
            raise ValueError(str(error)) from None

    def recipe(self):
        """Canonical recipe: equal recipes compare equal, so they share one cache entry.

        The classic look adds no 'objects' entry, so classic recipes are unchanged.
        """
        occluded = default_occluded(self.triplets) if self.occluded is None else self.occluded
        recipe = {'seed': self.seed, 'triplets': self.triplets, 'routes': list(self.routes), 'tier': self.tier,
                  'occluded': occluded}
        if self.objects is not None:
            recipe['objects'] = deepcopy(self.objects)
        return recipe


CORS_ORIGINS = [
    'https://physiologic-3d.vercel.app',
    'https://rhudhresh.github.io',
    'http://127.0.0.1:8080',
    'http://localhost:8080',
    'http://127.0.0.1:3000',
    'http://localhost:3000',
]
if os.environ.get('PHYSIOLOGIC_CORS_ORIGIN'):
    CORS_ORIGINS.append(os.environ['PHYSIOLOGIC_CORS_ORIGIN'].strip())

app = FastAPI(title='PhysioLogic-3D demo', docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=r'^https://physiologic-3d-[a-z0-9-]+\.vercel\.app$',
    allow_methods=['GET', 'POST', 'OPTIONS'],
    allow_headers=['Content-Type'],
)
app.mount('/static', StaticFiles(directory=STATIC, check_dir=False), name='static')


@app.middleware('http')
async def response_headers(request, call_next):
    response = await call_next(request)
    response.headers['Content-Security-Policy'] = (
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
        "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    )
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['Cache-Control'] = 'no-store'
    return response


@app.get('/')
def index():
    return FileResponse(STATIC / 'index.html', media_type='text/html')


@app.get('/showcase')
def showcase():
    path = STATIC / 'showcase.html'
    if not path.is_file():
        raise HTTPException(503, 'The presentation is not ready.')
    return FileResponse(path, media_type='text/html')


@app.get('/health')
def health():
    if not all((STATIC / name).is_file() for name in ('index.html', 'app.js', 'style.css')):
        raise HTTPException(503, 'Demo interface is not ready.')
    return {'status': 'ok'}


@app.get('/api/objects')
def object_palettes():
    """Ball and pillar palettes (hex), radius range, shapes, the tell-apart rule and the classic look."""
    return object_listing()


def png_uri(path):
    return 'data:image/png;base64,' + b64encode(path.read_bytes()).decode('ascii')


def public_case(root, case_id, measured):
    folder = root / case_id
    task = json.loads((folder / 'task.json').read_text(encoding='utf-8'))
    choices = task['choices']
    margin_m = measured.get('optical_metric_margin_m')
    measurements = {'visible_pixels': measured.get('visible_pixels', {}),
                    'margin_mm': round(margin_m * 1_000, 2) if margin_m is not None else None,
                    'margin_px': measured.get('native_pixel_margin_px')}
    return {'id': task['case_id'], 'variant': task['variant'], 'question': task['question'],
            'choices': choices, 'answer': choices[task['answer_index']],
            'notes': NOTES[task['variant']], 'camera': png_uri(folder / 'view_3d_multiview.png'),
            'blueprint': png_uri(folder / 'view_2d_blueprint.png'), 'measurements': measurements}


def run_proof(spec):
    if not RUN_LOCK.acquire(blocking=False):
        raise HTTPException(429, 'The renderer is busy. Wait a few seconds and try again.',
                            headers={'Retry-After': '3'})
    try:
        started = perf_counter()
        with TemporaryDirectory(prefix='physiologic-demo-') as work:
            root = Path(work)
            # Every request generates and re-reads the artifacts from disk. No archived answer fallbacks.
            case_ids = generate(root, spec.seed, 1)
            if len(case_ids) != 4:
                raise ValueError('The live pack must contain a full triplet and one occlusion case')
            checked = validate_pack(root)
            summary = {'passed': checked['passed'], 'cases': checked['n_cases'], 'gates': checked['gates'],
                       'elapsed_seconds': round(perf_counter() - started, 3)}
            mutation = None
            if spec.audit and checked['passed']:
                audit = run_mutations(root)
                mutation = {key: audit[key] for key in ('passed', 'killed', 'executed', 'total')}
                mutation['mutations'] = [{key: row[key] for key in ('mutant', 'killed', 'expected_gate')}
                                         for row in audit['mutations']]
                mutation['elapsed_seconds'] = round(perf_counter() - started, 3) - summary['elapsed_seconds']
            cases = [public_case(root, case_id, checked['measurements'].get(case_id, {})) for case_id in case_ids]
            LOGGER.info('proof seed=%d cases=%d gates_pass=%s mutations_killed=%s total_seconds=%.3f',
                        spec.seed, len(cases), checked['passed'], mutation and mutation['killed'],
                        perf_counter() - started)
            return {'seed': spec.seed, 'cases': cases, 'summary': summary, 'mutation': mutation}
    except Exception as error:
        LOGGER.exception('Proof run failed (seed=%d)', spec.seed)
        raise HTTPException(503, 'The server could not generate and check this seed. Try another seed.') from error
    finally:
        RUN_LOCK.release()


def _cache_get(key):
    with CACHE_LOCK:
        if key in RESULT_CACHE:
            RESULT_CACHE.move_to_end(key)
            return RESULT_CACHE[key]
    return None


def _cache_put(key, value):
    with CACHE_LOCK:
        RESULT_CACHE[key] = value
        RESULT_CACHE.move_to_end(key)
        while len(RESULT_CACHE) > MAX_CACHE_ENTRIES:
            RESULT_CACHE.popitem(last=False)


TIER_GUIDE = {tier: {'height_gap_mm': round(height_gap_m(tier) * 1_000, 3), 'wrist_turn_deg': wrist_turn_deg(tier)}
              for tier in range(1, 6)}


def public_generation(generation, case_ids):
    """Rejection log, attempts and per-case physical parameters, in the order cases were written."""
    return {'recipe': generation['recipe'], 'default_recipe': generation['default_recipe'],
            'rejections': generation['rejections'], 'attempts': generation['attempts'],
            'parameters': {case_id: generation['parameters'][case_id] for case_id in case_ids},
            'tier_guide': TIER_GUIDE}


def sensor_summary(root, case_ids):
    """Pixels each edit changed per camera (the checker needs 0 depth and 0 segmentation changes for a
    lighting edit), and for hidden-ball puzzles how many pixels differ from the second world (must be 0)."""
    triplets, hidden = {}, {}
    for case_id in case_ids:
        if case_id.endswith('-base'):
            triplet_id = case_id[:-len('-base')]
            triplets[triplet_id] = sensor_views.triplet_change_counts({v: root / f'{triplet_id}-{v}' for v in VARIANTS})
        elif case_id.startswith('occluded-'):
            hidden[case_id] = sensor_views.hidden_world_match(root / case_id)
    return {'pixels_per_picture': 512 * 512, 'triplet_changes': triplets, 'hidden_world_differing_pixels': hidden}


def look_key(objects):
    """Hashable form of a canonical objects value for the result cache."""
    return tuple(sorted(objects.items())) if isinstance(objects, dict) else objects


def run_factory(spec: FactoryInput):
    recipe = spec.recipe()
    cache_key = ('factory', spec.seed, spec.triplets, spec.audit, spec.include_images, spec.include_sensors,
                 tuple(recipe['routes']), recipe['tier'], recipe['occluded'], look_key(recipe.get('objects')))
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    if not RUN_LOCK.acquire(timeout=20.0):
        raise HTTPException(429, 'The renderer is busy. Wait a few seconds and try again.',
                            headers={'Retry-After': '3'})
    try:
        started = perf_counter()
        with TemporaryDirectory(prefix='physiologic-factory-') as work:
            root = Path(work)
            case_ids, generation = build_pack(root, spec.seed, spec.triplets, routes=recipe['routes'],
                                              tier=recipe['tier'], occluded=recipe['occluded'],
                                              objects=recipe.get('objects'))
            checked = validate_pack(root)
            summary = {'passed': checked['passed'], 'cases': checked['n_cases'], 'gates': checked['gates'],
                       'elapsed_seconds': round(perf_counter() - started, 3)}
            mutation = None
            if spec.audit and checked['passed']:
                audit = run_mutations(root)
                mutation = {key: audit[key] for key in ('passed', 'killed', 'executed', 'total')}
                mutation['mutations'] = [{key: row[key] for key in ('mutant', 'killed', 'expected_gate', 'observed_gate')}
                                         for row in audit['mutations']]
                mutation['elapsed_seconds'] = round(perf_counter() - started, 3) - summary['elapsed_seconds']
            cases = []
            jsonl_rows = []
            for case_id in case_ids:
                folder = root / case_id
                task = json.loads((folder / 'task.json').read_text(encoding='utf-8'))
                row = public_case(root, case_id, checked['measurements'].get(case_id, {}))
                row['route'] = task.get('proof', {}).get('route')
                row['triplet_id'] = task.get('triplet_id')
                row['tier'] = task.get('difficulty_level')
                row['seed'] = task.get('seed')
                row['parameters'] = generation['parameters'][case_id]
                if not spec.include_images:
                    row.pop('camera', None)
                    row.pop('blueprint', None)
                if spec.include_sensors:
                    names = sensor_views.geom_names(scenes.model_for(task['proof']['parameters']))
                    row['sensors'] = sensor_views.preview(folder, task, names)
                cases.append(row)
                jsonl_rows.append({
                    'case_id': case_id, 'triplet_id': task.get('triplet_id'), 'seed': task.get('seed'),
                    'route': row['route'], 'variant': task['variant'], 'tier': task.get('difficulty_level'),
                    'question': task['question'], 'choices': task['choices'], 'answer': row['answer'],
                    'measurements': row['measurements'], 'parameters': row['parameters'],
                })
            harbor_manifest = {
                'format': 'harbor-0.25.0-compatible',
                'factory': 'PhysioLogic-3D',
                'seed': spec.seed,
                'triplets': spec.triplets,
                'recipe': recipe,
                'verified': checked['passed'],
                'task_ids': case_ids,
            }
            result = {'seed': spec.seed, 'triplets': spec.triplets, 'recipe': recipe, 'cases': cases,
                      'summary': summary, 'mutation': mutation, 'generation': public_generation(generation, case_ids),
                      'harbor_manifest': harbor_manifest, 'eval_jsonl_rows': jsonl_rows}
            if spec.include_sensors:
                result['sensor_summary'] = sensor_summary(root, case_ids)
            _cache_put(cache_key, result)
            return result
    except Exception as error:
        LOGGER.exception('Factory run failed (recipe=%s)', recipe)
        raise HTTPException(503, 'Factory synthesis failed for this recipe.') from error
    finally:
        RUN_LOCK.release()


@app.post('/api/run')
async def run(request: Request):
    if request.headers.get('content-type', '').split(';', 1)[0].strip().lower() != 'application/json':
        raise HTTPException(415, 'Send an application/json body.')
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > MAX_REQUEST_BYTES:
            raise HTTPException(413, 'The request is too large.')
        payload.extend(chunk)
    try:
        spec = RunInput.model_validate_json(payload)
    except ValidationError as error:
        raise HTTPException(422, 'Supply a whole-number seed from 0 to 999999 and an optional audit boolean.') from error
    return await run_in_threadpool(run_proof, spec)


@app.post('/api/factory')
async def factory(request: Request):
    if request.headers.get('content-type', '').split(';', 1)[0].strip().lower() != 'application/json':
        raise HTTPException(415, 'Send an application/json body.')
    payload = bytearray()
    async for chunk in request.stream():
        if len(payload) + len(chunk) > MAX_REQUEST_BYTES:
            raise HTTPException(413, 'The request is too large.')
        payload.extend(chunk)
    try:
        spec = FactoryInput.model_validate_json(payload)
    except ValidationError as error:
        problems = error.errors()
        if problems and all(problem['loc'][:1] == ('objects',) for problem in problems):
            # The look has its own plain reason (which field, and why), e.g. two ball colours too alike.
            reason = problems[0].get('ctx', {}).get('error')
            raise HTTPException(422, str(reason) if reason else problems[0]['msg']) from error
        raise HTTPException(422, 'Supply seed (0-999999), triplets (1-4), optional audit/include_images/include_sensors booleans, '
                                 'routes (one or both of wrist_horizontal_order, world_height_order, no repeats), '
                                 'tier (null or 1-5), occluded (null or 0-4) and objects (null, "classic", "varied" '
                                 'or {"style": "custom", ...}; see GET /api/objects).') from error
    return await run_in_threadpool(run_factory, spec)
