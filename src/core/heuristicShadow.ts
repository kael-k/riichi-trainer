import { decompose } from './agari'
import { akaBit } from './aka'
import type { SeatView } from './algorithm'
import { heuristicDiscardRisks, heuristicDiscardRisksByTile, placementProjector } from './ev'
import { HOUOU } from './evModel'
import { tileCount } from './hand'
import { settleRound, type MatchFormat } from './match'
import { ranks, resultPoints } from './placement'
import { isFuriten, waits } from './policy'
import { seatView } from './round'
import { scoreHand, type Payments } from './score'
import { shanten } from './shanten'
import { replayTo, type StatsJob } from './table'
import { NUM_TILE_TYPES, type ParsedTile } from './tiles'
import { TILES_PER_KIND } from './wall'

/** Conditional on drawing a tile on which we can ron, how often does an opponent throw it?
 * These are sensitivity settings, not calibrated probabilities or confidence bounds. */
export const SHADOW_RELEASE = {
  'no-release': 0,
  'half-tsumogiri': 0.5,
  'full-tsumogiri': 1,
} as const
type ReleaseScenario = keyof typeof SHADOW_RELEASE
export type ShadowFinalDiscardPolicy = 'tsumogiri' | 'safest'

interface ShadowOptions {
  format?: MatchFormat
  finalDiscardPolicy?: ShadowFinalDiscardPolicy
}

type Unsupported =
  | 'not-a-recorded-discard'
  | 'not-an-owed-discard'
  | 'not-a-held-hand'
  | 'own-draw-before-last'
  | 'outside-four-player-final-orbit'
  | 'riichi-not-evaluated'
  | 'illegal-discard'
  | 'inconsistent-public-tiles'
  | 'discard-history-unavailable'

type WinKind = 'immediate-deal-in' | 'final-discard-deal-in' | 'own-ron' | 'own-tsumo'

interface WinEvent {
  kind: WinKind
  /** Zero is the owed throw now. Positive steps count live draws, not full orbits. */
  step: number
  probability: number
  winner: number
  /** Seat whose discard was won on. Absent for tsumo. */
  from?: number
  tile: ParsedTile
  /** Final draw can be a different physical copy than the tile we throw under safest. */
  drawnTile?: ParsedTile
  /** Seat order. Includes honba and the table's already-deposited sticks. */
  deltas: number[]
  /** Sticks leave the table; together with deltas this conserves points. */
  tableDelta: number
  /** Utility versus the same public pre-action board, not utility of an averaged payout. */
  placementDelta: number
}

interface UnresolvedEvent {
  kind: 'exhaustive-tenpai-unknown'
  step: number
  probability: number
  /** Structural tenpai for the actor; nothing is assumed about other players' tenpai. */
  ownTenpai: boolean
}

type ShadowEvent = WinEvent | UnresolvedEvent
export type HeuristicShadow =
  | { supported: false; reason: Unsupported }
  | {
      supported: true
      scenarioAssumptions: typeof SHADOW_RELEASE
      format: MatchFormat
      finalDiscardPolicy?: ShadowFinalDiscardPolicy
      clock: { step: number; seat: number; phase: 'owed-discard' | 'draw' }[]
      scenarios: Record<ReleaseScenario, ShadowEvent[]>
    }

const unsupported = (reason: Unsupported): HeuristicShadow => ({ supported: false, reason })

/** Separate opt-in diagnostic. Uses the recorded action only to locate the public snapshot
 * and select the actual throw. An alternate must be a legal copy in that same snapshot. */
export function heuristicShadowOf(
  job: StatsJob,
  options: ShadowOptions & { alternative?: ParsedTile } = {},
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
    { aka: job.rules.aka, format: options.format, finalDiscardPolicy: options.finalDiscardPolicy },
  )
}

/** No-further-calls, no-new-declarations sensitivity for a non-riichi seat's ordinary
 * compulsory discard. Other seats' tsumo, ron against each other, and competing claims on
 * future offers are outside this model. If the actor draws again we take a legal tsumo;
 * on a miss, apply the named last-discard policy. Unresolved mass is not a draw forecast. */
export function shadowFinalOrbit(
  view: SeatView,
  discard: ParsedTile,
  opts: ShadowOptions & { aka: boolean },
): HeuristicShadow {
  return shadowOrbit(view, { discard }, opts)
}

/** Hold the thirteen-equivalent hand after passing on a public discard. For this slice,
 * an own draw is supported only if it is last: no re-evaluation of waits after that cut. */
export function shadowFinalOrbitAfterPass(
  view: SeatView,
  from: number,
  opts: ShadowOptions & { aka: boolean },
): HeuristicShadow {
  return shadowOrbit(view, { from }, opts)
}

type OrbitStart = { discard: ParsedTile } | { from: number }

function shadowOrbit(
  view: SeatView,
  start: OrbitStart,
  opts: ShadowOptions & { aka: boolean },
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
  if (view.riichi) return unsupported('riichi-not-evaluated')
  if (!view.discardHistory) return unsupported('discard-history-unavailable')
  const history = view.discardHistory
  const discard = 'discard' in start ? start.discard : undefined
  const nextAfter = 'from' in start ? start.from : view.seat
  if (tileCount(view.hand) % 3 !== (discard ? 2 : 1)) {
    return unsupported(discard ? 'not-an-owed-discard' : 'not-a-held-hand')
  }
  const offer = history.at(-1)
  if ('from' in start && offer?.seat !== nextAfter) {
    return unsupported('not-a-held-hand')
  }
  const counts = view.hand.counts.slice()
  let concealed = [...view.concealed]
  if (discard) {
    const spend = concealed.findIndex(({ id, red }) => discard.id === id && discard.red === red)
    if (spend < 0 || view.forbiddenDiscards?.includes(discard.id)) {
      return unsupported('illegal-discard')
    }
    concealed = concealed.filter((_, i) => i !== spend)
    counts[discard.id]--
  }
  const waitTiles = waits({ ...view.hand, counts }, false)
  // Matching the engine's couldHaveWon: even a yakuless completion on the passed
  // tile enters temporary furiten. It suppresses only ron, not the last self-draw.
  let passesCompletion = false
  if (!discard && offer && waitTiles.includes(offer.tile.id)) {
    const completion = counts.slice()
    completion[offer.tile.id]++
    passesCompletion = decompose(completion, [...view.melds]).length > 0
  }
  const furiten = discard
    ? waitTiles.includes(discard.id) || isFuriten(waitTiles, view.seat, history)
    : view.furiten || passesCompletion
  const drawClock = Array.from({ length: view.wallLeft }, (_, i) => ({
    step: i + 1,
    seat: (nextAfter + i + 1) % players,
    phase: 'draw' as const,
  }))
  if (drawClock.slice(0, -1).some(({ seat }) => seat === view.seat)) {
    return unsupported('own-draw-before-last')
  }
  const clock: Extract<HeuristicShadow, { supported: true }>['clock'] = [
    ...(discard ? [{ step: 0, seat: view.seat, phase: 'owed-discard' as const }] : []),
    ...drawClock,
  ]
  const ownTenpai = shanten({ ...view.hand, counts }) === 0
  const policy = opts.finalDiscardPolicy ?? 'tsumogiri'
  const ownLastDraw = drawClock.at(-1)?.seat === view.seat
  if (ownLastDraw) clock.push({ step: view.wallLeft, seat: view.seat, phase: 'owed-discard' })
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

  const immediate = discard
    ? heuristicDiscardRisks(view, discard.id).map(({ seat, probability, points }) => ({
        ...settle('immediate-deal-in', 0, seat, view.seat, discard, {
          main: points,
          total: points,
        }),
        probability,
      }))
    : []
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
  const drawsInBag = Array.from({ length: NUM_TILE_TYPES }, (_, id) => id).flatMap((id) => {
    const copies = TILES_PER_KIND - view.seen[id]
    if (copies <= 0) return []
    const red = opts.aka && akaBit(id) !== 0 && !visibleRed.has(id) ? 1 : 0
    return [
      ...(copies > red ? [{ tile: { id, red: false }, copies: copies - red }] : []),
      ...(red ? [{ tile: { id, red: true }, copies: red }] : []),
    ]
  })

  const waitSet = new Set(waitTiles)
  const waitsInBag = drawsInBag.filter(({ tile }) => waitSet.has(tile.id))
  const othersInBag = drawsInBag.filter(({ tile }) => !waitSet.has(tile.id))
  const otherCount = othersInBag.reduce((sum, { copies }) => sum + copies, 0)
  // Non-waits are indistinguishable for the first three opponent draws: they cannot
  // end a path with our ron. On our draw their physical identity matters for final
  // discard risk, so re-expand that bucket in its original copy proportions.
  const lastDrawKinds = [...waitsInBag, ...othersInBag]
  const bucketCount = waitsInBag.length
  const bag = [...waitsInBag.map(({ copies }) => copies), otherCount]
  const opportunities = clock
    .filter(({ phase }) => phase === 'draw')
    .map(({ seat, step }) => {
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

  interface FinalCut {
    ownTenpai: boolean
    events: WinEvent[]
  }
  const finalExposure = new Map<number, FinalCut>()
  const byPayment = new Map<string, WinEvent>()
  const exposure = (index: number): FinalCut => {
    const cached = finalExposure.get(index)
    if (cached) return cached
    const { tile } = lastDrawKinds[index]
    const seen = view.seen.slice()
    seen[tile.id]++
    const river = discard ? [...view.river, discard] : view.river
    const hand = { ...view.hand, counts: counts.slice() }
    hand.counts[tile.id]++
    // No intervening opponent discard identity is observed in this shadow. Keep their
    // public suits/melds/readiness snapshot fixed. Our first cut has passed every
    // existing declared hand (but is not genbutsu against a changing open wait).
    const after: SeatView = {
      ...view,
      hand,
      concealed: [...concealed, tile],
      drawn: tile,
      seen,
      river,
      discardHistory: discard ? [...history, { seat: view.seat, tile: discard }] : history,
      players: view.players.map((player, seat) =>
        seat === view.seat ? { ...player, river } : player,
      ),
      threats: discard
        ? view.threats.map((threat) => ({ ...threat, passed: [...threat.passed, discard.id] }))
        : view.threats,
      // The original post-call mask (if there was one) expired on the first throw.
      forbiddenDiscards: undefined,
      preCallShanten: undefined,
      wallLeft: 0,
      furiten, // Not used to price this actor's discard against other seats.
    }
    // As in the engine's kind-level choice, keep a held red if there is a plain copy.
    const kinds = new Map<number, ParsedTile>()
    for (const candidate of after.concealed) {
      if (!kinds.has(candidate.id) || !candidate.red) kinds.set(candidate.id, candidate)
    }
    const candidates = policy === 'tsumogiri' ? [tile] : [...kinds.values()]
    const risks = heuristicDiscardRisksByTile(
      after,
      candidates.map(({ id }) => id),
    )
    // Once a payer and amount are known, placement does not depend on the draw or cut.
    // Share that settlement across candidates and draws to keep a full orbit bounded.
    const priced = candidates.map((candidate) => {
      const remaining = hand.counts.slice()
      remaining[candidate.id]--
      const tenpai =
        policy === 'tsumogiri' ? ownTenpai : shanten({ ...hand, counts: remaining }) === 0
      const events = risks.get(candidate.id)!.map(({ seat, probability, points }) => {
        const paymentKey = `${seat}:${points}`
        let paid = byPayment.get(paymentKey)
        if (!paid) {
          paid = settle('final-discard-deal-in', view.wallLeft, seat, view.seat, candidate, {
            main: points,
            total: points,
          })
          byPayment.set(paymentKey, paid)
        }
        return { ...paid, tile: candidate, drawnTile: tile, probability }
      })
      const value = events.reduce((sum, event) => sum + event.probability * event.placementDelta, 0)
      return { candidate, ownTenpai: tenpai, events, value }
    })
    // This is a named safety-first continuation, not baseline EV: tenpai only breaks
    // a tie in immediate payer-specific danger. The remainder is priced by the caller.
    priced.sort(
      (a, b) =>
        b.value - a.value ||
        Number(b.ownTenpai) - Number(a.ownTenpai) ||
        Number(a.candidate.red) - Number(b.candidate.red) ||
        a.candidate.id - b.candidate.id,
    )
    const { ownTenpai: reachedTenpai, events } = priced[0]
    const result = { ownTenpai: reachedTenpai, events }
    finalExposure.set(index, result)
    return result
  }

  const scenario = (release: number): ShadowEvent[] => {
    const winMass = opportunities.map(() => new Array<number>(bucketCount).fill(0))
    const finalMissMass = new Array<number>(bag.length).fill(0)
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
        if (ownLastDraw && step === opportunities.length - 1) {
          finalMissMass[i] += taken - won
          continue
        }
        bag[i]--
        visit(step + 1, left - 1, taken - won)
        bag[i]++
      }
    }
    visit(0, pool, alive)
    const byTenpai = new Map<boolean, number>()
    if (!ownLastDraw) byTenpai.set(ownTenpai, residual)
    const later = ownLastDraw
      ? lastDrawKinds.flatMap(({ copies }, i) => {
          const mass =
            i < bucketCount ? finalMissMass[i] : (finalMissMass[bucketCount] * copies) / otherCount
          if (mass === 0) return []
          const { ownTenpai: tenpai, events } = exposure(i)
          const dealIn = events.reduce((sum, event) => sum + event.probability, 0)
          const survives = mass * Math.max(0, 1 - dealIn)
          byTenpai.set(tenpai, (byTenpai.get(tenpai) ?? 0) + survives)
          return events.map((event) => ({ ...event, probability: mass * event.probability }))
        })
      : []
    const unresolved: UnresolvedEvent[] = [...byTenpai].map(([tenpai, probability]) => ({
      kind: 'exhaustive-tenpai-unknown',
      step: view.wallLeft,
      probability,
      ownTenpai: tenpai,
    }))
    return [
      ...immediate,
      ...opportunities.flatMap((events, step) =>
        events.flatMap((event, i) =>
          event && winMass[step][i] > 0 ? [{ ...event, probability: winMass[step][i] }] : [],
        ),
      ),
      ...later,
      ...unresolved,
    ]
  }
  return {
    supported: true,
    clock,
    scenarioAssumptions: SHADOW_RELEASE,
    ...(ownLastDraw && { finalDiscardPolicy: policy }),
    format,
    scenarios: {
      'no-release': scenario(SHADOW_RELEASE['no-release']),
      'half-tsumogiri': scenario(SHADOW_RELEASE['half-tsumogiri']),
      'full-tsumogiri': scenario(SHADOW_RELEASE['full-tsumogiri']),
    },
  }
}
