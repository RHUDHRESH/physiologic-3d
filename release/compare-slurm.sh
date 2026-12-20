#!/usr/bin/env bash
set -euo pipefail
umask 077
if [[ ${1:-} == --simulate ]]; then
  exec "${NODE:-node}" comparisons.mjs "$2" "${SLURM_ARRAY_TASK_ID:?}"
elif [[ ${1:-} == --audit ]]; then
  exec "${PYTHON:-python3}" verify_comparisons.py "$2"
fi
[[ $# == 1 ]] || { echo "Usage: bash compare-slurm.sh NEW_DIRECTORY"; exit 2; }
command -v sbatch >/dev/null
mkdir -- "$1"
out=$(cd -- "$1" && pwd -P)
cd -- "$(dirname -- "$0")"
opts=(--parsable --nodes=1 --ntasks=1 --cpus-per-task=1 --time=00:15:00 --chdir="$PWD" --output="$out/%x-%A-%a.log")
job=$(sbatch "${opts[@]}" --array=0-3%4 --job-name=cart "$PWD/compare-slurm.sh" --simulate "$out")
job=${job%%;*}
[[ $job =~ ^[0-9]+$ ]]
echo "Simulation array submitted as $job"
sbatch "${opts[@]}" --dependency="afterok:$job" --job-name=cart-audit "$PWD/compare-slurm.sh" --audit "$out"
echo "Check the audit job and comparisons.json for completion."
