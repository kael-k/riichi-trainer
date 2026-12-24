import { describe, expect, it } from 'vitest'
import { initialDiscardScenario, readyDrawDistribution, survivalWinBounds } from './offenseScenario'
import { analyzeDiscards } from './discardAnalysis'
import { createRound, seatView } from './round'
import { createMatch } from './match'
import { handFromTenhou } from './hand'
import { parseTenhou } from './tiles'
import { ukeire } from './ukeire'

describe('initial discard competing-event scenario', () => {
  it('uses sharp coupling bounds, not the product of two unrelated marginals', () => {
    const result = survivalWinBounds(0.35, 0.2)
    expect(result.min).toBeCloseTo(0.15)
    expect(result.max).toBeCloseTo(0.35)
    expect(result.min).toBeLessThan(0.35 * 0.8)
    expect(result.max).toBeGreaterThan(0.35 * 0.8)
    expect(survivalWinBounds(0.5, 0)).toEqual({ min: 0.5, max: 0.5 })
    expect(survivalWinBounds(0.5, 1)).toEqual({ min: 0, max: 0 })
  })

  it('bounds gross points by exact extremal coupling of a fixed-wait payout distribution', () => {
    const input = {
      scope: 'all-opponents-modeled' as const,
      draws: 4,
      dealIn: 0.25,
      soloWin: 0.5,
      soloGain: 1900,
      soloExact: true,
      ready: {
        winProbability: 0.5,
        expectedGrossPoints: 1900,
        masses: [
          { points: 0, probability: 0.5 },
          { points: 1000, probability: 0.3 },
          { points: 8000, probability: 0.2 },
        ],
      },
    }
    const result = initialDiscardScenario(input)
    expect(result.grossPointsAfterSurvival).toEqual({ min: 250, max: 1900 })
    expect(result.survivingSelfDrawWin).toEqual({ min: 0.25, max: 0.5 })
    expect(result.grossPointsIfSurvives?.min).toBeCloseTo(250 / 0.75)
    expect(result.grossPointsIfSurvives?.max).toBeCloseTo(1900 / 0.75)
    expect(result.actualRoundWinProbability).toBeNull()
    expect(initialDiscardScenario({ ...input, dealIn: 1 }).grossPointsIfSurvives).toBeNull()
    expect(initialDiscardScenario({ ...input, dealIn: 0 }).grossPointsAfterSurvival).toEqual({
      min: 1900,
      max: 1900,
    })
  })

  it('preserves conditional scope and unavailable values', () => {
    const input = {
      scope: 'priced-opponents-only' as const,
      draws: 3,
      dealIn: 0.12,
      soloWin: 0.2,
      soloGain: 1000,
      soloExact: false,
      ready: null,
    }
    const partial = initialDiscardScenario(input)
    expect(partial.scope).toBe('priced-opponents-only')
    expect(partial.drawMarginalSource).toBe('solo-collapsed-approximation')
    expect(partial.grossPointsAfterSurvival).toBeNull() // can't allocate severity without distribution
    expect(initialDiscardScenario({ ...input, dealIn: null }).survivingSelfDrawWin).toBeNull()
    expect(initialDiscardScenario({ ...input, dealIn: 0 }).grossPointsAfterSurvival).toEqual({
      min: 1000,
      max: 1000,
    })
  })

  for (const sanma of [false, true]) {
    it(`matches physical-copy hypergeometric ready wins and payment weighting (${sanma})`, () => {
      const players = sanma ? 3 : 4
      const options = {
        aka: true,
        sanma,
        calls: true,
        wins: true,
        riichi: true,
        match: createMatch(sanma),
      }
      const state = createRound([], players, options, 'ready-scenario')
      const own = sanma ? '123789p123789s05p' : '123m789p123789s05p'
      state.players[0].concealed = parseTenhou(own)
      state.players[0].hand = handFromTenhou(own)
      state.players[0].drawn = state.players[0].concealed.at(-1)
      state.visible = new Uint8Array(34)
      state.doraIndicators = parseTenhou('1z')
      state.visible[27]++
      state.liveWall.length = players * 2
      const view = seatView(state, options, 0)
      const discard = parseTenhou('5p')[0]
      const held = handFromTenhou(own)
      held.counts[discard.id]--
      const improving = ukeire(held, view.seen, sanma)
      const model = readyDrawDistribution(view, discard, improving, 2)!
      const pool = (sanma ? 108 : 136) - 15
      expect(model.winProbability).toBeCloseTo(1 - ((pool - 2) / pool) * ((pool - 3) / (pool - 1)))
      expect(model.masses.reduce((sum, mass) => sum + mass.probability, 0)).toBeCloseTo(1)
      const candidates = analyzeDiscards(view).candidates.filter(
        (candidate) => candidate.tile.id === discard.id,
      )
      // No priced opponents; scenario still exposes the self-draw marginal but no joint estimate.
      const plain = candidates.find((c) => !c.tile.red)!.offense
      const red = candidates.find((c) => c.tile.red)!.offense
      expect(plain.initialDiscardScenario.selfDrawMarginal).toBeCloseTo(
        plain.selfDrawWinByHorizon.value!,
      )
      expect(plain.initialDiscardScenario.selfDrawMarginal).toBeCloseTo(model.winProbability)
      expect(plain.initialDiscardScenario.survivingSelfDrawWin).toBeNull()
      expect(red.initialDiscardScenario.selfDrawMarginal).toBeCloseTo(model.winProbability)
      expect(plain.expectedGain.value).toBeGreaterThan(red.expectedGain.value!)
    })
  }
})
