import { akaBit, unseenFiveMask } from './aka'
import type { SeatView } from './algorithm'
import type { DealInRisk } from './dealIn'
import type { BoardCost } from './evModel'
import { HOUOU_HAND_SCORE } from './hououPrior'
import { isFuriten, isValuableHonor, waits } from './policy'
import { SANMA_RON_PER_OPPONENT } from './sanmaPrior'
import { scoreHand } from './score'
import { doraFromIndicator, HONOR, isDragon, isWind, type ParsedTile, type TileId } from './tiles'

const STICK = 1000

// Relative frequency of ron and tsumo among *winning declared hands*, pooled to avoid tiny
// late-turn cells. This is an opportunity proxy, not a calibrated win probability. We have no
// comparable dama-tsumo cohort. Use the SAME exposure for both branches rather than inventing
// individual opponents' discard policies (or pretending dama yaku exists on every wait).
function ronPerOpponent(dealer: boolean, sanma: boolean): number {
  if (sanma) return SANMA_RON_PER_OPPONENT
  const cohort = dealer ? HOUOU_HAND_SCORE.dealer : HOUOU_HAND_SCORE.nonDealer
  const total = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)
  return total(cohort.ronSamples) / total(cohort.tsumoSamples) / 3
}

function firstTurn(view: SeatView) {
  return (
    view.turn === 1 && !view.river.length && view.players.every((p) => !p.melds.length && !p.nuki)
  )
}

function declarationScorer(view: SeatView, board: BoardCost) {
  const melds = [...view.melds]
  const indicators = view.doraIndicators.map((t) => t.id)
  return (
    concealed: ParsedTile[],
    tile: TileId,
    tsumo: boolean,
    declare: boolean,
    double: boolean,
    uraIndicators: TileId[] = [],
  ) =>
    scoreHand({
      concealed,
      melds,
      doraIndicators: indicators,
      uraIndicators,
      kita: view.nuki,
      rules: board.rules,
      ctx: {
        round: view.prevalentWind,
        seat: view.seatWind,
        winTile: tile,
        tsumo,
        riichi: declare && !double,
        doubleRiichi: declare && double,
        ippatsu: false,
        rinshan: false,
        chankan: false,
        haitei: false,
        houtei: false,
      },
    })
}

/** The caller has already established two equally priced immediate riichi
 * discards. A lone honor cannot complete a sequence. With no other member
 * of this honor family in the hand, kokushi is also impossible. */
export function honorTankiTie(
  view: SeatView,
  board: BoardCost,
  value: (points: number) => number,
  a: TileId,
  b: TileId,
) {
  const winds = isWind(a) && isWind(b)
  if (
    (!winds && !(isDragon(a) && isDragon(b))) ||
    view.doraIndicators.length !== 1 ||
    view.hand.counts[a] !== 1 ||
    view.hand.counts[b] !== 1 ||
    view.seen[a] !== view.seen[b] ||
    !board.unseen[a] ||
    view.players.some((p) => p.riichi || p.melds.length)
  )
    return

  if (winds) {
    const dora = doraFromIndicator(view.doraIndicators[0].id, view.sanma)
    const guest = (id: TileId) =>
      id !== dora &&
      !isValuableHonor(id, view.prevalentWind, view.seatWind) &&
      !(view.sanma && id === HONOR + 3)
    // A third wind group or a kita would also earn ura from a wind
    // indicator. Removing a winning copy could change that group's payout.
    if (
      !guest(a) ||
      !guest(b) ||
      view.nuki ||
      view.concealed.some((t) => isWind(t.id) && t.id !== a && t.id !== b) ||
      view.river.some((t) => t.id === a || t.id === b) ||
      isFuriten([a, b], view.seat, view.discardHistory ?? [])
    )
      return
  } else if (
    view.seen[a] !== 1 ||
    view.seen.some((n, id) => n > 0 && isDragon(id) && id !== a && id !== b)
  )
    return

  // Both originals remain known. The extra winning tile is never its own
  // predecessor. Only the retained pair can earn ura from these indicators.
  const predecessor = (id: TileId) => {
    const twice = doraFromIndicator(doraFromIndicator(id))
    return winds ? doraFromIndicator(twice) : twice
  }
  const left = board.unseen[predecessor(a)]
  const right = board.unseen[predecessor(b)]
  if (left === right) return
  const kept = left > right ? a : b
  const cut = kept === a ? b : a
  const indicator = predecessor(kept)
  const otherIndicator = predecessor(cut)
  const copies = board.unseen[indicator],
    otherCopies = board.unseen[otherIndicator]

  // Conditional on the owner calling their own wind in either branch,
  // the seat farther along draw order leaves fewer intervening draws.
  // Veto a conflict. Never infer a call probability or buy tempo with EV.
  const comparePon = winds && board.unseen[a] >= 2
  if (comparePon) {
    const n = view.players.length
    const offset = (wind: TileId) => (wind - view.seatWind + n) % n
    if (offset(cut) < offset(kept)) return
  }

  // Score both conditional wins. Limits can erase the gain.
  const score = declarationScorer(view, board)
  const first = firstTurn(view)
  const pot = STICK * view.match.riichiSticks
  const complete = (tile: TileId) => [
    ...view.concealed.filter((t) => t.id !== (tile === a ? b : a)),
    { id: tile, red: false },
  ]
  let improves = false
  for (const tsumo of [false, true]) {
    const payment = (tile: TileId, hit: boolean) =>
      score(complete(tile), tile, tsumo, true, first, hit ? [predecessor(tile)] : [])?.payments
        .total
    const base = payment(kept, false),
      hit = payment(kept, true)
    if (
      base === undefined ||
      hit === undefined ||
      payment(cut, false) !== base ||
      payment(cut, true) !== hit
    )
      return
    const gain = value(hit + pot) - value(base + pot)
    if (gain < 0) return
    if (gain > 0) improves = true
  }
  if (improves)
    return {
      kept,
      indicator,
      otherIndicator,
      copies,
      otherCopies,
      ...(comparePon && { earlierReturn: true }),
    }
}

/** Houou-only decision at the declaration seam, after a closed hand reaches tenpai. Compare
 *  the same waits in dama and riichi. The existing statistical decision uses none of this. */
export function hououDeclarationEdge(
  view: SeatView,
  board: BoardCost,
  risks: readonly DealInRisk[],
  dealInPoints: number,
  foldValue: number | null,
  value: (points: number) => number,
  compareDelayed = false,
): number {
  const pool = board.unseen.reduce((a, b) => a + b, 0)
  const live = waits(view.hand, view.sanma).filter((t) => board.unseen[t] > 0)
  if (pool === 0 || live.length === 0) return 0
  const winTiles = new Set(live)
  const share = ronPerOpponent(view.dealer, view.sanma)
  const pot = STICK * view.match.riichiSticks
  const furiten = view.furiten
  const first = firstTurn(view)
  const scoreWin = declarationScorer(view, board)
  const redMask = view.aka === true && live.some((t) => akaBit(t)) ? unseenFiveMask(view) : 0
  const outcomes = (declare: boolean, double: boolean) => {
    let ronP = 0,
      ronValue = 0,
      tsumoP = 0,
      tsumoValue = 0
    for (const tile of live) {
      const possibleRed = (redMask & akaBit(tile)) !== 0
      // Tsumo samples physical copies; the existing exchangeable ron proxy uses
      // the same mix. Score each payment before applying placement utility.
      for (const red of possibleRed ? [false, true] : [false]) {
        const copies = red ? 1 : board.unseen[tile] - Number(possibleRed)
        if (!copies) continue
        const concealed = [...view.concealed, { id: tile, red }]
        for (const tsumo of [false, true]) {
          if (!tsumo && furiten) continue
          const score = scoreWin(concealed, tile, tsumo, declare, double)
          if (!score) continue
          const p = (copies / pool) * (tsumo ? 1 : share)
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
    }
    return { ronP, ronValue, tsumoP, tsumoValue }
  }
  const dama = outcomes(false, false)
  const ready = outcomes(true, first)
  // On a first discard the delayed alternative can declare ordinary, not double, riichi.
  const later = compareDelayed && first ? outcomes(true, false) : ready
  const playerCount = view.players.length
  const quietStop = value(0)
  const paidStop = value(-STICK)
  const quietHit = foldValue === null ? 0 : value(-dealInPoints)
  const paidHit = foldValue === null ? 0 : value(-dealInPoints - STICK)
  const branch = (mode: 'now' | 'never' | 'later'): number => {
    // A no-win outcome loses the declared stick. Deal-in and win outcomes are net score
    // changes from the original board, so a non-linear placement utility isn't double-charged.
    let ev = mode === 'never' ? quietStop : paidStop
    // Work backwards from the next own draw. A locked hand must discard each non-winner.
    // A dama hand may instead abandon the hand at the existing fold price. Never count both
    // the win from holding the wait and protection from dismantling it on the same branch.
    const opponents = view.players.length - 1
    const oppTsumo = 1 - Math.pow(1 - board.tsumoChance, 1 / opponents)
    for (let step = view.wallLeft; step > 0; step--) {
      const declare = mode === 'now' || (mode === 'later' && step > playerCount)
      const { ronP, ronValue, tsumoP, tsumoValue } = !declare
        ? dama
        : mode === 'now'
          ? ready
          : later
      const noWin = declare ? paidStop : quietStop
      const hit = declare ? paidHit : quietHit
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
  const now = branch('now')
  const never = branch('never')
  // Ordinary declaration decides now vs never, as before. For a discard comparison,
  // generously give the not-ready alternative the *same* wait on its next discard. Only
  // the advantage of declaring this orbit, not the whole rest of the hand, is credited.
  if (!compareDelayed || now <= never || view.wallLeft - view.players.length < playerCount)
    return now - never
  return now - Math.max(never, branch('later'))
}
