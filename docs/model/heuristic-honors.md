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

## Should the seat wind of the caller decide the order?

**No fixed order.** South in East round holds equally available West and North.
Both are guest winds. West is the next seat (shimocha), North is opposite
(toimen), and East is upstream (kamicha). An immediate pon by North brings
South back **sooner**. Delaying North gives North another chance to draw its
pair and call later. Those are different timing questions.

The table records actual wall draws in controlled native rounds with 68 tiles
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
Both orders leave 18 draws each with one call. We make no change to wind
ordering, including when counts differ or a wind has round, seat or dora value.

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

Run from this change with Node 26 and installed dependencies.

```sh
git worktree add --detach ../dragon-base 779b8b3b8a1fccbd060b62ae478cddb25203b166
npm test -- src/core/dragonTie.test.ts
node scripts/audit-heuristic-dragon-ties.cjs ../dragon-base .
node scripts/audit-heuristic-redraws.cjs ../dragon-base . --controls
```
