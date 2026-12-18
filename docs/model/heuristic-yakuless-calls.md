# Late yakuless tenpai calls: replay research

The Heuristic's offensive call screen checks each legal follow-up cut. At tenpai it looks
for a yaku on an ordinary winning draw; a whole meld disappears if no follow-up cut
offers a qualifying route. That is a good offensive default, but it does not say whether
taking tenpai now is worth it near a draw. A dealer may also want to retain the dealership,
and taking the call can change whose last draw it is.

The opt-in helper `heuristicYakulessCallOf({ round, rules, at, seat })` is a replay
diagnostic, not an app feature or a proposal to change recommendations. Index the recorded
**offered discard**, not a call or pass action; many genuine pass windows aren't in a log.
The target seat's native claim and kuikae rules govern legal chi, pon, and the compulsory
post-call discard, including which physical red copies move. The offered tile is already
visible. Only cuts ending in structural tenpai with no ordinary ron or tsumo yaku qualify;
a dead but yaku-bearing wait isn't yakuless. The scorer can still allow **houtei** on the
last opponent discard. Passing can catch **haitei** on an own final draw. Furiten prevents
ron, including after passing over a yakuless structural completion; it doesn't stop tsumo.

## Board and comparison

- Four players, one to three live tiles, no new riichi declaration on the offer and no
  legal ron for the target seat on that tile. On the pass line the actor either gets
  no draw or draws exactly the final live tile. Earlier own draws, kan and other reactive
  alternatives are out of scope. Both lines are conditional on no competing ron overriding
  the offer; a call is conditional on being awarded. Further callers, declarations, other
  players' wins, and any ippatsu benefit from calling are not modeled.
- Passing lets the next seat from the discarder draw. An awarded call changes the rotation,
  owes a throw immediately and has no further own draw in this slice. A pass ending with
  an own draw must still throw on a miss; both existing named continuations are used
  (tsumogiri and payer-aware safety-first). Immediate modeled danger comes from the existing
  Heuristic. Each win settles the known payer(s), honba and sticks. Remaining exhaustive
  paths enumerate possible opponent tenpai masks instead of assuming a fixed draw payment.
- Old assumptions stay explicit: the unseen bag isn't the real live wall; 0%, 50%, and
  100% release of modeled own ron draws are sensitivity scenarios, not measured opponent
  behavior. A cut only separates from pass when its worst placement utility beats the
  other's best under all matched scenarios and continuations. The report also gives raw
  point intervals, separately from placement units. Overlap means abstain.

## Evidence

**c433, East 2**, one live tile, seat 2 against the riichi dealer and a second riichi.
The dealer offers 3p to `1344m24678p1123s`. Chi with 2p/4p and discard 1s keeps
yakuless structural tenpai; the last draw goes to seat 3, whose subsequent discard may
legally offer houtei. Passing keeps the last draw for seat 2 but exposes its compulsory
discard on a miss. The existing gate filters the whole chi. Under zero opponent release
and last tsumogiri, the chi's placement interval is **−0.825 to +0.963** vs **−6.617 to
−4.216** for passing. In raw points the same scenario is about **−446 to +480** vs
**−3,542 to −2,226**. Those are conditional ranges, not realized swings. The recorded
seat passed and dealt in; the unplayed chi's actual result is unknown. Two other frozen
examples show an otherwise-filtered pon on 1s can favor calling, and a pon on North
can favor passing. No rule to always take yakuless tenpai follows.

| Replay set                    | Hands | Legal in-scope offer-seats | Supported offer-seats | Call + cut rows: call / pass / abstain |
| ----------------------------- | ----: | -------------------------: | --------------------: | -------------------------------------: |
| Earlier simulated hanchan     |   339 |                         14 |                     1 |                              1 / 0 / 0 |
| Threat-enriched seeded stress | 1,536 |                         68 |                    16 |                             5 / 3 / 40 |

The stress set's 48 distinct call/cut rows span 14 hands (15 chi, 33 pon); 20 rows
have a legal houtei path and 42 belong to a meld the old offensive gate entirely
excludes. Only one of the five stress rows favoring a call belongs to an entirely
excluded meld. Multiple candidate cuts from one offer are not independent games.
These deliberately late, stressed replays don't estimate natural prevalence or playing
strength. The scan only inspects the final 20 log entries per hand and checks actual wall
length with native replay; the generator and run profiles are those of the #47 benchmark.

Reproduce against saved native .boards.json files or a #47-style array of
`{ seed, round }` records. After `npm ci`, the script uses the existing lockfile-installed
Vite transitive TypeScript loader (`jiti`); no new dependency is needed.

```sh
node scripts/benchmark-heuristic-yakuless.cjs corpus.json [more-corpora.json ...]
```

The historical audit was run before the [immediate riichi payout adjustment](./heuristic-riichi-payout.md). New runs can report different monetary bounds for the same public replay.
