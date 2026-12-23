import { describe, expect, it } from 'vitest'
import { serializeTenhouOrdered } from '../../core/tiles'
import { completeWall } from '../../core/wall'
import { decodeFoldingUrl } from '../folding/useFoldingRound'
import { decodeScoringUrl } from '../scoring/scoringUrl'
import { decodeSituation } from './urlCodec'

// Contract at the public entry points, not just a test of the length helper: every
// trainer must deal using the same wall/variant pair it validated.
for (const [trainer, decode] of [
  ['Match/efficiency', decodeSituation],
  ['scoring', decodeScoringUrl],
  ['folding', decodeFoldingUrl],
] as const) {
  describe(trainer + ' wall links', () => {
    it.each([false, true])(
      'a complete wall pins sanma=%s even without a matching flag',
      (sanma) => {
        const wall = completeWall([], sanma, true, 'game-variant-contract')
        const params = new URLSearchParams({ wall: serializeTenhouOrdered(wall) })
        for (const flag of [undefined, !sanma, sanma]) {
          if (flag !== undefined) params.set('sanma', flag ? '1' : '0')
          const decoded = decode(params)
          expect(decoded.sanma).toBe(sanma)
          expect(decoded.wall).toEqual(wall)
          expect(decoded.wallError).toBeUndefined()
        }
      },
    )

    it('preserves partial-wall overrides, preference fallback and invalid-wall behavior', () => {
      expect(decode(new URLSearchParams('wall=111p')).sanma).toBeUndefined()
      expect(decode(new URLSearchParams('wall=111p&sanma=0')).sanma).toBe(false)
      expect(decode(new URLSearchParams('wall=111p&sanma=1')).sanma).toBe(true)
      const malformed = decode(new URLSearchParams({ wall: '1p'.repeat(108) }))
      expect(malformed.wall).toEqual([])
      expect(malformed.wallError?.reason).toBe('copies')
      expect(malformed.sanma).toBeUndefined() // its length must not pin a fallback deal
    })
  })
}
