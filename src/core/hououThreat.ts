import type { SeatView } from './algorithm'
import type { ThreatView } from './danger'
import { dealInRisk, type DealInRisk } from './dealIn'
import { HOUOU_OPEN_PRIOR } from './hououPrior'
import { openRowEvidence } from './reviewOpenRow'
import { SANMA_OPEN_PRIOR, SANMA_OPEN_READINESS } from './sanmaPrior'
import { doraFromIndicator, HONOR, isDragon, suitOf } from './tiles'

type NumberedSuit = 'm' | 'p' | 's'

export interface HououOpenContext {
  /** Estimated chance of already being in tenpai. A model assumption, not a measured frequency. */
  tenpai: number
  openMelds: number
  yakuhaiHan: number
  visibleDora: number
  /** Sanma-only: whether public groups guarantee a non-bonus yaku. An unconfirmed
   * yaku is priced as a possible legal win, not proof that every live wait is legal. */
  legalYaku?: 'guaranteed' | 'unconfirmed'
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
  sanma?: boolean
}

// Uncalibrated starting assumptions for the existing multi-open read. Turn increases
// readiness; two calls on a quiet early table are not treated like a declaration. Dama with no
// melds remains outside this inference. See docs/model/heuristic.md before tuning these.
const OPEN_READINESS = [
  { early: 0, late: 0 },
  { early: 0, late: 0 },
  { early: 0.18, late: 0.52 },
  { early: 0.42, late: 0.78 },
  { early: 0.82, late: 0.95 },
] as const

// A single open set in the third discard row is a useful but weak threat read.
// A structural ready hand may be furiten or lack a yaku. These intentionally
// conservative readiness anchors and the weaker flush cue are provisional,
// not a human tenpai or legal-ron calibration. See heuristic-open-rows.md.
const LATE_ONE_READINESS = { first: 0.35, later: 0.4 } as const
const LATE_ONE_FLUSH_CAP = 0.25

/** Uses only revealed melds, rivers (including called-away discards), board and indicator dora.
 * It never reads a concealed opponent hand. An open player's wait is not locked, so tiles
 * others threw earlier do not become permanently safe as they do after riichi. */
export function inferHououThreats(view: SeatView): InferredThreat[] {
  const progress = Math.max(0, Math.min(1, (view.turn - 3) / 12))
  const dora = view.doraIndicators.map((indicator) => doraFromIndicator(indicator.id, view.sanma))
  return view.players.flatMap((player, seat) => {
    if (seat === view.seat || player.riichi) return []
    const fixedMelds = player.melds.length
    const openMelds = player.melds.filter((meld) => meld.kind !== 'ankan').length
    // Retain the original multi-open gate; supplement it only for yonma with
    // one open meld and at least 13 completed discards by that opponent.
    // Called-away discards count. Ankan/Kita alone do not open a hand.
    const row = openMelds === 1 ? openRowEvidence(view, seat) : null
    const lateOne = row?.row === 3
    if (openMelds < 2 && !lateOne) return []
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
              lateOne ? LATE_ONE_FLUSH_CAP : 0.9,
              0.35 + 0.12 * suitMelds + (0.24 * (otherSuit - 2 * sameSuit)) / otherSuit,
            ),
            honoursMelded,
          }
        : undefined
    const players = view.sanma ? 3 : 4
    const seatWind = HONOR + ((seat - view.match.dealer + players) % players)
    const yakuhaiHan = player.melds.reduce((han, meld) => {
      if (meld.kind === 'chi') return han
      const id = meld.tiles[0].id
      return (
        han + Number(isDragon(id)) + Number(id === view.prevalentWind) + Number(id === seatWind)
      )
    }, 0)
    const visibleDora =
      tiles.reduce(
        (sum, tile) => sum + Number(tile.red) + dora.filter((id) => id === tile.id).length,
        0,
      ) + (view.sanma ? player.nuki * (1 + dora.filter((id) => id === HONOR + 3).length) : 0)
    // A single-suit hint may be confounded by ordinary efficiency. Let it raise readiness only
    // once there is enough discard evidence; a yakuhai already on the table is stronger evidence.
    if (!lateOne && fixedMelds === 2 && view.turn < (flush || yakuhaiHan > 0 ? 6 : 8)) return []
    const { early, late } = (view.sanma ? SANMA_OPEN_READINESS : OPEN_READINESS)[fixedMelds]
    // A one-call hand with additional closed kans has more fixed groups, so
    // use the existing group-count readiness when it does exceed the late cue.
    const lateProgress = lateOne ? Math.min(1, (row.discards - 13) / 5) : 0
    const rowReadiness = lateOne
      ? LATE_ONE_READINESS.first +
        (LATE_ONE_READINESS.later - LATE_ONE_READINESS.first) * lateProgress
      : 0
    return [
      {
        view: { seat, discards, passed: [] },
        open: {
          tenpai: Math.max(rowReadiness, early + (late - early) * progress),
          openMelds,
          yakuhaiHan,
          visibleDora,
          ...(view.sanma
            ? { legalYaku: yakuhaiHan > 0 || fixedMelds === 4 ? 'guaranteed' : 'unconfirmed' }
            : {}),
          flush,
        },
        fixedMelds,
        ...(view.sanma ? { sanma: true } : {}),
      },
    ]
  })
}

/** The prior is conditional on open tenpai. Multiply it by the readiness estimate; reweight the
 * wait shapes toward the inferred suit while keeping a non-flush component. Conditioning a
 * whole wait shape (not isolated tiles) preserves suji, kabe, and multi-wait probabilities. */
export function hououOpenRisk(
  threat: InferredThreat,
  seen: Uint8Array,
  analysisGeometry = false,
): DealInRisk[] {
  const { open, fixedMelds } = threat
  return dealInRisk(
    threat.view,
    seen,
    threat.sanma ?? false,
    threat.sanma ? SANMA_OPEN_PRIOR : HOUOU_OPEN_PRIOR,
    {
      readiness: open.tenpai,
      completeSanmenchan: analysisGeometry,
      weight: ({ shape, holds, waits }) => {
        if (shape === 'kokushi' || (fixedMelds === 4 && shape !== 'tanki')) return 0
        // Three fixed groups leave four concealed tiles; a modeled sanmenchan
        // would require two remaining sequences without a pair. Keep this
        // restriction on the new sanma branch (legacy yonma fingerprint unchanged).
        if ((threat.sanma || analysisGeometry) && fixedMelds >= 3 && shape === 'sanmenchan')
          return 0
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
    },
  )
}
