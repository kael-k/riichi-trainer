import type { SeatView } from './algorithm'
import { evaluateDiscards, type DiscardOption } from './efficiency'
import type { Hand } from './hand'
import { kuikaeDiscards, type Call } from './policy'
import { shanten } from './shanten'
import type { TileId } from './tiles'
import { totalRemaining, ukeire } from './ukeire'

export type Shape = { shanten: number; unseen: number }
type CutShape = Shape & { tile: TileId }
export type DiscardShape = { recorded: CutShape; best: CutShape }
export type CallShape = { pass: Shape; bestAfter: CutShape | null; beforeReplacement?: Shape }

const cutShape = (c: DiscardOption): CutShape => ({
  tile: c.discard,
  shanten: c.shanten,
  unseen: c.ukeireCount,
})

/** Raw tile efficiency, not a prediction of hidden waits or an assertion of a yaku.
 * Unseen includes opponents' hands and the dead wall; those copies are not all drawable. */
export function discardShape(view: SeatView, tile: TileId): DiscardShape | undefined {
  const ranked = evaluateDiscards(view.hand, view.seen, view.sanma).filter(
    (c) => !view.forbiddenDiscards?.includes(c.discard),
  )
  const made = ranked.find((c) => c.discard === tile)
  if (!made) return undefined
  return { recorded: cutShape(made), best: cutShape(ranked[0]) }
}

export function callShape(view: SeatView, offered: TileId, made: Call): CallShape {
  // Moving our known tiles to a meld (and the offered tile from river to meld) does not
  // change what we can see. Don't count a known tile twice or peek at a replacement draw.
  const visible = view.seen
  const shape = (h: Hand): Shape => ({
    shanten: shanten(h),
    unseen: totalRemaining(ukeire(h, visible, view.sanma)),
  })
  const pass = shape(view.hand)
  const after = { counts: view.hand.counts.slice(), melds: view.hand.melds + 1 }
  for (const tile of made.from) after.counts[tile]--
  if (made.kind === 'minkan') return { pass, bestAfter: null, beforeReplacement: shape(after) }
  const forbidden = view.noKuikae ? kuikaeDiscards(offered, made) : []
  const cut = evaluateDiscards(after, visible, view.sanma).find(
    (c) => !forbidden.includes(c.discard),
  )
  return { pass, bestAfter: cut ? cutShape(cut) : null }
}
