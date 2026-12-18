# Unseen bonus tiles and immediate riichi payouts

[The inventory audit](./heuristic-unseen-dora-research.md) measured concealed
bonus tiles, not what a winning hand would pay. This follow-up tests the
**conditional ron payout** on recorded winners, with the same pre-discard
information available to the actual discarder. No unseen opponent hand
or ura indicator enters the feature.

## Mechanism

For a declared opponent, allocate face-down dora and the missing physical red
fives in proportion to their public concealed-slot count. This yields an
expected concealed bonus han, not the chance of a winning tile. Tagged tiles
left in either wall or other hands are part of the same unseen pool. A red
five of the indicated dora kind contributes both bonuses.

The baseline riichi payout already includes bonus tiles and other situational
yaku on average. Do not add the extra han to it. Instead fit a **bounded relative
adjustment around a reference center weighted by base payout**. Consequently it
redistributes the reference average rather than increasing it a second time.
Clamp unseen-han feature values to the reference range and cap any individual
rescale at 20%. Honba is added afterward, without rescaling.

Only the Heuristic's immediate, payer-specific ron payout uses the treatment,
and only on explicit riichi in four-player red-five games without kiriage.
The same pricing is used by the immediate fold ranking and the replay shadow.
The probability of dealing in, other seats' tsumo, future risk proxy,
inferred-open payout and Statistical behavior are unchanged.

## Frozen payout check

Fit once on 1,536 isolated simulated hands, then compare against the existing
per-seat payout on two disjoint sets of previously recorded simulated games.
Use only observed rons for which the existing model already had a positive
priced threat; count other rons separately. Remove honba from estimates and
recorded payouts. These are errors on _payout given ron_, not differences in
strength or deal-in rate.

| Opponent and frozen cohort         | Scored rons | Old mean absolute error | Adjusted error |
| ---------------------------------- | ----------: | ----------------------: | -------------: |
| Riichi, earlier 24 matches         |          74 |                   2,695 |          2,614 |
| Riichi, separate 22 matches        |          76 |                   3,252 |          3,151 |
| Inferred open, earlier 24 matches  |          31 |                   2,444 |          2,544 |
| Inferred open, separate 22 matches |          33 |                   2,780 |          2,876 |

Resampling each simulated match as a block gave paired 95% intervals of
−151 to −11 and −168 to −33 points, respectively, for the change in riichi
mean absolute error. The inferred-open candidate got worse in both held-out
sets, so that treatment is **not** enabled. The rule does not claim
calibration against human players or against rare large payouts. Overall
policy strength is a separate, post-merge benchmark.

## Reproduction

Use the frozen simulated native arrays from previous audits; the optional
archive contains the disjoint 22 earlier simulated matches. The benchmark
compares against the unadjusted base directly, even in a checkout with the
live adjustment.

```sh
PAYOUT_REPLAY_REFERENCE=/absolute/path/stress-1536.json \
PAYOUT_REPLAY_CONTROL=/absolute/path/round46-controls.json \
PAYOUT_REPLAY_ARCHIVE=/absolute/path/archive-22.json \
PAYOUT_REPLAY_OUTPUT=/absolute/path/payout-audit.json \
  npm test -- src/core/heuristicDoraPayout.test.ts
```
