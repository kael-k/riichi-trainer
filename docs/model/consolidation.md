# Decision: one teaching model

**Accepted and implemented as the historical consolidation decision.** Heuristic replaced the independent Statistical baseline, which remains internal. The original decision was not to expose raw random-allocation statistics as a second grading authority. The subsequent [learned-model integration](./learned.md) adds separately trained observational policies and uses Balanced as the new default selection while retaining Classic and Heuristic. See [the learner guide](./compare-discards.md) for current objectives and review.

## What the trainer should teach

The learner needs to know which tiles advance their hand, which throws expose it to danger, and
how much either outcome is worth. A second numerical recommendation is useful only if it answers
a useful second question. A random allocation of unseen copies is a well-defined reference
experiment, not a prediction of the hand a player deliberately built.

The Statistical implementation is not assumption-free: its wait-class masses are chosen, its
closed ron price uses a stated extra yaku han and 30 fu, and the original documentation records
that its price of dealing in lands around half the measured figure. Enumerating complete random
hands instead would change the assumed distribution, not solve the selection problem.
Neither a simulated frequency nor a fitted coefficient is automatically an observed frequency.

The useful mathematical facts are not being retired. Keep exact rules and visible inventory
(shanten, ukeire, furiten, sequence walls), the shared draw exploration and scoring machinery,
and the Statistical implementation as an internal historical/diagnostic baseline. These can be
tested independently of the Heuristic's estimates. Do not offer the baseline as an alternative
grading authority or pretend an unspecified seat has zero ron risk.

## Evidence contract

A decision snapshot is the acting seat's own held tiles and public table at the moment before a
legal discard. Results are structured data, not presentation strings. Equivalent copies can share
an entry, but red and plain fives must remain distinct when held and their values differ.
No opponent concealed tiles or actual future wall draws enter the estimate.

- **Exact facts:** legal candidates, shanten, unseen improving copies and shape/furiten evidence.
  They describe the known inventory, not how many copies are actually available in the live wall.
- **Offensive projections:** identify the draw horizon, continuation policy, and whether the
  search is advance-only or collapsed. Separate modeled completion probability, conditional
  winning payment and offensive expected points. An unreachable win has no conditional payment;
  an unpriced win is not a free win. A solo self-draw projection is not a real-match win rate.
- **Defensive projections:** distinguish tenpai/readiness, modeled legal-ron likelihood,
  conditional points lost if paid, and immediate expected loss. A known safety fact, a low
  estimate and a missing threat assessment are different results. Preserve supporting wait
  hypotheses, not just a total. Record provenance and provisional status.
- **Multiple opponents:** separate the raw estimated likelihood against each seat from the
  union and attributed settlement probability. The native model assumes one paid ron and a
  product approximation for overlapping waits; it does not predict double-ron settlement.
  Scope the combined estimate to the priced threats and expose missing threat coverage. Points
  and placement utility are different currencies.

The shipped [trainer objectives](./compare-discards.md#which-question-is-the-trainer-grading) deliberately keep speed separate from gross offensive points, and immediate deal-in probability separate from immediate expected loss. Neither replaces classic grading, legacy push/fold EV, or the live policy shortlist. Comparisons are retrospective and tied to the grading objective of the original decision.

## Evidence and validation

Sanma must have separate parameters. It cannot use yonma wait and score frequencies with fewer
tile kinds or fewer players and call that a measured result. See [the sanma draft](./sanma-draft).
The existing aggregate sources for yonma remain as they are; new estimates must not be labeled
calibrated without held-out opportunity-level tests. Actual human discard samples are selected by
the players, and are not identical to the risk of each alternative held tile.

Appropriate checks include exact inventory/legality and payout arithmetic, frozen replays,
invariance to hidden tile permutations, sampled legal hypothetical discards on independently
licensed real-game data, reliability curves and probability error, conditional payout error,
and unconditional expected loss. Uncertainty and sample counts belong with measured cells.
Bot-versus-bot benchmarks and synthetic controls test behavior, not human probability calibration.

## Compatibility

Old saved EV seat choices resolve to Heuristic (internal ID `houou`) while preserving the seat's points or placement objective. Old trainer EV opt-ins still resolve to their push or whole-hand fold objective; existing Heuristic point bands remain effective, and Statistical's bands are not reinterpreted as Heuristic bands. The internal `statistical` implementation remains available to historical fixtures and diagnostics, not as a public choice.

Old walls and action logs replay recorded moves rather than asking the new policy to play them again. A new estimate for an old decision is retrospective, not a claim about which algorithm the original player used. Tenhou import/export and settlement formats are unchanged.
