# The heuristic model

The public Heuristic model combines measurements from real games with rules of thumb for reading
public clues such as melds and discards. The old Statistical baseline remains an internal reference.
This page explains where the numbers come from, how the model reads the table, and where
the estimates are too thin to rely on.

## The source

The measurements below are four-player data. The [provisional sanma draft](./sanma-draft)
uses independent stated parameters, not these measurements.

Four CSV files from [`chienshyong/houou-statistics`](https://github.com/chienshyong/houou-statistics),
pinned at commit `80dc535dc7eab1a0faf18a2fbcfe72db2067976a` (2023-11-25), itself forked from
[`Euophrys/houou-analysis`](https://github.com/Euophrys/houou-analysis) (MIT).

The underlying games are Tenhou **houou** four-player hanchan — the top public lobby — from 2016 to 2020.

| File                   | Becomes                           | Carries                                                   |
| ---------------------- | --------------------------------- | --------------------------------------------------------- |
| `WaitDistribution.csv` | `HOUOU_PRIOR`, `HOUOU_OPEN_PRIOR` | which wait shape a tenpai hand ended on                   |
| `BetaoirCost.csv`      | `HOUOU_FOLD_COST`                 | what giving up on a hand costs, by turn and matchup       |
| `HandScore.csv`        | `HOUOU_HAND_SCORE`                | what a riichi hand pays when it wins, by declaration turn |
| `Variance.csv`         | `HOUOU_SWING`                     | how much a seat's score still has left to move            |

`npm run build-ev-models` fetches those four at the pinned commit and writes `src/core/hououPrior.ts`.
That output is **committed**, so the script only runs when the pin moves, and the generated file
carries its own source URLs, commit, retrieval date and sample counts in its header.

### Why the CSVs and not the logs

Upstream's own pipeline is a merged log database (`es4p.db`, roughly 8 GB across five yearly files)
which its Python analyzers read to print the aggregates in `results/*.csv`. The CSVs are therefore
the _finished measurement_; re-running the analyzers over the database would reproduce numbers that
are already published.

Backtesting at real decision points would require access to suitable independently permitted
records; it is not a build step. Tenhou restricts use of its game logs for general mahjong
services (see [the log-use notice](https://tenhou.net/man/)). This project has not obtained
permission for new raw-log extraction in this model change.

### Licence

The CSVs are aggregate measured facts rather than copyrightable expression, and no upstream code is
copied into this repository. Upstream states it is forked from a project carrying an MIT licence.
The generated file records both repositories, the pinned commit and the retrieval date.

## The sample, and what is missing from it

**142,461 riichi tenpai hands** (and 182,490 open ones). That is not the whole 893,440-game database
— upstream's analyzers cap how many logs they read.

Of those, **137,567 hands had a wait the analyzer could enumerate** and **4,894 did not**. That gap
is not noise, it is a category: the analyzer buckets anything complicated as a complex wait and never
breaks it down. Kokushi is one of them.

The thirteen-sided kokushi mass is a stated assumption: the aggregate does not give an independent frequency for it. Readiness, completion proposals and several contextual weights are also assumptions. None should be mistaken for an observed tile-specific ron rate.

## The indexing convention, and three caveats it carries

Rows are ranks, and each shape is indexed by the **lowest tile it waits on**. So ryanmen entries are
nonzero only at ranks 1–6, sanmenchan only at 1–3, penchan only at 3 and 7, kanchan at 2–8. Index 0
is honours; counts are aggregated across the three numbered suits, so a bucket is divided by the
number of hypotheses sharing it.

Confirmed against the analyzer source, along with three things that convention drags in:

- **The ryanmen/shanpon split is an ukeire threshold, not a shape test.** A true ryanmen with four or
  more of its copies already visible lands in the shanpon matrix, so the prior misclassifies a little
  at high visibility.
- **Honour tanki is bucketed by copies visible across all four rivers**, not the threat's own — so
  that per-rank table already integrates a visibility signal.
- **Shanpon is a 10×10 wait-pair matrix.** It has to be summed, not read as a column — and it is kept
  as a matrix rather than marginalised, because
  [collapsing it loses the wait width](./danger.md#ceilings).

## What a chi or pon leaves behind

The heuristic model compares passing with the hand _after_ each candidate call and obligatory discard. A
spare honour does not disqualify open tanyao if that honour can be the discard. At tenpai,
the heuristic model checks unseen completing tiles with the scorer, so an open ittsuu can qualify even
though there is no ittsuu column in the measured table. Dora alone cannot qualify a wait.
This tests for an ordinary winning draw, not permission to ron: furiten and a yaku that only
scores on tsumo still matter. Away from tenpai the yaku routes are estimates, but a chi
can never count as a route to toitoi. These checks select offensive candidates; the live
decision can still pass, or fold rather than push.

For chi and pon, the heuristic model uses the same offensive discard candidates before and after the call.
When passing and at least one yaku-bearing post-call discard are both within the exact
search horizon, it leaves out cuts that would require the collapsed fallback. On a recorded
board the fallback had favored breaking a 2-shanten hand to 3-shanten after calling; pricing
both exactly confirmed passing was better. If the pass or all post-call cuts are beyond the
search limit, the fallback choices remain available. This does not restrict folding, exhaustive
review, or ordinary draw turns.

On a quiet four-player board, the heuristic model also counts who gets the last partial turn around the table.
With five live tiles and a discard from your left, passing gives you draws 1 and 5; chi or pon
makes you discard without drawing and leaves only draw 4. Against the player to your right,
passing gives you draw 3, so there is no lost draw in that example. This assumes no further
calls or early end. If any declared or inferred open threat is priced, the heuristic model keeps the old
horizon on **both** branches: one more draw also means different exposure to the opponents.
An available daiminkan also leaves the entire comparison unchanged: the replacement draw,
dead-wall replenishment and exposure from opening the hand need separate treatment.

When a public discard is a red five, the heuristic model includes that known dora in the hypothetical meld, just
as in the real call. This can change the scored outcomes for the call, not the pass.

A [closed ready hand waiting on a five](./heuristic-ready-five.md) also distinguishes unseen red and ordinary winning copies when pricing self-draws and riichi/dama. The number of outs does not change.

## What the numbers are checked against

One structural check uses the expected number of distinct wait kinds. A ryanmen waits on two kinds; a sanmenchan on three. Summing membership probabilities across tile kinds yields the model's mean wait width, not 1. The four-player source reports **1.7823** as its reference width. This checks the prior and its normalization, not the accuracy of a legal-ron probability in the inspector.

An early build came out at 2.25, which is what exposed
[the availability double-count](./danger.md#availability-enters-as-a-ratio-never-as-an-absolute). A
later question — whether shanpon could be flattened to one wait per rank — was settled the same way:
flattening gives 1.61 against a true 1.78, so the matrix stays.

The same fact appears in the file in a second unit, a mean ukeire of 6.41 **tiles**, which is the
same 1.78 kinds at about 3.6 unseen copies each.

The historical per-rank check using `DorasobaDanger.csv` has been removed.
[The upstream analyzer](https://github.com/chienshyong/houou-statistics/blob/80dc535dc7eab1a0faf18a2fbcfe72db2067976a/analyzers/dorasoba_danger.py) records the original dora and neighboring
waits conditional on the indicator target rank, not whether an arbitrary discard of that rank
is dangerous across all three suits. Dividing those counts by three is not an independent
calibration. The structural width and symmetry checks remain; the underlying wait, fold, payout
and placement tables are unchanged. Opportunity-level human calibration is still owed.

## Reading the tables honestly

**Check the sample counts.** They are shipped alongside every measured cell precisely so they can be
checked. Some cells are tiny — one turn-4 dealer-versus-three-threats cell rests on **two hands** —
and a thin cell steps to the nearest turn that is not thin rather than being believed.

**The fold cost is not the whole fold price.** The measurement excludes every seat that dealt in, so
what the table holds is opponents' tsumo payments plus the noten penalty and nothing else. The
deal-in term is added on top, per turn, against the tile actually being thrown. Adding it twice is
the easiest mistake the interface invites.

**The hand-score table excludes riichi and honba sticks and excludes yakuman**, upstream, and
_includes_ ura and dora — because these are real wins off real logs rather than shapes priced by a
scorer. Its `ron` figure is what the discarder pays; its `tsumo` figure is the winner's whole take
before the three-way split.

**The swing table is the placement input.** Mean and standard deviation of "final score minus score
right now", indexed by current rank and by which round it is. Read a row as: a second-place seat in
East 2 finishes within about this much of where it stands.

<span id="two-stated-ceilings"></span>

## Ruleset limits

The measured tables cannot be resampled by toggling a rule. For example, a candidate completion uses the actual kiriage setting in the native scorer, while a historical average describes its source games. Do not confuse a table that does not condition on kan dora with a statement that the source rules had no kan dora.

## Public reads on open hands

The Heuristic treats some undeclared open hands as potential threats. It keeps the early
multi-meld read (at least two open sets and enough progression), and in yonma also prices
a single open meld once that opponent has completed 13 discards: the third discard row.
It uses complete discard history, including called-away tiles. Ankan and Kita do not open
a hand. A previously unpriced single-open hand is not inferred in sanma, before the third
row or without complete history. Closed dama is still outside the threat model.

The early two-meld gate and all existing multi-meld weights are unchanged. For a single
fixed open group in the late yonma read, the provisional readiness anchor rises from 35%
at 13 discards to 40% at 18 or more. Additional fixed closed kans retain the existing
group-count estimate when higher. The flush cue is capped at 25% confidence for these
newly inferred single-open hands: one exposed group and a skewed river do not establish
a flush. The [open-row read audit](./heuristic-open-rows.md) documents the evidence,
sensitivity and caveats. The row threshold is a reason to look at the danger, not
a declaration-equivalent or a command to fold.

The four-player measured open wait prior is conditional on tenpai. The heuristic model multiplies it by the readiness
estimate, and favours suit-compatible wait shapes when the melds fit together and the opponent's
river disproportionately sheds the other two suits. Honour melds rule out chinitsu, not honitsu;
the non-flush explanation retains weight. An opponent's own discards, including called-away
tiles, still rule out ron. Another player's earlier discard does not become permanent genbutsu
against an open hand whose waits can change. No opponent concealed tiles are consulted.

The four-player **playing policy** prices the loss with measured open yaku columns, blending a baseline with plausible
flush values, and uses visible yaku and dora as a minimum rather than adding them again. It does
not reuse the riichi-only betaori cost for an inferred open hand. These readiness and suit weights
are heuristic starting points, not measured posterior probabilities. A structurally ready
hand can be furiten, dead-wait or yakuless. The playing policy uses the wait-prior reference;
the discard inspector reports its conditional legal-completion scenario separately, and
keeps unsupported estimates unknown, including any unpriced opponents in the aggregate. Validate them on held-out
four-player logs; disagreement with a reviewer can identify positions to inspect, not calibrate
a probability. The [discard inspector](./discard-analysis.md#candidate-specific-defense) separately attempts candidate-conditioned legal completions; its result need not equal the live threat-average price.

## Declaring now, not just reaching tenpai

A closed hand's discard ranking can pass up a two-sided wait before the seat ever gets asked
whether to declare riichi. Its underlying draw search prices self-draws without a declaration.
The heuristic model therefore compares declaring immediately with the better of (a) staying dama, and
(b) reaching the next discard with the _same_ wait and declaring then, if the wall still
allows it. Giving a slower hand the same future wait is deliberately generous. Only the
positive difference belongs to the immediate opportunity. The model does **not** add the
entire value of a riichi hand on top of the draw forecast.

The declaration tile must survive first. The comparison prices the stick, ron eligibility
including discard furiten, seen tiles and locked future discards. A delayed declaration
cannot collect double riichi. Points or placement use the same currency as the discard.
All three branches hold the board fixed; this is not an estimate of a particular opponent's
response to riichi. It does not force taking tenpai.

## Replay clue: feeding daisangen

See also [visible wind and four-meld clues](./heuristic-yakuman-clues.md).

The four-player replay can flag a discard that could let an opponent call their third dragon set.
It uses only the acting player's hand and visible table: two different dragon triplets or quads
must already be exposed by that opponent, and at least two copies of the discarded third dragon
must still be unseen. The unseen copies are not necessarily in their hand. No meld can be called
after the final live draw, and ron takes priority over any meld call. A dragon previously thrown
by the opponent can still be called even though they cannot ron it.

The note is not a tenpai or ron prediction, a new EV term, or settlement math. For two called
dragon sets, feeding the third can trigger _pao_ if the opponent calls and eventually wins.
The [Tenhou ranked rules](https://tenhou.net/man/) apply pao to daisangen and daisuushii (not
suukantsu); the responsible player pays the full tsumo or splits the payment with a different
discarder on ron, with honba covered by pao. Tenhou6 imports do not assign liability, so a replay
may report a [settlement difference](./limits.md). A visible
closed dragon kan also supplies public shape evidence, but the note does not assign a pao label
to that case.

Other yakuman are intentionally out of this diagnostic. Three visible wind sets are a separate
daisuushii case; open honours, terminals or green tiles do not prove the rest of a matching
yakuman. Early discards cannot reveal a concealed kokushi or a closed damaten hand. Live bot
choices, immediate risk estimates and scoring are unchanged by this replay note.

## Four matching opening winds

When the four-winds rule is on, discarding the matching fourth wind still leaves
ron its normal priority. If nobody wins, the hand is redealt with the same
dealer, one more honba and any existing riichi sticks carried forward. There
is no tenpai transfer. There is no advantage in paying to declare riichi on
this specific discard, so the Heuristic neither adds a declaration premium to
the tile nor pays the stick. This does not prohibit a manual declaration.

The opt-in replay diagnostic `heuristicFourWindsOf` compares ordinary
non-triggering discards under Heuristic points and placement with the exact
score movement on a successful abort. In each currency, it reports the extra
redeal value needed to tie the play-on estimate **if nobody rons the wind**.
It does not project the redeal from unchanged points, equate the absence of a
threat read with zero deal-in risk, or conclude that the fourth wind is best.
Until those continuation values are calibrated there is no live trigger preference.

For example, the frozen East 1 fixture in `heuristicFourWinds.test.ts`
reports no score change on the fourth South and retains the existing stick.
On the same board, the alternative play-on estimate is about +1,997 points
or +3.17 placement-result points. These are two separate thresholds, not
an expected value for the fresh deal.
