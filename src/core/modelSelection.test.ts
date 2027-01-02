import { describe, expect, it } from 'vitest'
import { ALGORITHMS } from './algorithm'
import { createMatch } from './match'
import { learnedDiscard, learnedReview, MODELS, modelAlgorithm } from './modelSelection'
import { beginTurn, finishTurn, playRound, seatView, createRound, type RoundOptions } from './round'
import { tileCode } from './tiles'

const opts: RoundOptions = {
  sanma: false,
  aka: true,
  calls: true,
  wins: true,
  riichi: true,
  calledKan: true,
  noKuikae: true,
  format: 'hanchan',
  match: createMatch(false),
}
function example(seed = 'specialist-example-27') {
  const state = playRound(seed, 4, opts, (_, s) => s.discards.length >= 24).state
  if (!state.players[state.seat].drawn) beginTurn(state, opts)
  return state
}
describe('learned production seats', () => {
  it('meaningfully selects all five models and applies distinct physical discards', () => {
    expect(MODELS.map((m) => modelAlgorithm(m))).toEqual([
      'balanced',
      'avoid-last',
      'play-for-first',
      'ev',
      'efficiency',
    ])
    for (const [goal, code] of [
      ['avoid-last', '9m'],
      ['play-for-first', '2s'],
    ] as const) {
      const state = example()
      const view = seatView(state, opts, state.seat)
      const chosen = learnedDiscard(view, goal)!
      expect(tileCode(chosen.id, chosen.red)).toBe(code)
      state.players[state.seat].algorithm = goal
      const event = finishTurn(state, opts).find((e) => e.kind === 'discard')
      expect(event && 'tile' in event && event.tile).toMatchObject(chosen)
    }
  })
  it('keeps low-support red five below White, forecasts unchanged by policy', () => {
    const state = example('bamboo-26')
    const view = seatView(state, opts, state.seat)
    for (const goal of ['balanced', 'avoid-last', 'play-for-first'] as const) {
      expect(learnedDiscard(view, goal)).toEqual({ id: 31, red: false })
      const a = learnedReview(view, goal)!
      const red = a.actions.find((r) => r.tile === 34)!
      expect(red.policy).toBeLessThan(0.025)
      expect(red.paidMasks.reduce((s, n) => s + n, 0)).toBeCloseTo(1, 8)
      expect(ALGORITHMS[goal].call).toBe(ALGORITHMS.efficiency.call)
      expect(ALGORITHMS[goal].win).toBe(ALGORITHMS.efficiency.win)
      expect(ALGORITHMS[goal].riichi).toBe(ALGORITHMS.efficiency.riichi)
      expect(ALGORITHMS[goal].abort).toBe(ALGORITHMS.efficiency.abort)
    }
  })
  it('falls back to the exact Classic turn for unsupported public rule contexts', () => {
    const state = example()
    const view = seatView(state, opts, state.seat)
    for (const unsupported of [
      { ...view, format: 'tonpuu' as const },
      { ...view, aka: false },
      { ...view, kiriageMangan: true },
      { ...view, riichiEnabled: false },
      { ...view, noKuikae: false },
      { ...view, riichi: true },
    ]) {
      expect(learnedReview(unsupported, 'balanced')).toBeNull()
      expect(ALGORITHMS.balanced.turn(unsupported)).toEqual(ALGORITHMS.efficiency.turn(unsupported))
    }
    const sanma = { ...opts, sanma: true, match: createMatch(true) }
    const three = createRound([], 3, sanma, 'fallback')
    beginTurn(three, sanma)
    const v = seatView(three, sanma, three.seat)
    expect(learnedDiscard(v, 'balanced')).toBeNull()
    expect(ALGORITHMS['play-for-first'].turn(v)).toEqual(ALGORITHMS.efficiency.turn(v))
  })
})
