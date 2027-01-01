# Balanced v1 model card

**Research only.** This is an unlocked discard policy and a set of outcome
estimators for four-player red-five hanchan. The [local preview](README.md)
uses them for comparison. Classic, Heuristic, deterministic scoring, settings
and production recommendations remain unchanged. There is no claim of
competitive strength, causal treatment effects or calibrated human risk.

## Provenance and split

[RiichiLab (riichi.dev)](https://riichi.dev/games/downloads) ranked logs,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We selected the
December 13, 2026 UTC archive by **game finish**, extracted public decisions
and separate outcome labels and fitted the included JSON from scratch.
See [NOTICE](NOTICE.md) for terms, dependencies and attribution,
[the training guide](README.md) for commands and [metrics](pilot/metrics.json)
for the exact URL, digests, split boundaries, counts and reliability tables.
No external model weights or historical Heuristic aggregates were used. The
existing Heuristic retains its separate [historical data](../docs/model/heuristic.md).

- ZIP size 70,705,051 bytes, SHA-256
  `e1f578e4b6d38f02bf2099927eb835399a69f734771e79a118567402647e9c63`.
  The index listed 10,897 four-player and 6,608 three-player games. Of the
  former, 37 failed the penalty check and another 255 the disconnect check.
  The remaining 10,605 had eligible four-bot seat metadata.
- Selected 1,000 chronological midpoints. All passed the final replay checks.
  Two lacked a header UUID and were matched by their unique archive member,
  scores and ranks. No action receipts appeared. [Protocol](https://riichi.dev/docs/protocol)
  acknowledgments can flag defaults, but [timeouts](https://riichi.dev/docs/ranked#timeout)
  may look like ordinary passes or tsumogiri here. Penalized games were excluded.
  Residual substitutions can affect decisions, continuation and final ranks.
- The first 700 matches formed the training window. We withheld all 160
  containing a reserved bot ID (SHA-256 of the decimal ID modulo 16 equals
  zero). That leaves 540 matches, 106 bot IDs and 66,015 decisions for fitting
  after sampling each unlocked discard with probability 1/4. No per-bot
  values enter the features. The next 150 matches supply 17,453 validation
  decisions. The final 150 supply 18,005 test decisions. Same-day play and
  repeated bots make this a narrow evaluation. Families are unknown.
- Validation and test contain whole matches. No one match spans partitions.
  Metrics weight decisions, so repeated outcomes within a hand or match are
  correlated. The test set was seen during development before a red-five
  rule correction. Treat these as exploratory results. Reserve fresh days
  before tuning for release.

## Estimators and support

The input uses 79 shared, bounded columns. The policy learns a conditional
choice over each legal set, weighted by eventual finish. It is trained only
on recorded choices. See [the objective definitions](README.md#specialist-handoff).
All other heads use unweighted supervision. Their predictions are associations
under observed play. The paired defense and survival design was informed by
[Nyckelfågeln](https://github.com/edgy-raven/nyckelfageln/blob/main/model/ARCHITECTURE.md).
No upstream code or parameters were copied.

- Joint immediate eligibility uses masked multinomial regression with eight
  labels, from 709,407 legal alternatives. Counts for masks 0 through 7
  were 689644, 6106, 6502, 136, 6732, 146, 135 and 6. Bits denote clockwise
  opponents. Genbutsu rules exclude impossible seats, and the classifier
  drops red and retained bonus columns so equivalent fives share eligibility.
- On recorded discards 607 had at least one eligible seat and 555 paid.
  Only six had two eligible opponents. No recorded choice had three.
  The payment table estimates the paid subset given the legal subset,
  adding five pseudo-observations per mask from a pooled independent claim
  rate. Three simultaneous claims map to an abort. The unseen triple row
  is entirely assumption-driven. No context-dependent claim policy has
  been learned. The pooled conditional loss regression uses the actual
  560 seat payments, with winner offset indicators.
- Given no immediate payment, predict near-term readiness and win method
  by softmax and net points by ridge regression. Set readiness to one for
  structural tenpai, and new progress and future wins to zero when the
  live wall is empty. Conditional gross gain uses 11,667 wins. Amount
  regressions have a 100-point floor. Separate placement logits use all
  recorded decisions. The [teaching notes](../docs/model/learned.md)
  give the exact horizons and how immediate losses enter net points once.
- Coefficients use L2 regularization, with no class-frequency weighting.
  The solver uses curvature scaling for sparse classes. The use of structured
  features and a linear policy restricts state-dependent tradeoffs.

## Held-out measurements

All comparisons use logged decisions except immediate eligibility, which
can be checked on all 193,595 test alternatives. Lower is better for these
errors. The constant predictor is the corresponding training frequency or
mean. Multiclass Brier sums squared errors across the four ranks.

| Target            | Validation Brier | Test Brier | Constant Brier | Test log loss | Constant log loss |
| ----------------- | ---------------: | ---------: | -------------: | ------------: | ----------------: |
| Ready in 2        |          0.07634 |    0.07735 |        0.17051 |       0.25146 |           0.52444 |
| Hand win          |          0.13412 |    0.13345 |        0.15077 |       0.42029 |           0.47896 |
| Any legal ron     |          0.02454 |    0.02403 |        0.02620 |       0.09279 |           0.12391 |
| Immediate payment |          0.00803 |    0.00823 |        0.00853 |       0.03981 |           0.04951 |
| Final placement   |          0.60916 |    0.63948 |        0.74998 |       1.17597 |           1.38626 |

| Test points target               | Decisions | Mean absolute error | Constant MAE | Signed bias |
| -------------------------------- | --------: | ------------------: | -----------: | ----------: |
| Conditional gross win            |     3,329 |               2,977 |        3,647 |        +228 |
| Conditional immediate joint loss |       155 |               2,913 |        3,298 |        +314 |
| Net hand change                  |    18,005 |               2,808 |        2,816 |         +35 |

**Risk is overstated.** The mean immediate payment prediction was 1.144%
against 0.861% observed. For the 700 test predictions in [5%, 10%), the
average was 6.88% against 5.29% observed. Hand wins averaged 18.06% predicted
and 18.49% observed. The report stores each reliability row as count, mean
prediction and observed rate in increasing fixed bins. Readiness includes
already-tenpai hands, and the placement head sees current scores. Aggregate
fit on these tasks is weak evidence of discard quality. Net MAE improves
only eight points over the constant predictor.

The policy matched the logged choice on 54.30% of validation and 54.71% of
test decisions. Test log loss was 1.293. Choosing the lowest shanten then
highest ukeire matched 47.28%, and uniform choice 9.78%, with fractional
credit for ties. This is a shape baseline, not the full Classic or Heuristic
player. Reserved test actors contributed 1,225 decisions with 57.14% agreement,
placement Brier 0.635 and only nine immediate payments. These are imitation
and forecasting measures. They do not measure match strength.

## A native example

The reproducible `node ml/check.cjs` example uses seed `bamboo-26` after 24
discards. Here are three of the ten legal variants, rounded for readability.

| Discard      | Shanten / ukeire | Policy | Ready in 2 | Hand win | Gain if won | Legal ron | Deal-in | Loss if paid |  Net | Utility |
| ------------ | ---------------- | -----: | ---------: | -------: | ----------: | --------: | ------: | -----------: | ---: | ------: |
| White dragon | 1 / 19           | 98.54% |     28.52% |   14.12% |       9,675 |    0.106% |  0.095% |        7,269 | +358 |  −2.549 |
| Plain 5m     | 1 / 7            |  0.17% |     17.98% |   10.50% |       9,041 |    3.618% |  3.380% |        7,087 | −363 |  −2.554 |
| Red 5m       | 1 / 7            |  0.06% |     16.34% |   12.20% |       7,281 |    3.618% |  3.380% |        7,452 | −697 |  −2.429 |

White is genbutsu to West and North. The estimated first-through-fourth
distribution after cutting it is 24.35%, 23.55%, 24.94%, 27.17%. The red
discard's more favorable predicted rank despite worse hand points illustrates
the danger of maximizing an observational placement estimate on rarely
chosen actions. No action-specific confidence interval is available.

## Cost and deployment

The local CPU run took about 20 seconds to replay and prepare with five
workers and 241 seconds to encode, fit and evaluate using one numerical
thread on Linux x86-64. It used about 473 MiB of derived scratch files plus
the ZIP and environment. The JSON model is 23,361 bytes with SHA-256
`0629d688df6448f9bedcacdda3949e00bc44974219768288e8910445d3ac39b3`.
Native TypeScript evaluates it locally without a server, ONNX or GPU.
In a headless Chromium 158 desktop smoke test with a 320-pixel viewport,
50 warm opening deals took approximately 20 ms median and 37 ms p95
through synchronous layout, including position generation and DOM updates.
These are exploratory development-server timings, excluding paint, on a
shared host. No physical phone, Safari or offline PWA integration was tested.

A bounded next run can use the same pinned archive and commands with
`--matches 2000 --stride 4` and a separate work directory. Budget roughly
twice the matrix disk and working memory, monitor peak RAM and revise
the in-memory fitter before attempting an entire corpus. Changing midpoint
sampling also changes the splits. For prospective evaluation reserve a new
eligible day, verify its index digest and rule version and extend the
single-day loader to freeze training and calibration before that evaluation.

## Next gates

1. Keep this restricted to unlocked discards. Riichi declarations, calls,
   kans, passes and wins need separate legal sets and objectives. Native
   [match settlement](../src/core/match.ts) and [supported endings](../docs/model/limits.md)
   differ from the source, including multiple ron, late dealer termination
   and West extensions. A source-rule estimate is not an exact native payout.
2. Collect more **licensed** finished bot games in bounded, audited batches,
   retain a later untouched test set and evaluate per phase, seat, riichi
   status and opponent family when known. Require credible reliability
   intervals by match, meaningful incremental value over public-state and
   constant baselines and sufficient support for claims before grading.
   In particular, don't use close net or rank differences to mark errors.
3. The [two planned training commands](README.md#specialist-handoff) refit
   separate outcome-weighted imitation policies. Neither specialist was
   trained. Rank rescoring alone cannot optimize a policy. Unobserved alternatives
   lack factual returns. No logged propensities support unbiased importance
   weighting here. For policy improvement use a validated rule-matched
   simulator or conservative offline learning with action-support checks.
   Compare against frozen baselines with duplicate walls, rotated seats and
   paired match uncertainty for mean rank, fourth rate and first rate.
   No paired strength experiment or third-party comparator was used here.
4. Before integration, benchmark real mobile browsers, cold load, offline
   storage and fallback behavior. Sanma needs independent data gates,
   rule validation, feature masks, payout definitions, training and test results.
