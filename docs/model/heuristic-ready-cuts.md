# When the widest waits cannot win

With **234m open**, South holds **3457p 3456789s** in East 1. The dora indicator is 6p.
Cutting 7p leaves nine unaccounted tiles that complete the shape. Every completion still
contains a terminal and has no ordinary yaku. The next two cuts by width, 3s and 6s, also
leave no ordinary win.

**Cut 9s** and 7p completes the pair. The hand has all simples and the pair is worth two dora.
Each of the three unaccounted 7p copies pays 4,000 on an ordinary self-draw. The old policy
discarded 3s because it stopped after three candidates. The new one chooses 9s on both
points and placement.

These are controlled inventories with one ordinary draw left. Count only our tiles and the
indicator as known, with red fives and further calls disabled. The same problem occurs in sanma.

| Rules | Open set | Concealed hand | Previous cut | New cut | Winning copies after new cut | Gross points per draw |
| ----- | -------- | -------------- | ------------ | ------- | ---------------------------- | --------------------- |
| Yonma | 234m     | 3457p 3456789s | 3s           | 9s      | Three 7p                     | 0 → 12,000 / 121      |
| Sanma | 333s     | 12334567p 234s | 3p           | 1p      | Two 3p                       | 0 → 3,000 / 93        |

## What changes in play

On an unlocked draw in either variant, keep the fast and safe candidates and add **every legal
discard kind that leaves tenpai**. The efficiency screen already calculated each distance. For
these extra candidates the next advancing draw completes the shape, so we can score the wait
without extending the search depth. A closed hand also benefits when a narrower wait pays more.
In Match, East holding `112334445566p99s` with a 6p indicator on the opening draw can now get
a placement recommendation of 4p, previously missing behind 1p, 3p and 6p.

The ordinary push, fold and declaration comparisons still decide. A lower-risk or higher-paying
cut can win, and a new candidate can change an exact tie. Other choices that compare against
the best discard, including a kan or north extraction, can change indirectly. The mandatory
post-chi/pon screen, scoring, model weights, classic grading and historical Statistical shortlist
stay the same. The exhaustive comparison already had all legal cuts.

## Testing the next draw

For each discard kind, spend a plain copy first and try **every unaccounted physical tile** with
the native scorer, including red copies. This check shares the rules engine but bypasses the
shortlist, shanten search and EV formulas. A miss pays zero. Compare the old and new points
policies with one ordinary self-draw left, no declaration and no priced threats. Gross payment
excludes sticks, opponent actions and exhaustive-draw payments. Each position has equal weight.

We generated 256 hands per variant with at least four tenpai cuts, half open and half closed.
Replace one concealed tile in a random four-set and pair construction, reject complete shapes,
then sample the indicator and 16 additional visible copies uniformly without replacement
from the remaining inventory. The hands use numbered tiles and no red fives. These synthetic
inventories concentrate on ambiguous ready hands. They cannot tell us how often this occurs
at a table.

| Out of 256 per variant                                   |                 Yonma |                 Sanma |
| -------------------------------------------------------- | --------------------: | --------------------: |
| Chosen cut changes                                       |                    46 |                    31 |
| Higher / equal / lower gross among changes               |          16 / 13 / 17 |            18 / 8 / 5 |
| Chose a wait with no ordinary win despite an alternative |               25 → 21 |                 9 → 0 |
| Chose a highest-gross cut, including ties                |             198 → 202 |             232 → 246 |
| Mean gross points per draw                               |       154.15 → 159.35 |       215.54 → 224.21 |
| Mean change and 95% interval                             | +5.19 [+0.36, +11.56] | +8.66 [+2.56, +16.97] |
| Mean chance of an ordinary win                           |         3.56% → 3.34% |         5.96% → 5.86% |

The intervals resample paired positions within each open/closed group 20,000 times. They
describe this generator only. In yonma more choices lost gross payment than gained it, and
a few large gains moved the mean. On `ready-inventory-v1-4-1431` alone the change was
+554 points per draw. Higher payments can come with fewer outs. Thirteen choices gained a
paying wait from zero and none lost every winning copy. The policy also credits tenpai at
exhaustion, so it can still prefer a miss to a cheap win. In yonma it did so on 21 boards
where a paying alternative existed.

## Positions from native play

A separate holdout used 1,024 seeded hands per variant played by Efficiency seats with red
fives. Of 39,965 unlocked draws in yonma and 28,528 in sanma, 4,851 and 3,876 respectively
could leave tenpai. Take the first unlocked draw per hand with at least four tenpai cuts and
more than one orbit left, excluding competing kans and held north in sanma. At the
**original table state** the placement policy changed 12/110 yonma and 11/106 sanma decisions.
This sample includes threats. For the **one-draw check** above, take only the quiet subset
and shorten the horizon.

| Quiet subset | Positions (open) | Higher / equal / lower gross, all positions | Mean gross points per draw |
| ------------ | ---------------: | ------------------------------------------: | -------------------------: |
| Yonma        |          41 (31) |                                  1 / 40 / 0 |            204.77 → 211.79 |
| Sanma        |          50 (36) |                                  1 / 49 / 0 |            289.51 → 290.77 |

Only two boards contributed the entire gain here. On sanma seed `ready-cut-validation-v1-3-151`,
South has an open 111p with `456p444678s22z`. Changing 4p to 4s restores a 3,900-point win
on one of 62 unaccounted copies. The other 11 changed cuts across both quiet subsets tied on
zero gross. These are narrow checks of the mechanism and cannot establish playing strength.

For the generated positions, median placement decision time was 2.31 → 2.85 ms in yonma
and 1.89 → 2.36 ms in sanma. The 95th percentiles were 3.83 → 4.87 and 3.27 → 3.98 ms.
A repeat on the updated UI checkout measured medians of 2.38 → 2.88 and 2.19 → 2.75 ms.
Both runs used Node 26 on a shared cloud CPU, one warm pass then four timed passes per arm with
alternating order, 1,024 decisions per arm per variant. These timings exclude rendering and
worker startup.

## Paired matches

For each variant, play five independent wall blocks against all Efficiency opponents and
five against one historical Statistical seat two places clockwise with the rest Efficiency.
Rotate the focal Heuristic seat through every position within each block. Both EV models play
for placement. Each wall is keyed by variant, lineup, block, wind, round and dealer repeat.
This realigns pairs after different repeat counts. The 95% percentile intervals resample
paired blocks within lineup 20,000 times, keeping all rotations together and recalculating
rates from each arm's hand count.

| Hanchan           |          Yonma, 40 pairs |                   Sanma, 30 pairs | Sanma change [95% interval] |
| ----------------- | -----------------------: | --------------------------------: | --------------------------: |
| Mean placement    |              2.15 → 2.15 |                       1.90 → 1.90 |                    0 [0, 0] |
| Mean final points |          30,930 → 30,930 |                   42,743 → 42,537 |              −207 [−620, 0] |
| Win rate          | 88/417 → 88/417 (21.10%) | 74/254 → 73/253 (29.13% → 28.85%) |         −0.28 pp [−0.85, 0] |
| Deal-in rate      |  35/417 → 35/417 (8.39%) |   23/254 → 24/253 (9.06% → 9.49%) |         +0.43 pp [0, +1.23] |

**Only one event stream changed.** In sanma, all Efficiency opponents, block 0, seat 0,
the focal player finished second with 28,000 instead of 34,200. The first difference came
in East 1 with 14 tiles left. Holding `567p11234777s` with 222p open, the new policy cut 1s
instead of 7p. After another 1s discard and a pon on 7s, the mandatory 4s discard dealt in
for 5,200. The old policy paid 4,000 on a self-draw that hand. Later play also diverged,
so the final gap cannot be attributed to that deal-in alone.

All yonma differences and their bootstrap intervals were zero. With just ten blocks per
variant and one changed match, these intervals cannot establish equivalence or a strength
gain. The observed match effect was adverse. The reason for the change is to let the trainer
compare real winning waits with wide shapes that cannot legally win.

## Reproduce

Run from the proposed checkout after `npm ci`. The baseline was `72cc2e9`. The subsequent
`36d78ca` comparison UI update left the playing engine unchanged. The scripts use local
seeded hands and public seat views. The paired benchmark used Node 24.24.0.

```sh
git worktree add --detach ../ready-base 72cc2e9
node scripts/audit-heuristic-ready-cuts.cjs ../ready-base stress
node scripts/audit-heuristic-ready-cuts.cjs ../ready-base 1024
node scripts/benchmark-heuristic-ready-cuts.cjs play ../ready-base > base.jsonl
node scripts/benchmark-heuristic-ready-cuts.cjs play . > change.jsonl
node scripts/benchmark-heuristic-ready-cuts.cjs compare base.jsonl change.jsonl > pairs.csv
cmp pairs.csv scripts/benchmark-results/heuristic-ready-cuts-pairs.csv
```

The CSV records each arm's final rank, points, hand counts, wins, deal-ins and event digest.
For the three fixed hands see `src/core/heuristicReadyCuts.test.ts` and the Match worker
regression in `e2e/discardComparison.spec.ts`.
