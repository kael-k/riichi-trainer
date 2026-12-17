import type { SeatView } from './algorithm'
import type { DealInRisk } from './dealIn'
import type { BoardCost } from './evModel'
import { HOUOU_HAND_SCORE } from './hououPrior'
import { waits } from './policy'
import { scoreHand } from './score'

const STICK = 1000

// Relative frequency of ron and tsumo among *winning declared hands*, pooled to avoid tiny
// late-turn cells. This is an opportunity proxy, not a calibrated win probability. We have no
// comparable dama-tsumo cohort. Use the SAME exposure for both branches rather than inventing
// individual opponents' discard policies (or pretending dama yaku exists on every wait).
function ronPerOpponent(dealer: boolean): number {
  const cohort = dealer ? HOUOU_HAND_SCORE.dealer : HOUOU_HAND_SCORE.nonDealer
  const total = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)
  return total(cohort.ronSamples) / total(cohort.tsumoSamples) / 3
}

/** Houou-only decision at the declaration seam, after a closed hand reaches tenpai. Compare
 *  the same waits in dama and riichi. The existing statistical decision uses none of this. */
export function hououDeclaration(
  view: SeatView,
  board: BoardCost,
  risks: readonly DealInRisk[],
  dealInPoints: number,
  foldValue: number | null,
  value: (points: number) => number,
): boolean {
  const pool = board.unseen.reduce((a, b) => a + b, 0)
  const live = waits(view.hand, view.sanma).filter((t) => board.unseen[t] > 0)
  if (pool === 0 || live.length === 0) return false
  const winTiles = new Set(live)
  const share = ronPerOpponent(view.dealer)
  const pot = STICK * view.match.riichiSticks
  const furiten = view.furiten
  const first = view.turn === 1 && !view.river.length && view.players.every((p) => !p.melds.length)
  const melds = [...view.melds]
  const indicators = view.doraIndicators.map((t) => t.id)
  const branch = (declare: boolean): number => {
    let ronP = 0,
      ronValue = 0,
      tsumoP = 0,
      tsumoValue = 0
    for (const tile of live) {
      const concealed = [...view.concealed, { id: tile, red: false }]
      for (const tsumo of [false, true]) {
        if (!tsumo && furiten) continue
        const score = scoreHand({
          concealed,
          melds,
          doraIndicators: indicators,
          uraIndicators: [],
          kita: view.nuki,
          rules: board.rules,
          ctx: {
            round: view.prevalentWind,
            seat: view.seatWind,
            winTile: tile,
            tsumo,
            riichi: declare && !first,
            doubleRiichi: declare && first,
            ippatsu: false,
            rinshan: false,
            chankan: false,
            haitei: false,
            houtei: false,
          },
        })
        if (!score) continue
        const p = (board.unseen[tile] / pool) * (tsumo ? 1 : share)
        const gain = value(score.payments.total + pot) // own stick is recovered, not extra profit
        if (tsumo) {
          tsumoP += p
          tsumoValue += p * gain
        } else {
          ronP += p
          ronValue += p * gain
        }
      }
    }
    // A no-win outcome loses the declared stick. Deal-in and win outcomes are net score
    // changes from the original board, so a non-linear placement utility isn't double-charged.
    const noWin = value(declare ? -STICK : 0)
    const hit = value(-dealInPoints - (declare ? STICK : 0))
    let ev = noWin
    // Work backwards from the next own draw. A locked hand must discard each non-winner.
    // A dama hand may instead abandon the hand at the existing fold price. Never count both
    // the win from holding the wait and protection from dismantling it on the same branch.
    const opponents = view.players.length - 1
    const oppTsumo = 1 - Math.pow(1 - board.tsumoChance, 1 / opponents)
    for (let step = view.wallLeft; step > 0; step--) {
      // The first opportunity after our discard belongs to an opponent. An incomplete last
      // orbit still gives the remaining opponents a chance to deal in.
      if (step % view.players.length !== 0) {
        ev = oppTsumo * noWin + (1 - oppTsumo) * (ronValue + (1 - ronP) * ev)
        continue
      }
      let own = tsumoValue
      if (foldValue === null) {
        own += (1 - tsumoP) * ev
      } else {
        for (let tile = 0; tile < board.unseen.length; tile++) {
          if (winTiles.has(tile) || board.unseen[tile] === 0) continue
          const risk = risks[tile].probability
          const push = risk * hit + (1 - risk) * ev
          own += (board.unseen[tile] / pool) * (declare ? push : Math.max(push, foldValue))
        }
      }
      ev = own
    }
    return ev
  }
  return branch(true) > branch(false)
}
