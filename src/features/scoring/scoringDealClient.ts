import { effectiveScoringModel, findScoringDeal, type ScoringDeal } from './scoringDeal'

/** Rich policy simulations can make a full hand expensive. Run the search in a dedicated
 * worker, not on the interactive board. Terminating an obsolete request cancels even a
 * hand that is still being played. Classic retains its original small yielding loop. */
export function requestScoringDeal(
  options: Parameters<typeof findScoringDeal>[0],
  signal: AbortSignal,
): Promise<ScoringDeal | null> {
  if (signal.aborted) return Promise.resolve(null)
  if (typeof Worker === 'undefined' || effectiveScoringModel(options) === 'classic') {
    return findScoringDeal(options, { signal })
  }
  return new Promise<ScoringDeal | null>((resolve, reject) => {
    const worker = new Worker(new URL('./scoringDeal.worker.ts', import.meta.url), {
      type: 'module',
    })
    const cleanup = () => {
      worker.terminate()
      signal.removeEventListener('abort', abort)
    }
    const abort = () => {
      cleanup()
      resolve(null)
    }
    signal.addEventListener('abort', abort, { once: true })
    worker.onmessage = ({
      data,
    }: MessageEvent<{ deal: ScoringDeal | null } | { error: string }>) => {
      cleanup()
      if ('error' in data) reject(new Error(data.error))
      else resolve(data.deal)
    }
    worker.onerror = () => {
      cleanup()
      reject(new Error('Scoring deal worker failed'))
    }
    try {
      worker.postMessage(options)
    } catch (error) {
      cleanup()
      reject(error)
    }
  }).catch(() => (signal.aborted ? null : findScoringDeal(options, { signal })))
}
