import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { parseTenhou, PIN } from '../../core/tiles'
import {
  dealtIndices,
  fullWallSize,
  INITIAL_HAND_SIZE,
  wallWithHand,
  wallWithPinned,
} from '../../core/wall'
import {
  useEfficiencyRound,
  type EfficiencyOptions as TableRoundOptions,
} from '../efficiency/useEfficiencyRound'
import * as client from '../analysis/discardAnalysisClient'
import { useLog } from '../../store/log'
import { emptySituation } from '../situation/urlCodec'
import { useEfficiencySoloRound, type SoloOptions } from './useEfficiencySoloRound'

const BARE: SoloOptions = { aka: false, sanma: false }
const TABLE_BARE: TableRoundOptions = {
  aka: false,
  sanma: false,
  seats: null,
  showSeatWaits: false,
  showOpponentHands: false,
  // unpaced, so the whole board settles inside a synchronous `act()`
  pace: 0,
}

describe('useEfficiencySoloRound', () => {
  it('deals exactly one seat', () => {
    const situation = emptySituation()
    const { result } = renderHook(() => useEfficiencySoloRound(situation, BARE))
    expect(result.current.seatIndex).toBe(0)
    expect(result.current.rivers).toHaveLength(1)
    expect(result.current.hand).toHaveLength(13)
  })

  it('reserves a dead wall and flips a dora indicator', () => {
    const situation = emptySituation()
    const { result } = renderHook(() => useEfficiencySoloRound(situation, BARE))
    expect(result.current.doraIndicators).toHaveLength(1)
  })

  it('deals a longer live wall than the table app off the same wall', () => {
    const hand = parseTenhou('123456789m1122z')
    const wall = wallWithHand(0, hand, false, false, 'longer-wall-seed')
    const situation = { ...emptySituation(), wall }
    const solo = renderHook(() => useEfficiencySoloRound(situation, BARE))
    const table = renderHook(() => useEfficiencyRound(situation, TABLE_BARE))
    // one hand dealt off this wall (solo) leaves far more of it live than four hands (table)
    expect(solo.result.current.liveWall.length).toBeGreaterThan(
      table.result.current.liveWall.length,
    )
  })

  it('grades the same 14-tile hand identically through both hooks', () => {
    const hand = parseTenhou('123456789m1122z') // 13 tiles, still one away from tenpai
    const draw = parseTenhou('3z')[0]
    // one wall each, not one shared: a seat's thirteen are dealt four at a time, so where they sit
    // in the wall depends on how many seats there are — the same hand needs a different wall for a
    // one-seat round than for a four-seat one
    const soloWall = wallWithHand(0, hand, false, false, 'grade-parity-seed', 1)
    soloWall[1 * INITIAL_HAND_SIZE] = draw // solo's own first draw (1 seat dealt)
    const tableWall = wallWithHand(0, hand, false, false, 'grade-parity-seed')
    tableWall[4 * INITIAL_HAND_SIZE] = draw // table's own first draw (4 seats dealt)

    const soloSituation = { ...emptySituation(), wall: soloWall }
    const tableSituation = { ...emptySituation(), wall: tableWall }
    const solo = renderHook(() => useEfficiencySoloRound(soloSituation, BARE))
    const table = renderHook(() => useEfficiencyRound(tableSituation, TABLE_BARE))
    expect(solo.result.current.drawn).toEqual(draw)
    expect(table.result.current.drawn).toEqual(draw)

    act(() => solo.result.current.discard(13)) // tsumogiri the drawn 3z, both hooks
    act(() => table.result.current.discard(13))

    expect(solo.result.current.lastResult?.grade).toBe(table.result.current.lastResult?.grade)
    expect(solo.result.current.lastResult?.yours.ukeireCount).toBe(
      table.result.current.lastResult?.yours.ukeireCount,
    )
  })

  it('warns about the same inefficient shape tie in Solo and at a full table', () => {
    const hand = parseTenhou('12378m126p234s55z')
    const [draw] = parseTenhou('9p')
    const [indicator] = parseTenhou('1z')
    function scenario(players: number) {
      const pinned = new Map(dealtIndices(0, players).map((index, i) => [index, hand[i]]))
      pinned.set(players * INITIAL_HAND_SIZE, draw)
      pinned.set(fullWallSize(false) - 6, indicator) // initial dora, irrelevant to the shape
      return {
        ...emptySituation(),
        wall: wallWithPinned(pinned, false, false, 'shape-warning'),
      }
    }
    const soloSituation = scenario(1)
    const tableSituation = scenario(4)
    const solo = renderHook(() => useEfficiencySoloRound(soloSituation, BARE))
    const table = renderHook(() => useEfficiencyRound(tableSituation, TABLE_BARE))
    for (const game of [solo, table]) {
      expect(game.result.current.drawn).toEqual(draw)
      const six = game.result.current.hand.findIndex((tile) => tile.id === PIN + 5)
      expect(six).toBeGreaterThanOrEqual(0)
      act(() => game.result.current.discard(six))
      expect(game.result.current.lastResult).toMatchObject({
        grade: 'warning',
        shape: { discard: PIN + 8, draw: PIN + 3 },
      })
      expect(game.result.current.cumulativeLost).toBe(0)
      expect(game.result.current.cumulativeTotal).toBe(12)
    }
  })

  it('ends the round as soon as a discard reaches tenpai, leaving 13 tiles', () => {
    const situation = { ...emptySituation(), wall: parseTenhou('123456789m11227z') }
    const { result } = renderHook(() => useEfficiencySoloRound(situation, BARE))
    expect(result.current.finished).toBe(false)

    act(() => result.current.discard(13)) // the 7z -> shanpon tenpai on 1z/2z
    expect(result.current.finished).toBe(true)
    expect(result.current.tenpai).toBe(true)
    expect(result.current.hand).toHaveLength(13)
    expect(result.current.drawn).toBeUndefined()
  })

  it('kita and kan grade through the shared module, same as the table app', () => {
    const hand = parseTenhou('123456m78s22p333z') // three of the quad 3z, sanma-only kita path
    const wall = wallWithHand(0, hand, true, false, 'solo-kan-seed', 1)
    wall[1 * INITIAL_HAND_SIZE] = parseTenhou('3z')[0] // the fourth 3z, completing the quad
    const situation = { ...emptySituation(), wall }
    const { result } = renderHook(() => useEfficiencySoloRound(situation, { ...BARE, sanma: true }))

    act(() => result.current.kan(29)) // 3z
    expect(result.current.kans).toHaveLength(1)
    expect(result.current.lastResult?.kind).toBe('kan')
    expect(result.current.lastResult?.grade).toBe('ok')
  })

  it('a restart writes its own dealt row', () => {
    // the same guard, and the same fix, as the table hook this one mirrors
    useLog.getState().clear()
    const situation = emptySituation()
    const { result } = renderHook(() => useEfficiencySoloRound(situation, BARE))
    act(() => result.current.restart())
    expect(useLog.getState().entries.filter((e) => e.key === 'log.dealt')).toHaveLength(2)
  })
})

describe('discard comparison review (solo)', () => {
  it.each(['classic', 'speed'] as const)(
    'keeps %s evidence public, pre-discard and lazy or worker-cached',
    async (mode) => {
      act(() => useLog.getState().clear())
      const request = vi.spyOn(client, 'requestDiscardAnalysis')
      try {
        const wall = wallWithHand(
          0,
          parseTenhou('123456789m1122z'),
          false,
          false,
          'compare-review',
          1,
        )
        const situation = { ...emptySituation(), wall }
        const { result } = renderHook(() =>
          useEfficiencySoloRound(situation, {
            ...BARE,
            objective: mode === 'speed' ? 'speed' : undefined,
          }),
        )
        expect(useLog.getState().entries.some((e) => e.comparison)).toBe(false)
        const thrown = result.current.drawn!
        const before = result.current.hand.length + 1
        act(() => result.current.discard(result.current.hand.length))
        await waitFor(() =>
          expect(useLog.getState().entries.filter((e) => e.comparison)).toHaveLength(1),
        )
        const { comparison } = useLog.getState().entries.find((e) => e.comparison)!
        expect(comparison).toMatchObject({
          mode: mode === 'speed' ? 'speed' : 'classicEfficiency',
          solo: true,
          tile: thrown,
        })
        expect(comparison!.snapshot.view.concealed).toHaveLength(before)
        expect(comparison!.snapshot.view.players).toHaveLength(1)
        expect(comparison!.snapshot.view.players[0]).not.toHaveProperty('concealed')
        expect(comparison!.snapshot.view).not.toHaveProperty('liveWall')
        if (mode === 'classic') expect(request).not.toHaveBeenCalled()
        else {
          expect(request).toHaveBeenCalledTimes(1)
          expect(request.mock.calls[0][0]).toBe(comparison!.snapshot)
          expect(client.settledDiscardAnalysis(comparison!.snapshot)).toBeDefined()
        }
      } finally {
        request.mockRestore()
      }
    },
  )
})
