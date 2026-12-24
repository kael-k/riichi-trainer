import { addTile, removeTile, type Hand } from './hand'
import type { Outlook } from './probability'
import { chiitoiShanten, kokushiShanten, shanten, standardShanten } from './shanten'
import { NUM_TILE_TYPES, type TileId } from './tiles'
import { TILES_PER_KIND } from './wall'

/** Deep, closed yonma hands whose seven-pairs distance can hide improvements in
 * the ordinary four-meld hand. Neither a kokushi-dominant hand nor a scored
 * exact-search root belongs in this approximation. A fixed meld rules out
 * seven pairs even if the hand is still menzen. */
export function competingClosedRoutes(
  hand: Hand,
  sanma: boolean,
  draws: number,
  maxShanten: number,
): boolean {
  if (sanma || hand.melds !== 0 || shanten(hand) <= maxShanten) return false
  const pairs = chiitoiShanten(hand)
  return pairs <= standardShanten(hand) && pairs < kokushiShanten(hand) && draws >= pairs
}

type Improving = { tile: TileId; copies: number }

function ordinaryImproving(hand: Hand, seen: Uint8Array): Improving[] {
  const current = standardShanten(hand)
  const result: Improving[] = []
  for (let tile = 0; tile < NUM_TILE_TYPES; tile++) {
    const copies = TILES_PER_KIND - seen[tile]
    if (copies <= 0 || hand.counts[tile] >= TILES_PER_KIND) continue
    addTile(hand, tile)
    if (standardShanten(hand) < current) result.push({ tile, copies })
    removeTile(hand, tile)
  }
  return result
}

function width(hand: Hand, seen: Uint8Array): number {
  return ordinaryImproving(hand, seen).reduce((n, { copies }) => n + copies, 0)
}

/** The ordinary route receives the same fast-discard budget as the mixed
 * minimum-shanten route, so breaking a pair or keeping a useful block is not
 * screened out before that alternative can be priced. */
export function ordinaryCandidates(
  hand: Hand,
  seen: Uint8Array,
  legal: readonly TileId[],
  limit: number,
): TileId[] {
  const rows = legal.map((tile) => {
    removeTile(hand, tile)
    const row = { tile, distance: standardShanten(hand), width: width(hand, seen) }
    addTile(hand, tile)
    return row
  })
  return rows
    .sort((a, b) => a.distance - b.distance || b.width - a.width || a.tile - b.tile)
    .slice(0, limit)
    .map((row) => row.tile)
}

/** An alternative continuation that commits to the ordinary four-meld hand.
 * It is not an extra win event to add to the minimum-shanten projection.
 * Like the existing collapsed search, average the next width over physically
 * available advancing draws and walk a representative continuation. Unlike a
 * min-shanten walk, an ordinary advance counts even when pairs keeps global
 * shanten unchanged; choose the ordinary-shanten-minimal cut with the widest
 * ordinary next step. Account for the representative physical draw when
 * constructing the next width. Misses remain collapsed. */
export function ordinaryRouteOutlook(hand: Hand, seen: Uint8Array, draws: number): Outlook {
  const probe: Hand = { counts: hand.counts.slice(), melds: hand.melds }
  const known = seen.slice()
  const start = standardShanten(probe)
  const widths = [width(probe, known)]
  let pool = 0
  for (const copies of seen) pool += Math.max(0, TILES_PER_KIND - copies)
  for (let level = start; level > 0; level--) {
    const next: (Improving & { discard: TileId; width: number })[] = []
    let weight = 0
    let weighted = 0
    for (const item of ordinaryImproving(probe, known)) {
      addTile(probe, item.tile)
      known[item.tile]++
      let discard = -1
      let nextWidth = -1
      for (let tile = 0; tile < NUM_TILE_TYPES; tile++) {
        if (!probe.counts[tile]) continue
        removeTile(probe, tile)
        if (standardShanten(probe) === level - 1) {
          const w = width(probe, known)
          if (w > nextWidth) {
            discard = tile
            nextWidth = w
          }
        }
        addTile(probe, tile)
      }
      known[item.tile]--
      removeTile(probe, item.tile)
      if (discard < 0) continue
      next.push({ ...item, discard, width: nextWidth })
      weight += item.copies
      weighted += item.copies * nextWidth
    }
    if (next.length === 0) {
      while (widths.length <= start) widths.push(0)
      break
    }
    const mean = weighted / weight
    widths.push(mean)
    const representative = next.reduce((best, row) =>
      Math.abs(row.width - mean) < Math.abs(best.width - mean) ? row : best,
    )
    known[representative.tile]++
    addTile(probe, representative.tile)
    removeTile(probe, representative.discard)
  }
  // One state mass: win is absorbing, tenpai includes the winning mass.
  const row = new Float64Array(start + 2)
  row[0] = 1
  for (let draw = 0; draw < Math.min(draws, pool); draw++) {
    const total = pool - draw
    for (let level = start + 1; level > 0; level--) {
      const p = Math.min(1, widths[level - 1] / total)
      const retained =
        level === start + 1 ? row[level] : row[level] * (1 - Math.min(1, widths[level] / total))
      row[level] = retained + p * row[level - 1]
    }
    row[0] *= 1 - Math.min(1, widths[0] / total)
  }
  return {
    soloWin: row[start + 1],
    soloTenpai: row[start] + row[start + 1],
    exact: false,
    route: 'ordinary',
  }
}
