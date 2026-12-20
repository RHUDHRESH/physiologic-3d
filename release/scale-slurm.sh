#!/usr/bin/env bash
# Slurm runs a spooled copy of this script in the shared source directory.
set -euo pipefail
umask 077
exec "${NODE:-node}" --input-type=commonjs - "$0" "$@" <<'NODE'
const fs = require('node:fs')
const { resolve, dirname, join } = require('node:path')
const { execFileSync } = require('node:child_process')
const [script, ...args] = process.argv.slice(2)
const env = process.env
const run = (...argv) => execFileSync(process.execPath, argv, { stdio: 'inherit' })
const python = (...argv) => execFileSync(env.PYTHON || 'python3', argv, { stdio: 'inherit' })
const reports = [
  ['scale-report.py'],
  ['scale-contact.py', 'Contact.html'],
  ['scale-dashboard.py', 'Scale100.html']
]
function integer(value, low, high, name) {
  if (!/^\d+$/.test(value) || +value < low || +value > high)
    throw Error(`Expected ${name} from ${low} to ${high}`)
  return +value
}

function work(stage, out, count) {
  if (stage === 'replay') {
    run('scale-replay.mjs', out, '4')
    for (const [file, destination] of reports) {
      python(file, out, ...(destination ? [join(out, destination)] : []))
    }
    return
  }
  if (stage === 'plan' || stage === 'merge') return run('scale100.mjs', stage, out)
  if (stage !== 'shard') throw Error('Invalid stage')
  const workers = integer(count, 4, 16, 'workers')
  const slot = integer(env.SLURM_ARRAY_TASK_ID, 0, workers - 1, 'SLURM_ARRAY_TASK_ID')
  // Contiguous ranges spread all four rotating families across each task.
  const boundary = i => Math.floor(400 * i / workers)
  for (let i = boundary(slot); i < boundary(slot + 1); i++) {
    console.log('Starting shard', i)
    run('scale100.mjs', 'shard', out, String(i))
  }
}

function submit(target) {
  const here = dirname(resolve(script))
  const workers = integer(env.SCALE_WORKERS ?? 16, 4, 16, 'SCALE_WORKERS')
  const limit = integer(env.SCALE_LIMIT ?? Math.min(8, workers), 1, workers, 'SCALE_LIMIT')
  const common = ['--parsable', '--nodes=1', '--ntasks=1', '--chdir=' + here,
    '--time=' + (env.SCALE_TIME || '02:00:00'), '--mem=' + (env.SCALE_MEM || '4G')]
  for (const option of ['partition', 'account', 'qos']) {
    const value = env['SCALE_' + option.toUpperCase()]
    if (value) common.push('--' + option + '=' + value)
  }
  for (const file of ['scale100.mjs', 'scale-replay.mjs', 'engine.mjs', 'motion.mjs', 'vendor/mujoco.mjs'])
    run('--check', join(here, file))
  fs.accessSync(join(here, 'vendor/mujoco.wasm'), fs.constants.R_OK)
  python('-c', [
    'import sys, gzip, hashlib, csv, json, uuid, argparse, html, pathlib, string',
    'if sys.version_info < (3, 9): raise SystemExit("Python 3.9 or newer required")',
    'for p in sys.argv[1:]: compile(pathlib.Path(p).read_bytes(), p, "exec")'
  ].join('\n'), ...reports.map(([file]) => join(here, file)))
  execFileSync('sbatch', ['--version'], { stdio: 'inherit' })
  if (target === '--check') return console.log('Preflight passed. No jobs submitted.')

  const out = resolve(target)
  if (out.includes('%')) throw Error('Avoid % in Slurm log paths')
  fs.mkdirSync(out)
  fs.mkdirSync(join(out, 'logs'))
  const receipt = join(out, 'slurm.jsonl')
  let previous
  for (const stage of ['plan', 'shard', 'merge', 'replay']) {
    const log = join(out, 'logs', stage + (stage === 'shard' ? '-%A_%a.log' : '-%j.log'))
    const opts = [...common, '--job-name=robot-' + stage, '--output=' + log,
      '--cpus-per-task=' + (stage === 'replay' ? 4 : 1)]
    if (stage === 'shard') opts.push(`--array=0-${workers - 1}%${limit}`)
    if (previous) opts.push('--dependency=afterok:' + previous)
    const argv = [...opts, resolve(script), '--stage', stage, out, String(workers)]
    const reply = execFileSync('sbatch', argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()
    const job = reply.split(';')[0]
    if (!/^[1-9]\d*$/.test(job)) throw Error('Unexpected sbatch response: ' + reply)
    console.log(stage, job)
    fs.appendFileSync(receipt, JSON.stringify({ time: new Date().toISOString(), stage, job, reply, argv }) + '\n')
    previous = job
  }
  console.log('Submitted. Check scheduler status and logs before using results.', receipt)
}

const usage = 'Usage: bash scale-slurm.sh NEW_DIRECTORY | --check'
if (args[0] === '--stage' && args.length === 4) work(...args.slice(1))
else if (args[0] === '--help') console.log(usage)
else if (args.length === 1 && (args[0] === '--check' || /^[^-]/.test(args[0]))) submit(args[0])
else throw Error(usage)
NODE
