# Discard evidence contract

This evidence powers the opt-in training objectives below; it does not change the playing policy. The entry point analyzes every legal distinct physical discard from one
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
is separate from the estimated payout: adding a dora or red premium to the empirical mean
without conditioning its source would double count some bonus han.

The offensive portion describes an advance-only solo self-draw projection (or the collapsed
fallback for distant hands). It gives its own-draw horizon, policy, tenpai and win quantities,
expected gross scored payment, and conditional payment if the modeled win occurs. The
`pointsIfWin` and `expectedGain` are separate quantities; when a completion is impossible the
conditional payment is undefined. Existing riichi sticks are not part of gross hand payment.
Unknown conditional score above the exact search boundary stays null. A locked riichi does
not receive a non-riichi scoring forecast. These projections neither model actual opponent ron
releases nor all interruption hazards, so they are not real-world win rates.

For each opposing seat, returned fields include:

- Readiness, public evidence of non-bonus yaku (or lack of confirmation), known
  genbutsu/furiten/suji/wall explanations and wait-shape hypotheses where modeled.
- Modeled wait mass conditional on tenpai, raw immediate probability before settlement
  attribution, and attributed probability under the native single-winner approximation.
  The wait model uses simple shape hypotheses, not observations of complete legal winning
  hands; it cannot guarantee ron yaku/eligibility or acceptance of a claim.
- Conditional points lost and estimated immediate expected loss. Conditional severity is the
  existing threat-average price, not a tile-specific score forecast. A zero risk has zero
  expected loss but no fabricated conditional payout.

The aggregate reports modeled probability of any ron and modeled expected loss, scope, which
seats are priced, and which remain unpriced. The independence union and proportional
single-winner settlement convention are explicit. A partially priced board only reports that
modeled subset; the full-table estimate is null. One-seat solitaire has no opponents, so ron
risk is exactly zero. All of these are **points**; match placement utility is not a component
of the immediate loss.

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
They do not measure human calibration, and this contract does not establish new grade
thresholds.

The opt-in benchmark:

```sh
DISCARD_ANALYSIS_BENCH=1 npx vitest run src/core/discardAnalysis.bench.test.ts --disable-console-intercept
```

measures complete candidate analysis over seeded deals and controlled decision positions.
Integrated cloud CPU results on 14 snapshots per ruleset: yonma median 28.6 ms / p95 159.5 ms;
sanma median 20.6 ms / p95 108.8 ms. These are not mobile or end-to-end worker measurements.
Reuse results across consumers; assess latency and responsive presentation when the new
UI is designed. Do not use these timings to increase the live bot's search shortlist.

## Optional trainer objectives

The shipped defaults are unchanged: shanten/ukeire (including shape hints) for Efficiency and
Solo, and ordinal safety tiers for Folding. Switching off Advanced restores those paths without a
worker request. Existing opt-ins still select push EV in table Efficiency or whole-hand fold EV
in Folding, with their saved point bands. Solo has a separate preference and no opponents.
Alternative objectives grade **plain discards**, not kan, Kita, or bot play.

| Objective                 | Comparison on one pre-discard public snapshot                                                                                                                                                                                                                                                       |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Speed                     | Lowest shanten, then most publicly remaining improving copies, then greatest probability of tenpai over the next **up to two own draws**. This last model follows only draws that advance shanten and chooses the discard for tenpai, not points. It is a short tie-break, not a full speed solver. |
| Offensive expected points | Highest gross expected self-draw payment under the score-oriented offensive projection over the remaining own draws. No opponent loss, placement or push/fold term.                                                                                                                                 |
| Immediate safety          | Lowest modeled chance of dealing into **any declared riichi opponent** on this discard. Other seats are outside the question, not declared safe.                                                                                                                                                    |
| Immediate expected loss   | Lowest immediate expected points paid to that same group, using one winner under the analysis's settlement convention. No later fold or noten cost.                                                                                                                                                 |

The two defensive objectives can differ: 4% against 12,000 points loses 480 points on average;
8% against 3,900 loses 312. The first is safer, the second cheaper. In the two-own-draw test
hand `11122245p345678s` (4s indicator), Speed preserves both eight-out discards, 1p and 2p;
offensive points prefer the seven-out 5p in both rulesets.

All best physical variants tie at the displayed precision (0.01 point or percentage point).
An unknown is not zero or an automatic mistake: if any missing price prevents a complete
comparison, no score is awarded. A fully covered zero immediate risk/loss can still attain its
known lower bound. The review shows the selected metric, best legal tiles and coverage after the
choice, not prospective hints or an all-candidate dashboard. Sanma estimates remain provisional.
