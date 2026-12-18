import type { SeatView } from './algorithm'
import { hasLiveTileForMeld } from './policy'
import { isHonor, isWind, type TileId } from './tiles'
import { daisangenFeeds, type DaisangenFeed } from './reviewDaisangen'
import { TILES_PER_KIND } from './wall'
import { isGreenTile } from './yaku'

interface ClueBase {
  /** Wind index relative to the dealer; 0 is East. */
  wind: number
  tile: TileId
  unseenCopies: number
}

export type YakumanClue =
  | (ClueBase & {
      kind: 'feed'
      yaku: 'daisangen' | 'daisuushii'
      /** The earlier sets were all called, rather than revealed by closed kan. */
      calledSets: boolean
    })
  | (ClueBase & { kind: 'pair'; yaku: 'tsuuiisou' | 'ryuuiisou' })

type ClueView = Pick<
  SeatView,
  | 'seat'
  | 'hand'
  | 'players'
  | 'match'
  | 'seen'
  | 'wallLeft'
  | 'sanma'
  | 'forbiddenDiscards'
  | 'discardHistory'
  | 'threats'
>

/** Public structural counterfactuals for a recorded four-player discard, not new danger
 * probabilities or adjustments to either policy. A feed needs a live meld claim (ron wins
 * priority); a four-meld pair clue needs a legal ron, which can also occur on the last discard. */
export function yakumanClues(
  view: ClueView,
  tile: TileId,
  dragonFeeds: readonly DaisangenFeed[] = daisangenFeeds(view, tile),
): YakumanClue[] {
  if (view.sanma || !view.hand.counts[tile] || view.forbiddenDiscards?.includes(tile)) return []
  if (!isHonor(tile) && !isGreenTile(tile)) return []

  // The proposed discard is already in our hand and counted by seen. Don't subtract it again.
  const unseenCopies = TILES_PER_KIND - view.seen[tile]
  if (unseenCopies < 1) return []

  const feeds = unseenCopies >= 2 && hasLiveTileForMeld(view.wallLeft)
  const clues: YakumanClue[] = dragonFeeds.map(({ twoCalledSets, ...clue }) => ({
    ...clue,
    kind: 'feed',
    yaku: 'daisangen',
    calledSets: twoCalledSets,
  }))
  view.players.forEach((player, seat) => {
    if (seat === view.seat) return
    const base: ClueBase = { wind: (seat - view.match.dealer + 4) % 4, tile, unseenCopies }

    if (feeds && !player.riichi && isWind(tile) && player.melds.length < 4) {
      const sets = player.melds.filter((meld) => meld.kind !== 'chi' && isWind(meld.tiles[0].id))
      const kinds = new Set(sets.map((meld) => meld.tiles[0].id))
      if (kinds.size === 3 && !kinds.has(tile)) {
        clues.push({
          ...base,
          kind: 'feed',
          yaku: 'daisuushii',
          calledSets: sets.every((meld) => meld.kind !== 'ankan'),
        })
      }
    }

    if (player.melds.length !== 4) return
    const visible = player.melds.flatMap((meld) => meld.tiles)
    const ronBlocked = view.discardHistory
      ? view.discardHistory.some((entry) => entry.seat === seat && entry.tile.id === tile)
      : player.river.some((entry) => entry.id === tile)
    // A player's discard is genbutsu to their ron but does not prevent pon above.
    if (
      ronBlocked ||
      view.threats.some((threat) => threat.seat === seat && threat.passed.includes(tile))
    )
      return
    if (isHonor(tile) && visible.every((t) => isHonor(t.id))) {
      clues.push({ ...base, kind: 'pair', yaku: 'tsuuiisou' })
    }
    if (isGreenTile(tile) && visible.every((t) => isGreenTile(t.id))) {
      clues.push({ ...base, kind: 'pair', yaku: 'ryuuiisou' })
    }
  })
  return clues
}
