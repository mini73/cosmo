import hashlib
import json
from pathlib import Path
import unittest


class Corpus(unittest.TestCase):
    def test_frozen_inputs_and_answers(self):
        root = Path("generated")
        manifest = json.loads((root / "manifest.json").read_text())
        hashes = {row["sha256"] for row in manifest}
        self.assertGreaterEqual(len(hashes), 120)
        for row in manifest:
            self.assertEqual(hashlib.sha256((root / row["file"]).read_bytes()).hexdigest(), row["sha256"])
        answers = json.loads((root / "evaluation.json").read_text())
        self.assertEqual(answers, json.loads(Path("probes/frozen-evaluation.json").read_text()))
        self.assertEqual(sum(x["file"] is not None for x in answers), 30)
        self.assertEqual(sum(x["file"] is None for x in answers), 10)
        for row in answers:
            if row["file"]:
                self.assertTrue(row["file"].startswith("eval-"))
                self.assertTrue((root / row["file"]).is_file())
