#!/usr/bin/env bash
# Local rehearsal or Slurm submission from a shared Linux directory.
set -euo pipefail
umask 077
py=${PYTHON:-python3}
node=${NODE:-node}

run_stage() {
  case "$1" in
    scan|export) "$node" cluster.mjs "$1" "$2" "${3:?missing array index}" ;;
    audit) "$py" -B cluster.py audit "$2" "${3:?missing array index}" ;;
    select|merge|verify) "$py" -B cluster.py "$1" "$2" ;;
    *) echo "Unknown stage $1" >&2; exit 2 ;;
  esac
}

# Slurm executes a spooled copy. --chdir points at the shared release files.
if [[ ${1:-} == --stage ]]; then
  run_stage "$2" "$3" "${SLURM_ARRAY_TASK_ID:-}"
  exit
fi
local_run=0
if [[ ${1:-} == --local ]]; then local_run=1; shift; fi
if [[ $# -lt 1 || $# -gt 4 ]]; then
  echo "Usage: bash cluster-submit.sh [--local] OUT [PLANS] [PARTS] [SEED]" >&2
  exit 2
fi
if ((local_run)); then
  plans=${2:-800}
  parts=${3:-8}
else
  command -v sbatch >/dev/null || { echo "Slurm sbatch unavailable. Use --local for rehearsal." >&2; exit 2; }
  plans=${2:-1440000}
  parts=${3:-40}
fi
[[ $parts =~ ^[1-9][0-9]*$ ]] || { echo "Expected a positive part count" >&2; exit 2; }
mkdir -p -- "$1"
out=$(cd -- "$1" && pwd -P)
cd -- "$(dirname -- "$0")"
here=$(pwd -P)
"$node" --version
"$py" -B cluster.py plan "$out" "$plans" "$parts" "${4:-cluster-v1}"
if ((local_run)); then
  for ((i=0;i<parts;i++)); do run_stage scan "$out" "$i"; done
  run_stage select "$out"
  for ((i=0;i<parts;i++)); do
    run_stage export "$out" "$i"
    run_stage audit "$out" "$i"
  done
  run_stage merge "$out"
  run_stage verify "$out"
  exit
fi

limit=${CLUSTER_LIMIT:-8}
[[ $limit =~ ^[1-9][0-9]*$ ]] || { echo "Expected a positive CLUSTER_LIMIT" >&2; exit 2; }
array="0-$((parts-1))%$limit"
job=''
for stage in scan select export audit merge; do
  opts=(--parsable --nodes=1 --ntasks=1 --cpus-per-task=1 --chdir="$here" --job-name="grid-$stage"
    --output="$out/logs/$stage-%A_%a.log")
  case "$stage" in scan|export|audit) opts+=(--array="$array");; esac
  if [[ -n "$job" ]]; then opts+=(--dependency="afterok:$job"); fi
  reply=$(sbatch "${opts[@]}" "$here/cluster-submit.sh" --stage "$stage" "$out")
  job=${reply%%;*}
  [[ $job =~ ^[0-9]+$ ]] || { echo "Unexpected submission response $reply" >&2; exit 1; }
  echo "$stage job $job"
done
echo "Submitted only. Check job logs and wait for merge job $job to finish."
