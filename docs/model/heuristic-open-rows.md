# Reading an open opponent by discard row (yonma)

**Three open melds in the first row, two in the second, or one in the third is a reason to look for tenpai, not a reason to fold.** In historical simulated controls, the pre-supplement Heuristic missed 294 structurally ready observations on third-row, one-meld opponents. But those were only 294 of the 751 newly flagged positions.

The pre-supplement `inferHououThreats` gate required at least two open melds. For exactly two fixed groups it also waits for table turn six (with flush evidence or visible yakuhai) or eight (without). The **row rule** uses that opponent's own completed discards instead: at least three open melds on discards 0–6, two on 7–12, one on 13+. A called-away discard counts. An upgraded pon remains one open meld. An ankan is not an open meld. The historical **supplemental** read flagged either gate, preserving existing early evidence.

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

**Historical recommendation:** retain the early read and treat the threshold as a separate watch signal until structural tenpai, legal ron and potential loss are distinguished. The earlier watch did not change play. The table below adds new native decision-weighted legal-ron evidence and a provisional numeric price for the third-row one-meld case only; it does not establish human calibration.

## Provisional third-row single-open estimate

The late yonma read is now supplemental to the existing multi-open gate. The opponent must
have exactly one non-ankan meld and at least 13 completed chronological discards. Use
35% assumed structural readiness at 13, rising linearly to 40% at 18 or more (or the
higher existing group-count assumption with additional closed kans). Keep the earlier
multi-open gate and weights. A single-set flush cue is much weaker: cap its confidence at
25%, rather than reusing the two-or-more-meld weight. This is an uncalibrated teaching
and policy estimate; it neither assumes opponents are certainly ready nor labels
quiet closed hands safe. Sanma is unchanged.

The prior is a conditional wait-shape hypothesis distribution. The playing policy uses
the raw readiness-weighted risk and a threat-average price. The Compare discards
inspector additionally attempts legal, candidate-specific hidden **hypothetical**
completions using only public inventory and the real score/settlement rules; it does
not read anyone's actual hand. Where the scenario cannot support legal probabilities
or payouts, those are unknown. Known genbutsu still has exact zero ron risk. With a
quiet bystander or an unsupported payout, keep partial coverage distinct from a
full-table estimate.

### New held-out native controls

Independent seed namespace `late-open-pr-holdout-v1`: 512 fresh native yonma rounds,
alternating all-Efficiency and one Defense seat among Efficiency seats, dealer rotated.
131 rounds contributed qualifying observations, 1,239 decision boards and 1,486
opponent observations. The public prediction is recorded before accessing any hidden
label. Legal ron is checked by the native claim engine against every distinct physical
discard variant the actor can legally throw, not just their selected discard.

| Quantity                                                         |       Held-out result |
| ---------------------------------------------------------------- | --------------------: |
| Structural tenpai                                                | 1,234 / 1,486 (83.0%) |
| Structurally ready but furiten                                   |   346 / 1,486 (23.3%) |
| Live legal ron-ready (any physically available tile)             |   411 / 1,486 (27.7%) |
| Legal ron on a currently held discard variant                    | 324 / 14,551 (2.227%) |
| Candidate-average legal ron payout (native score, incl. honba)   |              2,959 pt |
| Mean new raw heuristic estimate                                  |                2.296% |
| New raw candidate Brier score                                    |              0.021568 |
| With original full-strength flush cue                            |              0.021874 |
| Without any flush cue                                            |              0.021393 |
| Always-zero numerical reference (not the previous unknown model) |              0.022267 |

No true legal ron fell on a public genbutsu in this cohort. The capped flush cue
improves on the original stronger cue and retains possible suit context; removing
the cue entirely slightly improves this raw Brier diagnostic but leaves fewer legal
completion scenarios supported on the reported replay (8 of 16 positive-risk
candidate/seat combinations rather than 10 of 16 at the conservative 40% sensitivity
setting). The stronger cue also priced unconfirmed flush winners much too aggressively
on that replay. We do not fit these weights to these held-out results.

The legal-completion payout diagnostic used a predetermined subset of the held-out
rounds (seed index modulo 8 equals 3). Of 2,170 positive-risk candidate/seat
combinations, 1,837 had support for both conditional legal share and payout. Among
64 actual legal-rons with supported payout, the completion model's mean was 2,226 pt,
the actual mean 2,150 pt and mean absolute error 591 pt. This is a small selected
subset, not a general accuracy guarantee. The earlier stress and mixed cohorts have
very different structural-read rates. Repeated observations within a round are
correlated, and generated players are not real players; neither Brier nor payout
diagnostics establish human calibration or whole-match strength.

Reproduce the new audit:

```sh
node scripts/audit-heuristic-late-open.cjs 512
```

A separate 64-pair single-round native policy smoke test (same seed, starting
points, dealer, hero rotation and opponents; one Heuristic hero, remaining
Efficiency or one Defense) changed four round logs. Old/new hero wins were
15/15, deal-ins 10/10, and total point delta +8,700/+10,200. The paired mean
difference was +23.4 points per round, with a descriptive normal interval
[-22.5, +69.4]. This neither demonstrates stronger play nor constitutes a
whole-match placement benchmark. Reproduce using a checkout of the baseline:

```sh
node scripts/benchmark-heuristic-late-open.cjs /path/to/baseline 64 2
```

## Reproduce the historical gate comparison

Run once for each frozen array of native `{ seed, profile, round: { match, wall, log } }` records from the final-orbit continuation benchmark. JSON output includes per-row and per-profile counts and each observation's seed, native event index, acting seat, opponent, public inputs/flags and outcome label. Ordinary tests cover row boundaries and the existing H4 replay fixture. The historical `current` flag is the archived two-or-more-open baseline, and `priced` also includes the new one-open estimate.

```sh
OPEN_ROW_BOARDS=/absolute/path/stress-1536.json \
OPEN_ROW_OUTPUT=/absolute/path/open-rows-stress.json \
npm test -- src/core/heuristicOpenRowAudit.test.ts
```

Frozen inputs (SHA-256):

- `stress-1536.json`: `b512396fb65d3c8a224c83c2e3b4c110edbad4ac613eed40806781bf30c7daf0`.
- `round46-controls.json`: `4e8d2e681f5481b1ff5a34901692c05086838ed30d5f9bb2ef14fb9ea7fab673`.
