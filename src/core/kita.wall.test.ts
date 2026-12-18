import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { ALGORITHMS, evTurnDecision } from './algorithm'
import { createMatch } from './match'
import {
  answerClaim,
  beginTurn,
  callKita,
  createRound,
  finishTurn,
  NORTH,
  replayLog,
  seatView,
  type RoundOptions,
} from './round'
import { parseTenhou } from './tiles'
import { DEAD_WALL_SIZE, dealtIndices, fullWallSize, wallWithPinned } from './wall'

const options: RoundOptions = {
  sanma: true,
  aka: false,
  match: createMatch(true),
  calls: true,
  claims: true,
  riichi: true,
  wins: true,
  noKuikae: true,
  algorithms: ['manual', 'ev', 'ev'],
}
const wall =
  '1234p3z7p7z1p1m3z4s1z56p78s9p8s2z86s1z9m39552s78822p431z38s6z6s5z4p1m6z996s2z7s2p6z7p7s5z1m2z4s6p1m3z17s5z1p7z6s995p2s1p4z6p2z32s7z958p9m3p9m57z3p1s46p94s6z4s4z1s9m35s4p25s357p4z8p1z1s'
const log =
  'D06sTD15zTD24pTD01mTD16zTD29sTD09sTD16sTD22zTD07sTD12pTD26zTD07pTD17sTD25zTD01mTD12zTD24sTD06pTD11mTD23zTD01sTD17sTD25zTD01pTD17zTD26sTD09pTD19pTD25pTD02sTD11pTD24zTD06pTD12zTD23sTD02sTD17zTD29pTD05pTD18pTD29mTD03pTD19mTD25zTD07zTD13pTD21sTD04pTD16pTD29sTD04sTD16zTD24sT'

function openLastNorth() {
  const state = createRound(parseTenhou(wall), 3, options)
  const entries = decodeLog(log)
  expect(replayLog(state, options, entries)).toBe(entries.length)
  expect(state.liveWall).toHaveLength(1)
  expect(beginTurn(state, options)).toEqual([
    { kind: 'draw', seat: 0, tile: { id: NORTH, red: false } },
  ])
  expect(state.liveWall).toHaveLength(0)
  return state
}

describe('Kita needs a live-wall backfill', () => {
  it('refuses extraction after the final draw without spending anything or scoring a replacement', () => {
    const state = openLastNorth()
    const before = JSON.stringify(state)
    expect(callKita(state, options, 0)).toEqual([])
    expect(JSON.stringify(state)).toBe(before)
  })

  it('stops a legacy log immediately before the impossible final-wall extraction', () => {
    const state = createRound(parseTenhou(wall), 3, options)
    const entries = decodeLog(log + 'K0')
    expect(replayLog(state, options, entries)).toBe(entries.length - 1)
    expect(state.players[0].drawn?.id).toBe(NORTH)
    expect(state.players[0].nuki).toHaveLength(0)
    expect(state.liveWall).toHaveLength(0)
    expect(state.claim).toBeUndefined()
  })

  it('discards normally with no backfill, under efficiency and EV including EV in riichi', () => {
    const state = openLastNorth()
    const player = state.players[0]
    expect(ALGORITHMS.efficiency.turn(seatView(state, options, 0)).kind).toBe('discard')
    expect(evTurnDecision(seatView(state, options, 0)).action.kind).toBe('discard')

    player.algorithm = 'ev'
    player.riichiAt = 0
    expect(evTurnDecision(seatView(state, options, 0)).action).toMatchObject({
      kind: 'discard',
      tile: NORTH,
    })
    expect(finishTurn(state, options).some((e) => e.kind === 'discard')).toBe(true)
    expect(player.nuki).toHaveLength(0)
  })

  it('takes the replacement and keeps the dead wall size with exactly one live tile left', () => {
    const hand = parseTenhou('19m1469p1479s125z')
    const pinned = new Map(dealtIndices(0, 3).map((slot, i) => [slot, hand[i]]))
    pinned.set(fullWallSize(true) - DEAD_WALL_SIZE - 2, parseTenhou('4z')[0])
    const state = createRound(wallWithPinned(pinned, true, false, 'penultimate-north'), 3, {
      ...options,
      abortiveDraws: false,
    })
    state.liveWall.splice(0, state.liveWall.length - 2)
    beginTurn(state, { ...options, abortiveDraws: false })
    expect(state.liveWall).toHaveLength(1)
    const dead = state.deadWall.length
    expect(callKita(state, options, 0).map((e) => e.kind)).toEqual(['kita', 'draw'])
    expect(state.players[0].nuki).toHaveLength(1)
    expect(state.deadWall).toHaveLength(dead)
    expect(state.liveWall).toHaveLength(0)
  })

  it('still offers haitei when the final North completes a hand', () => {
    const winOnNorth = parseTenhou('123456p234789s4z')
    const pinned = new Map(dealtIndices(0, 3).map((slot, i) => [slot, winOnNorth[i]]))
    pinned.set(fullWallSize(true) - DEAD_WALL_SIZE - 1, parseTenhou('4z')[0])
    const state = createRound(wallWithPinned(pinned, true, false, 'last-north-tsumo'), 3, options)
    state.liveWall.splice(0, state.liveWall.length - 1)
    beginTurn(state, options)
    expect(state.claim).toMatchObject({ kind: 'win', seat: 0 })
    answerClaim(state, options, { kind: 'tsumo' })
    expect(state.win?.ctx).toMatchObject({ winTile: NORTH, haitei: true, rinshan: false })
    expect(state.win?.score.yaku.map((yaku) => yaku.name)).toContain('haitei')
  })
})
