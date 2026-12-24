# Push, fold, and everything in between

**Compare discards** asks what each tile does to your hand and to your immediate risk. A playing
Heuristic seat has a different job: it must choose an action taking future turns and, usually, final
placement into account. A tile can have the lowest immediate expected loss and still be a poor push.
The most valuable solo hand is not automatically the best action at a live table.

## The identity

For each branch the policy adds signed probability × value terms. A push can earn a win, lose points
on the first or a later throw, lose to another seat's self-draw, or reach an exhaustive draw ready
rather than noten. A fold gives up its own winning route but still faces danger and the cost of not
winning. These are approximate branch valuations, **not an exhaustive joint distribution** of how a
real round ends. The bot compares the best priced push on its shortlist with folding. It does not
subtract the two immediate review columns and play the maximum.

## The terms are the output

In Match, distinguish the exhaustive **points what-if** for discards from the bot's **policy** line.
The former prices each held kind as a push. The latter compares the live shortlist with the fold
branch under the seat's objective; a reference decision for an imported/other seat is labeled as
assuming placement. The recorded action is a third thing: an imported record does not identify the
policy or the call offers the original player declined.

The [candidate comparison](./compare-discards.md) is separate again: it looks at legal physical
variants, including red versus ordinary fives, with explicit seat coverage. The inspector can refine
risk and price for an individual variant even when the playing policy ranks the two fives as the
same kind.

### A value is not an expectation

A conditional win value is what a win pays when it occurs. Where a scored projection exists, use
`expected gross points / solo win probability` for that value, then multiply by the branch
probability once. A 20% win worth 4,000 points contributes 800 points, not 160. Honba already
included in the scorer's payment is not added again; existing sticks belong in the appropriate
policy settlement, not the solo gross-gain column.

## What a deal-in costs

The **policy** uses opponent-level threat prices, including the relevant four-player historical
priors and public open-hand reads, or the provisional sanma equivalents. A tested
[unseen-bonus adjustment](./heuristic-riichi-payout.md) applies only to specified four-player riichi
payouts; it changes severity, not the chance of a hit. In the live immediate terms, opponents' wait
probabilities are combined as a product union and their shares scaled proportionally to that union.

The **candidate evidence** estimates legal hand completions and the payer loss for the actual tile,
falling back to a labeled threat-average price when appropriate. It attributes the first eligible
winner in claim order and leaves incomplete table coverage visible. These are different
approximations; do not expect the policy and evidence to return identical probability, cost or EV
for a tile. See [what a tile costs](./danger.md#the-deal-in-model).

## Folding is not free

Push and fold both approximate later turns. The fold walk uses safe tiles already held and safer
draws that might replace them. The whole-hand fold grader prices each possible first discard, but
uses the same subsequent safety profile of the original hand across those candidates: it does not
simulate each resulting hand's distinct stock of safe tiles. A genbutsu now is therefore not a
promise of a free fold for the rest of the hand.

The push branch can credit reaching tenpai without winning when the hand makes it to the draw; the
Heuristic discounts that credit by the modeled survival against tsumo and deal-in. Unknown opponents
or endings do not become calibrated hazards just because the policy needs to make a choice.

## Every decision is priced

Discard is only one policy decision. A chi or pon is compared _with_ an eligible follow-up discard
against passing; available yaku routes and legal calls matter. A kan or Kita involves an approximate
replacement opportunity, not the future tile from the real wall. The four-player
[winless tenpai](./heuristic-winless-tenpai.md) and
[quiet-board call horizon](./heuristic.md#what-a-chi-or-pon-leaves-behind) logic have specific
domains; they are not extra trainer grading objectives. An offered win can be settled at its actual
payments, whereas playing on is still an estimate.

## The currency switch

A live EV seat defaults to **Heuristic, placement**. Points evaluate score changes directly.
Placement instead values those changes by their effect on expected final result given scores, stage
and seat. Dealing into the dealer leading the match can differ from paying the same amount to a seat
below you. A placement-utility unit is not a point and is never the unit for **Cost if hit** or
**Defensive EV (pt)**. The policy utility's rank bonuses are distinct from the final scoreboard's
uma and oka.

<span id="the-models-may-not-borrow-from-each-other"></span>

## Historical reference

Earlier versions exposed two selectable EV models. Today the public policy and
evidence use Heuristic. The old Statistical identifiers, outputs and assumptions remain for
historical diagnostics; no user must choose between the two. The
[decision record](./consolidation.md) explains why.

<span id="houou-riichi-versus-dama-on-the-actual-wait"></span>

### Heuristic model: riichi versus dama on the actual wait

For a closed ready hand, score actual legal waits for ron and tsumo, with and without declaration.
Furiten removes ron, not tsumo. A damaten wait lacking ron yaku cannot win by ordinary ron. Riichi
pays a stick and locks discards; a dama hand can still fold. Ron opportunities are assumed
exposures, **not** observed probabilities of a particular opponent throwing the tile. The separate
sanma release assumption is not a rescaled yonma measurement. This is a decision about declaring
now, not the solo projection silently declaring on every future tenpai.

### What the DP cannot reach

When the draw search produces an approximate win probability but no scored leaves, the playing model
can use a fallback conditional hand value to avoid treating the hand as worthless. That substitute
belongs to the policy. The learner's independent evidence column leaves an unavailable conditional
payment blank.

For where the policy reads measurements, see [the Heuristic data](./heuristic.md). For the
distinction between held tiles, modeled completions and human calibration, see
[limits](./limits.md).
