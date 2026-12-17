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
