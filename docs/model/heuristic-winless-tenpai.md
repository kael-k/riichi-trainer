# Do not give up tenpai when no win is possible

A two-shanten hand with two self-draws left cannot win by self-draw. It can still reach tenpai and
collect or avoid the noten payment. The Heuristic already values that possibility when deciding
what to discard **now**. Previously its exact draw search valued future discards only by expected
win points. If every continuation scored zero, it kept whichever cut happened to have the lowest
tile ID, even when the next draw gave another cut a strictly better chance of tenpai.

If an exact-scored hand starts farther from a self-drawn win than its available draws,
the four-player Heuristic now uses the existing objective that maximizes tenpai probability.
At d shanten, an ordinary self-drawn win requires at least d + 1 draws. No win value can be lost
in that window. With the live search depth, the consequential case is two shanten with two draws.
Still-winnable hands retain the original score objective, even if a speculative continuation
would score zero. The Statistical model, sanma, three-shanten fallback, opponent danger and
placement weights are unchanged.

## A live decision with a countable answer

[Open the exact turn in Match](https://riichi-trainer.kael-k.io/match?wall=1s6z4p80s7p1z3s65z7s8p360m6p3m5z2p4s79m33s2m9s70p5s6m1p6s4z1p5m32z42p26s2p13z45m357p4m3s5z8m3696p4s2p47z4s3p4z71p8m828s2z1p67m2z8m1s11m3z9m9p7z8p2m5s4p3m246s2m6z4p4m6z7s3m3p2m26s569p7s3z7m51s1z4m7z1m1s12z1m9p7z8p97s98m4z79m5z56m5p99s8p8s&log=D08mTD13pTD26pTD39pTD06pTD14sTD22pTD34zTD07zTD14sTD23pTD34zTD07pTD11pTD28mTD38sTD02sTD18sTD22zTD31pTD06mTD17mTD22zTD38mTD01sTD11mTD21mTD33zTD09mTD19pTD27zTD38pTD02mTD15sTD24pTD33mTD02sTD14sTD26sTD32mTD06zTD14pTD24mTD36zTD07sTD13mTD23pTD32mTD02sTD16sTD25pTD36pTD09pTD17sTD23zTD37mTD05sTD11sTD21zT&seat=N&aka=1&sanma=0&kiriage=0&format=hanchan&pao=1).

North's quiet hand in draw order is
`340566m1356p56s5z` plus a drawn `4m` (the `0m` is red). Ten live tiles remain, giving North
two self-draws if nobody interrupts. The model's shortlist is 3m, 6m and Haku; every cut leaves
two shanten and has zero modeled immediate danger.

| Cut      | Old two-draw tenpai estimate | Favorable ordered draw pairs | Correct two-draw estimate |
| -------- | ---------------------------: | ---------------------------: | ------------------------: |
| 3m or 6m |                  132 / 3,782 |                  174 / 3,782 |                     4.60% |
| Haku     |                  158 / 3,782 |                  158 / 3,782 |                     4.18% |

The real playing seat and the replay reference now choose 3m (6m ties); previously the Heuristic
threw Haku. Statistical still throws Haku. These are solo probabilities for this controlled
question, **not** multiplayer win rates. For each possible first draw, choose the best follow-up
discard using only what is known at that point. Then count the physical copies of every second
draw that produces structural tenpai; the first copy is no longer available. There are 62 × 61
ordered draw pairs, and no sideways draw can reach tenpai in time from two shanten.

## Why this fix is narrow

A disagreement after chi originally motivated a comparison between exact 2-shanten search and the
approximate 3-shanten path. Those estimates are not interchangeable. The 32 archived post-call
comparison positions had 34–66 live tiles; this patch intentionally does not change any of them.
In particular, it is not a general rule to minimize shanten or discard 1p in the red-five chi
example. The endgame error has a different advantage: the correct two-draw answer can be counted
without trusting another bot or a deeper version of the same evaluator.

## Validation

Across 32 archived simulated hanchan there were 125 eligible late decisions (319 priced two-shanten
cuts). The old search understated 218 estimates. The corrected estimates match direct ordered-pair
enumeration on every cut. Only one actual choice changed, between cuts with equal exact tenpai
chance. Changed valuations are not all changed moves.

On a separate stress set of 128 seeded quiet rounds (all four seats discard their draws), 96
eligible positions supplied 282 choices. Of 25 changed live moves, seven had a strictly higher
exact tenpai chance and 18 tied; none had a lower chance. These intentionally quiet boards isolate
the objective, not the frequency of these moves in human play.

On **24 untouched simulated hanchan**, 55 eligible decisions supplied 114 priced cuts.
Before the fix, 83 underestimated tenpai and the rest matched. Afterward **all 114
matched** the independently enumerated answer (absolute tolerance 1e−10). The live top choice
was unchanged on all 55 decisions.

**96 paired complete hanchan:** 12 new wall blocks per lineup, four focal seat rotations each.
Mean finish: **2.271 → 2.271**; mean final score: **29,167 → 29,167**.
Hand win rate: 20.99% → 20.99%; deal-in rate: 11.26% → 11.26%.
All 1,444 potentially affected late Heuristic actions agreed, so all 96 deterministic match
trajectories were identical. As a separate check we executed both arms of the first block in
both lineups and all four seats (eight pairs). The raw paired outcomes
are in `scripts/benchmark-results/heuristic-winless-tenpai-pairs.csv`. These lineups are a
regression check, **not evidence of higher playing strength**. With no changed actions in this sample, a paired bootstrap is degenerate; that is not an equivalence bound.

A broader pilot applied the tenpai tie-break even inside an otherwise winnable hand. On a separate 96-pair run it changed log fingerprints in 70 matches, mean finish 2.3125 → 2.4167, and mean points 28,204 → 28,011. The paired 95% intervals for those changes were [-0.010, +0.219] places and [-1,442, +1,043] points. That does not establish harm, but the late-game proof does not justify those early decisions. That version is not in this PR.

Desktop and phone-viewport Chromium 158 both recorded 3m and displayed
“push: discard 3m” in the shipped Match review worker. Five public positions were run five times
per arm, alternating after warm-up. A second timing pass alternated both live policies in a
single tab, 16 paired repetitions of each of the two affected boards. On the worked example the
median was 21.1 → 22.8 ms desktop and 60.2 → 70.6 ms with 4× main-thread CPU throttling. On the natural late
board it was 4.8 → 4.1 ms and 14.4 → 18.1 ms respectively. Timing varied under concurrent simulation;
these are emulated Chromium results, not physical phone numbers or a speedup claim. The change
adds no search depth or candidate branches.

Reproduce the worked example with
`npm test -- src/core/heuristicWinlessTenpai.test.ts`. This includes a literal independent
two-draw enumeration, the live bot, replay, and a scored-win control.

Reproduce one complete match with
`node scripts/benchmark-heuristic-winless-tenpai.cjs . 0 0 0`. Arguments are the checkout to
evaluate, opponent lineup (0 = Statistical opposite plus two Efficiency, 1 = three Efficiency),
seed block (0–11), and focal Heuristic seat (0–3). Use the same script against a checkout of
`fd0838f` for the baseline. Four seat rotations within a block share wall keys; a changed win
may change the later dealer schedule. These are simulated opponent lineups, not a Tenhou rank
estimate.
