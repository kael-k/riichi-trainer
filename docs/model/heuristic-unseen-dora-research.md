# Unseen dora: public inventory benchmark

The current Heuristic prices openly shown bonus tiles in the opponent's melds.
Its average riichi payout already includes dora, red dora, ura and ippatsu.
This benchmark tests a different question: what can the public inventory
tell us about **concealed** bonus tiles on a decision snapshot? It does not
change the live policy, model weights, or the Statistical model.

## Diagnostic

Count the remaining copies of each indicated dora kind after subtracting
rivers, melds, indicators and the acting player's own tiles. Count each red
five separately by physical visibility. A red five of an indicated dora kind
is one possible bonus tile for the occupancy probability, and contributes
both bonuses to expected han. Repeat indicators can assign multiple dora han
to one tile. This audit does not model ura.

For a nominated opponent, allocate the unseen inventory to their **public**
concealed slot count as if all unseen slots were exchangeable, including
those in other hands and both walls. The resulting expected bonus han is the
unseen han total times that seat's share of unseen slots. The probability of
at least one bonus tile is the complement of a without-replacement draw
containing none. This is a reference model, not a belief that discards and
melds are random.

For each simulated hand, sample the first discard at or below 24 and 12 live
tiles (no duplicate stage if a transition skips one). Label the concealed
inventory only **after** predicting from the public view. Use the same
existing inferred-open gate to group opponents, along with explicit riichi
and other hands. Match the flat comparison's stage and group, but estimate
its mean only from the separate 1,536-hand stress cohort. Evaluate both on
the same untouched 24-match/243-hand cohort. Only 121 holdout hands were
still running at a sampled checkpoint. Resample by hand, not by seat, for
the descriptive 95% intervals.

## Holdout results

| 12 or fewer live tiles | Opponent-seat rows | Observed concealed bonus han | Exchangeable estimate |
| ---------------------- | -----------------: | ---------------------------: | --------------------: |
| Riichi                 |                 59 |                         1.29 |                  0.79 |
| Inferred open threat   |                 35 |                         0.26 |                  0.40 |
| Other                  |                107 |                         1.07 |                  0.79 |

Across both stages and all 564 holdout rows, the public inventory improved
Brier score for having any concealed bonus tile by 0.014 versus the flat
stage-and-threat prior (paired, hand-bootstrap 95% interval for improvement:
0.001 to 0.028). It still underestimated red fives by 0.26 copies per opponent
(0.23 to 0.28). The underestimate for indicated dora was smaller, at 0.05 bonus
han per opponent (0.01 to 0.10). A late board with all reds still unseen came
up just nine times. That is too sparse to treat as its own rule.

The direction is not uniform: late riichi hands held more than the
exchangeable expectation, while inferred-open opponents held less in this
sample, after their visible melds were already removed. This is evidence to
test a conditional **payout** feature, not a calibrated estimate of future
wins or a reason to raise the probability of dealing in. Target actual
payouts on held-out wins before replacing any part of the existing average.
Adding this estimate directly would double-count bonuses already in that
average.

## Reproduce

Use the native simulation arrays from the final-discard replay audit. They
contain simulated hands, not real account histories.

```sh
DORA_REPLAY_REFERENCE=/absolute/path/stress-1536.json \
DORA_REPLAY_HOLDOUT=/absolute/path/round46-controls.json \
DORA_REPLAY_OUTPUT=/absolute/path/dora-audit.json \
  npm test -- src/core/unseenDoraReplayAudit.test.ts
```
