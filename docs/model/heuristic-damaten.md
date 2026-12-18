# Closed damaten: audit of a quiet-river clue

**Do not add a warning for this trigger.** The Heuristic does not price closed tenpai without riichi. The 3/2/1 discard-row rule is an open-meld clue, not a proxy for a closed hand. One hand discard followed by three throws of the drawn tile can mean the opponent has settled on a wait, is folding, or simply hasn't drawn an improvement. Two frozen replay cohorts show why the streak alone is not evidence enough.

## Method

On each recorded pre-discard board with fewer than 20 live tiles, consider non-acting opponents with at least 13 of their own completed discards, no melds, no kan and no riichi. An ankan preserves menzen but can change the concealed composition during the streak, so this audit excludes kans rather than treating them as open calls.

The test's single trigger is **tedashi, then exactly three tsumogiri**, as the last four publicly logged discards by that opponent; it includes called-away tiles. A player with four or more consecutive tsumogiri does not satisfy this exact trigger. The comparator is the unflagged rate in the same replay profile, exact opponent discard count, five-tile live-wall band, and presence or absence of another player's riichi. We weight each matched stratum by its number of flags; flagged strata with no comparator are not used in that comparison.

Both the trigger and phase group are fixed before any opponent concealed tiles are read. Hidden information is then used only for outcome labels:

- **Structural tenpai:** the native shanten calculation returns zero.
- **Ordinary ron yaku:** at least one structural completion scores by ordinary ron without riichi, ippatsu, houtei, chankan or other event yaku. This is stricter than testing ordinary tsumo, which itself supplies menzen-tsumo yaku. An ordinary ron yaku label does not guarantee a live copy, absence of furiten or a ron on the actor's proposed discard.

## Results

| Cohort             | Hands | Late discard boards | Eligible opponent observations | Structural tenpai | Ordinary ron yaku | Flags / structural true positives / ordinary-ron true positives |
| ------------------ | ----: | ------------------: | -----------------------------: | ----------------: | ----------------: | --------------------------------------------------------------: |
| Threat stress      | 1,536 |               6,409 |                          9,016 |                45 |                23 |                                                     658 / 0 / 0 |
| Earlier 24 hanchan |   243 |               1,222 |                          1,377 |                77 |                55 |                                                      62 / 2 / 2 |

The 658 stress flags and 60 of 62 control flags were false positives under either outcome definition. It missed all 45 stress and 75 of 77 control structural-tenpai observations (ordinary-ron misses were 23 and 53). The two positive control observations were **the same seat on the same hand**. When another player had declared riichi, the trigger flagged 386 stress and 47 control observations and none was tenpai.

| Cohort          | Matched flags | Structural rate: trigger vs phase baseline | Ordinary ron yaku rate: trigger vs phase baseline |
| --------------- | ------------: | -----------------------------------------: | ------------------------------------------------: |
| Threat stress   |     657 / 658 |                               0.0% vs 0.4% |                                      0.0% vs 0.2% |
| Earlier hanchan |       61 / 62 |                               3.3% vs 8.0% |                                      3.3% vs 2.9% |

The stress bots tend to declare riichi when allowed, so this sample contains little good closed damaten. Observations within a hand are correlated, and the small ordinary-yaku difference in the controls is no validation for new odds. This study is not human calibration, and it does not disprove every possible damaten clue.

For a stronger next study, freeze disjoint held-out **human yonma** hanchan, split by whole match and by player where possible. Compare further pre-specified public features against a phase baseline and separate riichi pressure and tactical reasons not to declare. Score tile-specific legal ron and conditional loss offline, not just structural readiness or who won. No warning, EV or policy change is made here.

## Reproduce

Run against each frozen native `{ seed, profile, round }` array used by the [open-row audit](./heuristic-open-rows.md) (`stress-1536.json` and `round46-controls.json`). Output includes aggregate, riichi-pressure and quiet-table counts plus each position's public phase and offline labels.

```sh
DAMATEN_BOARDS=/absolute/path/round46-controls.json \
DAMATEN_OUTPUT=/absolute/path/dama-controls.json \
npm test -- src/core/heuristicDamatenAudit.test.ts
```
