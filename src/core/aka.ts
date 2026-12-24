import type { SeatView } from './algorithm'
import type { Hand } from './hand'
import { MAN, PIN, SOU, type ParsedTile, type TileId } from './tiles'

/** One known red five per suit. A mask keeps the counts-only hand compact while the
 *  Houou outlook tracks these physical copies through its hypothetical discards. */
export function akaBit(tile: TileId): number {
  return tile === MAN + 4 ? 1 : tile === PIN + 4 ? 2 : tile === SOU + 4 ? 4 : 0
}

export function knownAka(tiles: readonly ParsedTile[]): number {
  let mask = 0
  for (const tile of tiles) if (tile.red) mask |= akaBit(tile.id)
  return mask
}

/** The round's kind-level discard spends a plain copy before a red one. */
export function akaLostOnDiscard(hand: Hand, mask: number, tile: TileId): boolean {
  return mask !== 0 && hand.counts[tile] === 1 && (mask & akaBit(tile)) !== 0
}

export function akaAfterDiscard(hand: Hand, mask: number, tile: TileId): number {
  return akaLostOnDiscard(hand, mask, tile) ? mask & ~akaBit(tile) : mask
}

/** Publicly unaccounted red fives. One red per suit on the supported aka yonma table.
 * Sanma has only pinzu and souzu red fives. Called-away tiles remain visible in their meld; the pending declaration discard is
 * out of the hand but not in its river yet. No opponent hands or wall access. */
export function unseenFiveMask(view: SeatView): number {
  let shown = knownAka(view.concealed) | knownAka(view.doraIndicators)
  if (view.pendingRedFive !== undefined) shown |= akaBit(view.pendingRedFive)
  for (const p of view.players) {
    shown |= knownAka(p.river)
    for (const m of p.melds) shown |= knownAka(m.tiles)
  }
  return (view.sanma ? 6 : 7) & ~shown
}
