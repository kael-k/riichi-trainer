import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { beginTurn, createRound } from '../../core/round'
import { createMatch } from '../../core/match'
import type { DiscardAnalysis, DiscardAnalysisSnapshot } from '../../core/discardAnalysis'
import { analyzeDiscardSnapshot } from '../../core/discardAnalysis'
import { useObjectiveDiscard } from './useObjectiveDiscard'
import * as client from './discardAnalysisClient'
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
  const round = createRound([], 4, options, 'stale-job')
  beginTurn(round, options)
  return { round, options }
}
afterEach(() => vi.restoreAllMocks())
it.each(['reset', 'rewind', 'unmount', 'another action', 'different objective', 'bot handover'])(
  'discards a stale worker reply after %s',
  async (why) => {
    const old = board(),
      newer = board(),
      commit = vi.fn()
    let resolve!: (a: DiscardAnalysis) => void, captured!: DiscardAnalysisSnapshot
    const request = vi.spyOn(client, 'requestDiscardAnalysis').mockImplementation((job) => {
      captured = job
      return new Promise((r) => {
        resolve = r
      })
    })
    const { result, rerender, unmount } = renderHook(
      ({ core, epoch, mode }) => useObjectiveDiscard(core, mode, 'board', epoch, (c) => c === core),
      { initialProps: { core: old, epoch: 0, mode: 'risk' as 'risk' | 'loss' } },
    )
    const chosen = old.round.players[0].drawn!
    act(() => {
      result.current.choose(0, chosen, commit)
      result.current.choose(0, chosen, commit)
    })
    expect(request).toHaveBeenCalledTimes(1)
    expect(captured.view).not.toHaveProperty('liveWall')
    expect(captured.view.players.every((p) => !('concealed' in p))).toBe(true)
    if (why === 'bot handover') old.round.players[0].algorithm = 'efficiency'
    else if (why === 'unmount') unmount()
    else if (why === 'another action')
      old.round.log.push({ kind: 'discard', seat: 0, tile: chosen, fromDrawn: true, riichi: false })
    else
      rerender({
        core: why === 'rewind' ? newer : old,
        epoch: why === 'reset' ? 1 : 0,
        mode: why === 'different objective' ? 'loss' : 'risk',
      })
    await act(async () => {
      resolve(analyzeDiscardSnapshot(captured))
    })
    expect(commit).not.toHaveBeenCalled()
  },
)
it('plays the requested action with no grade when the worker faults', async () => {
  const core = board(),
    commit = vi.fn()
  vi.spyOn(client, 'requestDiscardAnalysis').mockRejectedValue(new Error('worker failed'))
  const { result } = renderHook(() => useObjectiveDiscard(core, 'offense', 'board', 0, () => true))
  await act(async () => {
    result.current.choose(0, core.round.players[0].drawn!, commit)
  })
  expect(commit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ mode: 'offense', status: 'ungraded' }),
    expect.objectContaining({ version: 1 }),
  )
  expect(result.current.busy).toBe(false)
})

it('passes the worker the exact snapshot later handed back with the grade', async () => {
  const core = board(),
    commit = vi.fn()
  const request = vi.spyOn(client, 'requestDiscardAnalysis')
  const { result } = renderHook(() => useObjectiveDiscard(core, 'speed', 'board', 0, () => true))
  await act(async () => {
    result.current.choose(0, core.round.players[0].drawn!, commit)
  })
  // Fallback is deliberately asynchronous in the unit test runtime.
  await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(1))
  expect(request).toHaveBeenCalledTimes(1)
  expect(commit.mock.calls[0][1]).toBe(request.mock.calls[0][0])
  expect(client.settledDiscardAnalysis(commit.mock.calls[0][1])).toBeDefined()
})
