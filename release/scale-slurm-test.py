"""Exercise the submitter without a scheduler or simulation, including on Windows."""
import json
import os
from pathlib import Path
import subprocess
import shutil
import sys
import unittest
import uuid

SCRIPT = Path(__file__).resolve().with_name('scale-slurm.sh')
HEADER, BODY = SCRIPT.read_text(encoding='utf-8').split("<<'NODE'\n")
MOCK = """
const cp = require('node:child_process'), real = cp.execFileSync
let id = 800
cp.execFileSync = (cmd, argv, opts) => {
  if (cmd === 'sbatch') {
    if (argv[0] === '--version') return
    if (String(++id) === process.env.BAD_REPLY) return 'invalid'
    return id + ';mock'
  }
  if (argv[0] === '--check') return real(cmd, argv, opts)
  if (argv[0] === '-c') {
    if (argv.length !== 5) throw Error('incomplete Python preflight')
    return real(cmd, argv, opts)
  }
  if (argv[0].endsWith('.py')) {
    if (cmd !== (process.env.PYTHON || 'python3')) throw Error('wrong Python executable')
    if (argv[0] === process.env.FAIL_REPORT) throw Error('report failed')
  }
  if (argv[3] === '3' && process.env.FAIL_SHARD) throw Error('shard failed')
  console.log('CALL ' + JSON.stringify(argv))
}
"""


class Scheduler(unittest.TestCase):
    def setUp(self):
        self.tmp = Path.cwd() / ('scale-slurm-test-' + uuid.uuid4().hex)
        self.tmp.mkdir()
        self.addCleanup(shutil.rmtree, self.tmp)

    def invoke(self, *args, fails=False, **settings):
        env = {k: v for k, v in os.environ.items() if not k.startswith(('SCALE_', 'SLURM_'))}
        env['PYTHON'] = sys.executable
        result = subprocess.run([env.get('NODE', 'node'), '--input-type=commonjs', '-', SCRIPT, *args],
                                input=MOCK + BODY.removesuffix('NODE\n'), text=True,
                                capture_output=True, env={**env, **settings})
        self.assertEqual(result.returncode != 0, fails, result.stderr)
        return [json.loads(line[5:]) for line in result.stdout.splitlines() if line.startswith('CALL ')]

    def test_submission(self):
        self.assertIn('exec "${NODE:-node}" --input-type=commonjs - "$0" "$@"', HEADER)
        if os.name == 'posix':
            subprocess.run(['bash', '-n', SCRIPT], check=True)
        self.invoke('--check')
        with self.subTest('uneven shard allocation'):
            out = self.tmp / 'shared run'
            self.invoke(out, SCALE_WORKERS='7', SCALE_LIMIT='4', SCALE_PARTITION='cpu')
            self.assertTrue((out / 'logs').is_dir())
            jobs = [json.loads(s) for s in (out / 'slurm.jsonl').read_text().splitlines()]
            self.assertEqual([j['stage'] for j in jobs], ['plan', 'shard', 'merge', 'replay'])
            calls = []
            for n, job in enumerate(jobs):
                argv = job['argv']
                self.assertEqual(job['job'], str(801 + n))
                self.assertIn('--partition=cpu', argv)
                self.assertIn('--chdir=' + str(SCRIPT.parent), argv)
                self.assertIn('--cpus-per-task=' + ('4' if n == 3 else '1'), argv)
                self.assertEqual([a for a in argv if a.startswith('--dependency')],
                                 [f'--dependency=afterok:{800+n}'] if n else [])
                self.assertEqual([a for a in argv if a.startswith('--array')],
                                 ['--array=0-6%4'] if n == 1 else [])
                for i in range(7 if n == 1 else 1):
                    calls.extend(self.invoke(*argv[-4:], SLURM_ARRAY_TASK_ID=str(i)))
            root = str(out)
            self.assertEqual(calls, [['scale100.mjs', 'plan', root]] +
                             [['scale100.mjs', 'shard', root, str(i)] for i in range(400)] +
                             [['scale100.mjs', 'merge', root], ['scale-replay.mjs', root, '4'],
                              ['scale-report.py', root],
                              ['scale-contact.py', root, str(out / 'Contact.html')],
                              ['scale-dashboard.py', root, str(out / 'Scale100.html')]])
            self.invoke(out, fails=True)

    def test_reporting(self):
        out = self.tmp / 'preflight'
        self.invoke(out, PYTHON=str(self.tmp / 'missing-python'), fails=True)
        self.assertFalse(out.exists())
        args = ['--stage', 'replay', 'mock', '16']
        calls = self.invoke(*args, PYTHON='', FAIL_REPORT='scale-contact.py', fails=True)
        self.assertEqual(calls, [['scale-replay.mjs', 'mock', '4'], ['scale-report.py', 'mock']])

    def test_failures(self):
        self.invoke('--unknown', fails=True)
        self.invoke('--check', SCALE_WORKERS='17', fails=True)
        self.invoke('--check', SCALE_WORKERS='4', SCALE_LIMIT='5', fails=True)
        args = ['--stage', 'shard', 'mock', '16']
        self.invoke(*args, SLURM_ARRAY_TASK_ID='16', fails=True)
        calls = self.invoke(*args, SLURM_ARRAY_TASK_ID='0', FAIL_SHARD='1', fails=True)
        self.assertEqual([c[-1] for c in calls], ['0', '1', '2'])
        with self.subTest('partial receipt'):
            out = self.tmp / 'partial'
            self.invoke(out, BAD_REPLY='803', fails=True)
            jobs = [json.loads(s) for s in (out / 'slurm.jsonl').read_text().splitlines()]
            self.assertEqual([j['stage'] for j in jobs], ['plan', 'shard'])
            self.assertIn('--array=0-15%8', jobs[1]['argv'])


if __name__ == '__main__':
    unittest.main()
