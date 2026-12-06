"""Read the submitted option and write Harbor's scalar verifier reward."""
import json
from pathlib import Path
import sys

answer_path, expected_path, reward_path = map(Path, sys.argv[1:])
expected = json.loads(expected_path.read_text(encoding="utf-8"))["final_answer"]
answer = None
try:
    if answer_path.is_file() and answer_path.stat().st_size <= 4096:
        payload = json.loads(answer_path.read_text(encoding="utf-8"))
        if isinstance(payload, dict) and set(payload) == {"final_answer"}:
            answer = payload["final_answer"]
except (OSError, UnicodeDecodeError, json.JSONDecodeError):
    pass
reward_path.write_text("1\n" if isinstance(answer, str) and answer == expected else "0\n", encoding="utf-8")
