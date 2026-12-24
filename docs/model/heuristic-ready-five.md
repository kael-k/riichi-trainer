# When a red five can complete your hand

In four-player aka games a closed, already-ready hand can be waiting on a five. The
Heuristic used to score every winning copy as plain, even if three plain fives were accounted
for and the only remaining copy was red. It now scores the physical copies separately.
It does not add an out, infer an opponent's hand, or assume the red is still in the live wall.

**Example:** dealer holds `11123789m466p123s`. Discarding 6p leaves a 5p wait with four
unseen copies. Before riichi, a self-draw pays 3,000 on each of three ordinary copies and
6,000 on the red. The conditional payout is **3,750**, not 3,000. Discarding 4p instead
keeps its old price. With this match's points, placement objective and declaration option,
the live Heuristic switches from 4p to 6p. This is a valuation fix, not advice to favor red
waits over every wider wait. [Open the exact Match position](https://riichi-trainer.kael-k.io/match?wall=0p79s1p93m46s1m3p62s2z41s2p63m4p2z7m7z6m9p1m5z7m64p7s0m0s35z3s12p3m8p33s83m6p5m947s47z1s7p8s8p1m2p1m5p9m2p2m5z4s2m3p2m7p9s7z24m8s9p4m5s9m4p6m6z5s6p8m6z94m1s46m56p4z2s63z9p4z6s13z73p5m27z178s8p1z3p22s78m48p4z1p8s8m3s51p3z7p5z69s9p2z7m6z5s1z5m1z&log=D23pD39sD02zD16sD28sD32zD03zD19mD26sD32pD06mD18pD23pTD35zD07pTD19pD25zD37pD01mD18sTD29pTD38pD09mD19mTD27zC12P7z7zD12mC31P2m2mD31sD06mTD19sD25sTD34sD04zD13m&seat=W&aka=1&sanma=0&kiriage=0&format=hanchan&kyoku=3&dealer=2&pao=1&points=14900%2C36000%2C20900%2C28200). Pass the preceding chi
offer to draw 9m. The automated regression also exercises the Match statistics worker.

## Boundaries

- Only the Heuristic on four-player, known-aka tables changes. Your hand, the rivers, the
  exposed melds and dora indicators account for visible reds. A red chosen for the current
  declaration discard is already spent even before the engine puts it in the river.
- The self-draw calculation applies to already-closed-tenpai roots. In the existing
  advance-only search, those roots have no intervening hand changes. We do not assume that a
  red drawn or discarded on a hypothetical path from one or more shanten is still available.
  Unseen red fives in open hands and the broader mixed-depth search remain out of scope.
- In the existing riichi/dama comparison a legal payment is converted to placement value
  before mixing the copies. The ron model still treats unseen copies of a given kind as
  exchangeable; human opponents need not release red fives at that rate. The ordinary
  discard model, as before, projects placement from the conditional mean self-draw payout.
  No win probability, model weight, scoring rule or Statistical policy was changed.

## Evidence against main after #74

| Check                                                                                                                  |  Before |   After |
| ---------------------------------------------------------------------------------------------------------------------- | ------: | ------: |
| All 6 suit orders × 2 public red locations × 2 unseen counts × 3 wall depths: higher-paying equal-width tanki selected |   36/72 |   72/72 |
| Discovery: exact conditional tsumo payouts on priced, closed-tenpai cuts                                               | 317/361 | 361/361 |
| Held-out: same independent physical-copy oracle                                                                        | 352/388 | 388/388 |

The balanced controls have equal danger and win chance and no declarations. One wait has
one red in two outs (750 more points conditional on winning) or one red as its only out
(1,500 more). The archival audit scanned every recorded discard of all players in the
32 previously frozen simulated matches (17,094 discards), without filtering on Mortal
disagreements. Among 503 eligible closed draw decisions, 749 candidate cuts had a
nonzero modeled self-draw chance and left the hand ready. The reference removed the
physically visible copies from a fresh four-copy inventory and scored each remaining legal
completion with the baseline scorer. The probabilities of winning and the full Statistical
rankings agreed across versions on the audited positions. Four discovery and three
holdout turns changed their live discard. A corrected payout is not proof that every
changed discard is optimal, and these are not human-game frequencies.

**New, independently run match pairs:** 8 untouched wall blocks per lineup × 2 lineups ×
4 rotated seats = 64 paired complete hanchan (128 games). Both arms ran every match.
Mean placement: **1.969 → 1.953**; mean final points: **33,644 → 33,978**. Hand wins: 24.04% → 24.38%;
deal-ins: 8.58% → 8.64%. 4 of 64 paired log fingerprints differed. The paired 95% intervals for
candidate minus baseline were **[-0.047, 0.000] places** and **[-59, +839] points** (20,000 bootstrap
resamples of four-rotation seed blocks within each lineup). This sample does **not**
establish a strength gain or equivalence. Raw pairs: `scripts/benchmark-results/heuristic-ready-five-pairs.csv`.

Production Chromium 158 showed “discard 6p” after recording 4p in the example at both
1280×800 and 390×844. Over seven alternating warm runs, median end-to-end stats-worker
time on this position was 24.9 → 28.3 ms desktop and 51.8 → 47.5 ms in the phone viewport
(4× page CPU emulation). The worker may not inherit the page throttle. These are sanity
checks during concurrent workload, not physical-phone timing or an improvement claim.

Run the worked examples with `npm test -- src/core/heuristicReadyFive.test.ts`. To replay
a scorecard row in either checkout:

```sh
node scripts/benchmark-heuristic-winless-tenpai.cjs CHECKOUT 0 0 2 closed-ready-five-v1
```

Use the script from this PR; replace CHECKOUT with the candidate or baseline (8ad4c39).
The numerical arguments are lineup (0: Statistical opposite plus two Efficiency, 1: three
Efficiency), block (0–7), and focal seat (0–3). Both arms use the same round/dealer-repeat
seed keys, so divergences can change later dealer schedules.
