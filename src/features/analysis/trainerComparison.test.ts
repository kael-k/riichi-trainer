import { describe, expect, it } from 'vitest'
import { createMatch } from '../../core/match'
import { beginTurn, createRound } from '../../core/round'
import { discardAnalysisSnapshotOf } from '../../core/table'
import { parseTenhou } from '../../core/tiles'
import {
  bestEvKinds,
  comparisonSnapshot,
  legalKindVariants,
  legacyScores,
  selectedDiscard,
} from './trainerComparison'

function board() {
  const options = {
    aka: true,
    algorithms: ['manual' as const],
    calls: false,
    riichi: false,
    wins: false,
    sanma: false,
    match: createMatch(false),
  }
  const round = createRound([], 4, options, 'trainer-comparison')
  beginTurn(round, options)
  return { round, options }
}

describe('trainer comparison annotations', () => {
  it('uses legal red/plain physical copies and collapses ordinary duplicates', () => {
    const core = board()
    const original = discardAnalysisSnapshotOf(core, 0)!
    const [red, plain, blocked] = parseTenhou('058p')
    // The annotations consume owned public snapshots of the actual decision. For this
    // focused projection test, only the concealed variants and lock/kuikae fields matter.
    const snapshot = {
      ...original,
      view: {
        ...original.view,
        concealed: [plain, plain, red, blocked],
        forbiddenDiscards: [blocked.id],
      },
    }
    expect(legalKindVariants(snapshot, [plain.id, blocked.id])).toEqual([plain, red])
    const ranking = [
      { tile: plain.id, ev: 100, dealIn: 0, terms: [] },
      { tile: blocked.id, ev: 100, dealIn: 0, terms: [] },
      { tile: plain.id + 1, ev: 99, dealIn: 0, terms: [] },
    ]
    expect(legalKindVariants(snapshot, bestEvKinds(ranking))).toEqual([plain, red])
    expect(legacyScores(snapshot, ranking)).toEqual([
      { tile: plain, ev: 100 },
      { tile: red, ev: 100 },
    ])
    const locked = { ...snapshot, view: { ...snapshot.view, riichi: true, drawn: red } }
    expect(legalKindVariants(locked, [plain.id, blocked.id])).toEqual([red])
  })

  it('never matches a stale or different decision even with the same board seed', () => {
    const first = board()
    const other = board()
    const snapshot = discardAnalysisSnapshotOf(first, 0)!
    const tile = snapshot.view.drawn!
    const captured = selectedDiscard(first, tile, snapshot)
    expect(comparisonSnapshot(captured, first, captured.length, tile)).toBe(snapshot)
    expect(comparisonSnapshot(captured, other, captured.length, tile)).toBeUndefined()
    expect(comparisonSnapshot(captured, first, captured.length + 1, tile)).toBeUndefined()
    expect(
      comparisonSnapshot(captured, first, captured.length, { ...tile, red: !tile.red }),
    ).toBeUndefined()
  })
})
