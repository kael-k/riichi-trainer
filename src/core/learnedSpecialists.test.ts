import { describe, it, expect } from 'vitest'
import { inspectPilot, policyScores } from '../../ml/specialist'
import balanced from '../../ml/pilot/model.json'
import trained from '../../ml/pilot/specialists/specialists.json'
import { createMatch } from './match'
import { beginTurn, playRound, seatView, type RoundOptions } from './round'
import { learnedFeatures, learnedPosition } from './learnedFeatures'

describe('dev-only placement policies', () => {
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
  const state = playRound('bamboo-26', 4, opts, (_, s) => s.discards.length >= 24).state
  if (!state.players[state.seat].drawn) beginTurn(state, opts)
  const v = seatView(state, opts, state.seat)
  const f = learnedFeatures(learnedPosition(v)!)
  const behavior = policyScores(f, balanced.heads.policy, trained, 'unweighted')
  const baseline = inspectPilot(v, balanced, trained, 'balanced')!
  for (const goal of ['avoid-last', 'play-for-first'] as const) {
    it(goal + ' retains weak-action mass and does not replace the factual forecasts', () => {
      const out = inspectPilot(v, balanced, trained, goal)!
      expect(out.actions.reduce((a, b) => (a.policy >= b.policy ? a : b)).tile).toBe(31)
      expect(out.actions.reduce((sum, a) => sum + a.policy, 0)).toBeCloseTo(1, 12)
      const red = out.actions.findIndex((a) => a.tile === 34)
      expect(behavior[red]).toBeLessThan(0.025)
      expect(out.actions[red].policy).toBe(behavior[red])
      for (const [i, a] of out.actions.entries()) {
        const { policy: _p, utility: _u, ...same } = a
        expect(baseline.actions[i]).toMatchObject(same)
        expect(a.utility).toBeCloseTo(
          goal === 'avoid-last' ? 1 - a.placement[3] : a.placement[0],
          12,
        )
      }
      expect(inspectPilot({ ...v, sanma: true }, balanced, trained, goal)).toBeNull()
    })
  }
})
