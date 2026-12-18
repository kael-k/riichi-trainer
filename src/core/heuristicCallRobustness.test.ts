import { expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { auditYakulessCallRobustness, boundReplacedMass } from './heuristicCallRobustness'
import { heuristicYakulessCallOf } from './heuristicYakulessCall'
import c433 from './testdata/heuristic-yakuless-c433.json'
import { parseTenhou } from './tiles'

it('spends the allowed mass on the worst eligible donor, not a duplicate terminal payoff', () => {
  const paths = [
    { probability: 0.6, payoff: { low: -5, high: -5 }, eligible: false },
    { probability: 0.3, payoff: { low: 1, high: 2 }, eligible: true },
    { probability: 0.1, payoff: { low: 5, high: 6 }, eligible: true },
  ]
  const result = boundReplacedMass(paths, {
    cause: 'opponent-tsumo',
    fraction: 0.25,
    payoff: { low: -10, high: 10 },
  })
  expect(result.budget).toBeCloseTo(0.1)
  // Worst case replaces the +5 path; best case replaces a share of the +2 path.
  expect(result.low).toBeCloseTo(-3.7)
  expect(result.high).toBeCloseTo(-1)
})

it('detects that the c433 call changes who can tsumo, and shows when that can undo separation', () => {
  const round = { match: c433.match, wall: parseTenhou(c433.wall), log: decodeLog(c433.log) }
  const offer = heuristicYakulessCallOf({
    round,
    rules: { sanma: false, aka: true, kiriageMangan: false },
    at: c433.at,
    seat: c433.seat,
  })
  if (!offer.supported) throw new Error(offer.reason)
  const stress = { cause: 'opponent-tsumo', payoff: { low: -20, high: 20 } } as const
  const original = auditYakulessCallRobustness(offer, { ...stress, fraction: 0 })
  const wider = auditYakulessCallRobustness(offer, { ...stress, fraction: 0.25 })
  expect(original.cuts[0].comparison).toBe('call-over-pass')
  expect(original.cuts[0].baselineAdverseError).toBeGreaterThan(0)
  expect(wider.pass.every(({ stressed }) => stressed.exposedMass === 0)).toBe(true)
  expect(wider.cuts[0].scenarios.every(({ stressed }) => stressed.exposedMass < 1)).toBe(true)
  expect(wider.cuts[0].comparison).toBe('abstain')
})
