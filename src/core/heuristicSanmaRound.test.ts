import { describe, expect, it } from 'vitest'
import { createMatch, settleRound } from './match'
import { createRound, playRound, replayLog, roundResult, type RoundState } from './round'
import { inTileSet } from './tiles'
import type { SeatAlgorithm } from './policy'
import type { EvModelName } from './evModel'

/** A small independently seeded integration smoke test, not a playing-strength benchmark.
 * Each pair holds the initial wall and focal seat fixed, rotates seats across seeds and
 * checks deterministic native replay/settlement under both models. No human data is used. */
function snapshot(state: RoundState) {
  return {
    ended: state.ended,
    win: state.win,
    seat: state.seat,
    turn: state.turn,
    match: state.match,
    pendingDraw: state.pendingDraw,
    liveWall: state.liveWall,
    doraIndicators: state.doraIndicators,
    players: state.players.map((p) => ({
      hand: p.hand,
      drawn: p.drawn,
      concealed: p.concealed,
      melds: p.melds,
      river: p.river,
      riichiAt: p.riichiAt,
      missedWin: p.missedWin,
      nuki: p.nuki,
    })),
  }
}

describe('sanma Heuristic paired native round controls', () => {
  it.each(Array.from({ length: 6 }, (_, i) => i))(
    'seed %i: identical starting wall, legal actions, reproducible replay and settlement',
    (i) => {
      const focalSeat = i % 3
      const algorithms: SeatAlgorithm[] = Array.from({ length: 3 }, (_, seat) =>
        seat === focalSeat ? 'ev' : 'efficiency',
      )
      const options = (model: EvModelName) => ({
        sanma: true,
        aka: true,
        match: createMatch(true),
        algorithms,
        ev: algorithms.map(() => ({ model, objective: 'points' as const })),
        calls: true,
        calledKan: true,
        riichi: true,
        wins: true,
      })
      let wall: RoundState['wall'] | undefined
      for (const model of ['statistical', 'houou'] as const) {
        const seed = `sanma-evidence-smoke-${i}`
        const { state, ended } = playRound(seed, 3, options(model))
        expect(state.ended).toBeDefined()
        expect(ended).toBe(state.ended)
        if (wall) expect(state.wall).toEqual(wall)
        else wall = state.wall

        expect(state.players[focalSeat].algorithm).toBe('ev')
        expect(state.players[focalSeat].ev.model).toBe(model)
        expect(state.claim).toBeUndefined()
        expect(
          state.log.some((entry) => entry.kind === 'discard' && entry.seat === focalSeat),
        ).toBe(true)
        for (const entry of state.log) {
          expect(entry.seat).toBeGreaterThanOrEqual(0)
          expect(entry.seat).toBeLessThan(3)
          if (entry.kind === 'discard') expect(inTileSet(entry.tile.id, true)).toBe(true)
          if (entry.kind === 'call') {
            expect(entry.call.kind).not.toBe('chi')
            expect(entry.call.from.every((tile) => inTileSet(tile, true))).toBe(true)
          }
          if (entry.kind === 'ankan' || entry.kind === 'kakan')
            expect(inTileSet(entry.tile, true)).toBe(true)
        }
        const repeated = playRound(seed, 3, options(model)).state
        expect(repeated.log).toEqual(state.log)
        expect(snapshot(repeated)).toEqual(snapshot(state))

        const replay = createRound(state.wall, 3, options(model))
        expect(replayLog(replay, options(model), state.log)).toBe(state.log.length)
        expect(snapshot(replay)).toEqual(snapshot(state))

        const result = roundResult(state)
        expect(result).toBeDefined()
        const settled = settleRound(state.match, result!, { sanma: true, format: 'hanchan' })
        expect(settled.deltas.every(Number.isFinite)).toBe(true)
        expect(settled.match.points.every(Number.isFinite)).toBe(true)
        // Riichi sticks are real points temporarily off the table.
        expect(
          settled.match.points.reduce((sum, points) => sum + points, 0) +
            settled.match.riichiSticks * 1000,
        ).toBe(105000)
      }
    },
    30000,
  )
})
