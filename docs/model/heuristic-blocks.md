# Keep the block when seven pairs masks its value

**Keep 46m and the red five. Discard a guest wind.** South holds
`14688m2233p0s2346z` after the pass on 4p and South’s 2p draw. The indicator is 2m,
so 3m is dora. A 5m completes 456m, and 3m connects to 4m. Cutting 4m loses an
ordinary step for a spare wind that can pair but adds no extra seven-pairs acceptance.
The Heuristic now recommends West for both points and placement.

North ties West on shape. With three unseen copies of each, swapping their labels in the
public pool makes the two solo problems identical. South and green dragon can become
value triplets. The policy retains live value honors on exact valuation ties, then uses
tile order. It has no evidence here that West is uniquely better. A West pon by the West
seat would leave North and East before South's next draw. A North pon by North would
leave only East. The model has no net price for that difference or for who will call.

## Why the old policy paid extra for breaking 46m

East 1, one honba, no sticks, dealer 28,000 and everyone else 24,000. There are 68 live
tiles and 17 potential own draws. All eight singleton cuts are 3-shanten with 21 improving
copies. Seven pairs sets that distance. The minimum-shanten approximation gives both
4m and West 4.33% solo completion, 34.86% tenpai including wins and −300.44 points.
Both cuts instead receive a higher [ordinary forecast](./heuristic-closed-routes.md).
The model takes the better route, never their sum.

| Original ordinary calculation         |                                 Cut 4m |                 Cut West or North |
| ------------------------------------- | -------------------------------------: | --------------------------------: |
| Shanten                               |                                      5 |                                 4 |
| Improving copies at successive levels | 72 → 60.33 → 47.77 → 19.18 → 12 → 5.33 | 55 → 28.89 → 17.68 → 11.56 → 5.33 |
| Solo win by draw 17                   |                                  8.42% |                             8.09% |
| Tenpai including wins                 |                                 45.21% |                            41.72% |
| Win term                              |                                +425.48 |                           +408.78 |
| Non-win term                          |                              −1,373.67 |                         −1,378.63 |
| Tenpai without winning                |                              +1,103.50 |                         +1,008.78 |
| Points push score                     |                                +155.30 |                            +38.94 |
| Placement utility                     |                                −0.0520 |                           −0.2617 |

The 72 copies only recover to 4-shanten. The 55 reach 3-shanten. At each level the
approximation averages the next widths, then follows **one** hand near that average.
The first representative continuation after 4m draws 2p and cuts South. After West
it draws 4s and cuts 1m. It throws back every draw that can widen acceptance without
lowering ordinary shanten. The model consequently forecasts both more wins and more
tenpai for the cut that broke the block.

For either cut there is no priced threat, hence zero modeled immediate loss and no
survival discount. That does not guarantee safety. Both keep the red five. Neither
gets a distinct future yaku or dora price. The deep fallback pays 5,052 on a win
(including 300 honba), charges 1,500 on a miss and credits 3,000 for reaching tenpai
without winning. Gross offensive EV from scored leaves is unavailable.

**94.71 of the 116.36 point advantage** comes from the 3.16 percentage point gap in
tenpai without a win. The remaining terms add 16.69 for winning and 4.96 for fewer
misses. Placement uses the same probabilities with outcome utilities +8.375, −3.016
and +5.451 respectively. The three contributions are +0.705, −2.762, +2.005 versus
+0.678, −2.772, +1.833. These units are not finishing places. Raising the weight of
winning alone rewards 4m too. The error to address is the continuation forecast.

## When a push can change

1. Start with the existing Heuristic shortlist, kan, kita and fold decisions. Only
   revisit a quiet, unlocked yonma draw on a table without fixed melds or threats,
   when the leading push uses the deep competing ordinary route and loses an
   ordinary step. Compare legal singleton cuts with equal public copy counts,
   equal seven-pairs and overall distances and equal overall ukeire. Neither can
   cost a red five or indicator dora. The challenger must preserve that ordinary step.
2. Ask two separate questions about the next two own draws. Can we improve ordinary
   shanten relative to the original 14 tiles? Can we improve overall shanten?
   For each first draw and each goal independently, choose the intervening discard
   maximizing the number of successful second copies **before** seeing the second draw.
   Sort those counts, one entry per physical first copy. Require no lower count at
   any quantile and at least one higher count for **each** goal. This is first-order
   stochastic dominance of the conditional chances. It allows different first tiles
   to have different fortunes.
3. Compare the original cut and qualifying challengers with the same
   [exchange forecast](./heuristic-redraws.md), allowing one draw per ordinary level
   to widen acceptance. Use the seat's existing utility and payment terms. Require
   a strict improvement. Both the original and revised scores for the new cut must
   clear the original fold threshold. No weight, grading default or rule changes.

Here the public pool has 120 copies and 14,280 ordered pairs without replacement.

| Two-draw goal |             4m |   West or North | Better / tied quantiles |
| ------------- | -------------: | --------------: | ----------------------: |
| Ordinary ≤3   | 4,344 (30.42%) | 10,548 (73.87%) |                 120 / 0 |
| Overall ≤2    | 4,578 (32.06%) |  5,636 (39.47%) |                 40 / 80 |

Cutting 6m gives 24.36% ordinary progress and cutting red 5s gives 60.29%.
With exchanges, 4m versus West gives **11.05% versus 11.74%** projected solo wins.
Tenpai including wins still narrowly favors 4m, 55.11% versus 55.01%. The revised
push scores are +546.00 versus +567.18 points and +0.644 versus +0.679 placement
utility. Match explains the switch in the expanded recommendation. The exhaustive
**Push EV** table keeps the original uniform per-cut estimates and still sorts 4m
first. The live comparison is a selective second calculation, never a bonus added
to an existing price.

## Does keeping 4m help under other continuations?

In 4,096 paired streams of 17 own draws from the public pool, both policies minimize
overall shanten and maximize live improving copies after each draw, including sideways
replacements. The second also breaks ties by ordinary distance then ordinary width.
Both preserve bonuses, prefer throwing back the incoming kind and randomize remaining
ties. Payments use the hand scorer with self-draw, red fives and honba. Misses pay zero.

| Follow-up rule    | Wins, cut 4m → West | Tenpai including wins | Mean points per stream | Paired change (95% interval) |
| ----------------- | ------------------: | --------------------: | ---------------------: | ---------------------------: |
| Overall width     |           211 → 491 |         1,568 → 2,462 |              389 → 708 |              +319 [249, 389] |
| Ordinary tiebreak |           455 → 609 |         2,521 → 2,761 |              566 → 760 |              +194 [131, 257] |

There is a case for 4m on **value conditional on winning**. Under the first rule,
179 of 211 wins score seven pairs versus 149 of 491. Wins average 7,552 versus
5,908 points. The higher win frequency after cutting West more than offsets this. With the ordinary tiebreak,
pinfu wins rise from 87 to 157, tanyao from 76 to 150, wins retaining red 5s from
341 to 382, and total indicator dora from 82 to 185. Yaku may overlap.

Swapping equally visible West and North in future draws and tie priorities yields the
same payments in every coupled stream. As a sensitivity check, counting haitei on
draw 17 gives 830 points per stream for West, 623 for 4m, 631 for 6m and 495 for red 5s.
The main intervals use paired standard errors on **this hand**. These artificial
continuations omit calls, ron, riichi, interruptions and placement. They test the
offensive mechanism only.

## Independent controls

We used two seeded samples of physical opening hands with one indicator, no dealt
quad, a quiet South seat and 17 own draws. Each board had 192 paired streams.
Intervals below resample entire boards 20,000 times. Literal enumeration checked
both optimized distributions on 234 evaluated cuts. The oracle shares shanten code.

- **Structural sample.** Among 864 deals, 264 had competing routes. On the first
  64 eligible hands we uniformly sampled one qualifying break/preserve pair before
  consulting either policy. The preserving cut was suited 38 times. It improved
  both two-draw probabilities on all 64, averaging 42.56% → 82.96% ordinary and
  36.74% → 50.63% overall. With an ordinary-only greedy continuation allowing
  exchanges, completions rose from 971 to 1,365 out of 12,288 (+3.21 percentage
  points [2.44, 3.99]). This compares **constructed pairs**. Actual decisions
  changed only once, 2m → White on `24458m11667p69s57z` with indicator 3p.
  Actual-policy wins rose 1,425 → 1,428 and tenpai fell 6,754 → 6,744.
- **Baseline conflicts.** Among 2,261 fresh deals, 708 had competing routes. Take
  the first 24 where the baseline placement push broke a block with a tied preserving
  peer on its shortlist. Selection ignored the new choice and all outcomes. Both
  objectives changed five cuts, all to honors. Across all 24, ordinary progress
  rose 33.89% → 43.45% and overall progress 31.69% → 33.96%. A route-switching
  continuation maximizing overall width then ordinary closeness and width yielded
  **406 → 439 wins** in 4,608 streams (+0.72 percentage points [0.15, 1.45])
  and 2,685 → 2,765 ready or won (+1.74 [0.22, 4.01]). It throws back the draw
  on full ties before using kind order. On the five changes alone, wins rose
  68 → 101 and tenpai 536 → 616.
- **Scored sensitivity.** On 1,024 fresh streams per changed conflict, mean points
  per stream across all 24 boards rose by 29.73 with overall width and 7.45 with
  the ordinary tiebreak. Unchanged decisions contribute zero difference. One and
  two of the five changes respectively lost points. Five exposures cannot establish
  reliable payout gains or a universal preference for cutting honors.
- **Other boards.** All original evidence and placement actions matched on 16
  unfiltered deals per variant, covering 200 yonma and 188 sanma rows. The change
  leaves sanma, threats, melds, calls, locked hands, other models and classic
  efficiency grading alone.

## Why the match results cannot decide this hand

The [earlier experiment](./heuristic-redraws.md#why-the-general-policy-change-was-rejected)
replaced the ordinary forecast throughout, including unrelated choices and the value
of passing. It changed 23 of 32 game logs and reduced overall two-draw progress on its
placement panel. Mean placement worsened by 0.188 [−0.063, +0.500] and the points change
was −2,872 [−6,491, +138]. That adverse result argues against
the broad intervention. It cannot establish the better cut on this hand.

In a fresh 32-pair native hanchan comparison, both arms used the same wall seeds
by lineup, block, wind, round and dealer repeat. Four blocks per lineup rotated all
four seats. One lineup put the internal Statistical reference opposite the focal seat with
two Efficiency opponents. The other used three Efficiency opponents. Later wall
schedules can diverge when earlier outcomes change. Intervals resample paired blocks
within lineup 20,000 times.

| Focal result   | Baseline |  Recheck | Paired change (95% interval) |
| -------------- | -------: | -------: | ---------------------------: |
| Mean placement |   2.4375 |   2.4375 |                     0 [0, 0] |
| Mean points    | 23,353.1 | 23,415.6 |             +62.5 [0, 187.5] |
| Wins           |   51/315 |   52/315 |           +0.32 pp [0, 0.94] |
| Deal-ins       |   31/315 |   31/315 |                  0 pp [0, 0] |

Only one log fingerprint changed. In the Efficiency lineup, block 3, seat 3,
the first difference was 3s → South in East 2, followed by a 2,000-point tsumo.
Both games finished fourth. The intervals reflect eight sampled blocks with one
changed game. They provide no evidence of precise equivalence or stronger play.

On a shared CPU under Node 26, alternating warmed checkouts on 32 deep hands,
placement turns took 34/68 → 29/156 ms median/p95. Full on-demand comparison took
264/431 → 267/436 ms. Repeating just the South placement turn 32 times gave
31/36 → 118/164 ms. The two-draw search adds real latency when triggered. These
small samples exclude module loading, worker startup and rendering.

## Reproduce

From this checkout with Node 26 and `npm ci`, use fresh output paths. The audits
generate synthetic draws locally and use only the public decision for South.

```sh
git worktree add --detach ../blocks-base b84bcfb90735016a918497c1a524ec867ebe6138
p=$(mktemp -d)
npm test -- src/core/blockAlternatives.test.ts
for rule in strict block honors last; do
  node scripts/audit-heuristic-block-replay.cjs "$rule" 4096
done
node scripts/audit-heuristic-blocks.cjs ../blocks-base . > "$p/shapes.jsonl"
node scripts/audit-heuristic-blocks.cjs ../blocks-base . --conflicts > "$p/conflicts.jsonl"
tail -1 "$p/shapes.jsonl"
tail -1 "$p/conflicts.jsonl"
for rule in strict block; do
  node scripts/audit-heuristic-block-replay.cjs "$rule" 1024 "$p/conflicts.jsonl"
done
node scripts/audit-heuristic-redraws.cjs ../blocks-base . --controls
node scripts/audit-heuristic-redraws.cjs ../blocks-base . --latency

export BENCHMARK_NAMESPACE=block-ties-public-v1
runner=scripts/benchmark-heuristic-redraws.cjs
node "$runner" play ../blocks-base > "$p/base.jsonl"
node "$runner" play . > "$p/policy.jsonl"
node "$runner" compare "$p/base.jsonl" "$p/policy.jsonl" > "$p/pairs.csv"
cmp "$p/pairs.csv" scripts/benchmark-results/heuristic-blocks-pairs.csv
```
