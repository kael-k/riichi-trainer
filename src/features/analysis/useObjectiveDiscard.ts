import { useLayoutEffect, useRef, useState } from 'react'
import { isManual } from '../../core/round'
import { discardAnalysisSnapshotOf, type TableCore } from '../../core/table'
import type { ParsedTile } from '../../core/tiles'
import { requestDiscardAnalysis } from './discardAnalysisClient'
import {
  gradeObjective,
  unavailable,
  type ObjectiveResult,
  type TrainerObjective,
} from './trainerObjectives'

/** Price the selected turn once, before dispatch. An old reply must never play a tile on a
 * replacement board, even if the very same wall, seat, and log length are restored by Undo. */
export function useObjectiveDiscard(
  core: TableCore | undefined,
  mode: TrainerObjective | undefined,
  boardKey: unknown,
  epoch: number,
  isCurrent: (candidate: TableCore) => boolean,
) {
  const job = useRef<symbol | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  useLayoutEffect(() => {
    setBusy(false)
    return () => {
      job.current = undefined
    }
  }, [core, mode, boardKey, epoch])
  function choose(seat: number, tile: ParsedTile, commit: (grade: ObjectiveResult) => void) {
    if (!core || !mode || job.current) return
    const snapshot = discardAnalysisSnapshotOf(core, seat)
    if (
      !snapshot ||
      !snapshot.view.concealed.some((t) => t.id === tile.id && t.red === tile.red) ||
      snapshot.view.forbiddenDiscards?.includes(tile.id)
    )
      return
    const length = core.round.log.length
    const n = snapshot.view.players.length
    const threats = Array.from({ length: n - 1 }, (_, i) => (seat + i + 1) % n).filter(
      (i) => snapshot.view.players[i].riichi,
    )
    const token = Symbol()
    job.current = token
    setBusy(true)
    const done = (result: ObjectiveResult) => {
      if (job.current !== token) return
      job.current = undefined
      setBusy(false)
      if (
        isCurrent(core) &&
        core.round.log.length === length &&
        core.round.seat === seat &&
        isManual(core.round, seat) &&
        !core.round.ended &&
        !core.round.claim
      )
        commit(result)
    }
    void requestDiscardAnalysis(snapshot)
      .then((analysis) => gradeObjective(analysis, tile, mode, threats))
      .catch(() => unavailable(mode, snapshot.view.sanma))
      .then(done)
  }
  return { busy, choose }
}
