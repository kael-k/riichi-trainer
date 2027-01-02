import { describe, expect, it } from 'vitest'
import { createMatch } from '../../core/match'
import { beginTurn, playRound, seatView, type RoundOptions } from '../../core/round'
import { learnedDefense } from './learnedDefense'

describe('Folding learned defense', () => {
  const options: RoundOptions = {
    sanma: false,
    aka: true,
    format: 'hanchan',
    calls: true,
    wins: true,
    riichi: true,
    calledKan: true,
    noKuikae: true,
    match: createMatch(false),
  }
  const state = playRound('bamboo-26', 4, options, (_, s) => s.discards.length >= 24).state
  if (!state.players[state.seat].drawn) beginTurn(state, options)
  const view = seatView(state, options, state.seat)
  const threats = view.players.flatMap((p, i) => (p.riichi && i !== view.seat ? [i] : []))
  const tile = { id: 31, red: false }
  it('uses exact cohort risk/loss and shared forecasts for every trained objective', () => {
    expect(threats.length).toBeGreaterThan(0)
    const b = learnedDefense(view, 'balanced', 'risk', threats, tile)!
    expect(b.rows.length).toBeGreaterThan(1)
    expect(b.rows.every((row) => row.risk >= 0 && row.risk <= 1 && row.loss >= 0)).toBe(true)
    const a = learnedDefense(view, 'avoid-last', 'loss', threats, tile)!
    const p = learnedDefense(view, 'play-for-first', 'loss', threats, tile)!
    expect(a.rows).toEqual(b.rows)
    expect(p.rows).toEqual(b.rows)
    expect(a.grade.bestTiles.length).toBeGreaterThan(0)
    expect(learnedDefense({ ...view, sanma: true }, 'balanced', 'loss', threats, tile)).toBeNull()
    expect(
      learnedDefense({ ...view, prevalentWind: 29 }, 'balanced', 'loss', threats, tile),
    ).toBeNull()
  })
})
