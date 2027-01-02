import type { DiscardAnalysisSnapshot, DiscardEvidence } from '../../core/discardAnalysis'
import type { ParsedTile } from '../../core/tiles'
import type { MatchLogRating } from '../settings/settingsStore'
import {
  compareRanks,
  objectiveRank,
  objectiveMetric,
  type TrainerObjective,
} from './trainerObjectives'

/** A released decision, not a pointer into the current board. Grading metadata is captured
 * with its original policy; sorting a review must never change what the trainer graded. */
export interface DiscardComparison {
  snapshot: DiscardAnalysisSnapshot
  tile: ParsedTile
  mode:
    | TrainerObjective
    | 'classicEfficiency'
    | 'classicDefense'
    | 'wholeHandFold'
    | 'legacyOffense'
    | 'match'
  bestTiles?: ParsedTile[]
  legacyScores?: { tile: ParsedTile; ev: number }[]
  safetyRanks?: { tile: number; rank: number }[]
  solo?: boolean
  /** Fixed declared-riichi cohort for Folding; undefined means the full table. */
  threats?: number[]
  learnedReferenceGrading?: boolean
  learnedReference?: NonNullable<
    ReturnType<typeof import('../../core/modelSelection').learnedReview>
  >
  /** Exact released learned-defense grade inputs, not re-estimated on later review. */
  learnedDefense?: {
    model: 'balanced' | 'avoid-last' | 'play-for-first'
    rows: { tile: ParsedTile; risk: number; loss: number }[]
  }
}

export const sameVariant = (a: ParsedTile, b: ParsedTile) => a.id === b.id && a.red === b.red
export function comparisonDefense(c: DiscardEvidence, d: DiscardComparison, seat?: number) {
  if (seat !== undefined && d.mode === 'match') {
    const opponent = c.opponents.find((o) => o.seat === seat)
    const risk = opponent?.modeledLegalRonRisk.value ?? null
    const conditional =
      risk !== null && risk > 0 ? (opponent?.conditionalPointsLost.value ?? null) : null
    // A single named opponent in isolation, not their attributed share of a full-table price.
    return {
      risk,
      conditional,
      loss: risk === 0 ? 0 : risk === null || conditional === null ? null : risk * conditional,
      scope: 'opponent',
    } as const
  }
  const solo = d.solo || d.snapshot.view.players.length === 1
  const scope = solo ? 'solo' : d.threats !== undefined ? 'riichi' : 'all'
  const risk = solo
    ? null
    : d.threats !== undefined
      ? (objectiveMetric(c, 'risk', d.threats)?.rank[0] ?? null)
      : c.defense.anyRonRisk.value
  const loss = solo
    ? null
    : d.threats !== undefined
      ? (objectiveMetric(c, 'loss', d.threats)?.rank[0] ?? null)
      : c.defense.immediateExpectedLoss.value
  return {
    risk,
    loss,
    conditional: risk !== null && risk > 0 && loss !== null ? loss / risk : null,
    scope,
  } as const
}

export const metrics = [
  'shanten',
  'ukeire',
  'speed',
  'win',
  'gain',
  'value',
  'ordinaryProgress',
  'risk',
  'cost',
  'defense',
  'grade',
  'push',
] as const
export type Metric = (typeof metrics)[number]
export type Sort = Metric | 'tile' | 'objective'
export type Perspective = 'overview' | 'offense' | 'defense'
export function comparisonValues(
  c: DiscardEvidence,
  d: DiscardComparison,
  pushScores?: ReadonlyArray<{ tile: ParsedTile; ev: number }>,
  defenseSeat?: number,
): Record<Metric, number | null> {
  const { risk, loss, conditional } = comparisonDefense(c, d, defenseSeat)
  return {
    push: pushScores?.find((s) => sameVariant(c.tile, s.tile))?.ev ?? null,
    shanten: c.shanten,
    ukeire: c.ukeireCount,
    speed: c.speed.tenpai,
    win: c.offense.selfDrawWinByHorizon.value,
    gain: c.offense.expectedGain.value,
    value: c.offense.pointsIfWin.value,
    ordinaryProgress: c.offense.ordinaryAlternative?.twoDrawProgress.value ?? null,
    risk,
    cost: conditional,
    defense: loss === null ? null : -loss,
    grade: d.legacyScores?.find((e) => sameVariant(e.tile, c.tile))?.ev ?? null,
  }
}

export interface ComparisonRow {
  candidate: DiscardEvidence
  values: Record<Metric, number | null>
  chosen: boolean
  best: boolean
  rank: number[] | null
}
export const defaultSort = (mode: DiscardComparison['mode'], rating?: MatchLogRating): Sort =>
  mode === 'match' && rating !== 'efficiency' ? 'push' : 'objective'

function gradingRank(c: DiscardEvidence, d: DiscardComparison, v: Record<Metric, number | null>) {
  switch (d.mode) {
    case 'match': // 'objective' in Match means raw tile efficiency; no grade or new leader.
    case 'classicEfficiency':
      return [c.shanten, -c.ukeireCount]
    case 'wholeHandFold':
    case 'legacyOffense':
      return v.grade === null ? null : [-v.grade]
    case 'classicDefense': {
      const rank = d.safetyRanks?.find((r) => r.tile === c.tile.id)?.rank
      return rank === undefined ? null : [rank]
    }
    default: {
      const metric = objectiveMetric(c, d.mode, d.threats ?? [])
      return metric && metric.rank.every(Number.isFinite) ? objectiveRank(metric, d.mode) : null
    }
  }
}
export function comparisonRows(
  cs: DiscardEvidence[],
  d: DiscardComparison,
  pushScores?: ReadonlyArray<{ tile: ParsedTile; ev: number }>,
  defenseSeat?: number,
): ComparisonRow[] {
  return cs.map((candidate) => {
    const values = comparisonValues(candidate, d, pushScores, defenseSeat)
    return {
      candidate,
      values,
      rank: gradingRank(candidate, d, values),
      chosen: sameVariant(candidate.tile, d.tile),
      best: d.bestTiles?.some((tile) => sameVariant(tile, candidate.tile)) ?? false,
    }
  })
}
export const lowerFirst = (sort: Sort) => ['tile', 'risk', 'cost', 'shanten'].includes(sort)
export function sortedRows(rows: ComparisonRow[], sort: Sort, reversed: boolean): ComparisonRow[] {
  const sign = reversed ? -1 : 1
  const tileOrder = (a: ComparisonRow, b: ComparisonRow) =>
    a.candidate.tile.id - b.candidate.tile.id ||
    Number(a.candidate.tile.red) - Number(b.candidate.tile.red)
  return [...rows].sort((a, b) => {
    if (sort === 'tile') return sign * tileOrder(a, b)
    if (sort === 'objective') {
      if (a.rank === null || b.rank === null)
        return Number(a.rank === null) - Number(b.rank === null) || tileOrder(a, b)
      return sign * compareRanks(a.rank, b.rank) || tileOrder(a, b)
    }
    const av = a.values[sort],
      bv = b.values[sort]
    if (av === null || bv === null)
      return Number(av === null) - Number(bv === null) || tileOrder(a, b)
    return sign * (lowerFirst(sort) ? av - bv : bv - av) || tileOrder(a, b)
  })
}
