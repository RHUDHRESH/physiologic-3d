"""Slurm coordinator and independent audit. Only local files are read or written."""
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from check_delivery import check

HERE = Path(__file__).resolve().parent
PRESETS = ['warehouse', 'assembly', 'inspection', 'sorting']
FAMILIES = ['route', 'distance', 'sizing', 'visibility', 'capacity', 'groups', 'placement']
SOURCES = ['engine.mjs', 'delivery.mjs', 'zip.mjs', 'cluster.mjs', 'cluster.py', 'check_delivery.py']
BUCKETS = 64


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(data):
    return json.dumps(data, separators=(',', ':'), ensure_ascii=False).encode()


def save(file, data):
    tmp = file.with_name(file.name + '.part')
    tmp.write_bytes(data if isinstance(data, bytes) else encoded(data) + b'\n')
    tmp.replace(file)


def read(file):
    return json.loads(file.read_bytes())


def sources():
    return {f: sha((HERE / f).read_bytes()) for f in SOURCES}


def plan(root, plans='1440000', parts='40', seed='cluster-v1'):
    plans, parts = int(plans), int(parts)
    assert 4 <= parts <= 4096 and parts % 4 == 0, 'Use a multiple of four parts'
    assert 0 < plans <= 10000000 and plans % parts == 0, 'Plans must divide evenly among parts'
    quota = plans // parts
    assert quota <= 100000, 'Use more parts for this order'
    assert seed.isascii() and 0 < len(seed) <= 128
    cfg = dict(version=1, plans=plans, parts=parts, quota=quota, presets=PRESETS, seed=seed,
               candidates=max(quota+8, (quota*135+99)//100), sources=sources())
    root.mkdir(parents=True, exist_ok=True)
    if (root/'plan.json').exists():
        assert read(root/'plan.json') == cfg, 'Choose an empty directory for a different plan or source revision'
    else:
        assert not any(root.iterdir()), 'Choose an empty run directory'
        save(root/'plan.json', cfg)
    for folder in ['customer', 'private', 'work', 'logs']:
        (root/folder).mkdir(exist_ok=True)
    print('Planned', plans, 'plans,', plans*7, 'questions,', parts, 'array tasks per parallel stage')


def checked(file, entry):
    data = file.read_bytes()
    assert len(data) == entry['bytes'] and sha(data) == entry['sha256'], 'Changed file '+str(file)
    return data


def part_dir(i):
    assert 0 <= i < cfg['parts']
    return root/'work'/str(i)


def scan(i):
    folder = part_dir(i)
    report = read(folder/'scan.json')
    assert report['planHash'] == plan_hash and report['part'] == i
    keys = checked(folder/'layouts.bin', report['index'])
    assert len(keys) == 26 * cfg['candidates']
    return keys, report['attempts']


def select():
    # Partition exact 26-byte grid records by a digest prefix. Collisions of
    # this prefix only send more keys to a bucket, never merge distinct grids.
    buckets = [bytearray() for _ in range(BUCKETS)]
    hashes = []
    n = cfg['candidates']
    for i in range(cfg['parts']):
        keys, _ = scan(i)
        hashes.append(sha(keys))
        for j in range(n):
            key = keys[26*j:26*(j+1)]
            bucket = hashlib.sha256(key).digest()[0] % BUCKETS
            buckets[bucket].extend(key+(i*n+j).to_bytes(4,'big'))
    winners = bytearray(cfg['parts']*n)
    while buckets:
        data, seen = buckets.pop(), set()
        for pos in range(0, len(data), 30):
            key = bytes(data[pos:pos+26])
            if key not in seen:
                seen.add(key)
                winners[int.from_bytes(data[pos+26:pos+30],'big')] = 1
    for i in range(cfg['parts']):
        mask = winners[i*n:(i+1)*n]
        indices = [j for j, flag in enumerate(mask) if flag][:cfg['quota']]
        assert len(indices) == cfg['quota'], 'Not enough unique candidates for part '+str(i)
        save(part_dir(i)/'selection.json', dict(planHash=plan_hash, part=i, scanHash=hashes[i],
                                               distinct=sum(mask), indices=indices))
    print('Selected', cfg['plans'], 'plans from', sum(winners), 'distinct layouts,',
          len(winners)-sum(winners), 'duplicate candidates')


def part_info(i):
    folder = part_dir(i)
    keys, attempts = scan(i)
    raw = (folder/'selection.json').read_bytes()
    selected = json.loads(raw)
    assert selected['planHash'] == plan_hash and selected['part'] == i and selected['scanHash'] == sha(keys)
    indices = selected['indices']
    assert indices == sorted(set(indices)) and len(indices) == cfg['quota']
    assert 0 <= indices[0] and indices[-1] < cfg['candidates']
    export = (folder/'export.json').read_bytes()
    report = json.loads(export)
    assert report['planHash'] == plan_hash and report['part'] == i and report['selectionHash'] == sha(raw)
    expected = defaultdict(set)
    for j in indices:
        expected[j//1000*1000].add(keys[26*j:26*(j+1)])
    shards = report['shards']
    assert [s['start'] for s in shards] == sorted(expected)
    for s in shards:
        start = s['start']
        idx = i*((cfg['candidates']+999)//1000)+start//1000+1
        assert s['index'] == idx and s['part'] == i and s['preset'] == PRESETS[i%4]
        assert s['seed'] == f"{cfg['seed']}-{i}-{start}"
        assert s['acceptedPlans'] == len(expected[start]) and s['verifiedQuestions'] == 7*s['acceptedPlans']
        for side in ['customer','private']:
            path = f'{side}/{idx:06d}.zip'
            assert s[side]['path'] == path
            checked(root/path,s[side])
    assert sum(s['acceptedPlans'] for s in shards) == cfg['quota']
    return shards, expected, sha(export), selected['distinct'], attempts


def visible_key(spec):
    width, height, _, _, _, _, walls, _, _ = spec
    bits = sum(1 << (y*width+x) for x,y in walls)
    return bytes([width,height])+bits.to_bytes(24,'little')


def audit(i, persist=True):
    folder = part_dir(i)
    shards, expected, export_hash, _, _ = part_info(i)
    records = bytearray()
    distribution = defaultdict(Counter)
    for s in shards:
        worlds = {}
        def visit(question, answer, spec):
            image = question['image']
            if image not in worlds:
                key = visible_key(spec)
                expected[s['start']].remove(key)
                prefix = (cfg['seed']+'/'+key.hex()+'/').encode()
                handles = {kind: sha(prefix+kind.encode())[:16] for kind in ['world']+FAMILIES}
                worlds[image] = handles
                records.extend(key)
                records.extend(bytes.fromhex(''.join(handles.values())))
            handles = worlds[image]
            family = answer['family']
            assert answer['world'] == handles['world'] and question['id'] == handles[family]
            distribution[family][answer['answer']] += 1
        stats = check(root/s['customer']['path'],root/s['private']['path'],visit=visit,verbose=False)
        assert not expected[s['start']]
        assert stats['counts'] == {family:s['acceptedPlans'] for family in FAMILIES}
    assert len(records) == cfg['quota']*90
    report = dict(part=i, planHash=plan_hash, exportHash=export_hash, recordsHash=sha(records),
                  distribution=distribution)
    if persist:
        save(folder/'verified.bin', bytes(records))
        save(folder/'audit.json', report)
    else:
        assert read(folder/'audit.json') == report and (folder/'verified.bin').read_bytes() == records
    print('Independently solved part',i,cfg['quota']*7,'questions',flush=True)


def distinct(buckets, width, label):
    count = 0
    while buckets:
        data = buckets.pop()
        unique = {bytes(data[j:j+width]) for j in range(0,len(data),width)}
        assert len(unique)*width == len(data), 'Repeated '+label
        count += len(unique)
    return count


def merge(recheck=False):
    ids = [bytearray() for _ in range(BUCKETS)]
    layouts = [bytearray() for _ in range(BUCKETS)]
    distribution, shards = defaultdict(Counter), []
    attempts = unique_candidates = 0
    for i in range(cfg['parts']):
        if recheck:
            audit(i,False)
        folder = part_dir(i)
        batch, expected, export_hash, unique, tried = part_info(i)
        shards.extend(batch)
        unique_candidates += unique
        attempts += tried
        report = read(folder/'audit.json')
        assert report['planHash'] == plan_hash and report['part'] == i and report['exportHash'] == export_hash
        records = (folder/'verified.bin').read_bytes()
        assert len(records) == cfg['quota']*90 and sha(records) == report['recordsHash']
        allowed = set().union(*expected.values())
        for pos in range(0,len(records),90):
            key = records[pos:pos+26]
            allowed.remove(key)
            layouts[hashlib.sha256(key).digest()[0] % BUCKETS].extend(key)
            for j in range(pos+26,pos+90,8):
                ids[records[j] % BUCKETS].extend(records[j:j+8])
        assert not allowed
        for family,counts in report['distribution'].items():
            assert sum(counts.values()) == cfg['quota']
            distribution[family].update(counts)
    count = distinct(layouts,26,'layout')
    handles = distinct(ids,8,'world or question ID')
    assert count == cfg['plans'] and handles == count*8
    assert {f:sum(c.values()) for f,c in distribution.items()} == {f:count for f in FAMILIES}
    generated = cfg['candidates']*cfg['parts']
    summary = dict(version=1,status='complete',config=cfg,planHash=plan_hash,acceptedPlans=count,
                   verifiedQuestions=count*7,distinctIds=handles,attempts=attempts,generated=generated,
                   engineRejected=attempts-generated,repeatedLayout=generated-unique_candidates,
                   unused=unique_candidates-count,distribution=distribution,shards=shards,
                   shardsSha256=sha(encoded(shards)),customerBytes=sum(s['customer']['bytes'] for s in shards),
                   privateBytes=sum(s['private']['bytes'] for s in shards))
    if recheck:
        assert read(root/'manifest.json') == summary, 'Merged manifest mismatch'
    else:
        save(root/'manifest.json',summary)
    print('Verified' if recheck else 'Merged',count,'plans,',count*7,'questions,',handles,'IDs')


if __name__ == '__main__':
    if not __debug__:
        raise SystemExit('Run Python without optimization to enable all checks')
    action, directory, *args = sys.argv[1:]
    root = Path(directory).resolve()
    if action == 'plan':
        plan(root,*args)
    else:
        raw = (root/'plan.json').read_bytes()
        cfg, plan_hash = json.loads(raw), sha(raw)
        assert cfg['sources'] == sources(), 'Source revision mismatch'
        if action == 'select':
            select()
        elif action == 'audit':
            audit(int(args[0]))
        elif action in ['merge','verify']:
            merge(action == 'verify')
        else:
            raise SystemExit('Use plan, select, audit, merge or verify')
