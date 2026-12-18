import type { SeatView } from './algorithm'
import { handToTiles, type Hand } from './hand'
import { yakuRoute, type YakuRoute } from './policy'
import { scoreHand } from './score'
import { shanten } from './shanten'
import type { TileId } from './tiles'
import { improvingTiles } from './ukeire'
import { TILES_PER_KIND } from './wall'

/** A route is a reason to consider opening, not a promise of winning. At tenpai we can stop
 * guessing: the scorer knows about open ittsuu, sanshoku and even tsumo-only sanankou.
 * Ask about an ordinary draw, without situational yaku or a riichi flag. A tsumo-valid route
 * does not imply ron is legal (furiten and the method of completion still matter). */
export function hououOpenRoute(view: SeatView, hand: Hand, distance: number): YakuRoute | null {
  const melds = [...view.melds]
  let route = yakuRoute(hand, melds, view.prevalentWind, view.seatWind)
  // The shape-based 'other' test is a prospective toitoi. A fixed sequence rules it out.
  if (route === 'other' && melds.some((m) => m.kind === 'chi')) route = null
  if (distance !== 0) return route

  const concealed = handToTiles(hand)
  for (const id of improvingTiles(hand, view.sanma)) {
    if (view.seen[id] >= TILES_PER_KIND) continue
    if (
      scoreHand({
        concealed: [...concealed, { id, red: false }],
        melds,
        ctx: {
          round: view.prevalentWind,
          seat: view.seatWind,
          tsumo: true,
          winTile: id,
          riichi: false,
          doubleRiichi: false,
          ippatsu: false,
          haitei: false,
          houtei: false,
          rinshan: false,
          chankan: false,
        },
        doraIndicators: [],
        uraIndicators: [],
        kita: 0,
        rules: { sanma: view.sanma, honba: 0, kiriageMangan: view.kiriageMangan },
      })
    )
      return route ?? 'other'
  }
  return null
}

/** All legal follow-up discards with an offensive route. Classify the hand *after* that specific
 * discard: a surplus honour should not hide a live open tanyao. Never mutate the live view. */
export function hououCallCuts(view: SeatView, legal: readonly TileId[]) {
  const hand = { counts: view.hand.counts.slice(), melds: view.hand.melds }
  const cuts = new Map<TileId, { distance: number; route: YakuRoute }>()
  for (const id of legal) {
    hand.counts[id]--
    const distance = shanten(hand)
    const route = hououOpenRoute(view, hand, distance)
    if (route !== null) cuts.set(id, { distance, route })
    hand.counts[id]++
  }
  return cuts
}

/** Passing on a 4p discard: count our natural draws if no one changes the rotation.
 * A chi/pon instead owes a discard now, so its existing horizon starts a full orbit away. */
export function scheduledPassDraws(
  view: Pick<SeatView, 'seat' | 'wallLeft' | 'discardHistory'>,
  fromKamicha: boolean,
): number {
  const from = view.discardHistory?.at(-1)?.seat
  // Some constructed views lack the public history. A legal chi proves the source is
  // our left; otherwise do not guess which seat supplied the tile.
  const distance = from !== undefined ? (view.seat - from + 4) % 4 : fromKamicha ? 1 : 0
  return Math.floor(view.wallLeft / 4) + Number(distance > 0 && view.wallLeft % 4 >= distance)
}
