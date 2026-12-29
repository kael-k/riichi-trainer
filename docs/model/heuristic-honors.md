# Two honor tiebreaks

## Which dragon should I keep?

**Keep White and discard Green** if those are the only two dragons you know about,
either discard leaves a single-tile wait on the other, both push scores tie and
you intend to declare riichi. Both waits have three unseen winning tiles.

The indicator cycle runs **White → Green → Red → White**. Red indicates White.
There are four Red tiles unaccounted for, but only three Whites that can indicate
Green. The White in your hand stays known even if you throw it. See
[WRC Rules 2022 §8.13](https://www.worldriichi.org/s/WRC_Rules_2022_20220708_site.pdf#page=31).
The same indicator cycle applies in the trainer's sanma rules.

| Unexposed singletons held | Keep  | Discard | Indicator for the pair |
| ------------------------- | ----- | ------- | ---------------------- |
| White, Green              | White | Green   | Red                    |
| Green, Red                | Green | Red     | White                  |
| White, Red                | Red   | White   | Green                  |

### How much can it pay?

Assume one ura indicator uniformly sampled from the public unseen pool. Condition
on a riichi win on the retained tile. Remove the winning copy as well as all
originally known tiles, including the discard. Call the remaining count `N`.
The chance of **two ura han on this pair** is then 4/N versus 3/N. Other indicator
contributions coincide under the paired hands. The expected difference is
`(payment with two extra han − payment without them) / N`. The placement comparison
applies the existing utility to each outcome first. A score limit can erase the gain.

Take `123456p234789s56z`, 8p showing, a nondealer ordinary riichi self-draw,
20 other visible suited tiles, no honba, red fives, ippatsu or last-tile bonus.
For yonma, 30 fu 2 han pays 2,000 and 4 han pays 7,900. Keeping White adds
**59 points per such win** at N = 100. The trainer's sanma split pays 1,500
and 5,900, about **61 points per such win** at N = 72. Those conditional gains
say nothing about how often you win or get to declare.

### Why stop at the single wait?

If neither singleton stays in the winning hand, there is no pair benefit. Even the
direction can reverse. Suppose the hand later takes three Red tiles, then wins
by ordinary riichi ron with `123456p789s77755z` or `123456p789s77766z`.
With no other dragon exposures, the same indicator and no bonuses, each pays
3,200 before ura and 8,000 with either two or three extra han. Keeping White
leaves one Red and three Green indicators paying extra. Keeping Green leaves
three Whites and two Greens. **Keeping Green** now gains 4,800/N. A Green pair
can also complete all green.

The Heuristic uses this comparison only on an exact two-way tie at the top,
on a quiet table without melds, with one indicator, two singleton dragons and
no other known dragons. Both cuts must already earn positive immediate riichi
credit. These conditions guarantee the remaining dragon is the sole wait.
For ron and tsumo separately, the scorer must agree across the two hands both
with zero and with two extra ura han. The seat's objective must improve on at
least one outcome and lose on neither. The expanded Match log explains the
choice. No probability or point bonus enters the raw push scores. Ordinary
riichi pricing and classic grading stay unchanged.

## Which wind should I keep on a riichi tie?

**South seat in East round, deciding between West and North.** Suppose neither
wind is dora, both have three unseen copies and no South is known. If both
discards tie for first and mean declaring riichi on the other wind as a single
wait, keep West and discard North.

- **Ura.** The cycle is East → South → West → North → East. Four Souths could
  indicate West. Only three Wests could indicate North because you already hold
  a West. Throwing it would still leave three.
- **Immediate pon.** If West calls West, North and East draw before South. If
  North calls North, only East draws before South. This compares the two
  schedules if the respective owners call. It gives no odds of either call.

Replace the four and three with the actual unseen counts of the two
predecessors. The same conditional payment calculation as for dragons applies.
Both original tiles stay known, and we remove the extra winning copy before
sampling the indicator. A South already visible in this example makes the
counts equal. A later triplet of South could even favor waiting for North.
Neither the counting argument nor the policy ranks an early discard before
the player commits to the wait.

The Heuristic requires the same exact two-way tie, quiet table, positive
immediate riichi terms and conditional scoring checks as above. Both winds
must be non-dora, outside your seat and round winds, equally available and
absent from your own discards. No other wind can be in the hand. In sanma the
wind indicator cycle still has four tiles, but only three seats can call their
own wind. North is excluded as a choice, and the check skips hands with a
kita because a West indicator can also reward extracted North.

With two or three copies left, the wind with the better conditional payout
must also leave fewer intervening draws **if the respective owners pon**.
If the signals conflict or the payouts tie, the original ranking stands.
With just one copy left, neither owner can pon, so the payout comparison
suffices. The Match explanation shows when the timing check applied. The
model assigns no new value to feeding a call, losing ippatsu or skipping a
seat. A sooner return can happen without an extra draw by exhaustion.

### Does timing outweigh the potential ura?

It depends even in a simplified example. North seat in South round has
`123456p234789s13z`, an 8p indicator, one North out and no other visible
winds. Discarding East leaves West with four possible South indicators.
Discarding West leaves East with three possible North indicators. An immediate
West pon returns the turn sooner than an East pon.

Give the owner a pon whenever their initial 13 tiles contain at least two
copies. With `L` live tiles and the owner `k` seats ahead in draw order, the
next own draw is slot `4 − k`. There are `floor((L + k) / 4)` own draws if
nothing else interrupts. For either wall below only a West pon adds one
draw. Reserve each possible physical ura tile in turn, then count the ways
to place the winning copies and the owner's pair without replacement.

| Live tiles | Ura gain for cutting East on the shared draws | Extra draw gain for cutting West | Net for cutting East |
| ---------: | --------------------------------------------: | -------------------------------: | -------------------: |
|         50 |                                        +18.43 |                            +2.83 |               +15.60 |
|          6 |                                         +5.35 |                           +19.29 |               −13.94 |

These are expected **self-draw points per starting hand** in an isolated
scenario that assumes riichi. The extra draw includes its possible ura payout.
It ignores ron, ippatsu, other calls, opponents winning and selective play.
The change of sign illustrates why the trainer uses no fixed relative weight.
It says nothing about whether the player should declare on either wall.

## What if I can discard the second wind later?

**No fixed order.** South in East round holds equally available West and North.
Both are guest winds. West is the next seat (shimocha), North is opposite
(toimen), and East is upstream (kamicha). An immediate pon by North brings
South back **sooner**. Delaying North gives North another chance to draw its
pair and call later. Those are different timing questions.

Riichi locks the retained wait, so the voluntary second discard below belongs
to a different decision. The table records actual wall draws in controlled native rounds with 68 tiles
left. Only the owners call their winds, nobody wins, and South throws the other
wind on its next turn. A slash separates South's first and second returns.

| Who calls?                                    | West discarded first | North discarded first |
| --------------------------------------------- | -------------------- | --------------------- |
| First owner only                              | N E S / W N E S      | E S / W N E S         |
| Both owners                                   | N E S / E S          | E S / N E S           |
| Only the second owner, after drawing its pair | W N E S / E S        | W N E S / N E S       |

With one such call all players still draw 17 times by exhaustion. With both
calls East draws 18, South 17, West 16 and North 17 in either order. The caller
discards without drawing. Another skipped seat need not lose a full draw over
the remaining wall. A West pon still lets North draw its pair before South's
next cut, while a North pon can skip that opportunity for West. Enabling
another opponent's yakuhai pon also costs something.

[Tsuchida](https://mj-news.net/column/tsuchida-mjall/tsuchida_digital/2016111240678)
emphasizes the immediate return.
[Noma](https://mahjong-saikyosen.jimdoweb.com/noma20190628/) describes the reverse
order to allow the upstream player time to pair. Without a call and outcome
model neither mechanism establishes a net advantage.

In sanma only East, South and West have owners. North has separate extraction
value. For East in East round with 54 draws left, a South pon leaves West then
East, while a West pon returns immediately to East. If only the second owner
calls, South-first returns East on draw four and West-first on draw five.
Both orders leave 18 draws each with one call. The Heuristic leaves such
early wind choices unchanged.

## Validation

A deterministic panel creates 48 suited four-set or six-pair bodies per variant
with two dragon singletons, one indicator, varying seats and turn counts. Each
changed decision was checked by scoring every physically available indicator
after the win. The table gives mean conditional payment differences on changed
hands only. The two objectives share the same boards.

| Variant and objective | Ties resolved | Changed cuts |    Ron |  Tsumo |
| --------------------- | ------------: | -----------: | -----: | -----: |
| Yonma points          |            48 |           33 | +47.86 | +51.13 |
| Yonma placement       |            42 |           30 | +48.67 | +50.13 |
| Sanma points          |            43 |           29 | +61.08 | +47.21 |
| Sanma placement       |            43 |           29 | +61.08 | +47.21 |

All push and fold values matched. Placement median/p95 milliseconds on a shared
CPU after warm-up went from 4.52/6.53 to 4.76/7.86 in yonma and 4.35/5.56 to
4.55/5.84 in sanma. On 16 unfiltered hands per variant, placement actions and
the inspector matched across 200 yonma and 188 sanma rows. These controls do
not measure whole-game strength or the frequency of such ties.

A second panel compared the wind check with the dragon-only revision.
Each variant had 48 constructed hands at turns 5–8, including four sets
or six pairs, different seats, and zero, one or two other visible copies
of each candidate. The audit enumerates physical indicators after each
mirrored win and walks seat order independently when pon is possible.

| Variant and objective | Ties resolved | Changed cuts |     Ron |   Tsumo |
| --------------------- | ------------: | -----------: | ------: | ------: |
| Yonma points          |            11 |            7 | +108.27 | +110.30 |
| Yonma placement       |            10 |            6 | +140.98 | +150.82 |
| Sanma points          |            22 |           15 | +141.64 | +140.89 |
| Sanma placement       |            22 |           15 | +141.64 | +140.89 |

Ron and tsumo columns again show mean points **conditional on that win**
on changed cuts only. All push and fold scores matched. Placement median/p95
milliseconds went from 5.51/7.16 to 5.44/8.54 in yonma and 5.36/9.46 to
5.57/8.23 in sanma on a shared CPU. These small samples are timing checks.

Run from this change with installed dependencies.

```sh
git worktree add --detach ../dragon-base 779b8b3b8a1fccbd060b62ae478cddb25203b166
git worktree add --detach ../dragon-only 8fcc89f6af727cfd656395e6a317002324dc87a6
npm test -- src/core/dragonTie.test.ts
node scripts/audit-heuristic-wind-ties.cjs ../dragon-only .
node scripts/audit-heuristic-wind-timing.cjs
node scripts/audit-heuristic-dragon-ties.cjs ../dragon-base .
node scripts/audit-heuristic-redraws.cjs ../dragon-base . --controls
```
