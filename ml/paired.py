"""Run fixed duplicate-wall native matches; bootstrap paired four-seat seed clusters."""
import argparse
import hashlib
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

HERE = Path(__file__).parent
AGENTS = ("balanced", "unweighted", "avoid-last", "play-for-first")
N = 32


def run(directory, workers, output):
    directory.mkdir(exist_ok=True, parents=True)
    def part(seeds):
        subprocess.run(["node", HERE / "paired.cjs", str(seeds[0]), str(seeds[-1] + 1),
                        directory], check=True)
    with ThreadPoolExecutor(workers) as pool:
        list(pool.map(part, np.array_split(np.arange(N), workers)))
    rows = [json.loads((directory / f"paired-{s}.json").read_text()) for s in range(N)]
    ids = np.random.default_rng(20261220).integers(N, size=(10000, N))
    def metrics(rr):
        return np.stack((rr, rr == 1, rr == 4), axis=-1).mean(axis=1)
    paired = {}
    for a in AGENTS:
        ranks = np.array([[k["rank"] for k in r[a]] for r in rows])
        vals = metrics(ranks)
        comparisons = {}
        for base in ("balanced", "unweighted"):
            if base == a:
                continue
            rr = np.array([[k["rank"] for k in r[base]] for r in rows])
            diff = vals - metrics(rr)
            comparisons[base] = dict(delta=diff.mean(axis=0).round(6).tolist(),
                percentile95=np.quantile(diff[ids].mean(axis=1), [.025, .975], axis=0).T.round(6).tolist(),
                differentFinalRank=int((ranks != rr).sum()))
        paired[a] = dict(mean=vals.mean(axis=0).round(6).tolist(),
                         decisions=sum(k["decisions"] for r in rows for k in r[a]),
                         counts=np.bincount(ranks.flatten(), minlength=5)[1:].tolist(),
                         vs=comparisons, ranksBySeed=ranks.tolist())
    report = dict(seedPrefix="specialists-frozen-v1", seedGroups=N, seatsPerGroup=4,
                  matches=N * 4 * len(AGENTS), metrics=["mean rank", "first rate", "fourth rate"],
                  artifactSha256=hashlib.sha256((HERE / "pilot/specialists/specialists.json").read_bytes()).hexdigest(),
                  policies=paired)
    output.write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("scratch", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--workers", type=int, default=4)
    a = p.parse_args()
    if not 1 <= a.workers <= N:
        p.error("workers must be between 1 and 32")
    run(a.scratch, a.workers, a.output)
