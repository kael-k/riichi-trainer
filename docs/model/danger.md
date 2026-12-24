# What a tile costs

A tile can be protected against a two-sided wait and still deal in. It can also be _less likely_ to
deal in than another tile but cost _more points on average_. Classic Folding teaches the first
distinction with safety tiers. The optional [discard comparison](./compare-discards.md) shows both
probability and cost.

## The tiers

Classic Folding ranks the tiles against each declared threat and takes the **worst** score among
those threats. From safest to most dangerous the tier labels are genbutsu, no-chance, one-chance,
double suji, suji, honour, half-suji and non-suji. Honour scores also reflect known copies; non-suji
number scores vary by rank. Equal scores share a rank. This is an ordinal training rule, **not** a
table of percentages.

### The arithmetic people get backwards

Suppose the threat has discarded **6p**. The shape **45p** waits on **3p and 6p**. That shape cannot
legally ron 3p because 6p makes it furiten. But **12p** waits only on 3p, and **24p** also waits
only on 3p: neither argument uses 6p. Pairs and tanki can remain, too. This is why suji is evidence
about a wait, not proof that a tile will pass.

A wall works differently. Four accounted copies of **2p** eliminate any sequence wait on **1p**: the
opponent cannot hold the necessary 2p. With three accounted copies one could still be in their hand.
Neither fact removes a pair-based wait on 1p. The classic ladder checks all relevant run shapes, not
just one attractive example. Genbutsu is stronger: the opponent's own prior discard rules that
candidate out for ron; a tile passed after riichi also stays safe against that locked opponent. A
genbutsu against one seat is not necessarily safe against a second one.

## The deal-in model

The inspector separates three questions for each opponent:

1. **Could they be ready, and what waits remain?** Riichi establishes readiness. For some open hands
   the Heuristic estimates readiness from public melds, discards and progression. It does not assign
   all undeclared seats a probability. The shape prior is conditional on readiness; visible
   availability, furiten and public open-hand reads restrict or reweight its hypotheses.
2. **Could a completion legally ron this tile?** A structural wait is not proof of yaku or a claim.
   The inspector scores modeled full completions where supported. Bonus tiles do not create yaku.
   Low support can produce a labeled fallback or no estimate; failing to sample a legal hand is not
   proof of safety.
3. **What would the discarder pay?** Candidate-conditioned completions use the native scorer and
   actual payer rules, including exposed bonuses and, where applicable, pao. A red and ordinary five
   can present the same shape but different conditional payouts. A limit hand need not cost more
   because its winning tile is red. With insufficient evidence an explicitly labeled threat-average
   fallback can be used; it is **not** added to the scored payment.

For one seat, immediate expected loss is `P(paid ron) × E[payer loss | paid ron]`. For several seats
the evidence assumes eligible rons are claimed independently, paying the **first eligible seat in
claim order**. Later seats' shares exclude hands already attributed to an earlier winner. For
example, modeled legal risks of 10% and 20% imply paid shares of 10% and 18%, not 10% and 20%. The
union is 28%; the loss is the sum of each share times that seat's conditional cost. This is a stated
approximation with single-winner settlement, not a multi-ron forecast.

Only the named opponents are covered. An unpriced seat can change the union **and** who gets paid: a
subtotal is not a table-wide answer. No opponents in Solo and no estimate for a silent opponent on a
full board are different cases.

### Availability enters as a ratio, never as an absolute

The shape calculation adjusts a prior by the relative number of ways to hold the required support
compared with a neutral inventory. Multiplying measured shape frequencies by _absolute_ combination
counts would count typical availability twice and favour shapes that use more tiles. Impossible
supports have zero ways. The crossed-out terms are useful: they explain whether a run was blocked by
a wall or made furiten by another tile in its wait.

### Ceilings

Enumerated fragments are not an exhaustive list of hidden hands. A shanpon hypothesis keeps its pair
of wait kinds together. The model includes thirteen-sided kokushi, not single-wait kokushi or all
complex waits. The inspector's full-completion check is more restrictive than the live policy's
shape screen: for example, it accounts for the central supporting tile of a three-sided run. A
sampled scenario's exact score does not tell us how frequently a human arrives at that hand.

<span id="the-two-priors"></span>

## Where the wait weights come from

Earlier versions exposed a Statistical prior alongside the measured one. Today
**Heuristic is the only public quantitative model**. It uses the [yonma wait data](./heuristic.md)
or [separate provisional sanma parameters](./sanma-draft.md). The internal Statistical reference
used stated wait-class weights of 4/2/1/1/0.5/0.5 for
ryanmen/shanpon/kanchan/tanki/penchan/sanmenchan. Even this “uniform” alternative encoded choices
about what waits people keep. It is retained for reproducibility, not offered as a second estimate
of real-player risk.

See [the evidence contract](./discard-analysis.md#candidate-specific-defense) for scenario support,
fallbacks and seat attribution, [limits](./limits.md#the-joint-enumeration) for correlated threats,
and [whole-hand policy](./push-fold.md#what-a-deal-in-costs) for the different question a playing
bot answers.
