import type { SeatView } from './algorithm'
import { foldEv, rankDiscards, type DiscardEv, type EvObjective } from './ev'
import { HOUOU } from './evModel'
import { tileCount } from './hand'
import type { MatchFormat } from './match'
import { hasLiveTileForMeld, kanOptions } from './policy'
import { DEFAULT_EXACT_MAX_SHANTEN } from './probability'
import { canDeclareKyuushu, seatView } from './round'
import { shanten } from './shanten'
import { replayTo, type StatsJob } from './table'
import { NUM_TILE_TYPES, type TileId } from './tiles'
import { fullWallSize, TILES_PER_KIND, validateWall } from './wall'

type Unsupported =
  | 'not-a-recorded-discard'
  | 'not-yonma'
  | 'invalid-full-wall'
  | 'not-an-owed-discard'
  | 'not-a-discard-only-decision'
  | 'inconsistent-public-tiles'
  | 'illegal-discard'
  | 'no-mixed-depth-candidates'
  | 'candidate-beyond-reference-depth'
  | 'candidate-set-changed'
  | 'incomparable-estimates'

interface AuditDecision {
  branch: 'push' | 'fold'
  tile: TileId
  ev: number
}

export type HeuristicDepthAudit =
  | { supported: false; reason: Unsupported }
  | {
      supported: true
      phase: 'draw' | 'after-call'
      objective: EvObjective
      depths: { baseline: number; reference: number }
      /** The common live shortlist, not every legal held kind. */
      candidateTiles: TileId[]
      rows: {
        tile: TileId
        shanten: number
        baseline: DiscardEv
        reference: DiscardEv
      }[]
      fold: DiscardEv
      baseline: AuditDecision
      reference: AuditDecision
      /** Highest available value for the played kind, not the human's inferred intent. */
      recorded: { tile: TileId; baselineEv: number | null; referenceEv: number | null }
      /** Loss under depth 3 of the live branch AND tile, not proof of multiplayer loss. */
      referenceRegret: number
    }

function unsupported(reason: Unsupported): HeuristicDepthAudit {
  return { supported: false, reason }
}

/** Research-only replay entry point. A short wall must never trigger random completion. */
export function heuristicDepthAuditOf(
  job: StatsJob,
  options: { format?: MatchFormat } = {},
): HeuristicDepthAudit {
  const entry = job.round.log[job.at]
  if (entry?.kind !== 'discard') return unsupported('not-a-recorded-discard')
  if (job.rules.sanma) return unsupported('not-yonma')
  if (
    job.round.wall.length !== fullWallSize(false) ||
    job.round.wall.some(
      ({ id, red }) =>
        !Number.isInteger(id) || id < 0 || id >= NUM_TILE_TYPES || (red && !job.rules.aka),
    ) ||
    validateWall(job.round.wall, 4, false)
  )
    return unsupported('invalid-full-wall')
  if (entry.riichi) return unsupported('not-a-discard-only-decision')
  const core = replayTo(job.round, job.rules, job.at)
  const round = core.round
  if (round.ended || round.log.length !== job.at || round.seat !== entry.seat)
    return unsupported('not-an-owed-discard')
  if (canDeclareKyuushu(round, core.options, entry.seat))
    return unsupported('not-a-discard-only-decision')
  if (round.claim) return unsupported('not-an-owed-discard')
  core.options.format = options.format ?? 'hanchan'
  const view = seatView(round, core.options, entry.seat)
  if (!view.concealed.some(({ id, red }) => id === entry.tile.id && red === entry.tile.red))
    return unsupported('illegal-discard')
  return auditHeuristicDepth(view, entry.tile.id, job.hououObjective ?? 'placement')
}

/** Change only the offensive depth cap, not the information set, risk or fold branch. */
export function auditHeuristicDepth(
  view: SeatView,
  played: TileId,
  objective: EvObjective = 'placement',
): HeuristicDepthAudit {
  if (view.sanma || view.players.length !== 4) return unsupported('not-yonma')
  if (tileCount(view.hand) !== 14) return unsupported('not-an-owed-discard')
  const lastMeld = view.melds.at(-1)
  if (
    !view.drawn &&
    (view.preCallShanten === undefined || (lastMeld?.kind !== 'chi' && lastMeld?.kind !== 'pon'))
  )
    return unsupported('not-an-owed-discard')
  const seen = view.seen
  const own = new Uint8Array(NUM_TILE_TYPES)
  for (const { id } of view.concealed) {
    if (!Number.isInteger(id) || id < 0 || id >= NUM_TILE_TYPES)
      return unsupported('inconsistent-public-tiles')
    own[id]++
  }
  if (
    seen.length !== NUM_TILE_TYPES ||
    view.hand.counts.length !== NUM_TILE_TYPES ||
    view.hand.melds !== view.melds.length ||
    !Number.isInteger(view.wallLeft) ||
    view.wallLeft < 0 ||
    view.wallLeft > 70 ||
    !Number.isInteger(view.seat) ||
    view.seat < 0 ||
    view.seat >= 4 ||
    (view.drawn &&
      !view.concealed.some(({ id, red }) => id === view.drawn!.id && red === view.drawn!.red)) ||
    own.some((n, id) => n !== view.hand.counts[id] || n > seen[id] || seen[id] > TILES_PER_KIND)
  )
    return unsupported('inconsistent-public-tiles')
  if (
    view.riichi ||
    view.fourWindsDiscard !== undefined ||
    (view.drawn &&
      hasLiveTileForMeld(view.wallLeft) &&
      kanOptions(view.hand, view.melds, view.calledKan).length > 0) ||
    shanten(view.hand) <= 0
  )
    return unsupported('not-a-discard-only-decision')
  const legal = [...view.hand.counts].flatMap((count, id) =>
    count > 0 && !view.forbiddenDiscards?.includes(id) ? [id] : [],
  )
  if (!legal.includes(played)) return unsupported('illegal-discard')
  const distances = new Map(
    legal.map((tile) => {
      const counts = view.hand.counts.slice()
      counts[tile]--
      return [tile, shanten({ ...view.hand, counts })]
    }),
  )
  const depth = DEFAULT_EXACT_MAX_SHANTEN
  if (![...distances.values()].includes(depth) || ![...distances.values()].includes(depth + 1))
    return unsupported('no-mixed-depth-candidates')
  const opts = { model: HOUOU, objective }
  const baseline = rankDiscards(view, { ...opts, maxShanten: depth })
  const candidateTiles = baseline.map(({ tile }) => tile).sort((a, b) => a - b)
  const candidateDistances = candidateTiles.map((tile) => distances.get(tile)!)
  if (!candidateDistances.includes(depth) || !candidateDistances.includes(depth + 1))
    return unsupported('no-mixed-depth-candidates')
  if (candidateDistances.some((s) => s > depth + 1))
    return unsupported('candidate-beyond-reference-depth')
  const deeper = rankDiscards(view, { ...opts, maxShanten: depth + 1 })
  const byTile = new Map(deeper.map((row) => [row.tile, row]))
  if (byTile.size !== candidateTiles.length || candidateTiles.some((tile) => !byTile.has(tile)))
    return unsupported('candidate-set-changed')
  const rows = candidateTiles.map((tile) => ({
    tile,
    shanten: distances.get(tile)!,
    baseline: baseline.find((row) => row.tile === tile)!,
    reference: byTile.get(tile)!,
  }))
  if (
    rows.some(
      (row) =>
        !row.baseline.outlook ||
        !row.reference.outlook?.exact ||
        row.baseline.outlook.exact !== row.shanten <= depth ||
        row.baseline.dealIn !== row.reference.dealIn ||
        !Number.isFinite(row.baseline.ev) ||
        !Number.isFinite(row.reference.ev),
    )
  )
    return unsupported('incomparable-estimates')
  const fold = foldEv(view, opts)
  if (!Number.isFinite(fold.ev)) return unsupported('incomparable-estimates')
  const choose = (push: DiscardEv): AuditDecision =>
    push.ev >= fold.ev
      ? { branch: 'push', tile: push.tile, ev: push.ev }
      : { branch: 'fold', tile: fold.tile, ev: fold.ev }
  const baselineChoice = choose(baseline[0])
  const referenceChoice = choose(deeper[0])
  const baselineChoiceAtReference =
    baselineChoice.branch === 'fold' ? fold.ev : byTile.get(baselineChoice.tile)!.ev
  const recordedEv = (ranking: readonly DiscardEv[]) => {
    const push = ranking.find(({ tile }) => tile === played)?.ev
    return played === fold.tile ? Math.max(push ?? -Infinity, fold.ev) : (push ?? null)
  }
  return {
    supported: true,
    phase: view.drawn ? 'draw' : 'after-call',
    objective,
    depths: { baseline: depth, reference: depth + 1 },
    candidateTiles,
    rows,
    fold,
    baseline: baselineChoice,
    reference: referenceChoice,
    recorded: { tile: played, baselineEv: recordedEv(baseline), referenceEv: recordedEv(deeper) },
    referenceRegret: Math.max(0, referenceChoice.ev - baselineChoiceAtReference),
  }
}
