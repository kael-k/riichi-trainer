# Reading an open opponent by discard row (yonma)

**Three open melds in the first row, two in the second, or one in the third is a reason to look for tenpai, not a reason to fold.** In simulated controls, the current Heuristic missed 294 structurally ready observations on third-row, one-meld opponents. But those were only 294 of the 751 newly flagged positions.

The current `inferHououThreats` gate requires at least two open melds. For exactly two fixed groups it also waits for table turn six (with flush evidence or visible yakuhai) or eight (without). The **row rule** uses that opponent's own completed discards instead: at least three open melds on discards 0–6, two on 7–12, one on 13+. A called-away discard counts. An upgraded pon remains one open meld. An ankan is not an open meld. A **supplemental** read flags either gate, preserving existing early evidence.

We replayed every discard from two disjoint frozen four-player cohorts, including compulsory cuts after calls. Before each discard, both gates receive only public opponent information. Only then do we read hidden opponent hands for the label: native shanten zero between turns. This is **structural tenpai**, not necessarily a hand with yaku, a live wait or legal ron on the tile under consideration. Closed hands (including possible damaten), declared riichi, and sanma are outside this audit.

| Simulated cohort   | Hands | Discard boards | Closed non-riichi excluded | Riichi excluded | Eligible open observations | Structurally ready |
| ------------------ | ----: | -------------: | -------------------------: | --------------: | -------------------------: | -----------------: |
| Threat stress      | 1,536 |         71,184 |                    162,253 |          16,850 |                     34,449 |             17,235 |
| Earlier 24 hanchan |   243 |         11,924 |                     25,666 |           3,029 |                      7,077 |              2,356 |

Each board contributes three opponent observations before exclusions. Repeated observations of one hand are correlated. These are decision-weighted results for these simulated lineups, not independent game counts or human tenpai rates.

| Cohort          | Public read  | Flagged | Ready among flagged (precision) | Open structural tenpai detected (recall) |
| --------------- | ------------ | ------: | ------------------------------: | ---------------------------------------: |
| Stress          | Current      |   7,878 |                   5,808 (73.7%) |                                    33.7% |
| Stress          | Row rule     |  12,635 |                   9,696 (76.7%) |                                    56.3% |
| Stress          | Supplemental |  12,990 |                   9,821 (75.6%) |                                    57.0% |
| Earlier hanchan | Current      |   2,384 |                   1,260 (52.9%) |                                    53.5% |
| Earlier hanchan | Row rule     |   3,179 |                   1,584 (49.8%) |                                    67.2% |
| Earlier hanchan | Supplemental |   3,256 |                   1,598 (49.1%) |                                    67.8% |

## Where the gates differ

Cells are **structurally ready / observations**. Added means the row rule alone flags. Removed means current alone flags; the supplemental read removes nothing.

| Opponent's row        |  Stress added | Stress removed | Earlier added | Earlier removed |
| --------------------- | ------------: | -------------: | ------------: | --------------: |
| First (0–6)           |          none |      125 / 355 |          none |         14 / 77 |
| Second (7–12)         |     296 / 525 |           none |      44 / 121 |            none |
| Third and later (13+) | 3,717 / 4,587 |           none |     294 / 751 |            none |

All first-row removals and second-row additions had two open sets. Each third-row addition had one. The latter came from 361 stress hands and 69 earlier hands: 81.0% and 39.1% of observations were tenpai, respectively. Even within the earlier cohort, self-play (141/465, 30.3%) differed from the mixed lineup (153/286, 53.5%). Every eligible open hand qualifies late, so 100% third-row recall there is by construction.

**Recommendation:** retain the current early read and treat the threshold as a separate watch signal. Before using it to price pushing or folding, validate on held-out human four-player games, distinguishing structural tenpai, legal ron on each candidate discard and potential loss. Replay review now shows this watch for opponents the current gate does not price, and annotates
the row on already-priced opponents. A watch does not change live play, replay recommendations,
the Statistical model or the weights.

## Reproduce

Run once for each frozen array of native `{ seed, profile, round: { match, wall, log } }` records from the final-orbit continuation benchmark. JSON output includes per-row and per-profile counts and each observation's seed, native event index, acting seat, opponent, public inputs/flags and outcome label. Ordinary tests cover row boundaries and the existing H4 replay fixture.

```sh
OPEN_ROW_BOARDS=/absolute/path/stress-1536.json \
OPEN_ROW_OUTPUT=/absolute/path/open-rows-stress.json \
npm test -- src/core/heuristicOpenRowAudit.test.ts
```

Frozen inputs (SHA-256):

- `stress-1536.json`: `b512396fb65d3c8a224c83c2e3b4c110edbad4ac613eed40806781bf30c7daf0`.
- `round46-controls.json`: `4e8d2e681f5481b1ff5a34901692c05086838ed30d5f9bb2ef14fb9ea7fab673`.
