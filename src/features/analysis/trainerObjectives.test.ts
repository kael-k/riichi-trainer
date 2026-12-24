import { describe, expect, it } from 'vitest'
import { shanten } from '../../core/shanten'
import { totalRemaining, ukeire } from '../../core/ukeire'
import { createMatch } from '../../core/match'
import { createRound, seatView } from '../../core/round'
import { handFromTenhou } from '../../core/hand'
import { parseTenhou, tileCode } from '../../core/tiles'
import { analyzeDiscards, type DiscardAnalysis } from '../../core/discardAnalysis'
import { gradeObjective, objectiveLog } from './trainerObjectives'

const tile = (s: string) => parseTenhou(s)[0]
function position(sanma: boolean, hand: string, indicator = '4s') {
  const options = {
    aka: true,
    sanma,
    calls: true,
    wins: true,
    riichi: true,
    match: createMatch(sanma),
  }
  const state = createRound([], sanma ? 3 : 4, options, 'objectives')
  const own = state.players[0]
  own.hand = handFromTenhou(hand)
  own.concealed = parseTenhou(hand)
  own.drawn = own.concealed.at(-1)
  state.liveWall.length = 2 * state.players.length
  state.doraIndicators = parseTenhou(indicator)
  state.visible = new Uint8Array(34)
  state.visible[tile(indicator).id]++
  return analyzeDiscards(seatView(state, options, 0))
}

describe.each([false, true])('shared evidence, sanma=%s', (sanma) => {
  it('keeps the two 8-out cuts tied for speed, but the 7-out cut wins on offensive expected points', () => {
    const a = position(sanma, '111222p345678s45p')
    expect(a.candidates.every((c) => c.offense.expectedGain.value !== null)).toBe(true)
    const speed = gradeObjective(a, tile('1p'), 'speed', [])
    expect(speed.bestTiles.map((t) => tileCode(t.id, t.red))).toEqual(['1p', '2p'])
    expect(speed.detail?.params).toMatchObject({ ukeire: 8, shanten: 0, draws: 2 })
    expect(gradeObjective(a, tile('2p'), 'speed', []).status).toBe('best')
    expect(gradeObjective(a, tile('5p'), 'speed', []).status).toBe('better')
    const value = gradeObjective(a, tile('1p'), 'offense', [])
    expect(value.bestTiles).toEqual([tile('5p')])
    expect(value.detail?.params).toMatchObject({
      yours: sanma ? 331 : 385.12,
      best: sanma ? 378.63 : 439.96,
    })
    expect(gradeObjective(a, tile('5p'), 'offense', []).status).toBe('best')
    expect(
      !!objectiveLog(value, 1, tile('1p')).detail?.some(
        (r) => r.key === 'seats.evSanmaProvisional',
      ),
    ).toBe(sanma)
  })
  it('never merges red and plain fives; never awards a win against missing prices', () => {
    const a = position(sanma, '123789p123789s05p')
    a.candidates = a.candidates.filter((c) => c.tile.id === tile('5p').id)
    expect(gradeObjective(a, tile('5p'), 'speed', []).bestTiles).toHaveLength(2)
    expect(gradeObjective(a, tile('5p'), 'offense', []).status).toBe('best')
    expect(gradeObjective(a, tile('0p'), 'offense', []).status).toBe('better')
    a.candidates[0].offense.expectedGain.value = null
    for (const c of a.candidates)
      expect(gradeObjective(a, c.tile, 'offense', []).status).toBe('ungraded')
  })
})

const estimate = (value: number | null) =>
  ({ value, origin: value === null ? 'unknown' : 'heuristic-uncalibrated' }) as const
function defense(raw: number[][], costs: (number | null)[][]): DiscardAnalysis {
  const a = position(false, '111222p345678s45p')
  a.candidates = a.candidates.slice(0, raw.length).map((c, i) => ({
    ...c,
    defense: { ...c.defense, settlement: 'independent-union-proportional-single-winner' },
    opponents: c.opponents.map((opp, j) => ({
      ...opp,
      rawRonRisk: estimate(raw[i][j] ?? null),
      modeledLegalRonRisk: estimate(raw[i][j] ?? null),
      conditionalPointsLost: estimate(costs[i][j] ?? null),
    })),
  }))
  return a
}
it('the approved 4% × 12000 and 8% × 3900 example chooses opposite discards', () => {
  const a = defense(
    [
      [0.04, 0],
      [0, 0.08],
    ],
    [
      [12000, null],
      [null, 3900],
    ],
  )
  const [A, B] = a.candidates.map((c) => c.tile)
  expect(gradeObjective(a, A, 'risk', [1, 2])).toMatchObject({
    status: 'best',
    bestTiles: [A],
    detail: { params: { yours: 4, best: 4 } },
  })
  expect(gradeObjective(a, A, 'loss', [1, 2])).toMatchObject({
    status: 'better',
    bestTiles: [B],
    detail: { params: { yours: 480, best: 312 } },
  })
  // Unpriced bystander is outside this drill, but not safe when in scope.
  expect(gradeObjective(a, A, 'risk', [1, 2, 3]).status).toBe('ungraded')
  a.candidates[0].opponents[0].conditionalPointsLost.value = null
  expect(gradeObjective(a, A, 'loss', [1, 2]).status).toBe('ungraded')
  expect(gradeObjective(a, A, 'risk', [1, 2]).status).toBe('best')
})
it('weights simultaneous risk by the single-winner convention, without summing two full losses', () => {
  const a = defense([[0.1, 0.2]], [[3000, 9000]])
  expect(gradeObjective(a, a.candidates[0].tile, 'risk', [1, 2]).detail?.params.yours).toBe(28)
  expect(gradeObjective(a, a.candidates[0].tile, 'loss', [1, 2]).detail?.params.yours).toBe(1960)
})
it('can certify zero full-cohort risk but never an unsupported tile', () => {
  const a = defense([[0], [0.1]], [[null], [4000]])
  Object.assign(a.candidates[1].opponents[0], { modeledLegalRonRisk: estimate(null) })
  expect(gradeObjective(a, a.candidates[0].tile, 'loss', [1]).status).toBe('best')
  expect(gradeObjective(a, a.candidates[1].tile, 'risk', [1]).status).toBe('ungraded')
})

it('respects priority and explicit unknown legal risk in newer evidence', () => {
  const a = defense([[0.1, 0.2]], [[3000, 9000]]),
    c = a.candidates[0]
  Object.assign(c.defense, { settlement: 'independent-seat-order-first-ron' })
  expect(gradeObjective(a, c.tile, 'loss', [1, 2]).detail?.params.yours).toBe(1920)
  expect(gradeObjective(a, c.tile, 'loss', [2, 1]).detail?.params.yours).toBe(2040)
  Object.assign(c.opponents[0], { modeledLegalRonRisk: estimate(null) })
  expect(gradeObjective(a, c.tile, 'risk', [1]).status).toBe('ungraded')
})

it('resolves an actual 53-out tie by counting ordered draw pairs, not score-oriented continuation', () => {
  const notation = '234679m134558p2z8m',
    indicator = '1s',
    a = position(false, notation, indicator)
  const h = handFromTenhou(notation),
    seen = h.counts.slice()
  seen[tile(indicator).id]++
  const pool = seen.reduce((n, x) => n + 4 - x, 0)
  for (const [cut, p] of [
    ['1p', 0.08739669421487603],
    ['2z', 0.09056473829201102],
  ] as const) {
    const c = a.candidates.find((row) => row.tile.id === tile(cut).id)!
    expect([c.shanten, c.ukeireCount]).toEqual([2, 53])
    h.counts[c.tile.id]--
    let ways = 0
    for (let draw = 0; draw < 34; draw++) {
      const copies = 4 - seen[draw]
      if (!copies) continue
      seen[draw]++
      h.counts[draw]++
      let bestWidth = 0
      for (let discard = 0; discard < 34; discard++) {
        if (!h.counts[discard]) continue
        h.counts[discard]--
        if (shanten(h) === 1)
          bestWidth = Math.max(bestWidth, totalRemaining(ukeire(h, seen, false)))
        h.counts[discard]++
      }
      ways += copies * bestWidth
      seen[draw]--
      h.counts[draw]--
    }
    h.counts[c.tile.id]++
    expect(c.speed.tenpai).toBeCloseTo(ways / (pool * (pool - 1)), 12)
    expect(c.speed.tenpai).toBeCloseTo(p, 12)
  }
  expect(gradeObjective(a, tile('2z'), 'speed', []).bestTiles).toEqual([tile('2z')])
})
