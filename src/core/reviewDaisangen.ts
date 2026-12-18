import type { SeatView } from './algorithm'
import { hasLiveTileForMeld } from './policy'
import { isDragon, type TileId } from './tiles'
import { TILES_PER_KIND } from './wall'

export interface DaisangenFeed {
  /** Wind index relative to the dealer; 0 is East. */
  wind: number
  tile: TileId
  unseenCopies: number
  /** Both earlier dragon sets were called, not revealed by a closed kan. */
  twoCalledSets: boolean
}

type FeedView = Pick<
  SeatView,
  'seat' | 'hand' | 'players' | 'match' | 'seen' | 'wallLeft' | 'sanma' | 'forbiddenDiscards'
>

/** A counterfactual for a recorded four-player discard, not a ron or a pao-payment calculation.
 * The ordinary last-discard rule still applies: ron may win there, but no new sets may be called.
 * A call also loses to a legal ron; whether anyone actually claims is not public before the cut.
 */
export function daisangenFeeds(view: FeedView, tile: TileId): DaisangenFeed[] {
  if (
    view.sanma ||
    !isDragon(tile) ||
    !view.hand.counts[tile] ||
    view.forbiddenDiscards?.includes(tile) ||
    !hasLiveTileForMeld(view.wallLeft)
  ) {
    return []
  }

  // The proposed discard is already in our hand and counted by seen. Don't subtract it again.
  const unseenCopies = TILES_PER_KIND - view.seen[tile]
  if (unseenCopies < 2) return [] // No opponent could hold the pair needed to call it.

  return view.players.flatMap((player, seat) => {
    // Four fixed melds leave a single concealed slot on another seat’s discard.
    if (seat === view.seat || player.riichi || player.melds.length >= 4) return []
    const sets = player.melds.filter((meld) => meld.kind !== 'chi' && isDragon(meld.tiles[0].id))
    const dragons = new Set(sets.map((meld) => meld.tiles[0].id))
    if (dragons.size !== 2 || dragons.has(tile)) return []
    // The opponent's own discard of this dragon is not a veto: genbutsu prevents their ron on
    // this tile but says nothing about a pon. Only its accounted-for copy affects liveness.
    return [
      {
        wind: (seat - view.match.dealer + 4) % 4,
        tile,
        unseenCopies,
        twoCalledSets: sets.every((meld) => meld.kind !== 'ankan'),
      },
    ]
  })
}
