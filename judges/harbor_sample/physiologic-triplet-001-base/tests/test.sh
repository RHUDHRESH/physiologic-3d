#!/bin/sh
set -eu
mkdir -p /logs/verifier
python /tests/check_answer.py /app/answer.json /tests/expected_answer.json /logs/verifier/reward.txt
