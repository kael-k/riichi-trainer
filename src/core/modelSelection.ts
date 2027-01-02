import type { SeatView } from './algorithm'
import type { SeatAlgorithm } from './policy'
import type { Goal } from './learnedPolicy'
import { inspectPilot, policyScores } from './learnedPolicy'
import { learnedFeatures, learnedPosition } from './learnedFeatures'
import balanced from '../../ml/pilot/model.json' with { type: 'json' }
import specialists from '../../ml/pilot/specialists/specialists.json' with { type: 'json' }
import type { ParsedTile } from './tiles'

export type LearnedModel = Goal
export type ModelSelection = 'classic' | 'heuristic' | LearnedModel
export const MODELS: readonly ModelSelection[] = [
  'balanced',
  'avoid-last',
  'play-for-first',
  'heuristic',
  'classic',
]
export const DEFAULT_MODEL: ModelSelection = 'balanced'
export function isLearnedModel(model: unknown): model is LearnedModel {
  return model === 'balanced' || model === 'avoid-last' || model === 'play-for-first'
}
export function isModelSelection(model: unknown): model is ModelSelection {
  return typeof model === 'string' && MODELS.includes(model as ModelSelection)
}
export function modelAlgorithm(
  model?: ModelSelection,
  classic: SeatAlgorithm = 'efficiency',
): SeatAlgorithm {
  return isLearnedModel(model) ? model : model === 'heuristic' ? 'ev' : classic
}
export function learnedReview(view: SeatView, goal: Goal) {
  return inspectPilot(view, balanced, specialists, goal)
}
/** Fast action-only path. It never maximizes the observational outcome heads. */
export function learnedDiscard(view: SeatView, goal: Goal): ParsedTile | null {
  const p = learnedPosition(view)
  if (!p) return null
  const f = learnedFeatures(p)
  const q = policyScores(f, balanced.heads.policy, specialists, goal)
  const v = f[q.indexOf(Math.max(...q))]?.tile
  if (v === undefined) return null
  return { id: v < 34 ? v : 4 + 9 * (v - 34), red: v >= 34 }
}
