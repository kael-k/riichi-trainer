# Ippatsu: two clocks, one conditional premium

The [initial ippatsu audit](./heuristic-ippatsu-research.md) measured how much extra a
particular recorded win paid. That is not the chance of a win or the benefit of a call.
The next replay-only diagnostic reports three separately identified quantities:

- **Public window.** Use the native snapshot of the offered discard and native own
  claim checks. A known ron that preempted the original offer excludes the candidate.
  A separate historical competing call is a label, not evidence the hypothetical call
  would be awarded. After pass, ippatsu may score on a declarer's next self-draw, or
  on intervening opponent discards before that declarer discards again. An awarded
  chi/pon clears it _before_ the caller's obligatory throw, then changes the draw
  order. Schedules condition on the hand surviving and no additional calls. They
  display opportunities, not a probability for any of them.
- **Owed discard.** Enumerate legal throws for the awarded chi/pon, including the
  physical red copy and kuikae constraints. Report each known threat's current
  Heuristic immediate ron probability. Cancelling ippatsu doesn't cancel the wait.
  No monetary bonus is added to, or subtracted from, the empirical riichi mean,
  which already mixes scores with and without ippatsu.
- **Observed marginal payout.** If a later recorded win was still ippatsu, re-score
  precisely that same finish without ippatsu, keeping the payer, dora, ura, honba
  and sticks. Show the change across all seats, plus the caller's raw points and
  placement utility. No observed finish gives an unknown label, not a zero effect.
  A capped payout or a different discarder can produce zero direct caller points.
  The call need not preserve the winning tile, payer, or any win at all.

## Frozen checks

| Existing #48 cohort       | Active legal offer-seats | No analyzed owed cut with zero modeled ron risk | Riichi next draw earlier / later after the call | Observed same-finish labels | Direct caller premium positive / zero |
| ------------------------- | -----------------------: | ----------------------------------------------: | ----------------------------------------------: | --------------------------: | ------------------------------------: |
| Earlier 243 hands         |                      185 |                                              82 |                                        174 / 16 |                          15 |                                10 / 5 |
| Threat-stress 1,536 hands |                    1,408 |                                             596 |                                     1,322 / 133 |                         131 |                               75 / 56 |

A row can have multiple active threats, so the scheduled draw columns count
threat/offer pairs. Schedules are conditional; receiving a draw earlier doesn't
mean winning is more likely. This is not a new strength benchmark.

In `self-2/4` at discard 26, passing gives the caller the first draw and discard
while seat 0's ippatsu is active. The chi owes its own discard immediately and
hands the next draw to seat 2. Native replay confirms that an awarded chi clears
the flag. On the observed pass line, the same-finish label is **3,800 raw points
paid by the prospective caller** (about **6.65** expected placement units on
that _recorded finish_). Those are not 3,800 points the chi would have saved;
the call could expose a different deal-in or change the hand's result.
Another frozen case, `mixed-1/1` at discard 33, shows a legal chi/pon offer that
cannot interrupt the recorded ron on the offered tile. The active-vs-expired
clock fixture makes no change to the available draw sequence, only its ippatsu
opportunities.

No policy term was promoted. A defensible expected benefit requires the
branch-specific chance of a finish (including the new draw order and forced-cut
danger), then the corresponding marginal score for that finish. The two exact
score calculations do not provide the occurrence probability needed for that
comparison.

Reproduce against the same native boards and output of the #48 audit after
`npm ci` (uses the existing transitive `jiti` loader):

```sh
node scripts/benchmark-heuristic-ippatsu-window.cjs boards.json ippatsu-audit.json
```
