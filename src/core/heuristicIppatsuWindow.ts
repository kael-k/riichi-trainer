import type { SeatView } from './algorithm'
import { heuristicDiscardRisksByTile, placementProjector } from './ev'
import { hypotheticalChiPonView } from './heuristicYakulessCall'
import { HOUOU } from './evModel'
import { settleRound, type MatchFormat } from './match'
import { ranks, resultPoints } from './placement'
import type { Call } from './policy'
import { claimOptions, finishTurn, seatView, type WinRecord } from './round'
import { scoreHand } from './score'
import { replayTo, type StatsJob } from './table'

type ClockPhase = { step: number; seat: number; phase: 'draw' | 'discard' }
type Opportunity = { step: number; winner: number; from?: number }
type Options = { format?: MatchFormat }

export interface IppatsuClock {
  clock: ClockPhase[]
  opportunities: Opportunity[]
}

export interface SameFinishMargin {
  winner: number
  from?: number
  /** Score transfer for each seat, with minus without the yaku. */
  deltas: number[]
  callerPointsAvoided: number
  callerPlacementDelta: number
}

/** No-further-calls clock. On pass a live declarer may tsumo at their next draw or ron
 * before their next own discard. An awarded chi/pon clears ippatsu before the first throw. */
export function ippatsuClaimClock(
  from: number,
  caller: number,
  wallLeft: number,
  previouslyActive: readonly number[],
  awarded: boolean,
): IppatsuClock {
  const active = new Set(awarded ? [] : previouslyActive)
  const clock: ClockPhase[] = awarded ? [{ step: 0, seat: caller, phase: 'discard' }] : []
  const opportunities: Opportunity[] = []
  for (let step = 1; step <= Math.min(4, wallLeft); step++) {
    const seat = ((awarded ? caller : from) + step) % 4
    clock.push({ step, seat, phase: 'draw' }, { step, seat, phase: 'discard' })
    if (active.has(seat)) opportunities.push({ step, winner: seat })
    active.delete(seat) // A missed own draw followed by a discard closes the window.
    for (const winner of active) opportunities.push({ step, winner, from: seat })
  }
  return { clock, opportunities }
}

/** Replay-only ippatsu diagnostic. Use a recorded source discard index, not a recorded
 * call/pass. The active flags and legal offer are public at the claim seam. If the log
 * includes an actual later finish it is read only for a labeled payout, never as a
 * predicted event or a bonus layered onto the existing cohort payout. */
export function heuristicIppatsuWindowOf(
  job: StatsJob & { seat: number },
  { format = 'hanchan' }: Options = {},
) {
  const offer = job.round.log[job.at]
  if (
    offer?.kind !== 'discard' ||
    job.rules.sanma ||
    !Number.isInteger(job.seat) ||
    job.seat < 0 ||
    job.seat > 3 ||
    job.seat === offer.seat
  )
    return { supported: false, reason: 'not-a-four-player-offer' } as const
  const from = offer.seat
  const core = replayTo(job.round, job.rules, job.at)
  const { round } = core
  if (
    round.ended ||
    round.claim ||
    round.seat !== from ||
    round.log.length !== job.at ||
    !round.players[from].concealed.some(
      ({ id, red }) => id === offer.tile.id && red === offer.tile.red,
    )
  )
    return { supported: false, reason: 'unreplayable-offer' } as const
  if (round.liveWall.length === 0) return { supported: false, reason: 'no-live-draw' } as const

  const snapshot: {
    active?: number[]
    claims?: ReturnType<typeof claimOptions>
    acceptedNewRiichi?: boolean
    view?: SeatView
  } = {}
  finishTurn(
    round,
    { ...core.options, claims: false, calls: false, wins: false },
    { tile: offer.tile, fromDrawn: offer.fromDrawn },
    offer.riichi,
    (state) => {
      const tile = state.discards.at(-1)?.tile
      if (!tile || tile.id !== offer.tile.id || tile.red !== offer.tile.red) return
      snapshot.view = { ...seatView(state, core.options, job.seat) }
      snapshot.acceptedNewRiichi = state.players[from].riichiAt !== undefined
      snapshot.active = state.players.flatMap(({ ippatsu, riichiAt }, seat) =>
        seat !== job.seat && ippatsu && riichiAt !== undefined ? [seat] : [],
      )
      snapshot.claims = claimOptions(
        state,
        { ...core.options, claims: true, calls: true, wins: true },
        job.seat,
        offer.tile,
        from,
      )
    },
  )
  const { active, claims, view } = snapshot
  if (!active || !claims || !view || (offer.riichi && !snapshot.acceptedNewRiichi)) {
    return { supported: false, reason: 'unreplayable-offer' } as const
  }
  if (claims.some(({ kind }) => kind === 'ron'))
    return { supported: false, reason: 'caller-can-ron' } as const
  const calls: Call[] = claims.flatMap(({ kind, from: tiles }) =>
    kind === 'chi' || kind === 'pon' ? [{ kind, from: tiles }] : [],
  )
  if (calls.length === 0) return { supported: false, reason: 'no-legal-chi-or-pon' } as const

  // Recorded precedence labels are retrospective, not a claim that hidden opponents
  // would make or forgo these reactions under a different policy.
  const reaction = job.round.log.slice(job.at + 1).find((e) => e.kind !== 'pass')
  if (reaction?.kind === 'win' && reaction.from === from) {
    return { supported: false, reason: 'recorded-ron-preempts-call' } as const
  }
  const competingObservedCall =
    reaction?.kind === 'call' && reaction.from === from && reaction.seat !== job.seat
      ? reaction.seat
      : null
  const wallLeft = round.liveWall.length
  const pass = ippatsuClaimClock(from, job.seat, wallLeft, active, false)
  const awardedCall = ippatsuClaimClock(from, job.seat, wallLeft, active, true)
  // Losing ippatsu does not switch off a wait. Keep the existing payer-specific immediate
  // ron probabilities as a separate diagnostic, without inventing a new conditional score.
  const owedCuts = calls.flatMap((call) => {
    const after = hypotheticalChiPonView(view, from, offer.tile, call)
    const cuts = after.concealed.filter(
      ({ id, red }, i, tiles) =>
        !after.forbiddenDiscards?.includes(id) &&
        i === tiles.findIndex((tile) => tile.id === id && tile.red === red),
    )
    const risks = heuristicDiscardRisksByTile(after, [...new Set(cuts.map(({ id }) => id))])
    return cuts.map((tile) => {
      const opponents = (risks.get(tile.id) ?? []).map(({ seat, probability }) => ({
        seat,
        probability,
      }))
      return {
        call,
        tile,
        opponents,
        immediateRonProbability: opponents.reduce((sum, { probability }) => sum + probability, 0),
      }
    })
  })

  const winAt = job.round.log.findIndex(
    (e, i) => i > job.at && e.kind === 'win' && active.includes(e.seat),
  )
  const observedFinish = winAt >= 0 ? replayTo(job.round, job.rules, winAt + 1) : undefined
  const win = observedFinish?.round.win
  const observedMargin =
    win && observedFinish ? priceSameFinish(win, observedFinish, job.seat, format) : null
  return {
    supported: true,
    from,
    caller: job.seat,
    activeSeats: active,
    wallLeft,
    calls,
    owedCuts,
    pass,
    awardedCall,
    competingObservedCall,
    /** Null is unmeasured, not zero probability or a zero effect. */
    observedMargin,
  } as const
}

function priceSameFinish(
  win: WinRecord,
  finish: ReturnType<typeof replayTo>,
  caller: number,
  format: MatchFormat,
): SameFinishMargin | null {
  if (!win.ctx.ippatsu) return null
  const { round, options } = finish
  const context = {
    concealed: win.concealed,
    melds: win.melds,
    doraIndicators: win.doraIndicators,
    uraIndicators: win.uraIndicators,
    kita: win.kita,
    rules: {
      sanma: false,
      honba: round.match.honba,
      kiriageMangan: options.kiriageMangan ?? false,
    },
  }
  const observed = scoreHand({ ...context, ctx: win.ctx })
  const without = scoreHand({ ...context, ctx: { ...win.ctx, ippatsu: false } })
  if (!observed || !without || observed.payments.total !== win.score.payments.total) return null
  const project = placementProjector(seatView(round, options, caller), HOUOU)
  const settle = (payments: typeof observed.payments) =>
    settleRound(
      round.match,
      { ended: 'win', win: { seat: win.seat, from: win.from, payments } },
      { sanma: false, format },
    )
  const withYaku = settle(observed.payments)
  const withoutYaku = settle(without.payments)
  const utility = ({ match, over }: typeof withYaku) =>
    over
      ? resultPoints(match.points[caller], ranks(match.points)[caller], false)
      : project(match.points)
  const deltas = withYaku.match.points.map((p, seat) => p - withoutYaku.match.points[seat])
  return {
    winner: win.seat,
    ...(win.from !== undefined && { from: win.from }),
    deltas,
    callerPointsAvoided: withoutYaku.match.points[caller] - withYaku.match.points[caller],
    callerPlacementDelta: utility(withoutYaku) - utility(withYaku),
  }
}
