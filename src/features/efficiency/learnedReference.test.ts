import { describe, expect, it } from 'vitest'
import { createMatch } from '../../core/match'
import { beginTurn, playRound, seatView, type RoundOptions } from '../../core/round'
import { efficiencyReference } from './learnedReference'

describe('educational learned reference', () => {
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
    algorithms: ['efficiency', 'efficiency', 'efficiency', 'efficiency'],
  }
  const state = playRound('specialist-example-27', 4, opts, (_, s) => s.discards.length >= 24).state
  if (!state.players[state.seat].drawn) beginTurn(state, opts)
  const original = seatView(state, opts, state.seat)
  const view = {
    ...original,
    format: undefined,
    riichiEnabled: false,
    calledKan: false,
    noKuikae: false,
  }
  const chosen = { id: 8, red: false }
  it('changes the reference with the independently fitted policy', () => {
    expect(efficiencyReference(view, 'avoid-last', chosen)?.matches).toBe(true)
    const first = efficiencyReference(view, 'play-for-first', chosen)
    expect(first?.matches).toBe(false)
    expect(first?.bestTiles).toContainEqual({ id: 19, red: false })
    expect(view.riichiEnabled).toBe(false)
  })
  it('refuses solo, sanma, no aka and unsupported variants', () => {
    for (const bad of [
      { ...view, sanma: true },
      { ...view, aka: false },
      { ...view, kiriageMangan: true },
      { ...view, players: view.players.slice(0, 1) },
      { ...view, preCallShanten: 2 },
    ])
      expect(efficiencyReference(bad, 'balanced', chosen)).toBeUndefined()
  })
})
