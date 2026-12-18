import type { SeatView } from './algorithm'
import type { ThreatView } from './danger'
import { dealInRisk, type DealInRisk } from './dealIn'
import { HOUOU_OPEN_PRIOR } from './hououPrior'
import { doraFromIndicator, HONOR, isDragon, suitOf } from './tiles'

type NumberedSuit = 'm' | 'p' | 's'

export interface HououOpenContext {
  /** Estimated chance of already being in tenpai. A model assumption, not a measured frequency. */
  tenpai: number
  openMelds: number
  yakuhaiHan: number
  visibleDora: number
  flush?: {
    suit: NumberedSuit
    /** How strongly public evidence favours a flush, not proof of a particular hand. */
    confidence: number
    /** A revealed honour is compatible with honitsu but rules out chinitsu. */
    honoursMelded: boolean
  }
}

interface InferredThreat {
  view: ThreatView
  open: HououOpenContext
  fixedMelds: number
}

// Uncalibrated starting assumptions, deliberately limited to multi-open hands. Turn increases
// readiness; two calls on a quiet early table are not treated like a declaration. Dama with no
// melds remains outside this inference. See docs/model/heuristic.md before tuning these.
const OPEN_READINESS = [
  { early: 0, late: 0 },
  { early: 0, late: 0 },
  { early: 0.18, late: 0.52 },
  { early: 0.42, late: 0.78 },
  { early: 0.82, late: 0.95 },
] as const

/** Uses only revealed melds, rivers (including called-away discards), board and indicator dora.
 * It never reads a concealed opponent hand. An open player's wait is not locked, so tiles
 * others threw earlier do not become permanently safe as they do after riichi. */
export function inferHououThreats(view: SeatView): InferredThreat[] {
  if (view.sanma) return [] // No measured Houou open wait prior for three-player tables.
  const progress = Math.max(0, Math.min(1, (view.turn - 3) / 12))
  const dora = view.doraIndicators.map((indicator) => doraFromIndicator(indicator.id))
  return view.players.flatMap((player, seat) => {
    if (seat === view.seat || player.riichi) return []
    const fixedMelds = player.melds.length
    const openMelds = player.melds.filter((meld) => meld.kind !== 'ankan').length
    if (openMelds < 2) return []
    const tiles = player.melds.flatMap((meld) => meld.tiles)
    const suits = new Set(tiles.map((tile) => suitOf(tile.id)).filter((suit) => suit !== 'z'))
    const suit = suits.size === 1 ? suits.values().next().value : undefined
    const honoursMelded = tiles.some((tile) => tile.id >= HONOR)
    const discards = view.discardHistory
      ? view.discardHistory.filter((entry) => entry.seat === seat).map((entry) => entry.tile.id)
      : player.river.map((tile) => tile.id)
    const numbered = discards.filter((id) => id < HONOR)
    const sameSuit = numbered.filter((id) => suitOf(id) === suit).length
    const otherSuit = numbered.length - sameSuit
    const suitMelds = player.melds.filter((meld) => suitOf(meld.tiles[0].id) === suit).length
    const flush =
      suit && suitMelds >= 1 && otherSuit >= 4 && otherSuit > 2 * sameSuit
        ? {
            suit,
            confidence: Math.min(
              0.9,
              0.35 + 0.12 * suitMelds + (0.24 * (otherSuit - 2 * sameSuit)) / otherSuit,
            ),
            honoursMelded,
          }
        : undefined
    const seatWind = HONOR + ((seat - view.match.dealer + 4) % 4)
    const yakuhaiHan = player.melds.reduce((han, meld) => {
      if (meld.kind === 'chi') return han
      const id = meld.tiles[0].id
      return (
        han + Number(isDragon(id)) + Number(id === view.prevalentWind) + Number(id === seatWind)
      )
    }, 0)
    const visibleDora = tiles.reduce(
      (sum, tile) => sum + Number(tile.red) + dora.filter((id) => id === tile.id).length,
      0,
    )
    // A single-suit hint may be confounded by ordinary efficiency. Let it raise readiness only
    // once there is enough discard evidence; a yakuhai already on the table is stronger evidence.
    if (fixedMelds === 2 && view.turn < (flush || yakuhaiHan > 0 ? 6 : 8)) return []
    const { early, late } = OPEN_READINESS[fixedMelds]
    return [
      {
        view: { seat, discards, passed: [] },
        open: {
          tenpai: early + (late - early) * progress,
          openMelds,
          yakuhaiHan,
          visibleDora,
          flush,
        },
        fixedMelds,
      },
    ]
  })
}

/** The prior is conditional on open tenpai. Multiply it by the readiness estimate; reweight the
 * wait shapes toward the inferred suit while keeping a non-flush component. Conditioning a
 * whole wait shape (not isolated tiles) preserves suji, kabe, and multi-wait probabilities. */
export function hououOpenRisk(threat: InferredThreat, seen: Uint8Array): DealInRisk[] {
  const { open, fixedMelds } = threat
  return dealInRisk(threat.view, seen, false, HOUOU_OPEN_PRIOR, {
    readiness: open.tenpai,
    weight: ({ shape, holds, waits }) => {
      if (shape === 'kokushi' || (fixedMelds === 4 && shape !== 'tanki')) return 0
      const flush = open.flush
      if (!flush) return 1
      // Treat honours as plausible even when there isn't a meld revealing one: do not equate
      // all same-suit observations with chinitsu. A non-flush fallback retains off-suit risk.
      const tiles = [...holds, ...waits]
      const fits = tiles.every((id) => suitOf(id) === flush.suit || id >= HONOR)
      const usesHonours = tiles.some((id) => id >= HONOR)
      const boost = fits ? (usesHonours && !flush.honoursMelded ? 3 : 6) : 0
      return 1 - flush.confidence + flush.confidence * boost
    },
  })
}
