# Discard evidence contract

Working with the app rather than the API? [Read a discard comparison](./compare-discards.md) for the objectives, columns and a worked example.

This evidence powers both the opt-in grading objectives and the post-discard comparison; it does not change the playing policy. The entry point analyzes every legal distinct physical discard from one
pre-discard decision, in both rulesets. Equivalent ordinary copies are grouped; a held red five
has its own row. The playing Heuristic still uses its existing cheap shortlist.

## Capture and request

At an actual discard decision, `core/table.ts#discardAnalysisSnapshotOf` returns an owned
structured-clone-safe public snapshot, or null outside such a decision. The snapshot contains the
acting player's own hand, the known inventory, public opponent melds/rivers/North counts,
declarations and table status. It cannot carry the actual opponent hands, future wall,
or unrevealed dora. It can survive the next draw, undo or a replay advancing.

`features/analysis/discardAnalysisClient.ts#requestDiscardAnalysis` takes that snapshot and
uses the dedicated worker. Requests for the same captured object share one promise and result;
failed jobs can be retried. The synchronous core entry point is for controlled callers and tests.
Never schedule a mutable live state in place of a captured decision. Do not request one analysis
per tile or run it on every render. Efficiency, Efficiency Solo and Folding request one worker
analysis after a learner chooses a tile in a new objective. On reset, rewind, change of mode
or a superseding action, a late result cannot play that discard or grade a replacement turn.
The folded-hand review can hold all answers and score until the end as before.

## What the returned numbers mean

Each candidate identifies its actual tile kind and redness, number of equivalent held copies,
post-discard shanten, unseen improving kinds and copy counts, and the exact visible bonus han
that the winning tile itself would carry if ronned (current indicators and red). This last fact
is also used directly by the candidate-specific scorer. Never add a fixed dora/red premium
to the empirical average, which already includes a bonus distribution, or to a scored completion.

The offensive portion describes an advance-only solo self-draw projection (or the collapsed
fallback for distant hands). It gives its own-draw horizon, policy, tenpai and win quantities,
expected gross scored payment, and conditional payment if the modeled win occurs. The
`pointsIfWin` and `expectedGain` are separate quantities; when a completion is impossible the
conditional payment is undefined. Existing riichi sticks are not part of gross hand payment.
Unknown conditional score above the exact search boundary stays null. A locked riichi does
not receive a non-riichi scoring forecast. These projections neither model actual opponent ron
releases nor all interruption hazards, so they are not real-world win rates.

For eligible deep closed yonma hands, `ordinaryAlternative` retains the bot's separate ordinary
advance-only projections. The [ordinary-hand comparison](./heuristic-redraws.md) adds
`targetShanten` shared by all candidates, `twoDrawProgress` for reaching that target with the
best intervening cut and `withExchanges` for a separate approximate continuation over the same
own-draw horizon. The latter can spend a draw to widen acceptance at unchanged shanten.
These are public solo shape estimates. None supplies a payment, enters a grade, or alters
the immediate-discard calculation. In a narrow [live block comparison](./heuristic-blocks.md),
the Heuristic can reprice two or more tied shapes with exchanges. The turn log reports that
comparison separately from the exhaustive points table.

### Immediate discard competing event

The `initialDiscardScenario` couples the solo completion marginal with the modeled immediate
deal-in marginal without assuming that they are independent. If the two events' hypothetical
marginals are `p = P(self-draw completion)` and `d = P(immediate deal-in)`, the sharp possible
range of their surviving intersection is `[max(0,p-d), min(p,1-d)]`. Conditional on surviving,
divide by `1-d` when positive. This is **a sensitivity range in the stated model**, not a
confidence interval or a bound on a human's win probability. With partial threat coverage it
only considers the modeled subset.

For a non-riichi ready candidate, use a separately labeled fixed-wait own-draw distribution:
the first legal winning physical copy in a uniform unseen draw order is uniform among those
copies conditional on finding one within the horizon. Exact scoring and without-replacement
counts give gross payment masses, including zero on a miss. Allocating the survival mass to
the lowest / highest payouts gives sharp bounds on gross points under arbitrary dependence.
This is a different, simpler continuation policy from the advancing-tree projection, so the
original `expectedGain` remains unchanged. Above tenpai, where there is no such exact payout
distribution, with nontrivial competing risk the adjusted expected payment stays unavailable.

Neither the solo projection nor its initial-discard sensitivity includes opponents' future wins, future discard release/calls, changing threats
or a joint hidden-state/continuation policy. `actualRoundWinProbability` is null. A larger
simulation would still need player behavior assumptions and independent calibration; no
new measured win forecast is claimed.

### Candidate-specific defense

For every opposing seat the model now distinguishes:

- Readiness, public non-bonus yaku evidence and known genbutsu/furiten/suji/wall facts.
  `ronRiskIfTenpai` and `rawRonRisk` remain the underlying shape and readiness prior.
  Inspection-only geometry includes the fifth central support of a sanmenchan and excludes
  impossible shapes with fixed melds; the live bot and historical reference do not change.
- `modeledLegalRonRisk`: the shape prior adjusted by eligible full-completion scenarios
  (when supported), before seat-order attribution. `legalRiskBasis` distinguishes public
  zero, scenario estimate, fallback to the existing shape prior, and unknown. Passing an
  eligible ron, and temporary furiten not observable from the table, are not predicted.
- `completionScenario`: deterministic scenario support and exact scoring. We draw a modeled
  wait hypothesis from its relative mass, fill missing pairs/sets from the public unaccounted
  inventory using physical-copy combination weights. When the existing open-flush read and
  selected wait are compatible, its stated confidence also steers the remaining groups toward
  the observed suit (same 2:1 pure/half-flush proposal where honors do not force half flush).
  When riichi, draw assumed hidden ura indicators uniformly from the remaining pool. Known red copies, nuki, actual seat/round
  winds, public ippatsu/double riichi, houtei, honba, and kiriage are scored through the native
  scorer. Tanki uses equal proposal modes for standard and seven-pairs completions, not a
  measured share; impossible allocations are rejected. A complete arrangement's extra
  furiten waits are ineligible, even if the initial simple wait did not expose them. Complex
  waits and single-sided kokushi remain incomplete in the underlying wait prior.
- `conditionalPointsLost` is the mean native payer loss conditional on legal, priced
  scenario completions, not a linear red/dora multiplier. Bonus-only completions cannot
  create yaku; actual limit brackets and yakuman ignore extra han where appropriate. Pao
  uses public called-set liability and native settlement, not always full payer loss. For
  unresolved liability, individual cost stays unknown. With insufficient scenario support
  the existing threat price may be used **as an explicit fallback**; `threatAveragePointsLost`
  separately retains that reference and is never added to the new price. No conditional
  payout is invented on known-zero risk.
- `attributedRonRisk` and `immediateExpectedLoss`: seats are evaluated in actual native
  claim order. Under the stated independent-seat eligibility and claim-all assumptions,
  seat j's share is its modeled legal risk times the survival product of earlier modeled
  seats. This matches native first-accepted-ron settlement, not simultaneous multi-ron.
  Unpriced earlier seats are not implicitly known safe: the row's `attributionScope` labels
  a subset, and the full table remains unpriced when even one seat is unpriced.

#### Scenario support is not player calibration

The proposal makes deliberately strong assumptions about concealed group construction, ura
allocation and wait selection. It is not a model of how a human selected that hand or
discarded earlier tiles; the empirical yonma average and provisional sanma threat average
remain separately visible as references. In particular, the exact-score scenario could
underestimate dora or valuable yaku favored by actual players. We make no claim that sampling
more such hands improves human calibration. Use independently licensed opportunity-level
data before calibrating either occurrence or severity.

For four open fixed groups only one concealed tile remains: enumerate its physically possible
red/plain copies for a candidate exactly (including impossible and no-yaku outcomes), rather
than sample a hidden hand. That is exact conditional scoring, not a claim that the player
holds that singleton or that all four-fixed-group hands are formally tenpai.

For other hands use at most 192 attempted completions and 64 feasible ones for each candidate
and seat, with at least 16 feasible and 8 eligible priced outcomes for a scenario price.
Identical kind red/plain alternatives use the same deterministic completion draws. Report
attempted, feasible, eligible and priced counts, observed min/max and simulation-only
standard error. Observed extrema are not actual score bounds and this diagnostic does not
include model uncertainty. Zero eligible sampled completions never proves zero legal risk.
Unconfirmed eligibility with insufficient support stays unknown, not a safe estimate.

The aggregate names the priced seats and unpriced seats, settlement assumption and payout
scope (candidate-specific, fallback, or mixed). The modeled union and expected loss are
**only** over the priced subset on a partial board; omitted claims could alter priority as
well as union. The full-table estimate is null. One-seat solitaire has no opponents and
exact zero ron risk. Immediate loss is in **points**, not placement utility.

### Provenance

A field marked `rule` is an exact public/rules fact. `derived-under-assumptions` is mathematical
under the stated simplified model, not a measured player frequency. `heuristic-uncalibrated`
is an estimate, including the yonma model built partly from historical population priors and the
separate [provisional sanma assumptions](./sanma-draft); the opponent rows name their risk and
payout sources. `unknown` is null, never a disguised zero. A wall eliminating a sequence is an
exact fact; the remaining wait mass is not. A model with no surviving hypothesis does not become
proof of safety.

## Verification and performance

The deterministic tests cover both rulesets, red/plain alternatives and bonus multiplicity,
legal cuts and locked discards, known safety versus unpriced opponents and empty hypothesis
support, payout/probability arithmetic, multiple opponent attribution, solitaire, invariance to
concealed opponent tiles, structured clone and public-only worker transport/cache behavior.
Independent hand-calculated score oracles additionally cover red/plain, repeated dora,
dealer/honba, kiriage, sanma nuki + North indicator, unchanged limit brackets, no-yaku
bonus-only cases versus actual houtei, payer-specific pao, full-hand extra furiten and
all independent claim masks in both rulesets. The offensive scenario has separate
physical-copy and extremal coupling oracles. Historical and live-policy regression
tests remain in place. None measure human calibration or establish grade thresholds.

The opt-in benchmark:

```sh
DISCARD_ANALYSIS_BENCH=1 npx vitest run src/core/discardAnalysis.bench.test.ts --disable-console-intercept
```

measures complete candidate analysis over seeded deals and controlled decision positions.
Integrated cloud CPU (14 ordinary snapshots + 4 synthetic all-threat snapshots per ruleset):
yonma ordinary p50 27.3 ms / p95 184.8 ms; all-threat p50 50.3 ms / max 87.0 ms.
Sanma ordinary p50 20.0 ms / p95 114.6 ms; all-threat p50 39.0 ms / max 72.0 ms.
These are small warm CPU samples, not mobile or end-to-end worker measurements.
The trainer grade and review share the same worker result. Do not use these timings to increase the live bot's search shortlist.

## Optional trainer objectives

See [which question is the trainer grading?](./compare-discards.md#which-question-is-the-trainer-grading) for the mode matrix, tie rules, examples and abstentions. `features/analysis/trainerObjectives.ts` consumes the evidence but does not change the policy. For Folding, compute the union and attributed loss **within the ordered declared-riichi cohort**, not by summing a subset of shares already diluted by other opponents.

## Compare discards

See [the learner guide](./compare-discards.md#read-one-decision) for review controls and release timing. `features/analysis/trainerComparison.ts` attaches the selected variant and captured snapshot to the matching completed discard. `comparison.ts` keeps the original grading metadata separate from the displayed sort. Native Match suppresses forced and hidden-bot comparisons; replay requires the acting hand and displayed indicators to be known at that point.
