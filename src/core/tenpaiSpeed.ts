import type { Hand } from './hand'
import { handOutlook } from './probability'

/** Short, advance-only self-draw model. At two shanten the second discard is chosen
 * for tenpai, never points. A non-advancing draw is discarded, not a shape change. */
export function tenpaiSpeed(
  hand: Hand,
  seen: Uint8Array,
  sanma: boolean,
  draws: number,
  distance: number,
  ukeire: number,
  pool: number,
): number {
  if (distance <= 0) return 1
  if (draws < distance || !ukeire || !pool) return 0
  if (distance === 1) {
    let miss = 1
    for (let i = 0; i < Math.min(draws, pool); i++)
      miss *= Math.max(0, pool - ukeire - i) / (pool - i)
    return 1 - miss
  }
  return handOutlook(hand, seen, sanma, draws, { objective: 'tenpai' }).soloTenpai
}
