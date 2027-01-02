import type { SeatView } from '../../core/algorithm'
import { isLearnedModel, learnedReview, type ModelSelection } from '../../core/modelSelection'
import { HONOR, type ParsedTile } from '../../core/tiles'

/** An educational transfer reference only. The drill never ends on others' wins and disables
 * riichi. Evaluate the *same public tiles* under a hypothetical hanchan instead of presenting
 * match outcomes as predictions about the drill. No unsupported variant gets a learned score. */
export function efficiencyReference(view: SeatView, model: ModelSelection, chosen: ParsedTile) {
  if (
    !isLearnedModel(model) ||
    view.sanma ||
    !view.aka ||
    view.kiriageMangan ||
    view.players.length !== 4 ||
    view.match.prevalentWind < HONOR ||
    view.match.prevalentWind > HONOR + 1 ||
    view.match.round < 1 ||
    view.match.round > 4 ||
    view.preCallShanten !== undefined
  )
    return undefined
  const review = learnedReview(
    {
      ...view,
      format: 'hanchan',
      riichiEnabled: true,
      calledKan: true,
      noKuikae: true,
    },
    model,
  )
  if (!review?.actions.length) return undefined
  const variant = chosen.red ? 34 + Math.floor(chosen.id / 9) : chosen.id
  if (!review.actions.some((action) => action.tile === variant)) return undefined
  const best = review.actions.reduce((a, b) => (a.policy >= b.policy ? a : b))
  const tiles = review.actions
    .filter((a) => a.policy === best.policy)
    .map((a) => ({
      id: a.tile < 34 ? a.tile : 4 + 9 * (a.tile - 34),
      red: a.tile >= 34,
    }))
  return {
    model,
    review,
    bestTiles: tiles,
    policy: best.policy,
    matches: tiles.some((t) => t.id === chosen.id && t.red === chosen.red),
  }
}

export type EfficiencyReference = NonNullable<ReturnType<typeof efficiencyReference>>
