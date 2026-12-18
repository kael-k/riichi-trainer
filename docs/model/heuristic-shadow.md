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
   legal tsumo on our own last draw is taken. On a miss, the
   [last-discard continuation](./heuristic-shadow-continuation.md) prices the additional owed
   throw under either a tsumogiri or a safety-first assumption.
3. Each priced win names the winner, payer(s), the physical tile and full score deltas.
   The existing scorer checks own yaku, aka, haitei/houtei and honba; furiten uses the full
   public discard history, plus the proposed cut. The existing settlement code distributes
   the riichi pot. Apply placement to each settled score vector, before any averaging.
4. Return all remaining probability as **unresolved**, even if the acting seat's own tenpai
   is known, because other seats' tenpai is not known. Do not assume a fixed noten transfer, rank actions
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

## Replay benchmark: which cuts survive the uncertainty?

The opt-in benchmark in `src/core/heuristicReplayBenchmark.test.ts` compares the
existing placement policy and every legal alternative discard kind on the **same**
pre-discard snapshot. It uses the engine's plain-before-red selection when both
copies exist. It excludes new declarations, riichi-locked turns and states where
the existing policy calls for something other than a discard. It is not used by
the live policy or the review UI, and it does not change weights.

For zero to three live tiles, our post-cut tenpai status is known. For the residual
branch only, enumerate all opponent tenpai masks consistent with established
riichi and settle each as an exhaustive draw, including the destination of any
leftover sticks if the match ends. For each named release assumption, the range is
the sum of the priced win/loss contributions plus residual probability times
the minimum or maximum possible exhaustive-settlement utility. A cut wins only
if its lower bound strictly beats every alternative's upper bound in **each**
of the three scenarios. Otherwise the benchmark abstains. At four live tiles it
always abstains: the miss on our own draw can owe another discard, so the
exhaustive-draw bounds would be invalid.

These are bounds **within the shadow assumptions**, not bounds on real outcomes.
They do not include other players' later wins, later calls, tedashi, or the
dependence between surviving a cut and which opponent hands remain possible.
The three scenarios are not a proof about intermediate release rates. An action
that is undominated, or that wins in just one scenario, is not an actionable
recommendation. An archived outcome evaluates the played path only; it does not
tell us what the alternate cut would have done.

### Reproduce the comparison

Use a fresh output directory. The fixed fresh cohort is `self-N` for the 12 even
integers from 0 to 22 and `mixed-N` for the 12 odd integers from 1 to 23. The
generator uses the hanchan rules and the merged policy as of `21fa5cd`.
To reproduce these wall seeds on a later policy, run from that commit with
only the benchmark files applied. These simulated lineups are for **replay
coverage**, not an A/B match-strength result. To avoid clobbering the aggregate
output, run generation serially per output directory or place parallel shards
in separate directories and then combine the board files.

```sh
export HEURISTIC_REPLAY_DIR="$(mktemp -d)"
# Example two-match smoke run. Omit the seed variable to audit existing board files.
HEURISTIC_REPLAY_SEEDS=self-0,mixed-1 \
  npm test -- src/core/heuristicReplayBenchmark.test.ts
```

The output `benchmark-rows.json` records horizon and coverage counts, baseline
and played cuts, immediate risk, own ron mass, residual mass, intervals and
scenario winners. Timings cover scoring all legal alternatives including the
exhaustive bounds, but exclude replay, the baseline and external references.

### Fresh cohort result

The 24 hanchan produced 243 hands and 11,924 discard records. Of 173 final-orbit
records, 47 were excluded for riichi and 126 entered the comparison (1,074 legal
candidate cuts). The benchmark could bound 99 positions and returned a strict
winner in 17. All 17 matched the existing Heuristic cut; no alternate even
strictly dominated the old cut across scenarios. Of the 109 abstentions, 27
were at four live tiles and 82 had no strict winner across all assumptions.
The local Mortal-S42 reference picked the same best discard in all 17 strict
cases (84 of all 126 baseline cuts); this measures agreement, not strength.

At 22 positions without another scheduled own draw, at least one cut retained a
legal ron branch in the full-release scenario. One position illustrates why
sensitivity matters: `mixed-13`, hand index 8, log index 68, had an outright
winner (8m, already the baseline cut) at nonzero releases, but not at zero.
Only two of the baseline decisions were folds, both with four live tiles, where
the shadow cannot compare the entire continuation. This sample does not settle
push/fold behavior. The result does not justify turning the new evaluator
on or running a strength A/B with an unchanged decision policy.
