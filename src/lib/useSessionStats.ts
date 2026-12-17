import { useCallback, useEffect, useRef, useState } from 'react'
import { useLog } from '../store/log'

type PauseReason = 'manual' | 'logDrawer'

/** Session score and clock shared by the graded trainers (shanten, scoring, folding): how many
 *  answers were given, how many right, mean time. The unit is whatever the trainer grades — a hand
 *  for shanten and scoring, a single discard for folding. Clearing the log clears the session it
 *  recorded, so the counters reset with it. */
export function useSessionStats() {
  // stable per mount, so an unspecified seed still gets a fresh hand each page load
  const [randomSeed] = useState(() => Math.random().toString(36).slice(2))
  const [correctCount, setCorrectCount] = useState(0)
  const [totalCount, setTotalCount] = useState(0)
  const [totalTime, setTotalTime] = useState(0)
  const [totalQuality, setTotalQuality] = useState(0)
  const [paused, setPaused] = useState(false)
  const pauseReasons = useRef(new Set<PauseReason>())
  const startedAt = useRef(0)
  // total time spent paused so far on the current clock, plus (while currently paused) when the
  // current pause began — both subtracted out of `elapsedNow`, which is what makes a paused stretch
  // not count against the graded time or the displayed clock
  const pausedMs = useRef(0)
  const pauseStartedAt = useRef<number | undefined>(undefined)
  const entryCount = useLog((s) => s.entries.length)

  useEffect(() => {
    if (entryCount > 0) return
    setCorrectCount(0)
    setTotalCount(0)
    setTotalTime(0)
    setTotalQuality(0)
  }, [entryCount])

  function elapsedNow(): number {
    return (pauseStartedAt.current ?? performance.now()) - startedAt.current - pausedMs.current
  }

  // Only the first reason freezes the clock, and only removing the last resumes it. Overlapping
  // pauses are one interval: opening the drawer must not move a manual pause's start time.
  const setPauseReason = useCallback((reason: PauseReason, active: boolean) => {
    const reasons = pauseReasons.current
    const wasPaused = reasons.size > 0
    if (active) reasons.add(reason)
    else reasons.delete(reason)
    const isPaused = reasons.size > 0
    if (wasPaused === isPaused) return

    const now = performance.now()
    if (isPaused) {
      pauseStartedAt.current = now
    } else if (pauseStartedAt.current !== undefined) {
      pausedMs.current += now - pauseStartedAt.current
      pauseStartedAt.current = undefined
    }
    setPaused(isPaused)
  }, [])

  const setLogPaused = useCallback(
    (open: boolean) => setPauseReason('logDrawer', open),
    [setPauseReason],
  )

  return {
    randomSeed,
    correctCount,
    totalCount,
    /** Mean time per graded hand, in milliseconds. */
    averageTime: totalCount > 0 ? totalTime / totalCount : 0,
    /** Mean of whatever partial credit `record` was given, 0-1. Right/wrong is a coarse measure
     *  where an answer can be nearly right (a folding discard one tier off the safest is not the
     *  same mistake as throwing the most dangerous tile in hand); trainers that can say how close
     *  a choice was pass it, the rest leave it at right = 1, wrong = 0. */
    averageQuality: totalCount > 0 ? totalQuality / totalCount : 0,
    /** Restarts the hand clock. A new hand clears a manual pause, but the drawer may still be
     *  covering it (for example, after rewinding from a log row). */
    startClock: () => {
      const now = performance.now()
      pauseReasons.current.delete('manual')
      const drawerOpen = pauseReasons.current.has('logDrawer')
      startedAt.current = now
      pausedMs.current = 0
      pauseStartedAt.current = drawerOpen ? now : undefined
      setPaused(drawerOpen)
    },
    elapsedNow,
    paused,
    togglePause: () => setPauseReason('manual', !pauseReasons.current.has('manual')),
    setLogPaused,
    record: (correct: boolean, elapsed: number, quality = correct ? 1 : 0) => {
      setTotalCount((n) => n + 1)
      setTotalTime((t) => t + elapsed)
      setTotalQuality((q) => q + quality)
      if (correct) setCorrectCount((n) => n + 1)
    },
  }
}
