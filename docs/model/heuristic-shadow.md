# Heuristic shadow: the final orbit

The shadow evaluator is an opt-in replay diagnostic, not a bot, review recommendation, or
a second source of grades. It is not called by the app or by the Statistical model. It
checks whether a short action sequence can account for wins and losses once each, on the
same clock and with the same score transfers.

## What one replay can tell us

Call `heuristicShadowOf({ round, rules, at })` from `src/core/heuristicShadow.ts` on a replay
discard. The helper reconstructs the decision through the native replay engine and only
consumes the actor's public view (public history, own concealed tiles, score and live-wall
**count**). It does not read the future log, opponent hands, live-wall order or ura-dora.
An optional `{ alternative: { id, red }, format }` prices a different legal physical copy
without a new declaration. The settlement format defaults to hanchan; the placement
projection retains the existing hanchan-based swing approximation.

Accepted: a four-player, non-riichi seat just before its owed discard, with zero through
four live tiles. An owed discard after a chi/pon still obeys the engine's kuikae mask.
A new or existing riichi by the acting seat, call/pass decisions and longer horizons are out of scope.
There is explicitly no draw before the owed discard.

1. Price the immediate discard against recognized threats using the existing Heuristic
   per-seat ron shares and score estimates, including honba. The shares sum to the existing
   combined danger. Those transfers use a cohort mean payout, not a known opponent hand.
2. On the remaining paths, walk the next live draws in seat order. Treat each as an
   exchangeable sample without replacement from all unseen copies. If someone draws a tile
   we could legally ron, try three separate assumptions: release none, half, or all of
   those drawn copies as tsumogiri. These are sensitivity scenarios, not calibrated
   probabilities or bounds on a real player's behavior. They do not cover tedashi. A
   legal tsumo on our own last draw is taken. A miss there leaves another discard decision,
   which this slice does not evaluate.
3. Each priced win names the winner, payer(s), the physical tile and full score deltas.
   The existing scorer checks own yaku, aka, haitei/houtei and honba; furiten uses the full
   public discard history, plus the proposed cut. The existing settlement code distributes
   the riichi pot. Apply placement to each settled score vector, before any averaging.
4. Return all remaining probability as **unresolved**, including when the clock runs out
   but other seats' tenpai is not known. Do not assume a fixed noten transfer, rank actions
   by a partial EV, or compare the resulting masses to actual draw rates. Opponent tsumo,
   other-player ron, contested future rons, calls, kan and new declarations are omitted,
   not assumed impossible in real play. Nor is the unseen pool fitted to the event that
   the immediate discard survived. Probabilities are conditional on those modeling assumptions.

## Frozen examples

- **c419, East 2, one honba**: seat 3 discards 1s with two live tiles, both scheduled
  for other seats. The review's current self-draw forecast cannot score a win here.
  The shadow shows its legal 5m ron under nonzero release scenarios, but does not
  predict the intervening call that actually occurred. Zero-release still gives no ron.
- **p04, South 3**: the discard owed with the wall already empty enters the exposure
  branch. The model's own immediate ron estimate is charged to the identified
  recipient before there is any chance of an exhaustive settlement.

This slice is intended to test action order, branch accounting, legality and score transfer,
not to improve benchmark placement. Replay tests cover findings above and exact probability
mass on a small public-bag example; the production advice, Statistical outputs, and weights
do not change.
