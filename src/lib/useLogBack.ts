import { useSearchParams } from 'react-router'
import { useLog } from '../store/log'

/** Restores the most recent active decision's preceding situation, using the same URL
 *  navigation as a log row's rewind. Undone decisions stay reviewable but no longer join Undo. */
export function useLogBack() {
  const canBack = useLog((s) => s.undoTargets.length > 0)
  const undo = useLog((s) => s.undo)
  const [, setSearchParams] = useSearchParams()

  return {
    canBack,
    back: () => {
      const target = undo()
      if (target !== undefined) setSearchParams(target)
    },
  }
}
