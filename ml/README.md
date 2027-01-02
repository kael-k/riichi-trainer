# Reproducing the Balanced discard pilot

This is an offline experiment. To inspect the included coefficients, use Node 26
and run `npm ci`, then `npm run dev`. Open **/ml/** on the printed local origin.
The standalone page deals a native table, compares unlocked discards and can sort
by policy, mean rank, hand points, speed, win or immediate risk. Use
`node ml/check.cjs` for all the fields of its initial position as JSON.
Classic, Heuristic and the production PWA have no dependency on the pilot.

## Data boundary

Ranked game logs from [RiichiLab (riichi.dev)](https://riichi.dev/games/downloads),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We filtered and sampled
the December 13, 2026 UTC partition, validated replays, derived features and
labels and fitted new coefficients. Retain the attribution and modification
history in [NOTICE.md](NOTICE.md), the model and any downstream exports.
See [the model card](MODEL_CARD.md) for support, metrics and limitations.

Use the commands below from the repository root. Keep the archive, manifests
and per-decision records private **outside the Vite root**. Only the archive
command needs network access after dependency installation. It caches one
published index and one checksummed ZIP. Use a fresh directory if selecting a
new day missing from a cached index. Do not use the research archive, mixed
seats, human records or pretrained models.

```sh
npm ci
python3.12 -m venv ../balanced-env
. ../balanced-env/bin/activate
python -m pip install -r ml/requirements.txt
python -m pip check
python -m unittest discover -s ml -v
python ml/archive.py ../balanced-data --date 2026-12-13
python ml/prepare.py ../balanced-data ../balanced-data/run --date 2026-12-13 --matches 1000 --stride 4 --workers 5
python ml/train.py ../balanced-data/run ../balanced-data/balanced --objective balanced
```

Review the generated `metrics.json` against [the checked report](pilot/metrics.json).
Verify the archive and decision digests, ordered split digests, support and held-out
metrics. The same numerical stack should reproduce `model.json`. BLAS, CPU or
solver changes can perturb floating-point values. Keep coefficients and metrics
together. To intentionally refresh the preview copy **both** reviewed JSON files
to `ml/pilot/` and rerun Python tests, `npm test`, `npm run lint`, `npm run build`
and `npm run docs:build` in that order. Never copy raw or per-decision files.
Use one training process per work directory because the encoder regenerates its
memory-mapped matrix there.

## Pipeline

1. `archive.py` checks the official daily object key, ZIP size and SHA-256,
   UTC finish date, unique match ID, four positive and distinct bot IDs, scores,
   ranks and explicit clean result flags. The ranked product defines hanchan.
   MJAI alone cannot reliably distinguish an East-only game from a bankruptcy.
   Within eligible matches, sample chronological midpoints without replacement.
2. `validate.py` replays all actions with [RiichiEnv 0.4.12](https://github.com/smly/RiichiEnv/releases/tag/v0.4.12),
   the four-player red half-game and the source rules preset. Check event order,
   tile supply, declarations, legal actions with `validate_actions` and `last_error`,
   deposits, settlement continuity, hand progression and terminal scores/ranks.
   One unexplained mismatch rejects the entire match. Inspect quarantine counts
   before scaling. This checks recorded settlement accounting without independently
   rescoring each yaku, pao and exceptional payout.
3. `prepare.py` samples unlocked decisions with a match-seeded RNG before
   outcome selection. The callback precedes any declaration on the same discard.
   Equal plain copies collapse into one action. IDs 34–36 denote red fives.
   Public counts include called tiles once and keep the original river for
   genbutsu. Each legal branch uses an isolated clone to label which seats could
   ron. The chosen action alone supplies actual outcomes. Full-information state
   never crosses the feature boundary. The pinned private legal-action method
   requires renewed fixture and archive checks on engine upgrades.
4. `encode.cjs` calls the same 79-column TypeScript feature function as inference.
   Only `p` is passed. Abort on invalid numbers, variant drift, tenpai disagreement
   or a legal ron conflicting with own-river safety. Candidate features and
   outcomes are stored separately in memory. No inferred threat table,
   Heuristic priors, player identity, future action, wall order or hidden hand
   enters the fitted inputs. The adapter accepts only supported four-player
   positions. Fields and horizons are explained in [the teaching notes](../docs/model/learned.md).
5. `train.py` fits linear conditional choice, masked softmax, empirical payment
   and regularized point heads on the earlier split. `evaluate.py` reads the
   rounded exported coefficients. Validation and test are chronological whole
   matches. Tests compare TypeScript and Python predictions on a native table.

## Specialist handoff

Only Balanced has been run. Future runs can reuse the **same prepared directory**
sequentially. Save to separate paths.

```sh
python ml/train.py ../balanced-data/run ../balanced-data/avoid-last --objective avoid-last
python ml/train.py ../balanced-data/run ../balanced-data/play-for-first --objective play-for-first
```

The three rank utility vectors are `[-1,-2,-3,-4]`, `[1,1,1,0]` and
`[1,0,0,0]`. In each run, the legal-action softmax policy is freshly fitted
by minimizing weighted negative log likelihood of the recorded discard plus
half the squared coefficient norm. Each decision gets weight
`exp((utility[finish] - min) / (max - min))`, normalized to mean one.
Thus a best finish receives about 2.72 times the weight of a worst finish.
Repeated states from a long game contribute more total weight.

Changing the objective changes the policy fit. Distribution and payment heads
are objective-independent and may be identical. The expectation of the utility
under the rank distribution is a separate diagnostic. Switching that function
alone cannot create another trained policy. `predictDiscards` understands the
three schemas. The native preview deliberately accepts only Balanced. No
specialist artifact or switch ships. Do not present weighted imitation as
optimal play. See the model card for the evidence needed before selecting or
deploying a policy.
