import { bestDiscards, isBestDiscard, type DiscardOption } from '../../core/efficiency'
import { addTile, removeTile, type Hand } from '../../core/hand'
import { inTileSet, NUM_TILE_TYPES, type TileId } from '../../core/tiles'
import { totalRemaining, ukeire } from '../../core/ukeire'
import { TILES_PER_KIND } from '../../core/wall'

interface FollowingOption {
  shanten: number
  ukeireCount: number
}

export interface ShapeWarning {
  /** An alternative first discard and a live neutral draw that shows its advantage. */
  discard: TileId
  draw: TileId
  yours: FollowingOption
  better: FollowingOption
}

/** Only compare immediate ties with the same live draws (not just the same sum). */
function sameLiveDraws(a: DiscardOption, b: DiscardOption): boolean {
  // Both lists are in tile id order, as returned by `improvingTiles`.
  const left = a.ukeireTiles.filter((t) => t.remaining > 0)
  const right = b.ukeireTiles.filter((t) => t.remaining > 0)
  return (
    left.length === right.length &&
    left.every((t, i) => t.tile === right[i].tile && t.remaining === right[i].remaining)
  )
}

function afterDiscard(hand: Hand, tile: TileId): Hand {
  const copy = { counts: hand.counts.slice(), melds: hand.melds }
  removeTile(copy, tile)
  return copy
}

/** Find the best follow-up by shanten first, only pricing ukeire for those top candidates. */
function afterDraw(hand: Hand, seen: Uint8Array, tile: TileId, sanma: boolean): FollowingOption {
  addTile(hand, tile)
  seen[tile]++
  const { shanten, discards } = bestDiscards(hand)
  let ukeireCount = 0
  for (const discard of discards) {
    removeTile(hand, discard)
    ukeireCount = Math.max(ukeireCount, totalRemaining(ukeire(hand, seen, sanma)))
    addTile(hand, discard)
  }
  seen[tile]--
  removeTile(hand, tile)
  return { shanten, ukeireCount }
}

/** The trainer's narrow shape hint, not a new discard ranking or a prediction about the wall.
 *  A single worse neutral draw vetoes an alternative. Return one strict improvement as evidence. */
export function findShapeWarning(
  hand: Hand,
  visible: Uint8Array,
  ranked: readonly DiscardOption[],
  yours: DiscardOption,
  sanma: boolean,
): ShapeWarning | undefined {
  if (yours.shanten !== 1 || !ranked.length || !isBestDiscard(yours, ranked[0])) return
  const alternatives = ranked.filter(
    (option) =>
      option.discard !== yours.discard &&
      isBestDiscard(option, yours) &&
      sameLiveDraws(option, yours),
  )
  if (alternatives.length === 0) return

  const seen = visible.slice()
  const neutral: TileId[] = []
  for (let tile = 0; tile < NUM_TILE_TYPES; tile++) {
    if (
      inTileSet(tile, sanma) &&
      seen[tile] < TILES_PER_KIND &&
      !yours.ukeireTiles.some((t) => t.tile === tile && t.remaining > 0)
    ) {
      neutral.push(tile)
    }
  }

  // A discarded tile is still known, so neither initial discard changes `seen`. Only the
  // hypothetical next draw adds one seen copy, even if subsequently discarded.
  const chosen = afterDiscard(hand, yours.discard)
  const baseline: (FollowingOption | undefined)[] = []
  for (const alternative of alternatives) {
    const alternate = afterDiscard(hand, alternative.discard)
    let example: ShapeWarning | undefined
    let dominates = true
    for (const draw of neutral) {
      const actual = (baseline[draw] ??= afterDraw(chosen, seen, draw, sanma))
      const better = afterDraw(alternate, seen, draw, sanma)
      const comparison = actual.shanten - better.shanten || better.ukeireCount - actual.ukeireCount
      if (comparison < 0) {
        dominates = false
        break
      }
      if (comparison > 0 && !example) {
        example = { discard: alternative.discard, draw, yours: actual, better }
      }
    }
    if (dominates && example) return example
  }
}
