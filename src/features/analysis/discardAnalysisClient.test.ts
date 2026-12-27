import { describe, expect, it, vi } from 'vitest'
import {
  analyzeDiscards,
  analyzeDiscardSnapshot,
  captureDiscardAnalysis,
} from '../../core/discardAnalysis'
import { requestDiscardAnalysis, settledDiscardAnalysis } from './discardAnalysisClient'
import { createMatch } from '../../core/match'
import { beginTurn, createRound, seatView } from '../../core/round'

import { wallWithHands } from '../../core/wall'
import { parseTenhou, type ParsedTile } from '../../core/tiles'
import { EV_MODELS } from '../../core/evModel'
import { rankDiscards } from '../../core/ev'

function snapshot(wall: ParsedTile[] = []) {
  const options = {
    aka: true,
    sanma: false,
    calls: true,
    wins: false,
    riichi: true,
    match: createMatch(false),
  }
  const state = createRound(wall, 4, options, 'discard-analysis-worker')
  beginTurn(state, options)
  return { view: seatView(state, options, 0), state }
}

describe('discard analysis worker client', () => {
  it('caches Match push scores separately and never attributes a plain discard price to its red alternative', async () => {
    const wall = wallWithHands(
      [parseTenhou('105689m012p147s3z')],
      false,
      true,
      'price-real-variants',
    )
    const { view } = snapshot(wall)
    const captured = captureDiscardAnalysis(view)
    const evidence = requestDiscardAnalysis(captured)
    const match = requestDiscardAnalysis(captured, true)
    expect(match).toBe(requestDiscardAnalysis(captured, true))
    expect((await evidence).matchPushScores).toBeUndefined()
    const scores = (await match).matchPushScores!
    const expected = rankDiscards(view, {
      model: EV_MODELS.houou,
      objective: 'points',
      exhaustive: true,
    })
    expect(scores.map(({ tile, ev }) => ({ tile: tile.id, ev }))).toEqual(
      expected.map(({ tile, ev }) => ({ tile, ev })),
    )
    for (const code of ['5m', '0p']) {
      const [physical] = parseTenhou(code)
      expect(scores.filter(({ tile }) => tile.id === physical.id).map((s) => s.tile)).toEqual([
        physical,
      ])
    }
    expect(settledDiscardAnalysis(captured)).toBe(await evidence)
    expect(settledDiscardAnalysis(captured, true)).toBe(await match)
  })
  it('freezes public decision data before asynchronous analysis and excludes extended private fields', async () => {
    const { view, state } = snapshot()
    const expected = analyzeDiscards(view)
    const extended = {
      ...view,
      secretWall: state.liveWall,
      players: view.players.map((player, seat) => ({
        ...player,
        concealed: state.players[seat].concealed,
      })),
    }
    const captured = captureDiscardAnalysis(extended)
    expect(captured.view).not.toHaveProperty('secretWall')
    expect(captured.view.players.every((player) => !('concealed' in player))).toBe(true)
    expect(analyzeDiscardSnapshot(structuredClone(captured))).toEqual(expected)
    const promise = requestDiscardAnalysis(captured)
    expect(settledDiscardAnalysis(captured)).toBeUndefined()
    expect(requestDiscardAnalysis(captured)).toBe(promise)
    state.players[0].hand.counts.fill(0)
    state.players[0].concealed.length = 0
    view.match.points[0] = 0
    await expect(promise).resolves.toEqual(expected)
    expect(settledDiscardAnalysis(captured)).toEqual(expected)
  })

  it('sends a public-only serializable snapshot to a worker and matches its reply', async () => {
    const { view } = snapshot()
    const expected = analyzeDiscards(view)
    const captured = captureDiscardAnalysis(view)
    const posted: unknown[] = []
    class WorkerDouble {
      onmessage?: (event: MessageEvent) => void
      onerror?: () => void
      postMessage(message: { id: number; snapshot: typeof captured }) {
        const owned = structuredClone(message)
        posted.push(owned)
        queueMicrotask(() =>
          this.onmessage?.({
            data: { id: owned.id, analysis: analyzeDiscardSnapshot(owned.snapshot) },
          } as MessageEvent),
        )
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', WorkerDouble)
    try {
      await expect(requestDiscardAnalysis(captured)).resolves.toEqual(expected)
      expect(posted).toHaveLength(1)
      expect(posted[0]).toMatchObject({ snapshot: { version: 1, view: { seat: 0 } } })
      expect((posted[0] as { snapshot: typeof captured }).snapshot.view).not.toHaveProperty('wall')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
