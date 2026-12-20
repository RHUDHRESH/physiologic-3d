"""Offline fixtures, plus integration checks when the local delivery is present."""
import copy
import json
from pathlib import Path
from uuid import uuid4
import unittest
from zipfile import ZipFile

from colab_factory import PUBLIC_SHA, digest, grade, infer, normalize, select

HERE = Path(__file__).resolve().parent
STRESS = HERE.parent / "orders-local" / "stress"


class Controls(unittest.TestCase):
    def setUp(self):
        base = HERE / ("colab-test-" + uuid4().hex)
        self.public = base.with_suffix(".customer.zip")
        self.private = base.with_suffix(".private.zip")
        self.checkpoint = base.with_suffix(".json")
        for path in [self.public, self.private, self.checkpoint, base.with_suffix(".tmp")]:
            self.addCleanup(path.unlink, missing_ok=True)
        tasks, answers, pairs = [], [], []
        with ZipFile(self.public, "w") as z:
            for i in range(4):
                key, world = str(i), f"{100+i:016x}"
                image = "images/" + world + ".png"
                tasks.append(dict(id=key, image=image, question="Can the robot reach the goal?"))
                answers.append(dict(id=key, family="route", world=world,
                                    verified=True, answer="yes" if i % 2 else "no"))
                # The fake predictor reads these single bytes, never runs an image model.
                z.writestr(image, bytes([i]))
                if i % 2:
                    pairs.append(dict(family="route", preset="warehouse",
                                      first=dict(id=str(i-1)), second=dict(id=key)))
            z.writestr("questions.jsonl", "\n".join(map(json.dumps, tasks)))
        # No private archive exists when the prediction pass runs.
        self.calls = []

        def fake(question, png):
            self.calls.append(png)
            return "Yes." if png is None or png[0] % 2 else "no"

        self.runfile = infer(self.public, "full", fake, {"model":"fixture"}, self.checkpoint)
        with ZipFile(self.private, "w") as z:
            z.writestr("answers.jsonl", "\n".join(map(json.dumps, answers)))
            z.writestr("pairs.jsonl", "\n".join(map(json.dumps, pairs)))

    def scores(self, run):
        return grade(self.public, self.private, run)["scores"]["overall"]

    def test_controls(self):
        self.assertEqual(len(self.calls), 5)
        result = self.scores(self.runfile)
        self.assertEqual(result["blind"]["accuracy"], 0.5)
        self.assertEqual(result["blind"]["pair_accuracy"], 0)
        self.assertEqual(result["visual"]["pair_accuracy"], 1)
        self.assertLess(result["shuffled"]["pair_accuracy"], 1)
        for r in self.runfile["predictions"]:
            self.assertNotEqual(r["id"], r["donor"])
        resumed = infer(self.public, "full", lambda *_: self.fail("Unexpected inference"),
                        {"model":"fixture"}, self.checkpoint)
        self.assertEqual(self.runfile, resumed)

    def test_missing_and_malformed(self):
        self.assertIsNone(normalize("yes or no"))
        self.assertEqual(normalize(" YES! "), "yes")
        self.runfile["predictions"].pop()
        report = self.scores(self.runfile)
        self.assertEqual(report["visual"]["invalid_or_missing"], 1)
        self.assertEqual(report["visual"]["accuracy"], 0.75)
        self.assertEqual(report["visual"]["pair_accuracy"], 0.5)
        for p in self.runfile["predictions"]:
            p["blind"] = "not sure"
        self.assertEqual(self.scores(self.runfile)["blind"]["invalid_or_missing"], 4)

    def test_reject_bad_records(self):
        for field, value in [("id", "1"), ("donor", "0"), ("shuffled", "fake"), ("blind", "fake")]:
            bad = copy.deepcopy(self.runfile)
            bad["predictions"][0][field] = value
            with self.assertRaises(ValueError):
                self.scores(bad)

    def test_notebook(self):
        nb = json.loads((HERE / "Colab-Factory.ipynb").read_text(encoding="utf-8"))
        code = ["".join(c["source"]) for c in nb["cells"] if c["cell_type"] == "code"]
        source = (HERE / "colab_factory.py").read_text(encoding="utf-8")
        self.assertIn(source.split('if __name__ == "__main__":')[0].strip(), code)
        for cell in code:
            if not cell.startswith("%pip"):
                compile(cell, "Colab-Factory.ipynb", "exec")

    @unittest.skipUnless((STRESS / "customer.zip").exists(), "local challenge unavailable")
    def test_real_public_zip_with_constant_predictions(self):
        path = STRESS / "customer.zip"
        self.assertEqual(digest(path), PUBLIC_SHA)
        for scope, expected in (("smoke",34), ("pilot",244), ("full",2400)):
            self.assertEqual(len(select(path, scope)), expected)

            def predict(text, png):
                if png is not None:
                    self.assertTrue(png.startswith(b"\x89PNG\r\n\x1a\n"))
                return "yes"

            run = infer(path, scope, predict, {"model":"constant"})
            report = grade(path, STRESS / "private.zip", run)
            for mode in report["scores"]["overall"].values():
                self.assertEqual(mode["total"], expected)
                self.assertEqual(mode["accuracy"], 0.5)
                self.assertEqual(mode["pairs"], expected // 2)
                self.assertEqual(mode["pair_accuracy"], 0)


if __name__ == "__main__":
    unittest.main()
