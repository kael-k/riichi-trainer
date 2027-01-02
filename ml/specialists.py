"""Fit bounded discard specialists on the frozen Balanced split. Never fit on the later day."""
import argparse
import json
from pathlib import Path

from train import OBJECTIVES, classify, digest, export, grouped, load, np, policy, softmax
from archive import CREDIT, PILOT_SHA256
from evaluate import assess, number

HERE = Path(__file__).parent
BALANCED = HERE / "pilot/model.json"
TRAIN_DIGEST = "7701716e8c4560bf00aa8f980f30679a0a5cb53671578617a6c293e40cb1aaf2"
HOLDOUT_SHA = "f4826791243935ecb5d24ef88d0a338c779f5aee5ee618ae4955fd7aad2882eb"
GOALS = ("avoid-last", "play-for-first")
COLUMNS = ["shanten", "ukeire", "tenpaiOuts", "bonusKept", "valuePairs", "furitenWait",
           "unsafeRiichi", "seen", "centrality"]
# Fixed before looking at the holdout. Unsupported choices keep their original mass.
ABS_SUPPORT, REL_SUPPORT, LIMIT = .025, .25, .35
RIDGE, KL_BUDGET = .00015, .01


def feature_basis(x, names, goal):
    take = lambda n: x[:, names.index(n)]
    f = x[:, [names.index(n) for n in COLUMNS]]
    late = (take("round") >= 6/7 - 1e-6).astype(float)
    gap = take("gapToLast" if goal == "avoid-last" else "gapToFirst")
    return np.column_stack((f, late[:, None] * f, ((1 - gap) * late)[:, None] * f))


def supported(b, ref):
    peak = np.maximum.reduceat(ref, b.start)
    return ref >= np.repeat(np.maximum(ABS_SUPPORT, REL_SUPPORT * peak), b.widths)


def center(b, f, ref, mask):
    """Score basis for a softmax tilt *within* the supported subset."""
    mass = np.add.reduceat(ref * mask, b.start)
    weight = (ref * mask) / np.repeat(mass, b.widths)
    mean = np.add.reduceat(f * weight[:, None], b.start, axis=0)
    return (f - np.repeat(mean, b.widths, axis=0)) * mask[:, None]


def tilt(b, ref, f, beta):
    mask = supported(b, ref)
    delta = np.clip(center(b, f, ref, mask) @ beta, -LIMIT, LIMIT)
    moved = np.exp(delta) * ref * mask
    ratio = np.add.reduceat(ref * mask, b.start) / np.add.reduceat(moved, b.start)
    return np.where(mask, moved * np.repeat(ratio, b.widths), ref)


def state_forecast(b):
    """Out-of-fold baseline sees no candidate change or selected action. Split by whole game."""
    last = b.names.index("melds") + 1
    x = b.x[b.start, :last]
    out = np.empty((len(x), 4))
    for fold in range(3):
        held = b.group % 3 == fold
        model = classify(x[~held], b.rank[~held] - 1, 4)
        out[held] = softmax(model[:, 0] + x[held] @ model[:, 1:].T, axis=1)
    return out


def improve(b, ref, prior, goal):
    """One ridge-damped natural-gradient step on factual terminal placement utility.
    This is a behavior-model surrogate, not an unbiased off-policy estimator.
    No logged propensity, hidden tile or counterfactual rank is available.
    """
    f = feature_basis(b.x, b.names, goal)
    phi = center(b, f, ref, supported(b, ref))
    utility = np.asarray(OBJECTIVES[goal])
    residual = utility[b.rank - 1] - prior @ utility
    # Equal total weight per training game; rank labels repeat across decisions.
    w = 1 / np.bincount(b.group)[b.group].astype(float)
    w /= w.sum()
    grad = (residual * w) @ phi[b.chosen]
    weights = np.repeat(w, b.widths) * ref
    fisher = phi.T @ (weights[:, None] * phi)
    step = np.linalg.solve(fisher + RIDGE * np.eye(len(grad)), grad)
    half_norm = max(0, step @ fisher @ step / 2)
    return step * min(1, np.sqrt(KL_BUDGET / max(half_norm, 1e-15)))


def recommendations(b, p):
    # First legal variant wins ties, identical to the preview and native experiment.
    return np.minimum.reduceat(np.where(p == np.repeat(np.maximum.reduceat(p, b.start),
                                 b.widths), np.arange(len(p)), len(p)), b.start)


def policy_report(b, prob, ref, balanced):
    top = recommendations(b, prob)
    base = recommendations(b, ref)
    bal = recommendations(b, balanced)
    won = top == b.chosen
    loss = -np.log(np.clip(prob[b.chosen], 1e-15, 1))
    def summary(mask):
        return dict(n=int(mask.sum()), top1=number(won[mask].mean()), logLoss=number(loss[mask].mean()),
                    changedVsImitation=int((top[mask] != base[mask]).sum()),
                    changedVsBalanced=int((top[mask] != bal[mask]).sum()))
    all_rows = np.ones(len(won), bool)
    return dict(**summary(all_rows), reservedActors=summary(b.held) if b.held.any() else None,
                changedOutsideSupport=int(((top != base) & ~supported(b, ref)[top]).sum()),
                meanKLFromControl=number(np.add.reduceat(prob * np.log(prob/ref), b.start).mean()))


def manifest_at(path):
    return json.loads((path / "manifest.json").read_text())


def run(source, later, output):
    src, dst = manifest_at(source), manifest_at(later)
    if (src["decisionsSha256"] != TRAIN_DIGEST or src["archive"]["sha256"] != PILOT_SHA256
            or dst["archive"]["date"] != "2026-12-20" or dst["archive"]["sha256"] != HOLDOUT_SHA
            or dst["archive"]["sampled"] != 256 or dst["stride"] != 4):
        raise ValueError("source or frozen holdout differs from the registered protocol")
    balanced = json.loads(BALANCED.read_text())
    pilot = json.loads((HERE / "pilot/metrics.json").read_text())
    if digest(BALANCED) != pilot["modelSha256"] or balanced["decisionsSha256"] != TRAIN_DIGEST:
        raise ValueError("Balanced reference mismatch")
    output.mkdir(exist_ok=True, parents=True)
    train_split = load(source, src)
    _, b = next(train_split)
    print("Fitting behavior control", flush=True)
    coef = policy(b, None).round(9)
    ref = grouped(b.x @ coef, b)
    prior = state_forecast(b)
    heads = {g: improve(b, ref, prior, g).round(9) for g in GOALS}
    train_split.close()
    artifact = dict(format="riichilab-discard-tilt-v1", balancedSha256=digest(BALANCED),
                    decisionsSha256=TRAIN_DIGEST, credit=CREDIT + " New behavior and placement-specific fits.",
                    basis=COLUMNS, control=coef, heads=heads, support=dict(absolute=ABS_SUPPORT,
                    relative=REL_SUPPORT, maxLogTilt=LIMIT), trainingDecisions=len(b.rank))
    path = output / "specialists.json"
    export(artifact, path)
    del b, prior, ref
    _, b = next(load(later, dst, whole_day=True))
    ref = grouped(b.x @ coef, b)
    pb = grouped(b.x @ np.asarray(balanced["heads"]["policy"]), b)
    per_goal = {"balanced": policy_report(b, pb, ref, pb), "unweighted": policy_report(b, ref, ref, pb)}
    for g in GOALS:
        prob = tilt(b, ref, feature_basis(b.x, b.names, g), heads[g])
        per_goal[g] = policy_report(b, prob, ref, pb)
    report = dict(modelSha256=digest(path), source=src, holdout=dst, policies=per_goal,
                  sharedForecasts=assess(b, balanced, pilot["baseline"]))
    (output / "holdout.json").write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(json.dumps(per_goal, indent=2), flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for n in ("source", "later", "output"):
        p.add_argument(n, type=Path)
    a = p.parse_args()
    run(a.source, a.later, a.output)
