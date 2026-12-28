import { addTile, removeTile, type Hand } from './hand'
import type { Outlook } from './probability'
import { chiitoiShanten, kokushiShanten, shanten, standardShanten } from './shanten'
import { HONOR, NUM_TILE_TYPES, type TileId } from './tiles'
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

/** Count ordinary outs only. A new kind with no possible pair or neighbouring tile
 * cannot participate in a block, so skip those shanten probes in the inner loop. */
function width(hand: Hand, seen: Uint8Array, distance: number): number {
  const { counts } = hand
  // A concealed quad can mask a fifth-copy wait. Even an isolated draw
  // can then make a legal tanki after discarding one of the four copies.
  const checkAll = distance === 1 && counts.includes(TILES_PER_KIND)
  let total = 0
  for (let tile = 0; tile < NUM_TILE_TYPES; tile++) {
    const copies = TILES_PER_KIND - seen[tile]
    if (copies <= 0) continue
    if (!checkAll && !counts[tile]) {
      if (tile >= HONOR) continue
      const rank = tile % 9
      if (
        !(rank >= 2 && counts[tile - 2]) &&
        !(rank >= 1 && counts[tile - 1]) &&
        !(rank <= 7 && counts[tile + 1]) &&
        !(rank <= 6 && counts[tile + 2])
      )
        continue
    }
    counts[tile]++
    if (standardShanten(hand) < distance) total += copies
    counts[tile]--
  }
  return total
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
    const distance = standardShanten(hand)
    const row = { tile, distance, width: width(hand, seen, distance) }
    addTile(hand, tile)
    return row
  })
  return rows
    .sort((a, b) => a.distance - b.distance || b.width - a.width || a.tile - b.tile)
    .slice(0, limit)
    .map((row) => row.tile)
}

type Advance = { draw: TileId; discard: TileId; width: number }

/** Partition the first draw by physical copy. An advance takes us to the next
 * level. On a miss, keep the draw only if a legal substitution at this distance
 * gives strictly more outs than throwing it back. The first copy stays seen. */
function transitions(hand: Hand, seen: Uint8Array, distance: number, exchanges: boolean) {
  const outs = width(hand, seen, distance)
  const advances: Advance[] = []
  let weight = 0
  let weightedWidth = 0
  let changes = 0
  let extraOuts = 0
  for (let draw = 0; draw < NUM_TILE_TYPES; draw++) {
    const copies = TILES_PER_KIND - seen[draw]
    if (copies <= 0) continue
    addTile(hand, draw)
    seen[draw]++
    const after = standardShanten(hand)
    // A completion needs no intervening discard.
    if (after >= 0 && (after < distance || exchanges)) {
      const advancesNow = after < distance
      let best = advancesNow ? -1 : outs
      let discard = -1
      for (let tile = 0; tile < NUM_TILE_TYPES; tile++) {
        if (tile === draw || !hand.counts[tile]) continue
        removeTile(hand, tile)
        if (standardShanten(hand) === after) {
          const w = width(hand, seen, after)
          if (w > best) {
            discard = tile
            best = w
          }
        }
        addTile(hand, tile)
      }
      if (advancesNow && discard >= 0) {
        advances.push({ draw, discard, width: best })
        weight += copies
        weightedWidth += copies * best
      } else if (!advancesNow && best > outs) {
        changes += copies
        extraOuts += copies * (best - outs)
      }
    }
    seen[draw]--
    removeTile(hand, draw)
  }
  return { outs, advances, weight, weightedWidth, changes, extraOuts }
}

/** Compare cuts against one common target, one step below the 14-tile
 * ordinary distance. After a cut breaks a block we need two advances.
 * Otherwise the first advance suffices. After a miss we can retain all
 * the original outs plus the best width gain for this particular draw. */
function progress(
  step: ReturnType<typeof transitions>,
  distance: number,
  target: number,
  pool: number,
): number | null {
  if (pool < 2) return null
  const { outs, weightedWidth, extraOuts } = step
  const pairs = pool * (pool - 1)
  if (distance === target + 2) return weightedWidth / pairs
  if (distance === target + 1) return (outs * (pool - 1) + (pool - outs) * outs + extraOuts) / pairs
  return null
}

type Level = { width: number; changes: number; gain: number }

/** Build the same representative chain for the playing policy and the inspector.
 * Only the inspector and the block recheck enumerate substitutions after misses. */
function ordinaryChain(
  hand: Hand,
  seen: Uint8Array,
  draws: number,
  exchanges: boolean,
  target?: number,
) {
  const probe: Hand = { counts: hand.counts.slice(), melds: hand.melds }
  const known = seen.slice()
  const start = standardShanten(probe)
  let pool = 0
  for (const copies of seen) pool += Math.max(0, TILES_PER_KIND - copies)
  const levels: Level[] = []
  let twoDrawProgress: number | null = null
  let mean: number | undefined
  for (let distance = start; distance >= 0; distance--) {
    const step = transitions(probe, known, distance, exchanges)
    if (distance === start && target !== undefined && draws >= 2)
      twoDrawProgress = progress(step, start, target, pool)
    levels.push({
      width: mean ?? step.outs,
      changes: step.changes,
      gain: step.changes ? step.extraOuts / step.changes : 0,
    })
    if (!step.advances.length) break
    const average = step.weightedWidth / step.weight
    const representative = step.advances.reduce((best, row) =>
      Math.abs(row.width - average) < Math.abs(best.width - average) ? row : best,
    )
    known[representative.draw]++
    addTile(probe, representative.draw)
    removeTile(probe, representative.discard)
    mean = average
  }

  return { levels, start, pool, draws, twoDrawProgress }
}

type Chain = ReturnType<typeof ordinaryChain>

function advanceOnly({ levels, start, pool, draws }: Chain): Outlook {
  // One state mass: win is absorbing, tenpai includes the winning mass.
  const row = new Float64Array(start + 2)
  row[0] = 1
  for (let draw = 0; draw < Math.min(draws, pool); draw++) {
    const total = pool - draw
    for (let level = start + 1; level > 0; level--) {
      const p = Math.min(1, (levels[level - 1]?.width ?? 0) / total)
      const retained =
        level === start + 1
          ? row[level]
          : row[level] * (1 - Math.min(1, (levels[level]?.width ?? 0) / total))
      row[level] = retained + p * row[level - 1]
    }
    row[0] *= 1 - Math.min(1, levels[0].width / total)
  }
  return {
    soloWin: row[start + 1],
    soloTenpai: row[start] + row[start + 1],
    exact: false,
    route: 'ordinary',
  }
}

/** Follow one representative advance per distance, as in the original ordinary
 * chain. Also track a second state at that distance after one widening exchange.
 * A swap costs a draw. Only a subsequent draw can use the wider acceptance.
 * Both states rejoin the same approximate continuation on advancing. */
function withExchanges({ levels, start, pool, draws }: Chain): Outlook {
  const base = new Float64Array(start + 2)
  const wider = new Float64Array(start + 1)
  base[0] = 1
  for (let draw = 0; draw < Math.min(draws, pool); draw++) {
    const total = pool - draw
    // Work backwards so newly transferred mass cannot draw again this turn.
    for (let i = levels.length - 1; i >= 0; i--) {
      const { width, changes, gain } = levels[i]
      const p = Math.min(1, width / total)
      const advance = base[i] * p
      const exchange = base[i] * Math.min(1 - p, changes / total)
      const improved = wider[i] * Math.min(1, (width + gain) / total)
      base[i + 1] += advance + improved
      base[i] -= advance + exchange
      wider[i] += exchange - improved
    }
  }
  return {
    soloWin: base[start + 1],
    soloTenpai: base[start] + wider[start] + base[start + 1],
    exact: false,
    route: 'ordinary',
  }
}

/** Alternative ordinary continuation used by the bot. Misses remain collapsed. */
export function ordinaryRouteOutlook(hand: Hand, seen: Uint8Array, draws: number): Outlook {
  return advanceOnly(ordinaryChain(hand, seen, draws, false))
}

/** Three overlapping estimates for the same discard. The inspector shows
 * them separately. Only the block recheck reprices both sides with exchanges. */
export function ordinaryProjection(hand: Hand, seen: Uint8Array, draws: number, target?: number) {
  const chain = ordinaryChain(hand, seen, draws, true, target)
  return {
    baseline: advanceOnly(chain),
    outlook: withExchanges(chain),
    twoDrawProgress: chain.twoDrawProgress,
  }
}
