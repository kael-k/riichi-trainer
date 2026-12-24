import type { DiscardAnalysisSnapshot, DiscardEvidence } from '../../core/discardAnalysis'
import type { ParsedTile } from '../../core/tiles'
import { objectiveMetric, type TrainerObjective } from './trainerObjectives'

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
  solo?: boolean
  /** Fixed declared-riichi cohort for Folding; undefined means the full table. */
  threats?: number[]
}

export const sameVariant = (a: ParsedTile, b: ParsedTile) => a.id === b.id && a.red === b.red
export function comparisonDefense(c: DiscardEvidence, d: DiscardComparison) {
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
  'risk',
  'cost',
  'defense',
  'grade',
] as const
export type Metric = (typeof metrics)[number]
export type Sort = Metric | 'tile' | 'objective'
export type Perspective = 'overview' | 'offense' | 'defense'
export function comparisonValues(
  c: DiscardEvidence,
  d: DiscardComparison,
): Record<Metric, number | null> {
  const { risk, loss, conditional } = comparisonDefense(c, d)
  return {
    shanten: c.shanten,
    ukeire: c.ukeireCount,
    speed: c.speed.tenpai,
    win: c.offense.selfDrawWinByHorizon.value,
    gain: c.offense.expectedGain.value,
    value: c.offense.pointsIfWin.value,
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
}
export function comparisonRows(cs: DiscardEvidence[], d: DiscardComparison): ComparisonRow[] {
  return cs.map((candidate) => ({
    candidate,
    values: comparisonValues(candidate, d),
    chosen: sameVariant(candidate.tile, d.tile),
    best: d.bestTiles?.some((tile) => sameVariant(tile, candidate.tile)) ?? false,
  }))
}
export const lowerFirst = (sort: Sort) => ['tile', 'risk', 'cost', 'shanten'].includes(sort)
export function sortedRows(rows: ComparisonRow[], sort: Sort, reversed: boolean): ComparisonRow[] {
  const sign = reversed ? -1 : 1
  const tileOrder = (a: ComparisonRow, b: ComparisonRow) =>
    a.candidate.tile.id - b.candidate.tile.id ||
    Number(a.candidate.tile.red) - Number(b.candidate.tile.red)
  return [...rows].sort((a, b) => {
    if (sort === 'tile') return sign * tileOrder(a, b)
    if (sort === 'objective') return sign * (Number(b.best) - Number(a.best)) || tileOrder(a, b)
    const av = a.values[sort],
      bv = b.values[sort]
    if (av === null || bv === null)
      return Number(av === null) - Number(bv === null) || tileOrder(a, b)
    return sign * (lowerFirst(sort) ? av - bv : bv - av) || tileOrder(a, b)
  })
}
