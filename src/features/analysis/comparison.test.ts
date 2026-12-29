import { expect, it } from 'vitest'
import type { ComparisonRow, Metric, Sort } from './comparison'
import { comparisonDefense, sortedRows, type DiscardComparison } from './comparison'
import { parseTenhou, tileCode } from '../../core/tiles'
import type { DiscardEvidence } from '../../core/discardAnalysis'

const rows = parseTenhou('059p').map((tile, i): ComparisonRow => ({
  candidate: { tile } as DiscardEvidence,
  values: { risk: [null, 0.04, 0][i], defense: [null, -10, 0][i] } as Record<Metric, number | null>,
  rank: [i === 1 ? 0 : 1],
  best: i === 1,
  chosen: i === 0,
}))
const codes = (sort: Sort, reversed = false) =>
  sortedRows(rows, sort, reversed).map((r) => tileCode(r.candidate.tile.id, r.candidate.tile.red))
it('sorts risk and negative defensive EV in their natural directions, always putting missing data last', () => {
  expect(codes('risk')).toEqual(['9p', '5p', '0p'])
  expect(codes('defense')).toEqual(['9p', '5p', '0p'])
  expect(codes('risk', true)).toEqual(['5p', '9p', '0p'])
  expect(codes('defense', true)).toEqual(['5p', '9p', '0p'])
  expect(rows[0].candidate.tile.red).toBe(true)
})
it('keeps the frozen grading leaders and distinguishes red/plain variants', () => {
  expect(codes('objective')[0]).toBe('5p')
  expect(codes('tile')).toEqual(['5p', '0p', '9p'])
  expect(rows.filter((r) => r.chosen)).toHaveLength(1)
})

it('ranks nonleaders by their complete grading vector, with stable ties and unpriced rows last in both directions', () => {
  const ranked = parseTenhou('123456m').map((tile, i) => ({
    ...rows[0],
    candidate: { tile } as DiscardEvidence,
    rank: [null, [2, -10, 0], [2, -11, 0], [1, -4, 0], [2, -11, 0], [2, -11, -5]][i],
  }))
  const order = (reversed: boolean) =>
    sortedRows(ranked, 'objective', reversed).map((r) => tileCode(r.candidate.tile.id))
  expect(order(false)).toEqual(['4m', '6m', '3m', '5m', '2m', '1m'])
  expect(order(true)).toEqual(['2m', '3m', '5m', '6m', '4m', '1m'])
})

it('shows only the selected seat’s legal ron risk and cost, not the modeled subset or full table', () => {
  const decision = {
    mode: 'match',
    tile: rows[0].candidate.tile,
    snapshot: { view: { players: [{}, {}, {}, {}] } },
  } as unknown as DiscardComparison
  const c = {
    defense: { anyRonRisk: { value: null }, immediateExpectedLoss: { value: null } },
    opponents: [
      { seat: 0, modeledLegalRonRisk: { value: 0.08 }, conditionalPointsLost: { value: 6000 } },
      { seat: 2, modeledLegalRonRisk: { value: null }, conditionalPointsLost: { value: null } },
      { seat: 3, modeledLegalRonRisk: { value: 0 }, conditionalPointsLost: { value: null } },
    ],
  } as DiscardEvidence
  expect(comparisonDefense(c, decision)).toMatchObject({ risk: null, loss: null, scope: 'all' })
  expect(comparisonDefense(c, decision, 0)).toMatchObject({
    risk: 0.08,
    loss: 480,
    conditional: 6000,
    scope: 'opponent',
  })
  expect(comparisonDefense(c, decision, 2)).toMatchObject({
    risk: null,
    loss: null,
    conditional: null,
  })
  expect(comparisonDefense(c, decision, 3)).toMatchObject({ risk: 0, loss: 0, conditional: null })
})
