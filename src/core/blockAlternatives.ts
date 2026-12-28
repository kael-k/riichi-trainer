import type { SeatView } from './algorithm'
import type { DiscardEv } from './ev'
import { chiitoiShanten, kokushiShanten, shanten, standardShanten } from './shanten'
import type { Hand } from './hand'
import { doraFromIndicator, HONOR, NUM_TILE_TYPES, type TileId } from './tiles'
import { totalRemaining, ukeire } from './ukeire'
import { TILES_PER_KIND } from './wall'

/** The distributions of successful second copies after seeing just the first draw.
 * Each target optimizes its own intervening discard. One entry per physical first
 * copy keeps the comparison independent of kind order and comparable across cuts. */
export function progressProfile(hand: Hand, seen: Uint8Array, ordinary: number, overall: number) {
  const pool = Uint8Array.from(seen, (n) => TILES_PER_KIND - n)
  const remaining = pool.reduce((sum, n) => sum + n, 0) - 1
  const normal: number[] = [],
    mixed: number[] = []
  const { counts } = hand
  for (let draw = 0; draw < NUM_TILE_TYPES; draw++) {
    if (!pool[draw]) continue
    counts[draw]++
    pool[draw]--
    let o = standardShanten(hand) <= ordinary ? remaining : 0
    let m = shanten(hand) <= overall ? remaining : 0
    for (let cut = 0; cut < NUM_TILE_TYPES && (o < remaining || m < remaining); cut++) {
      if (!counts[cut]) continue
      counts[cut]--
      // One draw can close at most one step. A target already reached can
      // always be held by throwing back the next draw.
      const normalDistance = standardShanten(hand)
      const checkO = o < remaining && normalDistance === ordinary + 1
      const checkM =
        m < remaining &&
        Math.min(normalDistance, chiitoiShanten(hand), kokushiShanten(hand)) === overall + 1
      if (checkO || checkM) {
        let a = 0,
          b = 0
        for (let next = 0; next < NUM_TILE_TYPES; next++) {
          if (!pool[next]) continue
          counts[next]++
          const distance =
            checkO || normalDistance === overall + 1 ? standardShanten(hand) : Infinity
          if (checkO && distance <= ordinary) a += pool[next]
          if (checkM && Math.min(distance, chiitoiShanten(hand), kokushiShanten(hand)) <= overall)
            b += pool[next]
          counts[next]--
        }
        o = Math.max(o, a)
        m = Math.max(m, b)
      }
      counts[cut]++
    }
    counts[draw]--
    pool[draw]++
    for (let i = 0; i < pool[draw]; i++) {
      normal.push(o)
      mixed.push(m)
    }
  }
  const ascending = (a: number, b: number) => a - b
  const probability = (xs: number[]) =>
    xs.reduce((n, x) => n + x, 0) / (remaining * (remaining + 1))
  return {
    normal: normal.sort(ascending),
    mixed: mixed.sort(ascending),
    ordinary: probability(normal),
    overall: probability(mixed),
  }
}

/** A strict improvement at some quantile without losing at any other. This
 * compares distributions, not a claim that every identical first tile wins. */
function dominates(a: number[], b: number[]) {
  return a.every((n, i) => n >= b[i]) && a.some((n, i) => n > b[i])
}

/** Look only for an inversion among equally live, non-bonus singleton cuts
 * on a seven-pairs plateau. A candidate has to keep an ordinary step AND
 * improve both two-draw distributions before we revisit the long forecast. */
export function blockAlternatives(view: SeatView, ranked: readonly DiscardEv[]) {
  const first = ranked[0]
  if (
    !first ||
    first.outlook?.route !== 'ordinary' ||
    !view.drawn ||
    view.riichi ||
    view.sanma ||
    view.hand.melds ||
    view.threats.length ||
    view.players.some((p) => p.riichi || p.melds.length)
  )
    return
  const { hand, seen } = view
  const eligible = (tile: TileId) =>
    hand.counts[tile] === 1 &&
    !view.doraIndicators.some((d) => doraFromIndicator(d.id, false) === tile) &&
    !view.concealed.some((t) => t.id === tile && t.red)
  if (!eligible(first.tile)) return
  const after = (tile: TileId) => {
    const counts = hand.counts.slice()
    counts[tile]--
    return { counts, melds: 0 }
  }
  const before = after(first.tile)
  const distance = standardShanten(hand)
  const pairs = chiitoiShanten(hand)
  if (
    standardShanten(before) !== distance + 1 ||
    chiitoiShanten(before) !== pairs ||
    shanten(before) !== pairs
  )
    return
  const width = totalRemaining(ukeire(before, seen))
  const profile = (h: Hand) => progressProfile(h, seen, distance - 1, pairs - 1)
  let base: ReturnType<typeof profile> | undefined
  // Equally visible singleton honors are interchangeable for the two
  // shape distributions. Reprice each separately for the actual objective.
  let honorProfile: ReturnType<typeof profile> | undefined
  const alternatives = []
  for (const row of ranked.slice(1)) {
    if (!eligible(row.tile) || seen[row.tile] !== seen[first.tile]) continue
    const other = after(row.tile)
    if (
      standardShanten(other) !== distance ||
      chiitoiShanten(other) !== pairs ||
      shanten(other) !== pairs ||
      totalRemaining(ukeire(other, seen)) !== width
    )
      continue
    base ??= profile(before)
    const better = row.tile >= HONOR ? (honorProfile ??= profile(other)) : profile(other)
    if (dominates(better.normal, base.normal) && dominates(better.mixed, base.mixed))
      alternatives.push({ row, hand: other, ordinary: better.ordinary, overall: better.overall })
  }
  if (base && alternatives.length)
    return {
      before,
      ordinary: base.ordinary,
      overall: base.overall,
      target: distance - 1,
      alternatives,
    }
}
