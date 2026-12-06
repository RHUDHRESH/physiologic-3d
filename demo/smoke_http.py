"""Check the live demo over HTTP using only the Python standard library."""

import argparse
from base64 import b64decode
import json
from time import perf_counter
from urllib.request import Request, urlopen

PNG_SIGNATURE = b'\x89PNG\r\n\x1a\n'
VARIANTS = {'base', 'critical_flip', 'nuisance_keep', 'unanswerable_occluded'}


def require(condition, detail):
    if not condition:
        raise RuntimeError(detail)


def check_demo(base_url, seed=42):
    base_url = base_url.rstrip('/')
    for path, mime in (('/health', 'application/json'), ('/', 'text/html'),
                       ('/static/app.js', 'text/javascript'), ('/static/style.css', 'text/css')):
        with urlopen(base_url + path, timeout=10) as response:
            require(response.status == 200, f'{path}: unexpected HTTP status')
            content_type = response.headers.get_content_type()
            is_js = path.endswith('.js') and content_type == 'application/javascript'
            require(content_type == mime or is_js, f'{path}: unexpected MIME {content_type!r}')
            body = response.read()
            require(bool(body), f'{path}: empty response')
            if path == '/health':
                require(json.loads(body) == {'status': 'ok'}, 'Health payload did not report ready')
        print(f'GET {path}: 200 {content_type}')

    for audit in (False, True):
        request = Request(base_url + '/api/run', json.dumps({'seed': seed, 'audit': audit}).encode(),
                          {'Content-Type': 'application/json'})
        started = perf_counter()
        with urlopen(request, timeout=120) as response:
            require(response.status == 200, '/api/run: unexpected HTTP status')
            result = json.load(response)
        elapsed = perf_counter() - started
        require(result['seed'] == seed, 'Response seed did not match the request')
        require(result['summary']['passed'] is True and result['summary']['cases'] == 4,
                'Expected four generated cases and all applicable proof gates passing')
        cases = result['cases']
        require(len(cases) == 4 and {case['variant'] for case in cases} == VARIANTS,
                'Missing expected counterfactual or occlusion case')
        for case in cases:
            require(case['answer'] in case['choices'], f"Invalid answer for {case['id']}")
            for field in ('camera', 'blueprint'):
                prefix, _, data = case[field].partition(',')
                require(prefix == 'data:image/png;base64' and
                        b64decode(data, validate=True).startswith(PNG_SIGNATURE),
                        f"Invalid {field} PNG for {case['id']}")
        mutation = result['mutation']
        if audit:
            require(mutation['passed'] is True and
                    mutation['killed'] == mutation['executed'] == mutation['total'] == 20,
                    'Expected all 20 registered corruptions to be rejected')
        else:
            require(mutation is None, 'Mutation report returned without audit request')
        audit_label = '20/20 rejected' if audit else 'not requested'
        print(f'POST /api/run: 200 seed={seed} audit={audit} cases={len(cases)} '
              f'gates=pass mutations={audit_label} elapsed={elapsed:.3f}s')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base_url', nargs='?', default='http://127.0.0.1:8080')
    parser.add_argument('--seed', type=int, default=42)
    args = parser.parse_args()
    check_demo(args.base_url, args.seed)
