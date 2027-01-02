# Compare discards: what would a different tile change?

After you play a discard in Efficiency, Efficiency Solo or Folding, open the session log and choose
**Compare discards** on that decision. On a phone, open **Show log** first if the log is closed. You
don't need Advanced or Heuristic grading. In Folding, **Show answers only at the end of the hand**
delays the comparison as well as the verdict.

The comparison goes back to the moment you chose. It knows your hand and what the table had
revealed, not the other hands or the next draw. Each row is a legal alternative from that moment.
Three identical ordinary copies give you one choice; a red five and a plain five give you two. Undo
can restore the board, but it doesn't rewrite the earlier review.

## Read one decision

1. **Start with the grade.** **Chosen** marks what you threw. **Best** or **Tied best** belongs to
   the exercise you actually answered. In classic Efficiency those badges compare shanten and
   ukeire; read the original verdict for shape or call hints. Legacy EV grades rank tile _kinds_, so
   both fives can share a grade even when giving away the red five changes the points.
2. **Compare the trade-off.** The default sort ranks every priced choice by the exercise’s grading objective, best first. Exact ties stay in tile order; unavailable scores stay last even when you reverse the order. Use **Overview**, **Offense** or **Defense** and **Sort by** to change
   the question. Sorting by deal-in risk does not regrade a speed drill. **Chosen and best only**
   narrows a long table; switch it off to see every legal variant. On a narrow screen the sort also
   selects which measure a compact row shows.
3. **Inspect one tile.** Select its row for the improving tiles and unaccounted copies, the
   projection horizon, or the opponent-by-opponent evidence. Ask what the board rules out before
   looking at the percentage. A dash means _unavailable_, not zero.

In Match, eligible completed manual discards and known acting hands in an imported replay can be
inspected after the action. Forced or hidden native bot decisions are not a source of answers;
unknown filler hands in imported records cannot be analyzed. Match records the choice but does not
award a trainer grade. In **Match settings → Log rating algorithm**, Balanced is the fresh
default. Choose Balanced, Avoid Last or Play for First for the learned discard recommendation
and shared observational outcome estimates. **Heuristic** handles calls and unsupported review.
You can select it directly for a push, fold or call recommendation, or **Raw tile efficiency** for
shanten and unseen improving copies. The comparison follows this setting: **Heuristic** starts with **Push EV (pt)**,
the exhaustive points what-if for each discard, not the live push/fold or placement decision and
not the separate solo **Offensive EV**. When both plain and red fives are held, that policy prices
the plain discard; the unpriced red alternative stays visible with a dash. **Raw tile efficiency**
sorts by lowest shanten, then most unseen improving copies. This changes the log, not how any seat plays. Expand an action to see the full
evidence, including the separately labeled points what-if. The two-column comparison icon opens
**Compare discards** directly. **This seat + calls** includes other seats’ public declarations,
not their ratings or ordinary discards; **All seats** shows the full transcript. Live bot actions
are reviewed only when opponent hands were visible at the time.

Opening a native Match link restores the decisions already recorded in its wall and action log,
not just the tiles on the felt. Actual calls include the caller, source and physical tiles. Your
explicit pass on a legal offer is a separate decision: expand it to compare passing with the
available melds. A call that increases shanten can be legal but unpriced. No pass or private
rating is inferred for a concealed opponent.

In **Compare discards → Defense**, choose a named opponent to compare every tile against the
same seat. The table shows that seat’s public safety labels, estimated ron risk, conditional
payment and immediate expected loss when available. If the full table is not priced, the view
initially selects a recognized threat or open-hand watch when one exists. An open-hand watch is
not confirmed tenpai. A dash means unknown, not safe; a zero against one opponent is not a
table-wide zero. **All opponents** keeps the original full-table estimates.

## Which question is the trainer grading?

| Trainer            | Default with Balanced selected                                                   | Other grading questions                                             |
| ------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Efficiency Solo    | Classic fallback (shanten and ukeire)                                            | Speed to tenpai; offensive expected points                          |
| Efficiency (table) | Advisory learned policy agreement in compatible public positions                 | Classic; speed to tenpai; offensive expected points; legacy push EV |
| Folding            | Expected immediate loss to declared riichi (shared learned head where supported) | Classic tiers; immediate deal-in risk; whole-hand fold EV           |
| Match              | Review only                                                                      | Learned policy, Heuristic or raw tile efficiency                    |

The settings model selector is independent of deterministic legality. Speed/offense goals in
Efficiency use the Heuristic forecasts; Folding's three learned model choices deliberately share
the learned immediate-defense estimates. Whole-hand fold EV uses Heuristic. Solo cannot infer
from a one-seat context; its separate objective preference is preserved. Advanced still controls
the explicit Efficiency EV goals. Classic remains a selectable exercise without experimental
grading. See [model scopes and fallbacks](./learned.md). These objectives compare **discards**,
not whether you should kan, call or extract North.

**Speed** first minimizes shanten, then maximizes unaccounted improving copies. Only remaining ties
use the modeled chance of reaching tenpai within **up to two own draws**. **Offensive expected
points** instead maximizes gross self-draw payment over the remaining own-draw horizon. For example,
in the two-own-draw fixture `11122245p345678s` with a 4s indicator, 1p and 2p tie for Speed with
eight improving copies; the points objective prefers 5p with seven. That is a change of question,
not a disagreement about the count.

**Immediate risk** asks how often the candidate lets a declared riichi opponent ron _this discard_.
**Immediate loss** also asks what you would pay if hit. For an illustrative single opponent, 4% ×
12,000 points means 480 expected points lost; 8% × 3,900 means 312. The first choice is safer; the
second is cheaper. The table displays these as defensive EV of **−480** and **−312**. These are
illustrative inputs, not empirical odds for a class of tiles. **Whole-hand fold EV** also considers
subsequent danger and the cost of giving up. **Push EV** also prices winning and continuing. Neither
is the sum of the Offense and Defense columns.

The four new objectives compare at displayed precision (0.01 point or percentage point). If an
unknown could change the winner, the comparison can be ungraded rather than count a mistake. A fully
priced zero immediate risk or loss can still establish a best choice at that lower bound. The older
push/fold objectives instead retain their
[configurable grading bands](./limits.md#the-grading-band).

## What the columns mean

| Column                     | Read it as                                                                                           | Don't read it as                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Shanten / Ukeire           | Distance to ready / number of publicly unaccounted improving copies                                  | Copies guaranteed to remain in the live wall                      |
| Fast tenpai                | Chance to reach ready within the short, speed-first horizon                                          | Full-round win probability                                        |
| Solo win / Points if won   | Modeled self-draw completion by the displayed horizon / gross payment conditional on that win        | A match win rate, or points you earn on every attempt             |
| Offensive EV (pt)          | Gross average self-draw points, including misses at zero; includes honba, not existing riichi sticks | Net expected score against the table                              |
| Deal-in / Cost if hit (pt) | Modeled immediate legal ron for the named opponents / expected payer loss conditional on that event  | A measured human frequency, or everyone else's average hand value |
| Defensive EV (pt)          | Negative expected payer loss on **this discard**, for that same scope                                | The price of folding the rest of the hand                         |

An unpriced distant win has no estimated payment; if a modeled win cannot occur, “points if won” is
undefined, not zero. Solo has no opponents and no Defense tab. In Folding, the top-line defense
compares the **declared riichi seats only**. At a full table, an unreadable opponent can leave the
full-table result blank even when the inspector can price individual seats. If one winner is paid,
the cost on a hit depends on _which_ seat would be paid; don't add per-seat raw percentages or
average their prices equally.

## When seven pairs hides a useful block

For some closed four-player hands, many discards have the same shanten and ukeire because
seven pairs is closest. To see what they do to a hand of four sets and a pair, open **Offense**
and sort by **Ordinary ≤3 · 2 draws**. The number in the heading changes with the hand.
All rows use the same target. Each row allows the best intervening discard after seeing only
the first draw.

For example, with `14688m2233p0s2346z`, 2m and 4p visible outside the hand, eight discards
leave 3-shanten and 21 improving copies. Discarding West or North keeps the 46m block and
the red five. Either has a **73.87%** chance of reaching ordinary 3-shanten within two own draws.
Discarding 4m gives **30.42%** and discarding the red five gives **60.29%**. This comparison
values the five's shape alone. It gives no bonus for redness and assumes nobody calls.

Inspect a tile to see the longer solo estimates. The original ordinary forecast throws back a draw
that leaves ordinary shanten unchanged. **Solo win with exchanges** allows keeping such a draw
when it gives more improving copies. Both estimates can describe the same winning draw.
Keep them separate from each other and from **Push EV**. See the
[calculation and limits](./heuristic-redraws.md).

In this hand the Heuristic now recommends **West**. Equally visible North has the same shape.
The original points table still ranks 4m first. Expand the Match recommendation for the
[two checks that change the decision](./heuristic-blocks.md) and the scores with exchanges.

## Why do tied honor waits give different recommendations?

When two dragons or two guest winds offer equally priced immediate riichi
waits, the Heuristic may prefer the pair with more possible ura indicators.
If an opponent could pon a wind, that choice also has to return the turn
sooner assuming each owner would call their own wind. Expand the Match log
for the counts. See [honor payouts and wind timing](./heuristic-honors.md).

## How reliable are these numbers?

A genbutsu rules out ron from the relevant opponent. Suji or a wall can eliminate a particular
sequence without ruling out tanki or shanpon. There is no universal probability for “one-chance
against riichi.” Inspect the surviving shapes, visible tiles, and candidate-specific payment
evidence for this position. Yonma uses historical wait/score aggregates plus stated assumptions.
Sanma uses independent **provisional** assumptions. Neither has established human calibration for
each discard opportunity.

For the mechanics, see [danger and conditional loss](./danger.md),
[the solo projection](./win-probability.md), and the
[discard evidence contract](./discard-analysis.md). For the historical Statistical-model removal, see [the decision record](./consolidation.md).
