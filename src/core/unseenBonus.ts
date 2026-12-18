import { akaBit } from './aka'
import type { SeatView } from './algorithm'
import { doraFromIndicator, NUM_TILE_TYPES } from './tiles'
import { TILES_PER_KIND } from './wall'

/** Public inventory for yonma; no opponent tiles or unrevealed indicators. */
type PublicTiles = Pick<SeatView, 'seen' | 'concealed' | 'doraIndicators' | 'players'>

export function possibleUnseenBonusInventory(view: PublicTiles, aka: boolean) {
  const shownRed = new Set(
    [
      ...view.concealed,
      ...view.doraIndicators,
      ...view.players.flatMap(({ river, melds }) => [...river, ...melds.flatMap((m) => m.tiles)]),
    ]
      .filter((tile) => tile.red)
      .map((tile) => tile.id),
  )
  const weights = Array<number>(NUM_TILE_TYPES).fill(0)
  for (const indicator of view.doraIndicators) weights[doraFromIndicator(indicator.id)]++
  let pool = 0
  let markedCopies = 0
  let redCopies = 0
  let doraHan = 0
  for (let id = 0; id < NUM_TILE_TYPES; id++) {
    const copies = TILES_PER_KIND - view.seen[id]
    const red = Number(aka && akaBit(id) !== 0 && !shownRed.has(id))
    if (!Number.isFinite(copies) || copies < red) return null
    pool += copies
    markedCopies += weights[id] ? copies : red
    redCopies += red
    doraHan += copies * weights[id]
  }
  return { pool, markedCopies, redCopies, doraHan, weights, shownRed: shownRed.size }
}

export function unseenBonusInventory(view: PublicTiles, aka: boolean) {
  const inventory = possibleUnseenBonusInventory(view, aka)
  if (!inventory) throw new Error('public tile counts contradict the aka setup')
  return inventory
}

// Fitted once on the frozen reference cohort in heuristicDoraPayout.test.ts. The
// exposure-weighted center keeps that reference's average riichi payout unchanged.
const RIICHI_BONUS = { low: 0, high: 1.625, center: 0.6623554845580226, slope: 0.207761013325022 }
export function riichiBonusPayoutFactor(expectedHiddenHan: number): number {
  const han = Math.max(RIICHI_BONUS.low, Math.min(RIICHI_BONUS.high, expectedHiddenHan))
  return 1 + RIICHI_BONUS.slope * (han - RIICHI_BONUS.center)
}

export function exchangeableBonus(pool: ReturnType<typeof unseenBonusInventory>, slots: number) {
  if (slots < 0 || slots > pool.pool) throw new Error('invalid concealed slot count')
  let noBonus = 1
  for (let i = 0; i < slots; i++) {
    noBonus *= Math.max(0, pool.pool - pool.markedCopies - i) / (pool.pool - i)
  }
  const fraction = slots === 0 ? 0 : slots / pool.pool
  return {
    any: 1 - noBonus,
    red: fraction * pool.redCopies,
    dora: fraction * pool.doraHan,
    han: fraction * (pool.doraHan + pool.redCopies),
  }
}
