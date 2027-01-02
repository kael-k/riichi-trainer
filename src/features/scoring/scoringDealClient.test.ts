import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestScoringDeal } from './scoringDealClient'

const rules = {
  sanma: false,
  aka: true,
  kiriageMangan: false,
  testHan: true,
  testFu: true,
  testPoints: true,
  ignoreFuOnLimit: true,
  model: 'balanced' as const,
}
describe('Scoring model worker', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('cancels an obsolete model-generation search without waiting for a full hand', async () => {
    const terminate = vi.fn()
    const postMessage = vi.fn()
    vi.stubGlobal(
      'Worker',
      class {
        terminate = terminate
        postMessage = postMessage
      },
    )
    const controller = new AbortController()
    const job = requestScoringDeal(rules, controller.signal)
    expect(postMessage).toHaveBeenCalledWith(rules)
    controller.abort()
    expect(await job).toBeNull()
    expect(terminate).toHaveBeenCalledTimes(1)
  })
})
