import type { learnedReview } from '../../core/modelSelection'
import type { DiscardComparison } from './comparison'

export type Review = NonNullable<ReturnType<typeof learnedReview>>
export type Action = Review['actions'][number]
export const learnedTile = (variant: number) => ({
  id: variant < 34 ? variant : 4 + 9 * (variant - 34),
  red: variant >= 34,
})
export const recommended = (actions: Action[]) =>
  actions.reduce((best, a) =>
    a.policy > best.policy || (a.policy === best.policy && a.tile < best.tile) ? a : best,
  )
export function learnedChosen(review: Review, comparison: DiscardComparison) {
  return review.actions.find((a) => {
    const tile = learnedTile(a.tile)
    return tile.id === comparison.tile.id && tile.red === comparison.tile.red
  })
}
