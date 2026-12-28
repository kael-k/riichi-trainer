# What can improve without changing shanten?

A draw can replace a weak tile and leave more ways to advance on the next draw. That matters
especially when seven pairs is closest and masks the ordinary route. See
[how to compare these discards](./compare-discards.md#when-seven-pairs-hides-a-useful-block).

These comparisons use the existing [competing routes](./heuristic-closed-routes.md) gate.
The hand must be closed without a fixed meld, in yonma, beyond the scored search depth,
with seven pairs at least as close as the ordinary hand and closer than thirteen orphans.
There must be enough draws to reach the pairs distance, and no locked riichi.
There is no new playing or grading objective. The estimates use one's hand and exposed tiles
only. They say nothing about who will call a wind, how a call changes turn order, future
opponent wins or what a hand pays.

## The same two-draw question for every discard

The goal is one less than ordinary shanten **before** cutting. A cut that breaks a block may
need two advances to reach it. Giving that cut a fresh goal based on its own resulting shanten
would reward the damage.

Draw twice from the public unseen inventory without replacement. After the first draw, choose
a legal discard that maximizes the number of successful second copies, without seeing the second
draw. Red and plain copies contribute equally to shape. A discarded tile stays known.

Let `N` be unseen copies and `U` the copies that advance ordinary shanten after the chosen cut.
There are `N × (N − 1)` ordered pairs.

- **One advance required.** Count `U × (N − 1)` pairs when the first draw advances. After a miss,
  throwing it back preserves all `U` outs. Count another `(N − U) × U` pairs plus the best
  extra outs from substituting each missed draw, weighted by its copies.
- **Two advances required.** Only first draws that advance can succeed. For each such draw,
  multiply its available copies by the widest next acceptance among cuts retaining that advance.

This is exact under the stated draw model. It optimizes the ordinary route alone. The tests
also cover a concealed quad where a seemingly isolated draw enables a legal single wait.

## The longer horizon is approximate

The inspector keeps the bot's ordinary advance-only estimate. A second projection permits one
strictly widening exchange per ordinary shanten level, including tenpai. Each exchange spends a
draw. For example, in `123456m123p2477s` with only 5s, 6s and North left, the original 3s wait
is dead. Drawing 5s can replace 2s to wait on 6s. Drawing 6s first can leave 46s waiting on 5s.
Only two of six ordered pairs win. No order wins on the first draw.

At each distance the projection splits probability between unchanged and widened hands.
The latter use the copy-weighted mean width gain. Both rejoin the same continuation after
advancing. As in the original chain, the next width averages best advancing cuts, and the
next representative hand is the one nearest that mean. Its draw stays seen. Later misses
shrink the denominator but their individual tiles are lost. The approximation can miss
repeated exchanges and alternative continuations, particularly when no direct advance
exists. Tenpai includes wins. The alternatives overlap and must never be summed.

In the linked South Match regression from #89, cutting West and cutting North each gives
10,548/14,280 pairs reaching ordinary 3-shanten. Cutting 4m, 6m and red 5s gives 4,344,
3,478 and 8,609 respectively. West and North tie on shape when equally visible.
Making two more West copies visible favors cutting West in the controlled test.
The 17-draw projected solo win changes from 8.09% to 11.74% for West and 8.42% to 11.05%
for 4m. Tenpai with exchanges still narrowly favors cutting 4m (55.11% versus 55.01%).
The original recommendation was 4m. The [live block recheck](./heuristic-blocks.md) now
selects West. This example cannot establish a preferred wind order.

## Independent checks

The first 64 eligible deals of 229 in `closed-redraws-public-v1` use physical red/plain
copies, one indicator, a quiet South view and 17 own draws. The sample excludes dealt quads.
All 738 held kinds matched a separate three-loop oracle over first draw, intervening cut and
second draw. It sums over the second draw **before** choosing the cut. The oracle shares the
shanten primitive. All original ordinary rankings and per-cut advance-only estimates matched.

For a second check, each board used 192 common shuffled streams. On every draw an explicit
ordinary-only simulation minimized ordinary shanten, then maximized publicly available
improving copies. At unchanged shanten, keeping the incoming tile must leave strictly more
outs than throwing it back. This simulation can exchange repeatedly. A win here means ordinary shape completion.
There are no payments, opponents, calls, ron, route switches or hidden information.

With the original points-selected cut held fixed, the table compares each forecast to that
same simulated policy. Units are percentage points. Bias is forecast minus simulated rate.

| Outcome               | Mean absolute error, advance only → exchanges | Paired change (95% interval) |          Bias |
| --------------------- | --------------------------------------------: | ---------------------------: | ------------: |
| Win                   |                                   4.82 → 3.93 |         −0.89 [−1.52, −0.27] | −2.41 → +0.28 |
| Tenpai including wins |                                   9.86 → 6.10 |         −3.76 [−5.59, −1.99] | −7.71 → +0.53 |

Using the original placement cuts instead gives 4.83 → 3.93 and 9.98 → 6.14 respectively.
Intervals resample 64 paired boards 20,000 times with seed 33912191. These include all boards,
even unchanged choices. There is Monte Carlo error in each reference rate. The exchange rule
resembles the reference policy by design, so this checks fidelity to that policy only.

## Why the general policy change was rejected

An isolated experiment fed the exchange estimate into the existing points and placement
calculations, keeping all weights fixed. Points choices changed on 10 boards, yielding
1,896 → 1,906 completions in 12,288 streams. Placement choices changed on 12 boards,
yielding 1,895 → 1,910. But the exact two-draw chance of improving **overall** shanten on
those placement selections across all boards fell from 69.51% to 68.40% (−1.11 pp,
95% interval −2.49 to −0.07). Optimizing one route can sacrifice the other.

We also tested the experimental bot in 32 paired native yonma hanchan in `redraws-holdout-v1`.
One lineup had a fixed internal Statistical opponent opposite the focal seat and two
Efficiency players. The other had three Efficiency players. Each used four blocks and
all four focal seats. Seeds match on lineup, block, wind, round and dealer repeat.
Different outcomes can change later wall schedules. The 95% percentile intervals resample
whole paired four-seat blocks within lineup 20,000 times with seed 14671.

| Focal result                    |   Main | Experimental bot |   Change (95% interval) |
| ------------------------------- | -----: | ---------------: | ----------------------: |
| Mean placement, lower is better |  2.031 |            2.219 | +0.188 [−0.063, +0.500] |
| Mean points                     | 35,184 |           32,313 |   −2,872 [−6,491, +138] |
| Wins per hand                   | 80/326 |           74/314 | −0.97 pp [−2.78, +0.74] |
| Deal-ins per hand               | 30/326 |           29/314 | +0.03 pp [−1.38, +1.91] |

23/32 log fingerprints changed. Mean points fell by 406 against the mixed lineup and
5,338 against Efficiency alone. With just eight independent blocks, one poor block has
a large effect. The results are adverse and inconclusive. The archived
`scripts/benchmark-results/heuristic-redraws-pairs.csv` records this **rejected experiment**.

## Controls and cost

On 16 additional unfiltered opening decisions per variant, varying red fives and kiriage,
all original fields and placement actions matched main across 200 yonma and 188 sanma
candidate rows. Only 45 yonma rows gained the new evidence.

On the first 32 eligible boards above, Node 26.15.1 on a shared cloud CPU, alternating arms
after warm-up, p50/p95 milliseconds were 34/90 → 29/58 for placement turns and
173/414 → 241/409 for a full comparison including exhaustive push scores. A separate run
under different CPU load gave 50/131 → 43/92 and 270/602 → 375/670. Expect extra time
in the on-demand worker. Tail estimates vary substantially at this sample size.
Timing excludes module load, worker startup, transport and rendering.

## Reproduce

Run this historical comparison from commit `b84bcfb` with Node 26 and `npm ci`. Use fresh scratch paths. Only
the copied source in the scratch directory enables the rejected playing experiment.

```sh
git worktree add --detach ../redraw-base 36d78ca03c21647472441b497dfc49305105e6d4
p=$(mktemp -d)
cp -R src "$p/"
sed -i 's/return advanceOnly(ordinaryChain(hand, seen, draws, false))/return ordinaryProjection(hand, seen, draws).outlook/' "$p/src/core/closedRoutes.ts"
node scripts/audit-heuristic-redraws.cjs ../redraw-base "$p" > "$p/holdout.jsonl"
tail -1 "$p/holdout.jsonl"
node scripts/audit-heuristic-redraws.cjs ../redraw-base . --controls
node scripts/audit-heuristic-redraws.cjs ../redraw-base . --latency

runner=scripts/benchmark-heuristic-redraws.cjs
node "$runner" play ../redraw-base > "$p/base.jsonl"
node "$runner" play "$p" > "$p/experiment.jsonl"
node "$runner" compare "$p/base.jsonl" "$p/experiment.jsonl" > "$p/pairs.csv"
cmp "$p/pairs.csv" scripts/benchmark-results/heuristic-redraws-pairs.csv
node "$runner" play . > "$p/shipped.jsonl"
node "$runner" compare "$p/base.jsonl" "$p/shipped.jsonl" > "$p/control.csv"
```
