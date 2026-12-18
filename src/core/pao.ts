import type { LogEntry } from './round'
import { isDragon, isWind, type TileId } from './tiles'
import type { YakumanName } from './yaku'

export interface PaoLiability {
  seat: number
  yaku: 'daisangen' | 'daisuushii'
}

/** A native called-sets rule. The actual last pon/daiminkan is the source of liability, not
 * the last discard of the hand, the final hand arrangement, or a later kakan. Only count
 * earlier called sets: do not infer a liability from a closed set or a never-accepted offer. */
export function calledSetPao(
  log: readonly LogEntry[],
  winner: number,
  yakuman: readonly YakumanName[],
): PaoLiability | undefined {
  const tracked = new Map<PaoLiability['yaku'], Set<TileId>>()
  for (const yaku of ['daisangen', 'daisuushii'] as const) {
    if (yakuman.includes(yaku)) tracked.set(yaku, new Set())
  }
  if (!tracked.size) return undefined
  for (const entry of log) {
    if (entry.kind === 'win') return undefined
    if (entry.kind !== 'call' || entry.seat !== winner || entry.call.kind === 'chi') continue
    const tile = entry.call.from[0]
    const yaku = isDragon(tile) ? 'daisangen' : isWind(tile) ? 'daisuushii' : undefined
    if (!yaku) continue
    const exposed = tracked.get(yaku)
    if (!exposed) continue
    exposed.add(tile)
    if (exposed.size === (yaku === 'daisangen' ? 3 : 4)) return { seat: entry.from, yaku }
  }
  return undefined
}
