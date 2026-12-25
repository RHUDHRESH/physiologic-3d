"""Smoke-test a real stdio client and save a reproducible industrial order."""
from pathlib import Path
import json, os, subprocess, base64, zipfile, sys, hashlib

HERE = Path(__file__).resolve().parent
OUT = HERE.parent/'orders-local'/'mcp'
proc = subprocess.Popen(['node', str(HERE/'server.mjs')], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                        env={**os.environ,'PHYSIOLOGIC_OUTPUT':str(OUT)})
seq = 0
def send(method,params,notify=False):
    global seq
    seq += 1
    msg = dict(jsonrpc="2.0",method=method,params=params)
    if not notify: msg['id']=seq
    proc.stdin.write(json.dumps(msg).encode()+b'\n')
    proc.stdin.flush()
    if not notify:
        obj=json.loads(proc.stdout.readline())
        assert obj['id']==seq and 'result' in obj,obj
        return obj['result']
def tool(name,args,fail=False):
    result=send('tools/call',dict(name=name,arguments=args))
    assert bool(result.get('isError'))==fail,result['content'][0]
    if fail:return
    parts=result['content']
    if name.startswith('preview_') or name=='inspect_test':
        assert base64.b64decode(parts[1]['data']).startswith(b'\x89PNG')
    return json.loads(parts[0]['text'])
try:
    init=send('initialize',dict(protocolVersion='2025-06-18',capabilities={},clientInfo={'name':'factory-check','version':'1'}))
    send('notifications/initialized',{},True)
    print(init['serverInfo'])
    assert len(send('tools/list',{})['tools'])==9
    tool('verify_run',{'runId':'../../.env'},True)
    tool('generate_arm',{'count':501},True)
    tool('preview_vision',{'family':'unsupported'},True)
    targeted=dict(count=40,family='pick',seed=41,request=dict(mode='balanced',ranges=dict(partWidth=dict(min=30,max=80))))
    assert tool('preview_arm',targeted)['settings']['count']==40
    batch=tool('generate_arm',targeted)
    stats=batch['generation']
    assert stats['attempted']-stats['rejected']==40
    assert tool('verify_run',dict(runId=batch['runId']))['verified']
    with zipfile.ZipFile(batch['files']['private']) as z:
        assert sum(json.loads(line)['answer']=='YES' for line in z.read('answers.jsonl').splitlines())==20
        assert all(30<=json.loads(line)['meta']['partWidth']<=80 for line in z.read('audit.jsonl').splitlines())
    for kind,opts in [('vision',dict(count=18,family='mixed')),('floor',dict(count=10,rules=[dict(family='visibility',op='yes'),dict(family='distance',op='<=',value=6)])),('arm',dict(count=500,family='mixed',samples=51,seed=42))]:
        preview=tool('preview_'+kind,opts)
        assert 'answer' not in preview
        order=tool('generate_'+kind,opts)
        rid=order['runId']
        paths={k:Path(v) for k,v in order['files'].items()}
        for kind2 in ('blind','train','private','csv'):
            with zipfile.ZipFile(paths[kind2]) as z:
                assert z.testzip()==None
                if kind2=='blind':
                    tasks=[json.loads(r) for r in z.read('questions.jsonl').splitlines()]
                    assert all(set(t)=={'id','image','question'} for t in tasks)
                if kind2=='private':
                    preds=[dict(id=r['id'],prediction=r['answer']) for r in map(json.loads,z.read('answers.jsonl').splitlines())]
        assert len(preds)==len(tasks)==opts['count']
        assert tool('verify_run',dict(runId=rid))['verified']
        item=tool('inspect_test',dict(runId=rid,index=1))
        assert item['question']==preview['question']
        assert tool('grade_run',dict(runId=rid,predictions=preds))['correct']==len(preds)
        preds[0]['prediction']='bad'
        assert tool('grade_run',dict(runId=rid,predictions=preds))['missed']==[preds[0]['id']]
        tool('grade_run',dict(runId=rid,predictions=preds[:1]*2),True)
        print(kind,opts['count'],rid)
        if kind=='arm':
            print(paths['report'].read_text('utf8')[:1050])
        else:
            original=paths['blind'].read_bytes()
            try:
                with paths['blind'].open('ab') as f:f.write(b'corrupt')
                tool('verify_run',dict(runId=rid),True)
            finally:
                paths['blind'].write_bytes(original)
finally:
    proc.stdin.close()
    proc.wait(timeout=8)
