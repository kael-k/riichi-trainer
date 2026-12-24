# What a hand is worth

Three questions belong side by side after a discard: **what improves this hand, how often would it
complete on my own draws, and what would those wins pay?** The first is an inventory calculation.
The other two require a simplified game. None reveals where the unseen tiles actually are.

## The recursion

For each legal discard, count the post-discard shanten and unaccounted copies of each improving
tile. Counts include copies that might be in an opponent's hand or the dead wall. They are not a
count of guaranteed draws.

The solo projection gives the seat a stated number of own draws from this unaccounted pool. It
follows advances toward tenpai, and at a decision node compares shanten-minimal continuation
discards under the chosen objective. A scored self-draw uses the native scorer. A score-oriented
continuation and a tenpai-oriented continuation need not discard the same tile. The
[Speed grading objective](./compare-discards.md#which-question-is-the-trainer-grading) uses at most
two own draws as a tie-break after shanten and ukeire; the offensive points column looks across the
displayed remaining own-draw horizon.

| Result        | What it measures                                                                |
| ------------- | ------------------------------------------------------------------------------- |
| Solo win      | Probability of a modeled self-draw by the horizon under the stated continuation |
| Points if won | Gross expected payment **conditional on** a priced modeled win                  |
| Offensive EV  | Unconditional gross expected self-draw points, counting a miss as zero          |

If modeled wins occur 20% of the time and average 4,000 points, offensive EV is 800 points, **not**
4,000 points and not 20% of 800. Scored payment includes honba but not existing riichi sticks. If no
win can occur, points _if won_ is undefined; if a win cannot be priced, its unknown value is not a
zero-point win.

## Advance-only, and why

Consider drawing 6p into 4577p and discarding 4p: a hand can improve its future waits without
advancing shanten. The advance-only tree does not explore those sideways decisions. That saves
substantial computation but can miss a different amount of value for each candidate. A close ranking
need not survive a deeper search or actual play.

The search distinguishes held red copies. For a closed ready hand it can split winning fives into
ordinary and unseen physical red copies using public inventory. That changes payment, not the number
of outs. It is not a full physical-tile simulation of redness on every intermediate draw. See the
[ready-five example](./heuristic-ready-five.md).

## Beyond 2-shanten, a collapsed chain

The default scored search covers roots through 2-shanten. Beyond its limit a chain uses
representative widths to approximate progress; it does not reach individual scored leaves. Its
completion estimate is not a guaranteed floor. In discard evidence the conditional and expected
payments then remain unavailable rather than silently substituting a typical hand. The **live
policy** has a separate [fallback price](./push-fold.md#what-the-dp-cannot-reach). A locked riichi
also does not get a non-riichi scoring projection. The
[search-boundary audit](./heuristic-search-depth.md) shows how valuation can change near the cutoff.

A [deep closed yonma hand with competing seven-pairs and ordinary routes](./heuristic-closed-routes.md)
can also display a separate ordinary-route continuation with the same draw horizon. The live
policy prices both alternatives and chooses one; their probabilities must not be added. The
ordinary projection has no scored leaves and does not change raw shanten or ukeire.

## `soloWin` is not a win rate

“Solo win” in the comparison is a percentage **in the stated self-draw experiment**. No future
riichi, ron releases, meld calls, or opponent wins enter it. Real opponents can end the hand before
a winning draw or discard a winning tile first. Those effects need not cancel, and can differ
between two waits. The probability of actually winning the round is unknown.

The inspector can also ask how the _initial_ deal-in risk could intersect with the self-draw
projection. Its range varies the dependence of two modeled events; it is **not a confidence
interval**. It excludes later interruptions. A separate fixed-wait calculation can bound gross
points for a supported ready hand. The
[evidence contract](./discard-analysis.md#immediate-discard-competing-event) gives the formula and
coverage limits.

## Cost

The complete comparison prices all legal discard variants from one captured decision in a worker.
Classic grading doesn't wait for it; an explicit review requests it on demand. An opt-in evidence
grade reuses its result for review. A playing bot instead uses the
[live shortlist](./limits.md#the-cheap-path); increasing its cost would affect every turn, not just
one inspected decision.
