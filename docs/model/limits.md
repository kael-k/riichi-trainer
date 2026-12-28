# What the trainer cannot infer

Read a number against its **question, horizon, opponents and units**. A correct payment calculation answers “what would this hand pay?” It does not tell you how often someone holds that hand.

## Where the offensive model is wrong

- **Unseen is not live.** The acting player knows their own hand and public tiles, not the live wall. Own draws are modeled from the unaccounted pool.
- **Solo is not multiplayer.** The offense projection follows improving draws, a fixed horizon and a specified discard objective. It does not model later calls, ron releases, new declarations or opponents ending the hand. “Solo win” can be shown as a labeled model percentage; a human or match win probability cannot.
- **Search depth matters.** The advance-only tree misses same-shanten improvements. Distant hands use a collapsed chain; neither approximation guarantees that relative rankings survive. A policy fallback for a deep hand is not a measured payment for the discard inspector.
- **Physical copies matter where modeled.** Known red copies can change score; a [closed ready five](./heuristic-ready-five.md) can be priced by remaining physical copies. That does not make all future draws, hidden indicators or replacement draws known. See [the projection](./win-probability.md).

## Where the defensive model is wrong

- **A blocked shape is not an opponent hand.** Suji rules out a particular ryanmen, a wall can rule out a sequence, and genbutsu is seat-specific. Unenumerated complex waits and single-wait kokushi remain gaps. An empty set of hypotheses does not certify safety.
- **The samples are selective.** Yonma uses population averages plus explicit heuristics. Wait tables are not stratified for every turn, score situation, player or prior discard sequence. Historical training games do not establish what the bots here or a human across from you will do.
- **Legality, intent and severity differ.** Constructed hands can test yaku, furiten and what the candidate would pay, not whether that player intends or is able to claim in the actual hidden position. Insufficient scenario support may cause a labeled fallback or no estimate. Sample ranges and simulation standard errors concern those constructed hands only.
- **Some seats are not priced.** Unrecognized open threats and closed silent hands are not automatically safe. At most, the inspector can report a named subset; it cannot promote that subtotal to full-table risk. Folding's immediate objectives deliberately cover declared riichi opponents only.

### The joint enumeration

Opponent hands share the same tiles. The reported union nevertheless uses an independence approximation; the candidate inspection pays the first eligible ron in seat order. The policy uses its own proportional allocation of the union. A historical optional two-threat joint wait enumeration tested the product assumption: largest differences were 0.09 percentage points on one full-pool board and 0.83 on one depleted board. Those are comparisons of two approximations, not bounds on real-player error. The joint calculation is not the candidate comparison's settlement rule.

## Not modelled

There is no calibrated real-round win rate or universal deal-in rate for suji, one-chance or no-chance. The [closed damaten audit](./heuristic-damaten.md) did not justify turning a quiet river into a tenpai warning. The [open-row watch](./heuristic-open-rows.md) and several [other diagnostics](./research.md) explain specific public clues; they are not extra live EV terms.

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
The shared engine now settles the rule. The Heuristic removes its declaration premium on the triggering cut, but does not assume the redeal is worth zero under placement; see [the four-winds decision](./heuristic.md#four-matching-opening-winds).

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

The Heuristic seat normally screens for fast and safe **kinds**, then prices a shortlist and compares the best push with folding. On an unlocked draw, [all cuts that leave tenpai](./heuristic-ready-cuts.md) also enter the comparison. Deep closed yonma roots where seven pairs competes may also shortlist and price a separate [ordinary route](./heuristic-closed-routes.md). On a quiet draw, a [block recheck](./heuristic-blocks.md) can change a push between otherwise tied cuts after a separate comparison with exchanges. The safe branch of the shortlist is meaningful only with a priced threat. The [post-discard worker](./discard-analysis.md) instead enumerates **all legal physical variants**, including red versus ordinary fives, for one captured decision. An inspector or legacy exhaustive points what-if is not an oracle for the bot's move.

## Sanma

[Three-player assumptions](./sanma-draft.md) are provisional. Exact native rules and scoring still apply, but four-player wait frequencies, fold prices and placement tables did not become three-player data. The historical Statistical implementation is an internal reference only. Exact rule switches can affect native scores; they cannot refit a historical sample for a different table.

## The grading band

Only the older **Push EV (legacy)** and **Whole-hand fold EV** grading objectives use configurable point bands. Let Δ be the best branch EV minus the chosen tile's branch EV. A sufficiently small difference counts as correct; the intermediate band earns partial credit. The provisional Heuristic defaults are 250/1,000 points for push and 200/800 for fold. These bands describe spreads in seeded model decisions, not human error thresholds. Stored reference-model bands do not become Heuristic bands.

Classic grading is unchanged. The four alternative objectives compare at their displayed precision without these bands, and can abstain if a missing estimate prevents a fair comparison. See [which question is graded](./compare-discards.md#which-question-is-the-trainer-grading).

## Still owed

The measurements below would test how well the estimates transfer beyond their original games.

### Calibration

Structural tests can verify the wait distribution's width, legal tiles and arithmetic. Simulated replays and paired matches can test stability or behavior against that lineup. Neither establishes that, for example, one in twenty such held tiles would deal in to human opponents. The former per-rank dora-neighbor comparison was [withdrawn](./heuristic.md#what-the-numbers-are-checked-against); it does not validate that claim.

Useful validation would evaluate independently permitted held-out games, splitting by game rather than nearby turns. Distinguish _tiles players chose to discard_ from _alternative held tiles that could have been discarded_: the first sample is selected for perceived safety. Evaluate probability reliability and Brier error, payer loss conditional on a legal ron, and unconditional expected loss separately. Report coverage, counts and uncertainty by game, ruleset and public context. No such human calibration is claimed here.

### Placement odds

The [live placement objective](./push-fold.md#the-currency-switch) approximates final outcomes using score-swing moments, with independent seat projections despite correlated score changes. Its utility is not the native final scoreboard or an expected payer loss in points.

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
still prices the winning hand; the rule changes who pays, not the scored hand value. The candidate inspector uses the supported payer split when liability is resolved.
The native share link preserves this rule. On export, the Tenhou6 win detail names the
liable seat separately from the discarder and carries exact recorded deltas. The
[reference encoder](https://github.com/Equim-chan/tensoul/blob/main/convert.js) uses that slot;
the [review converter](https://github.com/Equim-chan/mjai-reviewer/blob/master/convlog/src/tenhou/log.rs)
retains the exact deltas even though it ignores the liability field. Tenhou's own
[/6 editor](https://tenhou.net/mjlog.html) does not promise to display pao correctly.
Imported games still preserve differing recorded deltas in the settlement notice; the app
doesn't infer which pao rules another log used.
