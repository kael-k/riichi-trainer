# What ura-dora adds to a riichi decision

Declaring buys a chance at hidden bonus indicators; staying dama does not. The Heuristic used to score both choices with **no ura**. That can teach the wrong decision even if the preferred discard and the waits themselves are right.

In [this native East 1 example](https://riichi-trainer.kael-k.io/match?wall=7s716z0s9p3m4z8s1p4m92s091m5s16371z8m1p5s978p96s4z3p8m2s6z44p5z1s4m7s2p2z9p3z4m5z8s196m6p3z3p1m6s953m1z3m2s7p727m9s67m8p3z7s1m1p9m1s6p67m15s0p9s4z3p5z2m16s9p8m85p7s2z4s3p34s64z5m8s2p7z6m2p22m7p623s7z8m3s6p5m5p3s672p8s34m2z414p5z4s5p2z8p4s&log=D07zD14pD21mTD35zD01mD15zD22zD31zTC03P1z1zD04pD11zD22sTD33zD02sD17zD25sD34zD09mD14zD28pTD33zTD07sTD10sD22pD31mD01sTD11sD29pD32sD01sTD15sTD20pTD33pD04zTD19pD25zTD32mTD01sTD11pD29pTD38sD08pT&seat=S&aka=1&sanma=0&kiriage=0&format=hanchan&pao=1), South holds `123345789m3356p6s`. Both policies discard **6s**, leaving a 4p/7p pinfu wait with 29 live tiles left. The old policy stayed dama; the updated policy declares. There are two unseen 4p and four unseen 7p. A riichi ron on either tile without ura pays 2,000. After reserving the winning copy, there are 77 possible physical indicators:

| Winning tile | 0 extra han (2,000) | 1 extra han (3,900) | 2 extra han (7,700) | Mean ron payment |
| ------------ | ------------------: | ------------------: | ------------------: | ---------------: |
| 4p           |                  51 |                  21 |                   5 |            2,888 |
| 7p           |                  48 |                  24 |                   5 |            2,962 |

Those are **payments conditional on winning by ron on that tile**, not the value of declaring. The decision still prices tsumo, ron, furiten, the stick at risk and the loss of flexibility. The extra option to declare on this discard rather than wait is worth about **0.32 placement units** on this board, not 0.32 percentage points of winning. A declaration still depends on this discard passing: in the linked position the dealer can in fact ron 6s. That result was not used to choose the action.

## The assumption and its boundaries

Treat all unaccounted physical copies, after reserving the particular winning tile, as equally eligible hidden indicators. Sample **without replacement**, using as many indicators as are currently revealed (up to five); never inspect the real ura or wall. An unseen tile is not necessarily live. This is an explicit conditional model, not a forecast of human discards, future calls, additional kans or ippatsu. It does not update the hidden-indicator distribution for inferred opponent holdings or for intervening turns. We use the same public-copy assumption for an opponent releasing a winning tile as for drawing it ourselves.

The model groups indicator sets by the number of bonus han they add to **this completed hand**. For each group it scores a real representative with the ordinary scorer, including all four tiles of a kan, sanma indicator cycles, extracted North, red winning copies, honba and limits. Apply the chosen objective to each payment before averaging; an average han rounded to a whole number is neither the expected payment nor the expected placement value.

This addition applies once to scored **declared wins in the live riichi-versus-dama comparison**, including delayed declarations. It does not add an ura multiplier to population-average hand values (those may already include ura), ordinary solo-offense estimates, opponent prices, dama, a natural yakuman or an already capped counted yakuman. Classic grading, empirical weights and actual settlement are unchanged.

## Evidence

We generated 96 fresh native Efficiency-played hands per ruleset. Taking at most the first declaration per hand yielded 67 yonma and 81 sanma positions. To isolate the payment arithmetic, we kept each real hand and public inventory but set a **one-own-draw, furiten, no competing ending** horizon. The reference explicitly scored each possible winning copy against every physical hidden-indicator copy, separately on the two branches.

| Controlled one-draw declaration edge | Before: matched | After: matched | Before: mean absolute error |
| ------------------------------------ | --------------: | -------------: | --------------------------: |
| Yonma                                |          0 / 67 |        67 / 67 |                61.44 points |
| Sanma                                |          2 / 81 |        81 / 81 |                58.80 points |

All audited positions had one indicator. Separate tests compare every physical subset in small pools with one through five slots, including repeated indicators, kans and Kita; another test checks nonlinear utility, the deposit pot and ordinary/double riichi separately. Agreement here means the formula matches direct enumeration **under the stated prior**, not that the prior is calibrated on players.

Restoring the actual public table and horizon, declarations on the already recorded cut changed from 62 to 64 of 67 in yonma and remained 79 of 81 in sanma. These are not discard recommendations for all hands; the audit is conditioned on an Efficiency seat declaring. On the worked example the actual live turn and Match review both recommend the 6s cut with the positive declaration opportunity. Warmed or repeated use may differ: across the held-out yonma positions the wall-clock median/p95 for the declaration call was 1.73/4.81 ms before and 1.77/4.57 ms after, and in sanma 1.52/3.52 and 1.51/3.12 ms. These single-machine timings during concurrent tests do not establish a speedup or mobile performance.

Reproduce the public-position audit with `node scripts/audit-heuristic-riichi-ura.cjs BASE_CHECKOUT 96` from the candidate checkout. Baseline: `412050c`. Unit and live-entry regressions: `npm test -- src/core/riichiUra.test.ts`.

### What happened on actual simulated wins?

A separate 384 fresh Efficiency-played walls per variant yielded 225 yonma and 261 sanma declared wins. At each win, keep the winning hand, tile and context (including ippatsu, when it happened) identical for the two forecasts. Estimate the payment **before revealing ura**, then compare it to the actual settled payment. These native samples contained one indicator each.

| Native riichi wins | Mean actual | Mean forecast, old → new | Root mean squared error, old → new | Mean absolute error, old → new |
| ------------------ | ----------: | -----------------------: | ---------------------------------: | -----------------------------: |
| Yonma (225)        |       6,841 |            5,787 → 6,854 |                      2,279 → 1,964 |                  1,055 → 1,477 |
| Sanma (261)        |       8,668 |            7,725 → 8,937 |                      1,999 → 1,708 |                    943 → 1,361 |

The new forecast is closer to the **mean**, the quantity EV requires; it does **not** predict each reveal more accurately by every metric. Most ura misses pay precisely the no-ura amount, so moving away from that frequently observed outcome increased absolute error. This checks the payment component in generated games, not the distribution of real players' actions or their decision to declare.

### Paired whole-match check

We ran both policies on the same seeded yonma hanchan with four focal-seat rotations in each wall block, against two fixed lineups: three Efficiency seats, or a legacy reference-model seat opposite and two Efficiency seats. In the first 32 pairs (blocks 0–3), the new policy did **worse**, despite more accurate conditional mean win payments: mean placement 2.344 → 2.438 and final points 26,581 → 25,728. Wins 65/308 → 63/307 hands, deal-ins 29/308 → 30/307; eight of 32 log digests changed. Candidate-minus-baseline block-bootstrap 95% intervals were [0.000, +0.281] places and [−2,103, −63] points. This is evidence about these particular simulated lineups, not a strength gain.

The scorecard is `scripts/benchmark-results/heuristic-riichi-ura-pairs.csv`. To replay a row, run `node scripts/benchmark-heuristic-winless-tenpai.cjs CHECKOUT LAYOUT BLOCK FOCAL_SEAT riichi-ura-public-v1` in the candidate checkout. Both arms use the same wind/round/dealer-repeat seed keys; different play can change later rounds.
