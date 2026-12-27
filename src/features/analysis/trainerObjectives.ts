import type {
  DiscardAnalysis,
  DiscardEvidence,
  EvidenceNumber,
  OpponentDefenseEvidence,
} from '../../core/discardAnalysis'
import { tileCode, type ParsedTile } from '../../core/tiles'
import type { LogEntry } from '../../store/log'

export type EfficiencyObjective = 'speed' | 'offense'
export type DefenseObjective = 'risk' | 'loss'
export type TrainerObjective = EfficiencyObjective | DefenseObjective

interface Metric {
  // Lower is better; speed compares in order, never mixes points, probabilities and counts.
  rank: number[]
  draws: number
}
export function objectiveMetric(
  c: DiscardEvidence,
  mode: TrainerObjective,
  threats: number[],
): Metric | null {
  if (mode === 'speed')
    return { rank: [c.shanten, -c.ukeireCount, -c.speed.tenpai], draws: c.speed.ownDraws }
  if (mode === 'offense') {
    const gain = c.offense.expectedGain.value
    return gain === null ? null : { rank: [-gain], draws: c.offense.horizonOwnDraws }
  }
  // Folding's question concerns *declared riichi threats*, not an unsupported claim of
  // table-wide safety. Apply the evidence contract's own settlement rule to this fixed
  // cohort (seats supplied clockwise after the discarder), not shares diluted by bystanders.
  const priority = String(c.defense.settlement) === 'independent-seat-order-first-ron'
  if (!threats.length) return null
  let safe = 1,
    sum = 0,
    weighted = 0,
    priorityLoss = 0
  for (const seat of threats) {
    const row = c.opponents.find((r) => r.seat === seat)
    // Version 1's historical response named only wait risk. Newer evidence can explicitly
    // leave legal risk unknown; in that case do NOT substitute structural wait probability.
    const legal = (
      row as (OpponentDefenseEvidence & { modeledLegalRonRisk?: EvidenceNumber }) | undefined
    )?.modeledLegalRonRisk
    const risk = legal === undefined ? row?.rawRonRisk.value : legal.value
    if (risk == null) return null
    sum += risk
    if (mode === 'loss' && risk > 0) {
      const cost = row?.conditionalPointsLost.value
      if (cost == null) return null
      weighted += risk * cost
      priorityLoss += safe * risk * cost
    }
    safe *= 1 - risk
  }
  const union = 1 - safe
  return {
    rank: [
      mode === 'risk' ? union : priority ? priorityLoss : sum > 0 ? (union * weighted) / sum : 0,
    ],
    draws: 0,
  }
}

export interface ObjectiveResult {
  mode: TrainerObjective
  status: 'best' | 'better' | 'ungraded'
  bestTiles: ParsedTile[]
  detail?: { key: string; params: Record<string, unknown> }
  provisional: boolean
}
export function unavailable(mode: TrainerObjective, sanma: boolean): ObjectiveResult {
  return { mode, status: 'ungraded', bestTiles: [], provisional: sanma }
}

/** Compare the same precision learners see in the feedback (0.01 percentage point or point).
 * No point band is ever applied to a probability, and integer counts remain exact. */
export function objectiveRank(m: Metric, mode: TrainerObjective): number[] {
  const scale = mode === 'offense' || mode === 'loss' ? 100 : 10000
  return m.rank.map((v) => Math.sign(v) * Math.round(Math.abs(v) * scale))
}
export function compareRanks(a: readonly number[], b: readonly number[]) {
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i]
    if (d !== 0) return d
  }
  return 0
}

export function gradeObjective(
  analysis: DiscardAnalysis,
  tile: ParsedTile,
  mode: TrainerObjective,
  threats: number[],
): ObjectiveResult {
  const base = unavailable(mode, analysis.ruleset === 'sanma')
  const rows = analysis.candidates.map((c) => ({ c, m: objectiveMetric(c, mode, threats) }))
  const mine = rows.find(({ c }) => c.tile.id === tile.id && c.tile.red === tile.red)?.m
  if (!mine) return base
  const known = rows.flatMap(({ c, m }) => (m && m.rank.every(Number.isFinite) ? [{ c, m }] : []))
  if (!known.length || !mine.rank.every(Number.isFinite)) return base
  const compare = (a: Metric, b: Metric) =>
    compareRanks(objectiveRank(a, mode), objectiveRank(b, mode))
  const best = known.reduce((a, b) => (compare(a.m, b.m) <= 0 ? a : b)).m
  // If an unpriced alternative might beat the best known tile, do not label a winner.
  // Likewise don't score a distant unpriced hand as zero points. Only a proven floor
  // (zero immediate danger/loss) can certify best without a complete ranking.
  if (
    known.length !== rows.length &&
    !((mode === 'loss' || mode === 'risk') && best.rank[0] === 0 && mine.rank[0] === 0)
  )
    return base
  const bestTiles = known.filter(({ m }) => compare(m, best) === 0).map(({ c }) => c.tile)
  const display = (v: number) =>
    mode === 'risk' || mode === 'speed'
      ? Number((Math.abs(v) * 100).toFixed(2))
      : Number(Math.abs(v).toFixed(2))
  const params = {
    yours: display(mine.rank.at(-1)!),
    best: display(best.rank.at(-1)!),
    draws: mine.draws,
    ...(mode === 'speed'
      ? {
          shanten: mine.rank[0],
          ukeire: -mine.rank[1],
          bestShanten: best.rank[0],
          bestUkeire: -best.rank[1],
        }
      : {}),
    threats: threats.length,
  }
  return {
    ...base,
    status: compare(mine, best) === 0 ? 'best' : 'better',
    bestTiles,
    detail: { key: 'objective.metric.' + mode, params },
  }
}

export function objectiveLog(
  g: ObjectiveResult,
  turn: number,
  tile: ParsedTile,
): Omit<LogEntry, 'id'> {
  const params = { turn, tile: tileCode(tile.id, tile.red) }
  return {
    key: 'objective.log.' + g.status,
    params,
    severity: g.status === 'ungraded' ? undefined : g.status === 'best' ? 'ok' : 'error',
    detail: [
      { key: 'objective.help.' + g.mode },
      ...(g.detail ? [g.detail] : []),
      ...(g.bestTiles.length ? [{ key: 'objective.bestTiles', tiles: g.bestTiles }] : []),
      ...(g.provisional ? [{ key: 'seats.evSanmaProvisional' }] : []),
    ],
  }
}
