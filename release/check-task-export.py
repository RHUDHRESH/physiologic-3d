"""After node release/arena-browser.mjs --tasks, check the exported data without ROS."""
import csv
import json
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree
from runpy import run_path

root = Path(__file__).resolve().parent
out = root.parent / "tmp" / "arena-qa"
with ZipFile(out / "Blind-task.zip") as blind:
    assert blind.testzip() is None
    assert set(blind.namelist()) == {"task.json", "question.txt", "start.png", "top.png"}
    task = json.loads(blind.read("task.json"))
    assert "run" not in task and "grade" not in task and "result" not in task
    for name in ["start.png", "top.png"]:
        assert blind.read(name).startswith(b"\x89PNG")
with ZipFile(out / "PRIVATE-ros2-replay.zip") as archive:
    assert archive.testzip() is None
    assert archive.read("replay.py") == (root / "ros-replay.py").read_bytes()
    record = json.loads(archive.read("replay.json"))
    assert record == json.loads((out / "PRIVATE-replay.json").read_bytes())
    assert task["bodies"] == record["spec"]["bodies"]
    assert task["task"]["rules"] == record["spec"]["task"]["rules"]
    xml = ElementTree.fromstring(archive.read("scene.xml"))
    assert [b.attrib["name"] for b in xml.findall("worldbody/body")] == [b["id"] for b in task["bodies"]]
    samples = run_path(str(root / "ros-replay.py"))["samples"]
    frames = list(samples(record))
    assert frames[-1][0] == task["duration"]
    for (timestamp, markers), frame in zip(frames, record["run"]["frames"], strict=True):
        assert timestamp == frame["t"]
        assert len(markers) == len(frame["poses"]) + 1
        for marker, pose in zip(markers[:-1], frame["poses"], strict=True):
            assert marker[2] == pose["position"]
            w, x, y, z = pose["quat"]
            assert marker[3] == (x, y, z, w)
            assert all(0 <= n <= 1 for n in marker[5])
with (out / "sweep.csv").open() as f:
    trials = list(csv.DictReader(f))
    assert len(trials) == 5
    assert [row["value"] for row in trials if row["task_passed"] == "true"] == ["16"]
print("Verified blind images, private replay, scene XML, sweep and", len(frames), "marker frames.")
