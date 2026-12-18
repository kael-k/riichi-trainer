import { akaBit } from './aka'
import type { SeatView } from './algorithm'
import { heuristicDiscardRisks, placementProjector } from './ev'
import { HOUOU } from './evModel'
import { tileCount } from './hand'
import { settleRound, type MatchFormat } from './match'
import { ranks, resultPoints } from './placement'
import { isFuriten, waits } from './policy'
import { seatView } from './round'
import { scoreHand, type Payments } from './score'
import { replayTo, type StatsJob } from './table'
import type { ParsedTile } from './tiles'
import { TILES_PER_KIND } from './wall'

/** Conditional on drawing a tile on which we can ron, how often does an opponent throw it?
 * These are sensitivity settings, not calibrated probabilities or confidence bounds. */
export const SHADOW_RELEASE = {
  'no-release': 0,
  'half-tsumogiri': 0.5,
  'full-tsumogiri': 1,
} as const
type ReleaseScenario = keyof typeof SHADOW_RELEASE

type Unsupported =
  | 'not-a-recorded-discard'
  | 'not-an-owed-discard'
  | 'outside-four-player-final-orbit'
  | 'riichi-not-evaluated'
  | 'illegal-discard'
  | 'inconsistent-public-tiles'
  | 'discard-history-unavailable'

type WinKind = 'immediate-deal-in' | 'own-ron' | 'own-tsumo'
type UnresolvedKind = 'exhaustive-tenpai-unknown' | 'next-discard-not-evaluated'

interface WinEvent {
  kind: WinKind
  /** Zero is the owed throw now. Positive steps count live draws, not full orbits. */
  step: number
  probability: number
  winner: number
  /** Seat whose discard was won on. Absent for tsumo. */
  from?: number
  tile: ParsedTile
  /** Seat order. Includes honba and the table's already-deposited sticks. */
  deltas: number[]
  /** Sticks leave the table; together with deltas this conserves points. */
  tableDelta: number
  /** Utility versus the same public pre-action board, not utility of an averaged payout. */
  placementDelta: number
}

interface UnresolvedEvent {
  kind: UnresolvedKind
  step: number
  probability: number
}

type ShadowEvent = WinEvent | UnresolvedEvent
export type HeuristicShadow =
  | { supported: false; reason: Unsupported }
  | {
      supported: true
      scenarioAssumptions: typeof SHADOW_RELEASE
      format: MatchFormat
      clock: { step: number; seat: number; phase: 'owed-discard' | 'draw' }[]
      scenarios: Record<ReleaseScenario, ShadowEvent[]>
    }

const unsupported = (reason: Unsupported): HeuristicShadow => ({ supported: false, reason })

/** Separate opt-in diagnostic. Uses the recorded action only to locate the public snapshot
 * and select the actual throw. An alternate must be a legal copy in that same snapshot. */
export function heuristicShadowOf(
  job: StatsJob,
  options: { alternative?: ParsedTile; format?: MatchFormat } = {},
): HeuristicShadow {
  const entry = job.round.log[job.at]
  if (entry?.kind !== 'discard') return unsupported('not-a-recorded-discard')
  if (job.rules.sanma) return unsupported('outside-four-player-final-orbit')
  if (entry.riichi && options.alternative === undefined) return unsupported('riichi-not-evaluated')
  const core = replayTo(job.round, job.rules, job.at)
  const { round } = core
  if (round.ended || round.claim || round.seat !== entry.seat || round.log.length !== job.at) {
    return unsupported('not-an-owed-discard')
  }
  return shadowFinalOrbit(
    seatView(round, core.options, entry.seat),
    options.alternative ?? entry.tile,
    { aka: job.rules.aka, format: options.format },
  )
}

/** No-further-calls, no-new-declarations sensitivity for a non-riichi seat's ordinary
 * compulsory discard. Other seats' tsumo, ron against each other, and competing claims on
 * future offers are outside this model. Unresolved mass is not a predicted draw rate. */
export function shadowFinalOrbit(
  view: SeatView,
  discard: ParsedTile,
  opts: { aka: boolean; format?: MatchFormat },
): HeuristicShadow {
  const players = 4
  if (
    view.sanma ||
    view.players.length !== players ||
    !Number.isInteger(view.wallLeft) ||
    view.wallLeft < 0 ||
    view.wallLeft > players
  ) {
    return unsupported('outside-four-player-final-orbit')
  }
  if (tileCount(view.hand) % 3 !== 2) return unsupported('not-an-owed-discard')
  if (view.riichi) return unsupported('riichi-not-evaluated')
  const spend = view.concealed.findIndex(({ id, red }) => discard.id === id && discard.red === red)
  if (spend < 0 || view.forbiddenDiscards?.includes(discard.id)) {
    return unsupported('illegal-discard')
  }
  if (!view.discardHistory) return unsupported('discard-history-unavailable')
  const concealed = view.concealed.filter((_, i) => i !== spend)
  const counts = view.hand.counts.slice()
  counts[discard.id]--
  const waitTiles = waits({ ...view.hand, counts }, false)
  // Non-riichi missed-ron furiten expires on the owed throw; discard furiten is recomputed
  // from the candidate's wait and full history, including this proposed throw.
  const furiten =
    waitTiles.includes(discard.id) || isFuriten(waitTiles, view.seat, view.discardHistory)
  const clock: Extract<HeuristicShadow, { supported: true }>['clock'] = [
    { step: 0, seat: view.seat, phase: 'owed-discard' },
    ...Array.from({ length: view.wallLeft }, (_, i) => ({
      step: i + 1,
      seat: (view.seat + i + 1) % players,
      phase: 'draw' as const,
    })),
  ]

  const format = opts.format ?? view.format ?? 'hanchan'
  const project = placementProjector(view, HOUOU)
  const baseline = project(view.match.points)
  const settle = (
    kind: WinKind,
    step: number,
    winner: number,
    from: number | undefined,
    tile: ParsedTile,
    payments: Payments,
  ): WinEvent => {
    const outcome = settleRound(
      view.match,
      { ended: 'win', win: { seat: winner, from, payments } },
      { sanma: false, format },
    )
    const points = outcome.match.points
    return {
      kind,
      step,
      winner,
      ...(from !== undefined && { from }),
      tile,
      probability: 0,
      deltas: outcome.deltas,
      tableDelta: -view.match.riichiSticks * 1000,
      placementDelta:
        (outcome.over
          ? resultPoints(points[view.seat], ranks(points)[view.seat], false)
          : project(points)) - baseline,
    }
  }

  const current = heuristicDiscardRisks(view, discard.id)
  const immediate = current.map(({ seat, probability, points }) => ({
    ...settle('immediate-deal-in', 0, seat, view.seat, discard, { main: points, total: points }),
    probability,
  }))
  const alive = Math.max(0, 1 - immediate.reduce((sum, event) => sum + event.probability, 0))

  // Public-information bag, not the actual wall. A called-away tile is in the meld, not
  // also in a river. The cut moves from our hand to the table, so seen is unchanged.
  const visibleRed = new Set(
    [
      ...view.concealed,
      ...view.doraIndicators,
      ...view.players.flatMap(({ river, melds }) => [...river, ...melds.flatMap((m) => m.tiles)]),
    ]
      .filter((tile) => tile.red)
      .map((tile) => tile.id),
  )
  const pool = view.seen.reduce((n, count) => n + Math.max(0, TILES_PER_KIND - count), 0)
  if (pool < view.wallLeft) return unsupported('inconsistent-public-tiles')
  const doraIndicators = view.doraIndicators.map((tile) => tile.id)
  const melds = [...view.melds]
  const waitsInBag = waitTiles.flatMap((id) => {
    const copies = TILES_PER_KIND - view.seen[id]
    if (copies <= 0) return []
    const red = opts.aka && akaBit(id) !== 0 && !visibleRed.has(id) ? 1 : 0
    return [
      ...(copies > red ? [{ tile: { id, red: false }, copies: copies - red }] : []),
      ...(red ? [{ tile: { id, red: true }, copies: red }] : []),
    ]
  })

  // Every non-wait draw shares one bucket, since the held hand cannot change until our
  // own draw. Consuming bucket counts keeps one unseen winning tile from drawing twice.
  const bucketCount = waitsInBag.length
  const bag = [
    ...waitsInBag.map(({ copies }) => copies),
    pool - waitsInBag.reduce((sum, { copies }) => sum + copies, 0),
  ]
  const opportunities = clock.slice(1).map(({ seat, step }) => {
    const tsumo = seat === view.seat
    const last = step === view.wallLeft
    return waitsInBag.map(({ tile }): WinEvent | null => {
      if (!tsumo && furiten) return null
      const score = scoreHand({
        concealed: [...concealed, tile],
        melds,
        doraIndicators,
        uraIndicators: [],
        kita: 0,
        rules: { sanma: false, honba: view.match.honba, kiriageMangan: view.kiriageMangan },
        ctx: {
          round: view.prevalentWind,
          seat: view.seatWind,
          winTile: tile.id,
          tsumo,
          riichi: false,
          doubleRiichi: false,
          ippatsu: false,
          rinshan: false,
          chankan: false,
          haitei: tsumo && last,
          houtei: !tsumo && last,
        },
      })
      return score
        ? settle(
            tsumo ? 'own-tsumo' : 'own-ron',
            step,
            view.seat,
            tsumo ? undefined : seat,
            tile,
            score.payments,
          )
        : null
    })
  })

  const scenario = (release: number): ShadowEvent[] => {
    const winMass = opportunities.map(() => new Array<number>(bucketCount).fill(0))
    let residual = 0
    const visit = (step: number, left: number, probability: number): void => {
      if (probability === 0) return
      if (step === opportunities.length) {
        residual += probability
        return
      }
      for (let i = 0; i < bag.length; i++) {
        if (bag[i] === 0) continue
        const taken = (probability * bag[i]) / left
        const event = opportunities[step][i]
        const won = event?.kind === 'own-tsumo' ? taken : event ? taken * release : 0
        if (won > 0) winMass[step][i] += won
        bag[i]--
        visit(step + 1, left - 1, taken - won)
        bag[i]++
      }
    }
    visit(0, pool, alive)
    const unresolved: UnresolvedEvent = {
      kind: view.wallLeft === players ? 'next-discard-not-evaluated' : 'exhaustive-tenpai-unknown',
      step: view.wallLeft,
      probability: residual,
    }
    return [
      ...immediate,
      ...opportunities.flatMap((events, step) =>
        events.flatMap((event, i) =>
          event && winMass[step][i] > 0 ? [{ ...event, probability: winMass[step][i] }] : [],
        ),
      ),
      unresolved,
    ]
  }
  return {
    supported: true,
    clock,
    scenarioAssumptions: SHADOW_RELEASE,
    format,
    scenarios: {
      'no-release': scenario(SHADOW_RELEASE['no-release']),
      'half-tsumogiri': scenario(SHADOW_RELEASE['half-tsumogiri']),
      'full-tsumogiri': scenario(SHADOW_RELEASE['full-tsumogiri']),
    },
  }
}
