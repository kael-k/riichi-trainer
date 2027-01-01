"""Held-out factual evaluation. Alternative discards have eligibility labels only."""

import numpy as np
from scipy.special import softmax

from train import BITS, grouped


def baseline(b):
    return dict(speed=float(b.speed.mean()), win=float((b.method > 0).mean()),
                eligible=float((b.masks > 0).mean()), dealIn=float((b.paid > 0).mean()),
                placement=(np.bincount(b.rank)[1:] / len(b.rank)).tolist(),
                net=float(b.net.mean()), gain=float(b.gain[b.method > 0].mean()),
                loss=float(b.losses.sum() / (b.paid > 0).sum()))


def predict(b, model):
    """Evaluate exported coefficients in the same order as the TS inference path."""
    h = {k: np.asarray(v) for k, v in model["heads"].items()}
    z = np.column_stack((np.ones(len(b.x)), b.x))
    logits = z @ h["eligible"].T
    logits[(b.forbid[:, None] & np.arange(8)) != 0] = -np.inf
    eligibility = softmax(logits, axis=1)
    paid = eligibility[b.chosen] @ h["transition"]
    survive = paid[:, 0]
    x = z[b.chosen]
    amounts = np.maximum(100, (x @ h["loss"][:-3])[:, None] + h["loss"][-3:])
    immediate = (amounts * (paid @ BITS)).sum(axis=1)
    speed = softmax(x @ h["speed"].T, axis=1)[:, 1]
    method = softmax(x @ h["method"].T, axis=1)
    return dict(
        policy=grouped(b.x @ h["policy"], b),
        eligible=1 - eligibility[:, 0],
        dealIn=1 - survive,
        loss=np.divide(immediate, 1 - survive, out=np.zeros_like(immediate), where=survive < 1),
        net=survive * (x @ h["survivalNet"]) - immediate,
        win=survive * (1 - method[:, 0]) * ~b.last,
        gain=np.maximum(100, x @ h["gain"]),
        speed=np.where(b.ready, 1, survive * speed * ~b.last),
        placement=softmax(x @ h["placement"].T, axis=1),
    )


def number(x):
    return round(float(x), 7)


def binary(y, pred, reference):
    def loss(p):
        p = np.clip(p, 1e-12, 1 - 1e-12)
        return dict(brier=number(np.mean((p - y) ** 2)),
                    logLoss=number(-np.log(np.where(y, p, 1 - p)).mean()))

    # Fixed edges include subdivisions for rare immediate risks.
    idx = np.digitize(pred, [0.005, .01, .02, .05, .1, .2, .4, .6, .8])
    reliability = []
    for i in np.unique(idx):
        group = idx == i
        reliability.append([int(group.sum()), number(pred[group].mean()), number(y[group].mean())])
    return dict(n=len(y), positives=int(y.sum()), predicted=number(pred.mean()),
                observed=number(y.mean()), **loss(pred), constant=loss(reference),
                reliability=reliability)


def regression(y, pred, reference):
    if not len(y):
        return None
    return dict(n=len(y), mae=number(np.abs(pred - y).mean()),
                constantMae=number(np.abs(reference - y).mean()),
                bias=number((pred - y).mean()), rmse=number(np.sqrt(np.mean((pred - y) ** 2))))


def placement(y, p):
    truth = np.eye(4)[y - 1]
    return dict(brier=number(np.mean(((p - truth) ** 2).sum(axis=1))),
                logLoss=number(-np.log(p[np.arange(len(y)), y - 1]).mean()),
                predicted=np.round(p.mean(axis=0), 6).tolist(),
                observed=np.round(truth.mean(axis=0), 6).tolist())


def assess(b, model, reference):
    p = predict(b, model)
    shape = -200 * b.shape[:, 0] + b.shape[:, 1]

    def top_share(scores):
        best = scores == np.repeat(np.maximum.reduceat(scores, b.start), b.widths)
        return best[b.chosen] / np.add.reduceat(best, b.start)

    paid = b.paid > 0
    win = b.method > 0
    rank = placement(b.rank, p["placement"])
    rank["constant"] = placement(b.rank, np.tile(reference["placement"], (len(b.rank), 1)))
    rank["byRank"] = [binary(b.rank == i + 1, p["placement"][:, i], reference["placement"][i])
                      for i in range(4)]
    report = dict(
        decisions=len(b.rank), alternatives=len(b.masks),
        speed=binary(b.speed, p["speed"], reference["speed"]),
        win=binary(win, p["win"], reference["win"]),
        eligible=binary(b.masks > 0, p["eligible"], reference["eligible"]),
        dealIn=binary(paid, p["dealIn"], reference["dealIn"]),
        net=regression(b.net, p["net"], reference["net"]),
        gain=regression(b.gain[win], p["gain"][win], reference["gain"]),
        loss=regression(b.losses[paid].sum(axis=1), p["loss"][paid], reference["loss"]),
        placement=rank,
        policy=dict(top1=number(top_share(p["policy"]).mean()),
                    logLoss=number(-np.log(p["policy"][b.chosen]).mean()),
                    shapeTop1=number(top_share(shape).mean()),
                    uniformTop1=number((1 / b.widths).mean())),
    )
    if b.held.any():
        sel = b.held
        report["reservedActors"] = dict(
            decisions=int(sel.sum()), top1=number(top_share(p["policy"])[sel].mean()),
            win=binary(win[sel], p["win"][sel], reference["win"]),
            dealIn=binary(paid[sel], p["dealIn"][sel], reference["dealIn"]),
            placement=placement(b.rank[sel], p["placement"][sel]))
    return report
