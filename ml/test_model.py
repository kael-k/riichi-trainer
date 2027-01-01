"""Cross-language parity on one native synthetic table, with no replay downloads."""

import json
import subprocess
import unittest
from pathlib import Path
from types import SimpleNamespace

from train import BITS, OBJECTIVES, digest, np, transitions
from evaluate import predict

HERE = Path(__file__).parent


class ModelTests(unittest.TestCase):
    def test_empirical_claims(self):
        counts, table = transitions(np.array([0, 1, 3, 3, 6, 7]), np.array([0, 0, 1, 3, 6, 0]))
        self.assertEqual(counts[3, 1], 1)
        self.assertEqual(counts[3, 3], 1)
        np.testing.assert_allclose(table.sum(axis=1), 1)
        for m, sub in zip(*np.nonzero(table)):
            self.assertEqual(m & sub, sub)
            self.assertLess(BITS[sub].sum(), 3)
        with self.assertRaises(ValueError):
            transitions(np.array([1]), np.array([2]))

    def test_export_and_parity(self):
        path = HERE / "pilot/model.json"
        model = json.loads(path.read_text())
        metrics = json.loads((HERE / "pilot/metrics.json").read_text())
        self.assertEqual(digest(path), metrics["modelSha256"])
        self.assertEqual(model["decisionsSha256"], metrics["manifest"]["decisionsSha256"])
        self.assertEqual(model["utility"], OBJECTIVES["balanced"])
        data = json.loads(subprocess.check_output(["node", HERE / "check.cjs", "--parity"]))
        actions, features = data["actions"], data["features"]
        by_tile = {a["tile"]: a for a in actions}
        for key in ("eligible", "dealIn"):
            self.assertEqual(by_tile[4][key], by_tile[34][key])
        self.assertNotEqual(by_tile[4]["winGain"], by_tile[34]["winGain"])
        n = len(actions)
        self.assertGreater(n, 1)
        batch = SimpleNamespace(
            x=np.asarray([f["x"] for f in features]),
            forbid=np.array([f["safe"] for f in features]) @ np.array([1, 2, 4]),
            chosen=np.arange(n), start=np.array([0]), widths=np.array([n]),
            last=np.full(n, data["last"]), ready=np.array([f["shanten"] == 0 for f in features]),
        )
        expected = predict(batch, model)
        for key, values in expected.items():
            label = "winGain" if key == "gain" else key
            observed = [a[label] if a[label] is not None else 0 for a in actions]
            np.testing.assert_allclose(observed, values, atol=1e-5, err_msg=label)


if __name__ == "__main__":
    unittest.main()
