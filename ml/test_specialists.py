"""Cross-language policy parity, support safety and fixed artifact relationships."""
import json
import subprocess
import unittest
from pathlib import Path
from types import SimpleNamespace

from specialists import GOALS, feature_basis, supported, tilt
from train import digest, grouped, np

HERE = Path(__file__).parent


class SpecialistTests(unittest.TestCase):
    def test_fitted_and_supported(self):
        directory = HERE / "pilot/specialists"
        model = json.loads((directory / "specialists.json").read_text())
        self.assertEqual(model["balancedSha256"], digest(HERE / "pilot/model.json"))
        self.assertEqual(digest(directory / "specialists.json"),
                         json.loads((directory / "holdout.json").read_text())["modelSha256"])
        self.assertFalse(np.allclose(*[model["heads"][g] for g in GOALS]))
        for goal in GOALS:
            out = json.loads(subprocess.check_output(["node", HERE / "check.cjs", goal, "--parity"]))
            names = json.loads((HERE / "pilot/model.json").read_text())["features"]
            x = np.array([f["x"] for f in out["features"]])
            acts = out["actions"]
            b = SimpleNamespace(start=np.array([0]), widths=np.array([len(x)]))
            ref = grouped(x @ model["control"], b)
            expected = tilt(b, ref, feature_basis(x, names, goal), model["heads"][goal])
            np.testing.assert_allclose(expected, [a["policy"] for a in acts], atol=1e-10)
            self.assertAlmostEqual(expected.sum(), 1)
            mask = supported(b, ref)
            np.testing.assert_array_equal(ref[~mask], expected[~mask])
            self.assertEqual(acts[int(expected.argmax())]["tile"], 31)  # White, not red 5m
            red = next(i for i, a in enumerate(acts) if a["tile"] == 34)
            self.assertFalse(mask[red])
            for a in acts:
                p = a["placement"]
                self.assertAlmostEqual(a["utility"], (1 - p[3]) if goal == "avoid-last" else p[0])
    def test_mass_stays_local(self):
        b = SimpleNamespace(start=np.array([0, 3]), widths=np.array([3, 2]))
        ref = np.array([.54, .45, .01, .21, .79])
        f = np.array([[1.], [0.], [10000.], [0.], [1.]])
        prob = tilt(b, ref, f, np.array([10000.]))
        self.assertEqual(prob[2], ref[2])
        np.testing.assert_allclose(np.add.reduceat(prob, b.start), 1)
        self.assertTrue(np.all(prob > 0))


if __name__ == "__main__":
    unittest.main()
