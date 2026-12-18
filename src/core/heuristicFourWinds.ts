import type { SeatView } from './algorithm'
import { foldEv, placementProjector, rankDiscards, type EvObjective } from './ev'
import { HOUOU } from './evModel'
import { settleRound, type MatchFormat, type Settlement } from './match'
import { seatView } from './round'
import { replayTo, type StatsJob } from './table'
import type { TileId } from './tiles'

type Unavailable =
  | 'not-a-four-player-discard'
  | 'unreplayable-discard'
  | 'abortive-draw-disabled'
  | 'no-held-fourth-wind'
  | 'no-continuing-discard'
  | 'not-a-live-match'

interface FourWindsOptions {
  format?: MatchFormat
  abortiveDraws?: boolean
  fourWindsDraw?: boolean
}

interface Threshold {
  playOn: { tile: TileId; branch: 'push' | 'fold'; estimate: number }
  /** Immediate score change only, expressed at the pre-cut model baseline. */
  abortScoreDelta: number
  /** How much additional conditional redeal value would break even with the
   * chosen play-on estimate if the fourth wind were not ronned. Not a recommendation. */
  redealEdgeToTieIfNoRon: number
}

export type HeuristicFourWinds =
  | { supported: false; reason: Unavailable }
  | {
      supported: true
      seat: number
      tile: TileId
      /** Exact outcome only if the fourth wind is unclaimed and no new bet is placed.
       * This carries the existing sticks. It says nothing about ron probability. */
      ifNoRon: Settlement
      comparison: Record<EvObjective, Threshold>
    }

const notSupported = (reason: Unavailable): HeuristicFourWinds => ({ supported: false, reason })

/**
 * Opt-in review on any recorded own discard, even when the record did not throw the
 * fourth wind. The engine's public check and settlement are exact. Opponent hands and
 * the next deal are not inputs. Compare the current heuristic's best ordinary push/fold
 * against the *known transfer* on a successful abort, in each objective's native units.
 * The remaining edge is a break-even threshold, not an estimate of either the redeal
 * or deal-in branch. We do not use this report to make a live discard decision.
 */
export function heuristicFourWindsOf(
  job: StatsJob,
  { format = 'hanchan', abortiveDraws = true, fourWindsDraw = true }: FourWindsOptions = {},
): HeuristicFourWinds {
  const action = job.round.log[job.at]
  if (job.rules.sanma || action?.kind !== 'discard') {
    return notSupported('not-a-four-player-discard')
  }
  if (!abortiveDraws || !fourWindsDraw) return notSupported('abortive-draw-disabled')

  const { round, options } = replayTo(job.round, job.rules, job.at)
  const { seat } = action
  if (
    round.ended ||
    round.claim ||
    round.seat !== seat ||
    round.log.length !== job.at ||
    !round.players[seat].drawn
  )
    return notSupported('unreplayable-discard')

  const view = seatView(round, { ...options, format, abortiveDraws, fourWindsDraw }, seat)
  const tile = view.fourWindsDiscard
  if (tile === undefined || view.hand.counts[tile] === 0) return notSupported('no-held-fourth-wind')
  if (view.riichi || view.forbiddenDiscards?.includes(tile))
    return notSupported('no-continuing-discard')

  const ifNoRon = settleRound(
    view.match,
    { ended: 'abort', abortReason: 'four-winds' },
    { format, sanma: false },
  )
  // A real ongoing deal cannot redeal after this settlement terminates the match.
  if (ifNoRon.over) return notSupported('not-a-live-match')

  // This is a counterfactual filter: the fourth wind is legal, just not a continuing cut.
  // Keep the lazy public getters on the original view and exclude it from both prices.
  const continuation = Object.create(view, {
    forbiddenDiscards: { value: [...(view.forbiddenDiscards ?? []), tile] },
  }) as SeatView
  const projector = placementProjector(view, HOUOU)
  const byPoints = priceContinuation(continuation, 'points', ifNoRon.deltas[seat])
  const byPlacement = priceContinuation(
    continuation,
    'placement',
    projector(ifNoRon.match.points) - projector(view.match.points),
  )
  if (!byPoints || !byPlacement) return notSupported('no-continuing-discard')
  return {
    supported: true,
    seat,
    tile,
    ifNoRon,
    comparison: { points: byPoints, placement: byPlacement },
  }
}

function priceContinuation(
  view: SeatView,
  objective: EvObjective,
  abortScoreDelta: number,
): Threshold | undefined {
  const opts = { model: HOUOU, objective, exhaustive: true }
  const push = rankDiscards(view, opts)[0]
  if (!push) return undefined
  const fold = foldEv(view, opts)
  const pushing = push.ev >= fold.ev
  const { tile, ev } = pushing ? push : fold
  return {
    playOn: { tile, branch: pushing ? 'push' : 'fold', estimate: ev },
    abortScoreDelta,
    redealEdgeToTieIfNoRon: ev - abortScoreDelta,
  }
}
