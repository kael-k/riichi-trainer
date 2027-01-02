import type { SeatView } from '../../core/algorithm'
import { learnedReview, type ModelSelection } from '../../core/modelSelection'
import type { ParsedTile } from '../../core/tiles'
import { HONOR } from '../../core/tiles'
import { objectiveRank, type ObjectiveResult } from '../analysis/trainerObjectives'

/** Immediate ron estimates from a single-hand drill's public position. Its
 * match scores are synthetic; never use the learned placement or future win
 * forecasts here. The rules adapter transfers only the immediate source-law
 * forecast (not the trainer's simulated payment with wins disabled). */
export function learnedDefense(
  view: SeatView,
  model: ModelSelection,
  mode: 'risk' | 'loss',
  threats: number[],
  tile: ParsedTile,
) {
  if (
    view.sanma ||
    !view.aka ||
    view.kiriageMangan ||
    view.prevalentWind > HONOR + 1 ||
    !view.riichiEnabled ||
    !threats.length ||
    view.forbiddenDiscards?.length ||
    (model !== 'balanced' && model !== 'avoid-last' && model !== 'play-for-first')
  )
    return null
  const result = learnedReview(
    { ...view, format: 'hanchan', calledKan: true, noKuikae: true },
    model,
  )
  if (!result?.actions.length) return null
  const mask = threats.reduce((m, seat) => m | (1 << (((seat - view.seat + 4) % 4) - 1)), 0)
  const rows = result.actions.map((a) => ({
    tile: { id: a.tile < 34 ? a.tile : 4 + 9 * (a.tile - 34), red: a.tile >= 34 },
    risk: a.paidMasks.reduce((sum, p, i) => sum + ((i & mask) !== 0 ? p : 0), 0),
    loss: a.opponents
      .filter((o) => threats.includes(o.seat))
      .reduce((sum, o) => sum + o.dealIn * (o.loss ?? 0), 0),
  }))
  const mine = rows.find((a) => a.tile.id === tile.id && a.tile.red === tile.red)
  if (!mine || rows.some((a) => !Number.isFinite(a[mode]))) return null
  const rank = (a: (typeof rows)[number]) => objectiveRank({ rank: [a[mode]], draws: 0 }, mode)[0]
  const best = rows.reduce((a, b) => (rank(a) <= rank(b) ? a : b))
  const display = (a: (typeof rows)[number]) =>
    Number((a[mode] * (mode === 'risk' ? 100 : 1)).toFixed(2))
  const grade: ObjectiveResult = {
    mode,
    status: rank(mine) === rank(best) ? 'best' : 'better',
    provisional: false,
    bestTiles: rows.filter((a) => rank(a) === rank(best)).map((a) => a.tile),
    detail: {
      key: 'objective.metric.' + mode,
      params: { yours: display(mine), best: display(best), threats: threats.length },
    },
  }
  return { grade, rows }
}
