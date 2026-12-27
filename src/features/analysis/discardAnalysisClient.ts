import {
  analyzeDiscardSnapshot,
  captureDiscardAnalysis,
  type DiscardAnalysisSnapshot,
  type DiscardAnalysis,
} from '../../core/discardAnalysis'

type Reply = { id: number; analysis: DiscardAnalysis } | { id: number; error: string }
const cache = () => ({
  requested: new WeakMap<DiscardAnalysisSnapshot, Promise<DiscardAnalysis>>(),
  answered: new WeakMap<DiscardAnalysisSnapshot, DiscardAnalysis>(),
})
const evidence = cache(),
  withPush = cache()
let worker: Worker | undefined
let nextId = 0
const pending = new Map<
  number,
  { resolve: (analysis: DiscardAnalysis) => void; reject: (error: Error) => void }
>()

function startWorker(): Worker {
  const w = new Worker(new URL('./discardAnalysis.worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = ({ data }: MessageEvent<Reply>) => {
    const job = pending.get(data.id)
    pending.delete(data.id)
    if ('error' in data) job?.reject(new Error(data.error))
    else job?.resolve(data.analysis)
  }
  w.onerror = () => {
    for (const job of pending.values()) job.reject(new Error('discard analysis worker failed'))
    pending.clear()
    w.terminate()
    worker = undefined
  }
  return w
}

/**
 * Each captured pre-action snapshot gets one asynchronous analysis. A repeated request
 * for the same snapshot shares the same promise, and failed jobs may be retried.
 * On browsers, analysis runs off the main thread; non-browser/test runtimes have
 * the same core calculation via a deliberately asynchronous fallback.
 */
export function requestDiscardAnalysis(
  snapshot: DiscardAnalysisSnapshot,
  includeMatchPush = false,
): Promise<DiscardAnalysis> {
  const { requested, answered } = includeMatchPush ? withPush : evidence
  let request = requested.get(snapshot)
  if (request) return request
  // Defensive projection again before queuing, even for a caller-supplied extended snapshot.
  const owned = captureDiscardAnalysis(snapshot.view)
  request = new Promise<DiscardAnalysis>((resolve, reject) => {
    if (typeof Worker === 'undefined') {
      setTimeout(() => {
        try {
          resolve(analyzeDiscardSnapshot(owned, includeMatchPush))
        } catch (error) {
          reject(error)
        }
      }, 0)
    } else {
      worker ??= startWorker()
      const id = nextId++
      pending.set(id, { resolve, reject })
      try {
        worker.postMessage({ id, snapshot: owned, includeMatchPush })
      } catch (error) {
        pending.delete(id)
        reject(error)
      }
    }
  })
  requested.set(snapshot, request)
  request.then(
    (result) => answered.set(snapshot, result),
    () => requested.delete(snapshot),
  )
  return request
}

export function settledDiscardAnalysis(
  snapshot: DiscardAnalysisSnapshot,
  includeMatchPush = false,
): DiscardAnalysis | undefined {
  return (includeMatchPush ? withPush : evidence).answered.get(snapshot)
}
