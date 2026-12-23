# Auditing the Heuristic's search boundary

At **2-shanten**, the Heuristic searches draws that advance the hand through to scored wins. At **3-shanten**, it usually estimates progress along a representative path and uses an empirical payout. These values are expressed in the same unit, but comparing the two methods can reward a discard for crossing the search boundary rather than for improving the hand.

The offline audit asks: **Would the same Heuristic choose a different discard if every cut on its shortlist got the deeper search?** It does not run in a live match, in the review worker, or in the Statistical model.

## Try a real decision

With the project's dependencies installed, run:

```sh
node scripts/audit-heuristic-depth.cjs scripts/fixtures/heuristic-depth-east2.tenhou.json --seat=2 --hand=0 --at=22
```

In this synthetic East 2 hand, South called a red 5p with 34p. South holds **3367m 17p 468s 77z**, with **340p** open. No opponent has called or declared riichi; both cuts have zero immediate modeled ron risk.

| Cut | Shanten | Live push EV | Depth-3 push EV |
| --- | ------: | -----------: | --------------: |
| 3m  |       3 |        1.112 |          −0.032 |
| 1p  |       2 |        0.537 |           0.537 |

Live cuts **3m**, breaking a pair. At depth 3, cutting **1p** and **7p** ties; the deterministic choice is **1p**. Mortal-S42 also prefers 1p, but its Q score is on a different scale. The test does not establish that making the chi was wrong. After a different Green pon, depth 3 still prefers the 3-shanten cut; this is not a rule to minimize shanten.

For your own four-player Tenhou6 export, replace the filename and choose an absolute seat (0–3); hand (including repeats) and native action-log index are zero-based. Omit both `--hand` and `--at` to scan all discards by the seat. This can take minutes. The output prints the rules inferred by the importer. In particular, Tenhou6 does not explicitly specify kiriage mangan; without supporting settlement evidence it is off. Hands the importer truncated or settled differently are listed, not treated as clean evidence.

## Interpreting the report

- Both paths see the same public information, own concealed/red tiles, scoring rules, placement objective, immediate risk and fold branch. Only the offensive search cap changes.
- `liveRegretAtDepth3` is the deeper evaluator's best available value minus its valuation of the **live policy's branch and tile**. In the example it is **0.569 placement-utility units**. It is not a point loss, win probability, or an assessment of a human who actually discarded a different tile.
- The recorded discard shows its red/plain identity. The policy ranks **tile kinds**, not two separate actions for throwing an ordinary versus a red five of the same suit. A recorded-tile score is not a price for the physical-copy choice.
- The audit compares only the **live shortlist**. If the shortlist changes with depth, the audit abstains instead of counting a pruning difference as a valuation change. It also abstains on unsupported situations, including sanma, riichi-locked seats, opening abort offers and competing kan options. Inspect the counts before interpreting rates.
- Depth 3 is a reference within the **same advance-only, solo-draw model**. It cannot certify the best multiplayer action.

## Why the live policy is unchanged

On revision `fd0838f` we compared two approximations on the 3-shanten side: carry one representative path through to scored waits, or average two paths weighted by available copies. These proposals changed neither the scoring weights nor the 2-shanten search. The two-path proposal was selected on development replays and then tested without fitting it to the new matches.

| Post-chi/pon mixed-depth decisions | Sample | Mean live regret | Mean two-path regret |
| ---------------------------------- | -----: | ---------------: | -------------------: |
| Development                        |     29 |            0.166 |                0.078 |
| Fresh confirmation                 |     24 |            0.078 |                0.059 |

These losses are measured under the deeper self-model. The 32 development hanchan were already seen; confirmation used 32 new baseline hanchan. We selected up to two post-call and two ordinary frames per match by stable hash, not by disagreement or outcome. The shortlist had to match across depths. Across all **81** sampled confirmation frames (24 post-call, 57 ordinary), the weighted estimator agreed with the deeper evaluator's top tile **71** times, versus **72** for live. After calls, the change in mean regret was −0.020, with a 95% seed-block bootstrap interval of **−0.098 to +0.053**. Some large misses shrank, but the apparent benefit did not replicate clearly.

On the **87 development frames**, the external Mortal-S42 reference chose the same tile kind as live in **29**, the two-path estimator in **35**, and depth 3 in **33**. These already-seen boards were useful for discovering the problem, not for validating an increase in playing strength. The 81-frame confirmation figures above compare against the deeper self-model, **not** Mortal.

On those same seeds we also played the candidate **to completion**, rather than treating isolated tile choices as a strength benchmark: two opponent lineups, four seed blocks per lineup, four focal rotations per block, **32 paired hanchan**. Mean finish went **2.031 → 2.094** (change +0.063, 95% interval −0.094 to +0.281); mean final raw score fell **2,156 points** (interval −3,522 to −672). There were only eight independent seed blocks. This tests the candidate throughout play, not a post-call-only intervention.

Full depth 3 is also expensive: across five post-call stress frames the median turn decision took **19.6 seconds** in CPU-throttled Chromium (4× slowdown), versus **2.0 seconds** for live. This is a simulated device under concurrent load, not a physical phone measurement. These results justify a replay diagnostic, not changing the playing engine.
