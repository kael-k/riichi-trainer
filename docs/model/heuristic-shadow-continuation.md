# Heuristic shadow: the discard after the last draw

This extends the [final-orbit shadow](./heuristic-shadow.md) diagnostic, not the
playing policy. Start from an ordinary owed discard with exactly four live
tiles. After that cut survives, the three opponents draw in order and may
release a winning tile under the three existing sensitivity scenarios. If
the remaining draw is yours, resolve legal haitei tsumo first. On a miss, the
clock still owes your last discard; model its danger before exhaustive
settlement rather than treating survival of the draw as survival of the hand.

Each non-winning own draw identifies its physical tile, including aka. The
earlier draws keep non-waits collapsed; their identities are exchangeable
conditional on which wait buckets were drawn, so the own-draw branch can
split the remaining non-wait mass in its public unseen copy proportions.
A deal-in report includes the payer, recipient and score transfer. If both
cuts survive, the ledger separates exhaustive branches by your known hand's
tenpai status. Opponent tenpai is still unknown except for established riichi.

## Two last-discard assumptions

- **Tsumogiri** (default): discard the drawn physical tile, including a drawn
  red five if applicable. This is a stress assumption, not a recommendation.
- **Safety first** (`finalDiscardPolicy: 'safest'`): pick the legal held tile
  with the lowest modeled immediate payer-aware placement loss. Break ties by
  preserving tenpai, then by throwing a plain copy and stable tile order.
  This is not the live push/fold policy. In particular it may prefer a small
  reduction in modeled danger over continuing in tenpai.

Both use the same existing threat weights. The last-discard view accounts for
your newly seen draw and the first tile having passed existing riichi. The
earlier kuikae restriction has already been fulfilled. The three intervening
opponent rivers were not observed in this counterfactual, so their evidence
and readiness are held fixed. The shadow still does not model opponent tsumo,
opponents winning off each other, competing rons, new declarations, calls,
or release of a winning tile already held by an opponent. Conditional estimates
are not calibrated probabilities. This diagnostic is not invoked to make live
or review recommendations. The Statistical model is untouched.

## Threat-focused benchmark

`src/core/heuristicContinuationBenchmark.test.ts` runs a fixed stress sample
of 1,536 isolated native hands. It rotates dealers and uses balanced East,
close South 4, and spread South 4 scoreboards. The two lineups use either four
efficiency seats or a rotating defense seat with three efficiency seats.
This is an enriched comparison on reconstructed decision states, not a
representative match sample and not an A/B strength test.

The cohort includes only recorded ordinary discards with four tiles in the
live wall and at least one existing public riichi or inferred open threat.
The recorded discard locates the state; no future outcome enters candidate
valuation. For each legal initial cut, run both final discard assumptions and
all three release assumptions. For residual paths, enumerate opponent tenpai
masks consistent with established riichi, apply the engine's full settlement
including terminal stick distribution, and bound placement separately for
your tenpai and noten branches. Count a winner only when its lower bound
strictly exceeds every alternative's upper bound in all six combinations.
Changing the final-discard assumption must not change an earlier deal-in,
our ron, or our tsumo.

```sh
dir="$(mktemp -d)"
HEURISTIC_THREAT_OUTPUT="$dir/threat-audit.json" \
  npm test -- src/core/heuristicContinuationBenchmark.test.ts
```

Optionally pass `HEURISTIC_THREAT_REPLAYS` with a frozen native array of
`{seed, profile, round}` records to rerun without regenerating. The benchmark's
timing includes scoring all initial cuts with both final policies but excludes
replay and baseline selection; it is not a measurement on a phone.

### Interpreting the result

The threat stress set yielded 140 eligible decisions and 1,270 initial cuts
after removing 46 riichi and 34 quiet decisions from 220 four-tile records.
Six decisions had a strict winner under all six assumptions; each was already
the Heuristic cut. There were only two baseline folds. Both remained unranked.
A separate check of the previous 24-match replay cohort yielded 27 such boards
and one strict winner, also matching the old cut. Its two folds still did not
justify any change to the initial cut.

That does not make the second discard immaterial. In the archived
`mixed-9`, hand index 7 / log index 69, the baseline 2s exposed the same
estimated 4.38% first-cut deal-in probability in both continuations. Under the
half-release scenario, modeled probability mass of a deal-in on the **second**
cut was 12.43% with tsumogiri versus 2.86% with safety-first. That mass is
unconditional from the first decision, so it already reflects survival of the
first cut and earlier opportunities. The numbers describe the assumptions,
not what the alternate rollout would actually have done. The exhaustive
placement bounds still overlap, so the diagnostic does not recommend another
first cut.
