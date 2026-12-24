import type { DiscardAnalysisSnapshot } from '../../core/discardAnalysis'
import { isManual } from '../../core/round'
import { discardAnalysisSnapshotOf, type TableCore } from '../../core/table'
import { inTileSet, type ParsedTile, type TileId } from '../../core/tiles'
import type { DiscardEv } from '../../core/ev'

const sameTile = (a: ParsedTile, b: ParsedTile) => a.id === b.id && a.red === b.red

/** Only retain a snapshot for a legal choice supplied by the learner. Drawn/locked and red
 * identity follow the same constraints as the comparison itself, not a kind-only grade. */
export function captureManualDiscard(core: TableCore, seat: number, tile: ParsedTile) {
  if (!isManual(core.round, seat)) return null
  const snapshot = discardAnalysisSnapshotOf(core, seat)
  if (!snapshot) return null
  return legalKindVariants(snapshot, [tile.id]).some((t) => sameTile(t, tile)) ? snapshot : null
}

/** Old grading systems rank by kind. Map their best kinds to actual legal physical variants;
 * don't manufacture a plain five, rank a forbidden discard, or conflate near-band acceptance
 * with a true tie. This is only an annotation, never a new grading pass. */
export function legalKindVariants(snapshot: DiscardAnalysisSnapshot, kinds: readonly TileId[]) {
  const { view } = snapshot
  const tiles = view.riichi ? (view.drawn ? [view.drawn] : []) : view.concealed
  return tiles
    .filter(
      (tile, i) =>
        kinds.includes(tile.id) &&
        inTileSet(tile.id, view.sanma) &&
        !view.forbiddenDiscards?.includes(tile.id) &&
        tiles.findIndex((t) => sameTile(t, tile)) === i,
    )
    .map(({ id, red }) => ({ id, red }))
}

export function bestEvKinds(ranking: DiscardEv[]): TileId[] {
  const best = ranking[0]?.ev
  return ranking.filter((entry) => entry.ev === best).map((entry) => entry.tile)
}

/** These are the existing kind-level points, not a new score computed by the comparison. */
export function legacyScores(snapshot: DiscardAnalysisSnapshot, ranking: DiscardEv[]) {
  return ranking.flatMap(({ tile, ev }) =>
    legalKindVariants(snapshot, [tile]).map((variant) => ({ tile: variant, ev })),
  )
}

export function declaredThreats(snapshot: DiscardAnalysisSnapshot) {
  const { seat, players } = snapshot.view
  return Array.from(
    { length: players.length - 1 },
    (_, i) => (seat + i + 1) % players.length,
  ).filter((i) => players[i].riichi)
}

/** An action may be rejected, and the reports for a paced turn can be delayed. Associate
 * comparison with an actual matching discard event, not the next action on whichever board
 * happens to be on screen. Snapshots are owned public projections; core is only a transient
 * identity guard and is never transferred to the log or worker. */
export interface TrainerDiscard {
  core: TableCore
  length: number
  tile: ParsedTile
  snapshot: DiscardAnalysisSnapshot
}
export function selectedDiscard(
  core: TableCore,
  tile: ParsedTile,
  snapshot: DiscardAnalysisSnapshot,
): TrainerDiscard {
  return { core, length: core.round.log.length, tile: { id: tile.id, red: tile.red }, snapshot }
}
export function comparisonSnapshot(
  selection: TrainerDiscard | undefined,
  core: TableCore,
  length: number,
  tile: ParsedTile,
) {
  return selection &&
    selection.core === core &&
    selection.length === length &&
    sameTile(selection.tile, tile)
    ? selection.snapshot
    : undefined
}
