# Discard evidence contract

This is the data layer for a later training interface, not a new grader or a change to the
playing policy. The entry point analyzes every legal distinct physical discard from one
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
per tile or run it on every render. No current interactive trainer or replay panel requests this
new worker yet; wiring and presentation are a subsequent task.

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
