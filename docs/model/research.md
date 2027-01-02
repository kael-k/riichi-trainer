# Research notes and historical checks

These notes preserve the assumptions, fixture positions, sample sizes and results of individual
investigations. **They describe the code and experiments at the time of each study.** In particular,
historical comparisons with “Statistical” are comparisons with an internal reference, not with a
second model a learner can select today.

## Changes to the playing Heuristic

- [Scoring every tenpai discard](./heuristic-ready-cuts.md) explains when a narrow wait is the only
  one with a yaku, with independent draw checks and paired matches in both variants.

- [Competing ordinary and seven-pairs routes](./heuristic-closed-routes.md): a separate deep ordinary-hand continuation and the held-out draw experiments.

- [Closed ready hands waiting on a five](./heuristic-ready-five.md): splitting unseen red and plain
  winning copies changes payouts without changing outs.
- [When there are too few own draws to win](./heuristic-winless-tenpai.md): reaching tenpai can
  still matter.
- [Unseen bonus inventory](./heuristic-unseen-dora-research.md) and
  [riichi payout follow-up](./heuristic-riichi-payout.md): which payout adjustment survived a
  held-out simulated test, and why it was not applied to inferred open hands.

## Replay evidence and experiments

- [Balanced learning pilot](./learned.md) covers an isolated learned model trained from licensed bot games and two proposed specialist objectives.

- [Yonma open-hand discard rows](./heuristic-open-rows.md) and
  [closed damaten](./heuristic-damaten.md): what can be flagged for explanation versus priced as a
  threat.
- [Public yakuman clues](./heuristic-yakuman-clues.md): a possible feed is not a concealed-hand read
  or a new deal-in probability.
- [Late yakuless calls](./heuristic-yakuless-calls.md) and
  [sensitivity to omitted endings](./heuristic-call-robustness.md): reaching tenpai does not
  automatically justify a call.
- [Calling to break ippatsu](./heuristic-ippatsu-research.md) and
  [the conditional premium](./heuristic-ippatsu-window.md): a changed yaku is not the expected
  benefit of calling.
- [Final-orbit shadow](./heuristic-shadow.md) and
  [the unresolved continuation](./heuristic-shadow-continuation.md): reported scenarios are not live
  action values.
- [The search boundary after a call](./heuristic-search-depth.md): why better agreement with a
  deeper evaluator did not justify changing the playing policy.
- [Four matching opening winds](./heuristic.md#four-matching-opening-winds): a declaration
  adjustment that shipped versus a redeal comparison that remains diagnostic.

The
[pre-consolidation model documentation](https://github.com/kael-k/riichi-trainer/tree/27393d6/docs/model)
preserves earlier derivations, benchmark timings and the two-model comparison as they were written.
Its public choices and validation claims are not a guide to the current app.

For the current behavior, use the [learner guide](./compare-discards.md),
[evidence contract](./discard-analysis.md) and [limits](./limits.md). For the decision to keep the
old mathematics but retire the public model, see [the ADR](./consolidation.md).
