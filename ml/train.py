"""Fit one public discard model on a verified chronological split. CPU only."""

import argparse
import hashlib
import json
import os
import subprocess
from pathlib import Path

# Deterministic reductions and bounded CPU use even on a shared workstation.
for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[key] = "1"

import numpy as np
from scipy.optimize import minimize
from scipy.special import softmax

from archive import CREDIT, FIRST_DAY, PILOT_SHA256

OBJECTIVES = {
    "balanced": [-1, -2, -3, -4],
    "avoid-last": [1, 1, 1, 0],
    "play-for-first": [1, 0, 0, 0],
}
BITS = (np.arange(8)[:, None] & (1 << np.arange(3))) > 0


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def load(directory, manifest, *, whole_day=False):
    """Keep each action set intact. Labels, grouping and identity flags stay outside X."""
    source = directory / "decisions.jsonl"
    if digest(source) != manifest["decisionsSha256"] or manifest["credit"] != CREDIT:
        raise ValueError("stale or uncredited decisions")
    encoder = Path(__file__).with_name("encode.cjs")
    subprocess.run(["node", encoder, directory], check=True)
    names = json.loads((directory / "columns.json").read_text())
    matrix = np.memmap(directory / "features.f32", dtype=np.float32, mode="r")
    matrix = matrix.reshape(-1, len(names) + 3)
    splits = manifest["splits"]
    train = splits["train"]["matches"]
    valid = train + splits["validation"]["matches"]
    partitions = (("train", train), ("validation", valid - train), ("test", splits["test"]["matches"]))
    if whole_day:
        partitions = (("holdout", sum(n for _, n in partitions)),)
    cursor = 0
    with source.open() as f:
        for label, count in partitions:
            rows, chunks = [], []
            for game_index in range(count):
                game = json.loads(next(f))
                n = sum(len(r["masks"]) for r in game["rows"])
                if label != "train" or not game["reserved"]:
                    chunks.append(matrix[cursor:cursor+n])
                    for r in game["rows"]:
                        r["last"] = r.pop("p")["wallLeft"] == 0
                        r["group"] = game_index
                        rows.append(r)
                cursor += n
            yield label, Batch(names, rows, np.concatenate(chunks))
        if cursor != len(matrix) or next(f, None) is not None:
            raise ValueError("mismatched features or split sizes")


class Batch:
    def __init__(self, names, rows, matrix):
        self.names = names
        self.x = matrix[:, 3:].astype(float)
        self.shape = matrix[:, :2]
        self.forbid = matrix[:, 2].astype(int)
        self.masks = np.array([m for r in rows for m in r["masks"]])
        self.widths = np.array([len(r["masks"]) for r in rows])
        self.start = np.cumsum(self.widths) - self.widths
        self.chosen = self.start + np.array([r["index"] for r in rows])
        for key in ("rank", "speed", "gain", "method", "net", "losses", "held", "last", "ready", "group"):
            setattr(self, key, np.array([r[key] for r in rows]))
        self.paid = (self.losses > 0) @ (1 << np.arange(3))


def optimize(fn, initial):
    result = minimize(fn, initial.ravel(), jac=True, method="L-BFGS-B",
                      options=dict(maxiter=400, ftol=1e-9))
    if not result.success:
        raise RuntimeError(result.message)
    return result.x.reshape(initial.shape)


def grouped(z, batch):
    scaled = np.exp(z - np.repeat(np.maximum.reduceat(z, batch.start), batch.widths))
    return scaled / np.repeat(np.add.reduceat(scaled, batch.start), batch.widths)


def policy(batch, utility):
    """Outcome-weighted conditional logit over legal alternatives in each position."""
    weight = np.ones(len(batch.rank))
    if utility is not None:
        returns = np.asarray(utility, float)
        if not np.ptp(returns):
            raise ValueError("use None for unweighted imitation")
        weight = np.exp((returns[batch.rank - 1] - returns.min()) / np.ptp(returns))
        weight /= weight.mean()
    repeated = np.repeat(weight, batch.widths)
    x = batch.x

    def objective(beta):
        prob = grouped(x @ beta, batch)
        loss = -np.log(prob[batch.chosen]) @ weight + 0.5 * beta @ beta
        prob[batch.chosen] -= 1
        return loss, (prob * repeated) @ x + beta

    return optimize(objective, np.zeros(x.shape[1]))


def classify(x, y, classes, forbid=None):
    """L2-regularized softmax. Structural zeros apply during fitting and inference."""
    counts = np.bincount(y, minlength=classes)
    if np.any(counts == 0):
        raise ValueError(f"insufficient class support: {counts}")
    # Approximate block Hessian at the class priors. This rescaling makes the
    # rare joint ron classes tractable without reweighting their frequencies.
    center = x.mean(axis=0)
    x = np.column_stack((np.ones(len(x)), x - center))
    covariance = x.T @ x / len(x)
    penalty = 4 * np.eye(x.shape[1])
    penalty[0, 0] = 0
    scale = np.array([np.linalg.inv(np.linalg.cholesky(
        n * (1 - n / len(x)) * covariance + penalty)) for n in counts])

    def transform(flat):
        return np.einsum("ki,kij->kj", flat.reshape(classes, -1), scale)

    init = np.zeros((classes, x.shape[1]))
    init[:, 0] = np.log(counts / len(x)) / scale[:, 0, 0]
    excluded = None if forbid is None else (forbid[:, None] & np.arange(classes)) != 0
    index = np.arange(len(y)), y

    def objective(flat):
        beta = transform(flat)
        z = x @ beta.T
        if excluded is not None:
            z[excluded] = -np.inf
        prob = softmax(z, axis=1)
        loss = -np.log(prob[index]).sum() + 2 * np.sum(beta[:, 1:] ** 2)
        prob[index] -= 1
        grad = prob.T @ x
        grad[:, 1:] += 4 * beta[:, 1:]
        return loss, np.einsum("kj,kij->ki", grad, scale).ravel()

    beta = transform(optimize(objective, init))
    beta[:, 0] -= beta[:, 1:] @ center
    return beta


def ridge(x, y):
    if len(y) < 100:
        raise ValueError("insufficient settlement support")
    centered = x - x.mean(axis=0)
    beta = np.linalg.solve(centered.T @ centered + 10 * np.eye(x.shape[1]), centered.T @ y)
    return np.r_[y.mean() - x.mean(axis=0) @ beta, beta]


def transitions(eligible, paid):
    """Empirical joint payment given eligibility. Shrink sparse masks toward pooled claims."""
    if np.any(paid & ~eligible) or np.any(paid == 7):
        raise ValueError("impossible ron payment")
    counts = np.zeros((8, 8), int)
    np.add.at(counts, (eligible, paid), 1)
    claim = BITS[paid].sum() / BITS[eligible].sum()
    table = counts.astype(float)
    for mask in range(8):
        for subset in range(8):
            if subset & ~mask:
                continue
            # Three simultaneous claims abort this hand under the source rules.
            p = claim ** subset.bit_count() * (1 - claim) ** (mask ^ subset).bit_count()
            table[mask, subset if subset != 7 else 0] += 5 * p
    return counts, table / table.sum(axis=1, keepdims=True)


def fit(b, objective):
    x = b.x[b.chosen]
    survive = b.paid == 0
    progress = survive & ~b.ready.astype(bool) & ~b.last
    winners = b.method > 0
    row, seat = np.nonzero(b.losses)
    counts, transition = transitions(b.masks[b.chosen], b.paid)
    support = dict(decisions=len(x), alternatives=len(b.x), eligibility=np.bincount(b.masks),
                   payments=counts, winMethods=np.bincount(b.method), speed=int(progress.sum()),
                   placements=np.bincount(b.rank)[1:])
    utility = OBJECTIVES[objective]
    # Aka changes points, never legal ron. These are the only two features
    # that distinguish a red cut from the plain five in the same hand.
    risk = b.x.copy()
    risk[:, [b.names.index("red"), b.names.index("bonusKept")]] = 0
    eligible = classify(risk, b.masks, 8, b.forbid)
    del risk
    heads = dict(
        policy=policy(b, utility),
        eligible=eligible,
        transition=transition,
        loss=ridge(np.column_stack((x[row], np.eye(3)[seat])), b.losses[row, seat]),
        speed=classify(x[progress], b.speed[progress], 2),
        method=classify(x[survive & ~b.last], b.method[survive & ~b.last], 3),
        gain=ridge(x[winners], b.gain[winners]),
        survivalNet=ridge(x[survive], b.net[survive]),
        placement=classify(x, b.rank - 1, 4),
    )
    return dict(format="riichilab-discard-v1", objective=objective, utility=utility,
                credit=CREDIT + " Fitted from scratch for this experimental model.",
                features=b.names, support=support, heads=heads)


def export(data, path):
    def rounded(values):
        return values.round(9).tolist()
    text = json.dumps(data, default=rounded, allow_nan=False, separators=(",", ":"))
    path.write_text(text + "\n")
    return json.loads(text)


def run(directory, output, objective):
    from evaluate import assess, baseline

    manifest = json.loads((directory / "manifest.json").read_text())
    archive = manifest["archive"]
    if (archive["date"] < FIRST_DAY or (archive["date"] == FIRST_DAY
            and archive["sha256"] != PILOT_SHA256)):
        raise ValueError("unapproved day or archive")
    output.mkdir(parents=True, exist_ok=True)
    report = dict(objective=objective, manifest=manifest)
    for split, batch in load(directory, manifest):
        print(f"{split}: {len(batch.rank)} decisions, {len(batch.x)} alternatives", flush=True)
        if split == "train":
            reference = baseline(batch)
            model = fit(batch, objective)
            model["source"] = manifest["archive"]["source"]
            model["date"] = archive["date"]
            model["decisionsSha256"] = manifest["decisionsSha256"]
            path = output / "model.json"
            model = export(model, path)
            report.update(modelSha256=digest(path), support=model["support"], baseline=reference)
        else:
            report[split] = assess(batch, model, reference)
    (output / "metrics.json").write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--objective", required=True, choices=OBJECTIVES)
    args = parser.parse_args()
    run(args.directory, args.output, args.objective)
