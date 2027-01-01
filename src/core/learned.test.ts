import { describe, expect, it } from 'vitest'
import artifact from '../../ml/pilot/model.json'
import { createMatch } from './match'
import { beginTurn, createRound, seatView, type RoundOptions } from './round'
import { inspectBalanced, predictDiscards } from './learned'
import { learnedPosition } from './learnedFeatures'

function sample(seed: string) {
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
  const state = createRound([], 4, opts, seed)
  beginTurn(state, opts)
  return seatView(state, opts, state.seat)
}

describe('Balanced pilot', () => {
  it('normalizes over legal variants and keeps probabilities, points and utility distinct', () => {
    for (let i = 0; i < 25; i++) {
      const view = sample('balanced-' + i)
      const p = learnedPosition(view)!
      const result = inspectBalanced(view, artifact)!
      const actions = result.actions
      expect(result.credit).toContain('creativecommons.org/licenses/by/4.0/')
      expect(actions.map((a) => a.tile)).toEqual(p.legal)
      expect(actions.reduce((s, a) => s + a.policy, 0)).toBeCloseTo(1, 9)
      for (const a of actions) {
        expect(a.placement.reduce((s, r) => s + r, 0)).toBeCloseTo(1, 9)
        expect(a.utility).toBeCloseTo(-a.placement.reduce((s, r, k) => s + r * (k + 1), 0))
        expect(a.dealIn).toBeLessThanOrEqual(a.eligible + 1e-8)
        expect(a.tsumo + a.ron).toBeCloseTo(a.win)
        expect(a.win + a.dealIn).toBeLessThanOrEqual(1)
        expect(a.immediateLoss).toBeCloseTo(a.dealIn * (a.loss ?? 0))
        expect(a.immediateLoss).toBeCloseTo(
          a.opponents.reduce((s, o) => s + o.dealIn * (o.loss ?? 0), 0),
        )
        expect(a.interval).toBeNull()
        expect(a.opponents[0].ready).toBeNull()
      }
      p.legal.reverse()
      const permuted = predictDiscards(p, artifact)!.actions.reverse()
      actions.forEach((a, k) => expect(a.policy).toBeCloseTo(permuted[k].policy, 12))
    }
  })
  it('blocks genbutsu, honours the final draw and charges two winners only once', () => {
    const p = learnedPosition(sample('safe'))!
    p.wallLeft = 0
    p.rivers = p.rivers.map(() => p.legal.slice())
    const a = predictDiscards(p, artifact)!.actions[0]
    expect(a.dealIn).toEqual(0)
    expect(a.loss).toBeNull()
    expect(a.winGain).toBeNull()
    expect(a.win).toEqual(0)
    p.rivers = [[], [], [], []]
    const m = structuredClone(artifact)
    m.heads.eligible.forEach((row, i) => {
      row.fill(0)
      row[0] = i === 3 ? 1000 : 0
    })
    m.heads.transition[3] = [0, 0, 0, 1, 0, 0, 0, 0]
    m.heads.loss.fill(0)
    m.heads.loss[0] = 3900
    const paid = predictDiscards(p, m)!.actions[0]
    expect(paid.dealIn).toEqual(1)
    expect(paid.loss).toEqual(7800)
    expect(paid.net).toEqual(-7800)
  })
  it('refuses incompatible inputs and corrupt exports', () => {
    const view = sample('gate')
    for (const m of [
      null,
      {},
      { ...artifact, features: [] },
      { ...artifact, utility: [1, 0, 0, 0] },
    ])
      expect(inspectBalanced(view, m)).toBeNull()
    expect(inspectBalanced({ ...view, sanma: true }, artifact)).toBeNull()
    const bad = structuredClone(artifact)
    bad.heads.transition[0] = [0, 1, 0, 0, 0, 0, 0, 0]
    expect(inspectBalanced(view, bad)).toBeNull()
  })
})
