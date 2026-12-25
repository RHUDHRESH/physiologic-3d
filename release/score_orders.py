"""Offline exact-match scoring for a private factory ZIP or collection of ZIP shards."""
import argparse, json, re, zipfile, io, hashlib, math
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

def predictions(path):
    result={}
    with path.open(encoding='utf-8-sig') as f:
        for number,line in enumerate(f,1):
            if not line.strip():continue
            row=json.loads(line)
            key=row.get('id')
            guess=row.get('prediction')
            if not isinstance(key,str) or key in result or type(guess) not in (str,int,float) or not str(guess).strip() or isinstance(guess,float) and not math.isfinite(guess):
                raise ValueError('Invalid or duplicate row '+str(number))
            result[key]=str(guess).strip().lower()
    return result

def match(guess,truth):
    if guess==truth:return True
    return guess is not None and all(re.fullmatch(r'[0-9]+(?:\.[0-9]+)?',x) for x in (truth,guess)) and Decimal(guess)==Decimal(truth)

def score(keys,preds):
    guesses=predictions(preds)
    supplied=len(guesses)
    def new():return dict(correct=0,total=0,missing=0)
    by_family=defaultdict(new)
    errors=[]
    paired=new()
    def consume(z):
        statuses={}
        for line in z.open('answers.jsonl'):
            row=json.loads(line)
            key=row['id']
            if key in statuses:raise ValueError('Repeated reference identifier')
            guess=guesses.pop(key,None)
            correct=bool(match(guess,str(row['answer']).strip().lower()))
            statuses[key]=(correct,guess is None)
            stats=by_family[row['family']]
            stats['correct']+=correct
            stats['total']+=1
            stats['missing']+=guess is None
            if not correct and len(errors)<50:
                errors.append(dict(id=key,family=row['family'],prediction=guess,expected=row['answer']))
        if 'pairs.jsonl' in z.namelist():
            for line in z.open('pairs.jsonl'):
                pair=json.loads(line)
                a,b=(statuses[pair[k]['id']] for k in ('first','second'))
                paired['correct']+=a[0] and b[0]
                paired['total']+=1
                paired['missing']+=a[1] or b[1]
        elif 'worlds.jsonl' in z.namelist():
            # Single-family counterfactual factory orders link two worlds per pair.
            pairs=defaultdict(list)
            for line in z.open('worlds.jsonl'):
                w=json.loads(line)
                if w.get('pairId'):pairs[w['pairId']].append(w['id'])
            if pairs:
                perworld={r['world']:statuses[r['id']] for r in map(json.loads,z.open('answers.jsonl'))}
                for links in pairs.values():
                    a,b=(perworld[k] for k in links)
                    paired['correct']+=a[0] and b[0]
                    paired['total']+=1
                    paired['missing']+=a[1] or b[1]
    with zipfile.ZipFile(keys) as z:
        if 'answers.jsonl' in z.namelist():consume(z)
        else:
            manifest=json.loads(z.read('manifest.json'))
            for shard in manifest['shards']:
                raw=z.read(Path(shard['private']['path']).name)
                if hashlib.sha256(raw).hexdigest()!=shard['private']['sha256']:raise ValueError('Changed private shard')
                with zipfile.ZipFile(io.BytesIO(raw)) as part:consume(part)
    if guesses:raise ValueError(str(len(guesses))+' IDs do not belong to this order')
    total={key:sum(r[key] for r in by_family.values()) for key in new()}
    if not total['total']:raise ValueError('No reference answers')
    return dict(supplied=supplied,overall=total,families=by_family,pairs=paired if paired['total'] else None,firstErrors=errors)
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('private_zip',type=Path)
    p.add_argument('predictions',type=Path)
    p.add_argument('report',type=Path)
    a=p.parse_args()
    result=score(a.private_zip,a.predictions)
    with a.report.open('x',encoding='utf8') as f:json.dump(result,f,indent=2)
    print('Overall',result['overall'],'pairs',result['pairs'])
