import type { SeatView } from './algorithm'

export type OpenRowEvidence = {
  /** The third bucket also covers any later discards. */
  row: 1 | 2 | 3
  discards: number
  melds: number
  flagged: boolean
}

type Public = Pick<SeatView, 'seat' | 'players' | 'discardHistory' | 'sanma'>

/** A public discard-row cue, not itself a risk estimate. Count the opponent's own completed discards even
 * if a call removed one from the river; without the full history the row is unknown. */
export function openRowEvidence(view: Public, seat: number): OpenRowEvidence | null {
  if (view.sanma || seat === view.seat || !view.discardHistory) return null
  const player = view.players[seat]
  // An upgraded pon remains a single minkan; an ankan is not an open set.
  const melds = player.melds.filter((m) => m.kind !== 'ankan').length
  if (player.riichi || !melds) return null
  const discards = view.discardHistory.filter((entry) => entry.seat === seat).length
  const row = discards <= 6 ? 1 : discards <= 12 ? 2 : 3
  return { row, discards, melds, flagged: melds >= 4 - row }
}
