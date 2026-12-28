# Keeping the ordinary route when seven pairs masks progress

## Reproduction

East 4, two honba, South leading at 35,900, 63 tiles left in the live wall, 15 modeled own draws.
Concealed hand `089m334669p2056s5z` (the zeroes are red fives); indicator 6m, so 7m is dora.
The West seat already discarded a 9m; all four dora 7m remain publicly unaccounted for. There is
no declared riichi or priced threat in this position. The full wall and log are frozen in
`src/core/closedRoutes.test.ts` and the linked-match end-to-end regression.

| Discard | Overall shanten | Ordinary shanten | Seven-pairs shanten | Overall ukeire |
| ------- | --------------: | ---------------: | ------------------: | -------------: |
| 9m      |               3 |                5 |                   3 |             20 |
| 9p      |               3 |                4 |                   3 |             19 |

The minimum-shanten advance-only approximation discards 7m if cutting 9p: although 789m is
completed, overall shanten remains 3 because seven pairs is already closer. Keeping 9p provides
three unseen pairing copies, whereas keeping 9m provides only two. Old live screening therefore
kept 9m and excluded 9p, even though it destroys the existing 89m incomplete sequence.

## Two alternative continuation policies, not two independent win events

For a closed yonma hand beyond the scored search limit, when seven pairs is at least as near as the
ordinary hand and strictly nearer than kokushi, retain the existing minimum-shanten continuation
and price an additional **ordinary-hand-only** continuation. The latter advances ordinary shanten
even if global shanten is unchanged. Among legal cuts following an advancing draw, retain the
minimum ordinary distance and widest next ordinary ukeire. Availability-weight the widths of
advancing draws; choose a representative child nearest the average; account for that physical
draw before advancing the representative again. Misses are collapsed. A single state-mass
recursion yields that policy's tenpai (including win) and win probabilities.

The ordinary fast shortlist receives the same three-candidate budget as the existing overall fast
shortlist, and is united with it and the unchanged safe shortlist. The policy prices both complete
EV vectors for each candidate and **chooses one**, never adds win or tenpai marginals across
routes. The same alternative is available to a thirteen-tile pass price. This is not a calculation
of the probability of a win via _either_ route, and not a proof of the optimal dynamic policy
switching between routes. A finished hand can satisfy more than one yaku pattern.

The expansion is scoped to deep roots where the special-hand distance masks ordinary progress.
No change to exact shallow roots, sanma, kokushi-dominant roots, melded hands, the original
efficiency/shanten functions, or the historical Statistical model. The ordinary chain uses the
existing conditional closed-hand fallback price (including honba); it has no scored leaves,
so the inspector exposes it separately without inventing a conditional payment or gross
offensive EV. The [two-draw comparison](./heuristic-redraws.md) also estimates a continuation
that can exchange tiles at unchanged shanten. The live policy uses that estimate only in the
[block recheck](./heuristic-blocks.md). Shallow competing routes, a joint ordinary / chiitoitsu / kokushi search and call
screening remain open limitations.

| Cut  | Before: points push EV | After: points push EV | Before: placement push EV | After: placement push EV |
| ---- | ---------------------: | --------------------: | ------------------------: | -----------------------: |
| 9m   |                -485.40 |               +436.45 |                    -0.927 |                   +0.555 |
| 9p   |                -605.60 |               +685.43 |                    -1.121 |                   +0.955 |
| Haku |                -605.60 |               +699.05 |                    -1.121 |                   +0.977 |

Before values are exhaustive when the cut was not in the live shortlist. The live policy now
recommends Haku on both objectives; 9p is a close second. There is no rule that forces a discard
of either 9p or Haku. The fallback conditional hand price is the same for both nines and does not
explicitly price their future dora incidence.

## Independent checks

An exact two-own-draw experiment on the frozen position enumerates all `112 × 111 = 12,432`
ordered public-unaccounted physical-copy pairs. It chooses the intervening discard after the
first draw but before the second. Reaching overall 2-shanten or better:
9m 4,128/12,432 (33.20%), 9p 6,198/12,432 (49.86%).

A separate explicit, without-replacement simulation draws each physical kind rather than walking
representative widths. The old mixed continuation follows minimum-shanten advances and the first
minimal cut; the ordinary continuation follows ordinary-shanten advances and chooses its
widest next cut. The result concerns those named policies only, not real rounds or best possible
play. Same 2,048 draw streams for all cuts:

| Cut and policy | Wins | Tenpai including wins |
| -------------- | ---: | --------------------: |
| 9m, mixed      |   61 |                   620 |
| 9p, mixed      |   54 |                   547 |
| 9m, ordinary   |  163 |                   867 |
| 9p, ordinary   |  186 |                   971 |
| Haku, ordinary |  199 |                 1,009 |

The full-horizon simulation agrees on the alternative's direction, but the collapsed estimates
(9p 11.32% win / 58.27% tenpai) are higher than this experiment (186/2,048 = 9.08% /
971/2,048 = 47.41%). They are estimates, not calibrated forecasts.

A fresh deterministic holdout took the first eligible unlocked draw with no declared riichi
threat for the rotating focal seat in each independently generated efficiency-bot hand
(seed namespace `closed-route-independent-control-v1`). 32 boards, 520 examined focal discard
entries, ten changed points-optimal live shortlist cuts. Across the 32, the two-draw optimum for
reducing overall distance improved on four choices and worsened on five (mean change −0.37
percentage points); ordinary-distance progression improved on five and worsened on four
(mean +1.47 pp). This is not a blanket speed improvement. For all ten changed cuts, 512 common
explicit draw streams per board were then simulated under the respective continuation policies.
Wins increased 221/5,120 → 450/5,120 (4.32% → 8.79%); tenpai including wins increased
1,577/5,120 → 2,289/5,120 (30.80% → 44.71%). Each of the ten boards had more modeled wins
under the new policy. These are conditional test cases selected by changed decisions, not a
population estimate of improvement.

Reproduce these checks with `node scripts/audit-heuristic-closed-routes.cjs BASE CANDIDATE`
from a checkout with dependencies installed. The study uses only the original hand and public
visibility available in each seat view; the deterministic replay constructs the visible board,
not a peek at unrevealed tiles. Mixed and ordinary paths are separate simulated policies,
not disjoint probability events.

The affected shortlist measured roughly 4.8 → 23.3 ms median and 8.3 → 52.0 ms p95 over three
warm iterations of each of the 32 boards on the cloud computer while other jobs were running.
This is neither mobile nor whole-app latency. Ordinary route calculations are bounded to the
eligible roots and the live candidate budget. The inspector's exhaustive worker may do more work.

## Paired native match outcomes

The implementation was frozen before the fresh seed experiment. Compare main
`0304c42bc461a3c1f4a8e64374e4fa0f1a6d8aff` with this live candidate, 32 matched yonma
hanchan pairs (64 total games): four wall blocks per lineup, all four focal seat rotations,
same wall seed key at the corresponding wind/kyoku/dealer-repeat. One lineup has three
efficiency bots; the other has two efficiency bots and one fixed historical reference EV bot
opposite the focal Heuristic. Only the focal Heuristic version differs. This is a comparison
against those fixed opponents, not against human ranks.

| Metric                           |          Before |           After |
| -------------------------------- | --------------: | --------------: |
| Mean placement (lower is better) |         2.68750 |         2.78125 |
| Mean points                      |       23,718.75 |       23,462.50 |
| First places / last places       |           4 / 8 |           4 / 8 |
| Hand wins                        | 53/316 (16.77%) | 53/319 (16.61%) |
| Deal-ins                         |  28/316 (8.86%) |  26/319 (8.15%) |

Four of 32 paired traces were identical. Bootstrap over the eight matched lineup/seed blocks,
each containing four seat rotations (20,000 draws, seed 21941): mean placement difference
+0.09375, percentile interval [-0.0625, +0.25]; mean point difference -256.25, interval
[-1,956.25, +1,093.75]. Both intervals include zero. **The experiment does not establish a
whole-match strength improvement**; the placement and points point estimates are slightly
worse. The reason to make the change is the diagnosed, reproducible ordinary-route blind spot
and the separate held-out solo continuation experiment, not a claimed rank gain. Future
self-play and human-calibrated tests must check whether fallback prices and broader route
selection are adequately calibrated.

Per-pair measurements are in `scripts/benchmark-results/heuristic-closed-routes-pairs.csv`.
The pre-existing common-wall harness can rerun each row, for example
`node scripts/benchmark-heuristic-winless-tenpai.cjs CHECKOUT 0 0 0 closed-route-competition-holdout-v1`
(layout, seed block, focal seat). The alternative carries no new tunable weights.
