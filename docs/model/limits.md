# What the models get wrong

Every model here is wrong in ways that are known, and the useful thing about a model built from
terms rather than from one number is that its errors can be named, signed, and often sized. This page
is that list.

Nothing below is a bug report. These are the stated boundaries of what shipped.

## Where the offensive model is wrong

To compare 2- and 3-shanten discard values on an actual Tenhou6 hand, run the [Heuristic search-depth audit](./heuristic-search-depth).

**It is exact about a smaller game than mahjong.** The win-probability DP follows only draws that
strictly lower shanten, so it never sees a hand improve sideways — the widening move real hands make
constantly. The error is one-directional: it **understates** win probability, uniformly enough across
candidate discards that the ranking survives.

**It has no opponents in it, and the two missing corrections do not cancel.** Raw win probability
runs about 11% below the published rate at turn 3 and 20% above it at turn 12. The mid-game
agreement is a coincidence of magnitudes. It is why no corrected figure ships at all and why the raw
one is never shown as a percentage.

**Deep hands are a floor, not an estimate.** Above 2-shanten a collapsed chain replaces the DP and
the result is flagged inexact. Measured against the exact answer, the median ratio is 1.00 at
3-shanten, 0.88 at 4 and 0.63 at 5.

**A winless hand can still reach tenpai.** If an exact four-player Heuristic search starts too
far from a self-drawn win for the remaining draws, it prioritizes reaching tenpai instead.
[The two-draw check](./heuristic-winless-tenpai) explains the changed discard and its limits.

### Coverage gaps

**Red fives are invisible to the DP.** The scorer prices them, but the traversal draws at tile-_kind_
level and never sees redness, so expected score is systematically slightly low.

**A win at the DP's leaf is priced as a tsumo**, because the one-player model has no ron in it.

**Chiitoitsu tanki is folded into plain tanki** in the deal-in model, which understates honour and
terminal danger against a seven-pairs hand. Kokushi has its own hypothesis; the single-wait kokushi
— twelve kinds plus a pair — is not modelled at all.

## Where the defensive model is wrong

**No wall reading, no dora-soba, no sotogawa.** A tile next to a dora is measurably more dangerous
and a tile outside an early discard measurably safer. Both are real effects, both are published in
the same dataset, and both are currently priced at zero.

**The prior has no turn dependence.** A turn-4 riichi and a turn-14 riichi do not hold the same
distribution of wait shapes — the late one has been narrowed by everything that passed. The extracted
table is a marginal over all turns.

**The priors are marginals over table status.** Real opponents change behaviour with the score, and
no published wait data is stratified by score situation, so this one cannot be fixed by extracting
more.

**The prior describes a population these tables do not seat.** It measures Tenhou houou humans, while
the seats here are this app's own algorithms — including, once EV seats are in play, the model itself.
A prior is really a claim about the population a seat faces.

### The joint enumeration

Several threats are combined as a product, which assumes their waits are independent. They are not:
two threats draw shapes from one shared pool.

The exact joint enumeration is **built, and off by default**. Measured across both models against an
eight-tile river:

|                         | full pool      | depleted pool    |
| ----------------------- | -------------- | ---------------- |
| largest disagreement    | 0.09pp         | 0.83pp           |
| joint above the product | 26 of 34 tiles | 26 of 34 tiles   |
| cost                    | 46 ms          | (against 2.5 ms) |

Both the cost and the **sign** were predicted wrong beforehand: the product was expected to overstate
and to be nearly free. Negative correlation between two threats' waits raises the survivors, so the
joint answer runs _above_ the product on most tiles. The product decides; the joint path is there for
a reader who asks.

## Not modelled

Deliberate omissions, recorded so they stop being re-proposed.

**Reading a silent tenpai.** The Statistical model prices declared riichi only. The Heuristic can
price some public open-hand threats, but neither prices closed tenpai without riichi. See the
[public-only damaten replay audit](./heuristic-damaten.md) for what would justify a replay clue
and why a quiet river isn't enough.

**Chankan.** A real added kan briefly exposes the tile to every other seat's ron. The engine
completes the kan directly instead.

**A dedicated EV trainer** — a drill built around the push/fold identity itself, rather than the
Advanced grading option that exists on the folding and efficiency trainers. It wants the models
calibrated first.

## Importing a tenhou.net/6 record

A record is replayed through the same engine a match plays on, so whatever the engine does not
model, an imported round cannot show. Nothing is repaired to make a record fit: the round is cut
where the engine stops agreeing with it, and the replay says why.

**Endings the engine does not model stop just before the ending.** Double (and triple) ron,
chankan, nagashi mangan, and the remaining abortive draws: four riichi, four kans, and three ron. The actions up to that point replay exactly; the ending itself has no
engine move to replay into. A chankan also loses the kan it interrupted, since the engine would
complete it.

**Four winds is a supported four-player draw.** After normal ron and call handling, an
uninterrupted first discard of the identical wind by all four seats ends the hand without a
tenpai transfer. A surviving riichi declaration still deposits its stick; the same dealer
repeats with one more honba and receives no immediate payout. The
[Tenhou manual](https://tenhou.net/man/index.html) confirms dealer retention, and its
[replay sample list](https://tenhou.net/mjlog.html) shows the exact Tenhou6 result name
(四風連打); the [Mahjong Soul FAQ](https://mahjongsoul.com/faq) spells out the same-wind
and uninterrupted-opening conditions. An explicit native replay marker preserves the old
behavior of markerless recordings (for example a ruleset that plays through these discards).
The shared engine now settles the rule. Neither model ranks a candidate based on this
special future outcome: zero immediate transfer does not make the redeal equivalent to
playing on, especially under placement.

**A modelled ending can still pay differently**, and then the round is kept whole and flagged.
These are the rules the engine plays its own way:

- **Kan dora timing.** The engine flips every kan's indicator at the kan; tenhou flips a called or
  added kan's only with the discard that follows. A hand that ends in between is scored with a
  different set of indicators, the engine's extra one a tile the record never showed.
- **Pao in imports.** Tenhou6 does not reliably carry the app's native pao rules, and its
  [editor explicitly does not support pao](https://tenhou.net/mjlog.html). Replay keeps the
  ordinary settlement and flags a difference from the recorded payments.

The tiles a record never reveals — unflipped dora, ura under a hand nobody won in riichi, rinshan
tiles nobody drew, the live wall past the last draw — are filled at random, and a replay never shows
one: the wall draws them face down, and the felt only the indicators the record flips. The one
thing that reads them is the kan-dora scoring above.

**One record shape is guessed, not reconstructed.** A call is matched to the first discard of its
tile from the seat it names. If that seat throws the same tile again before the caller's next turn
and the call was on the second one, the import fails or cuts the round short rather than
backtracking.

## The cheap path

Pricing every discard exactly is affordable once, on demand. It is not affordable for three or four
seats every turn: a 2-shanten ranking is roughly 89 ms where a whole round is about 17 ms.

So an EV seat prices a **candidate union** — the fastest few tiles by ukeire, plus the safest few
against the board — rather than every tile in hand. It plays a roughly 460 ms hand against a plain
efficiency seat's 40 ms.

Two things about that union are load-bearing. The safe half is skipped entirely when nobody has
declared, because otherwise every safety figure is zero, the sort falls through to its tie-break, and
the "safest" tiles are simply the lowest tile ids in the hand. And ties are broken on the dora before
the id: at the end of a hand that cannot reach tenpai every term is identical across candidates, so
about 1.7% of priced turns tie exactly — which is how an EV seat came to hand a dora to a tenpai
opponent on its last discard. Keeping the dora on a tie costs nothing when the model has run out of
things to say, and it moved the EV seat's dora-throw rate from 3.83% of turns to 1.39%, against a
plain efficiency seat's 2.09%.

Changing either candidate count changes which discards an EV seat makes.

## Sanma

The Heuristic now has a separate [provisional sanma parameter set](./sanma-draft).
It remains gated from public selection pending the provisional labeling and migration.
Its sanity checks are not human probability calibration. The measured four-player wait,
score, fold and placement tables remain four-player data; they are not rescaled and reused as
sanma data. Some specialist four-player overlays remain explicitly scoped to yonma until
separate validation is available.

The Statistical baseline still supports sanma through its original assumptions. Its role as a
public alternative is being retired as recorded in [the consolidation decision](./consolidation).

Neither measured table can infer a different kiriage mangan or kan dora distribution merely
from a rules flag. Exact scoring follows the native rule set; measurements describe the
population and rules from which they came.

## The grading band

Both the folding and efficiency trainers can grade against the EV model instead of their default,
behind Advanced, marked alpha.

The tier model grades on rank with dense ranks, so genuinely equivalent choices tie and both count as
right. A probability grader has no ties at all — two tiles will differ in the fourth decimal, and
marking the second one wrong would be arbitrary.

So grading uses **two thresholds rather than one**, matching the three-way verdict the trainers
already show:

| Δ from the best discard | Verdict                 |
| ----------------------- | ----------------------- |
| `Δ ≤ ε₁`                | correct                 |
| `ε₁ < Δ ≤ ε₂`           | nearly — partial credit |
| `Δ > ε₂`                | wrong                   |

Both thresholds are Advanced-configurable and stored **per EV model**, because the two models answer
on different scales and one pair cannot serve both. Switching models keeps each one's own calibration.

**The grading interface must show the band it graded against.** A verdict from a threshold the reader
cannot see is not feedback.

### Calibration

The shipped defaults are **provisional**, and deliberately so:

|                             | ε₁ (correct) | ε₂ (partial) |
| --------------------------- | -----------: | -----------: |
| fold branch, derived model  |          150 |          550 |
| fold branch, measured model |          200 |          800 |
| push branch, both models    |          250 |         1000 |

They were measured off real fold and push turns rather than guessed, but measuring the _spread of the
model's own answers_ is not the same as knowing what a reader should be marked wrong for. They are
one visible table, tuned in one place, and they are meant to be re-fixed after the backtest below.

Kita and kan are never graded this way. They are themselves the decision being evaluated, which is
the model's own job rather than the trainer's.

## Still owed

Two measurements, both deliberately outside the scope of what shipped.

**The backtest.** Replay the real houou logs, compute the model's stated probabilities at real
decision points, and score them — reliability curves and Brier scores per model. It is the only thing
that turns "is this model any good" from an opinion into a number, and it is what sets the floor
below which a grading threshold is just marking noise.

**Memo lifetime.** The DP keeps a notebook of hands already valued. Every note was computed against a
particular set of unseen tiles, and that set shrinks every turn, so a notebook kept across turns is
slightly wrong throughout. Three options — bin it per ranking, stamp each note with the pool it
assumed, or split it so that pool-independent leaf values persist and only draw-dependent nodes are
binned. Fresh per ranking is the shipped default and the lean; the measurement has not run.

### Placement odds

The measured model reads its swing moments from data. The derived model builds them from its own
combinatorics, treating the rest of the match as a random walk whose steps it scores itself.

That derivation exists and works, and it is _approximate in a known way_: the measured spread decays
**faster** than the square root of the rounds remaining, so a real South 4 carries less variance than
a walk predicts, and only the measured side sees a leader regress toward the field.

### Posture

Aggressive and defensive flavours are designed and not built. What is settled is that a posture is
an EV model of its own derived from the balanced one — not a dial on top of it — that it binds to the
push/fold decision alone, and that its margin must come from the decision's own outcome spread rather
than a typed-in adjustment table.

What is open is what each flavour should actually optimise, and whether a posture layer on top of the
placement objective double-counts risk aversion that placement already prices.

## Native four-player pao settlement

New native four-player matches track pao for an opponent's discard actually called as the
third distinct dragon or fourth distinct wind set, with the earlier sets also called.
The winner must actually score daisangen or daisuushii; a revealed closed kan, concealed
triplet, passed offer or later added kan does not assign liability in this supported subset.
No rule is inferred for cases with earlier closed kans. Sanma, imported Tenhou6 games and
old native links without the pao flag keep their previous settlement.

Following the [Tenhou ranked payments](https://tenhou.net/man/), the responsible player pays
the whole hand on tsumo or on their own ron discard. On ron from someone else, those two
players split the hand (including stacked yakuman) and the responsible player pays all honba.
Riichi deposits remain a separate pot awarded once to the winner. The regular hand scorer
still prices the winning hand; this rule changes only who pays, not either decision model.
The native share link preserves this rule. On export, the Tenhou6 win detail names the
liable seat separately from the discarder and carries exact recorded deltas. The
[reference encoder](https://github.com/Equim-chan/tensoul/blob/main/convert.js) uses that slot;
the [review converter](https://github.com/Equim-chan/mjai-reviewer/blob/master/convlog/src/tenhou/log.rs)
retains the exact deltas even though it ignores the liability field. Tenhou's own
[/6 editor](https://tenhou.net/mjlog.html) does not promise to display pao correctly.
Imported games still preserve differing recorded deltas in the settlement notice; the app
doesn't infer which pao rules another log used.
