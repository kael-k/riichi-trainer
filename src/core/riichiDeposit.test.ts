import { describe, expect, it } from 'vitest'
import { createMatch } from './match'
import {
  answerClaim,
  beginTurn,
  createRound,
  finishTurn,
  replayLog,
  type LogEntry,
  type RoundOptions,
} from './round'
import { parseTenhou } from './tiles'
import { dealtIndices, wallWithPinned } from './wall'

const eastDraw = parseTenhou('1z')[0]
const discard = { tile: eastDraw, fromDrawn: true }

function round(points: number, ron: boolean, bot = false) {
  const east = parseTenhou('123456m789s12p55z')
  const south = parseTenhou('123456789p123s1z')
  const pinned = new Map(dealtIndices(0, 4).map((slot, i) => [slot, east[i]]))
  if (ron) dealtIndices(1, 4).forEach((slot, i) => pinned.set(slot, south[i]))
  pinned.set(52, eastDraw)
  const options: RoundOptions = {
    sanma: false,
    aka: false,
    match: createMatch(false, { points: [points, 25000, 25000, 25000] }),
    riichi: true,
    calls: false,
    claims: ron,
    wins: ron,
    abortiveDraws: false,
    algorithms: bot ? ['efficiency', 'manual', 'manual', 'manual'] : Array(4).fill('manual'),
  }
  const wall = wallWithPinned(pinned, false, false, 'can-pay-riichi')
  return { options, wall, state: createRound(wall, 4, options) }
}

describe('riichi deposit', () => {
  it.each([
    [0, false],
    [900, false],
    [1000, true],
  ] as const)(
    'allows a declaration at %i points only if the deposit is affordable',
    (points, legal) => {
      const { state, options } = round(points, false)
      beginTurn(state, options)
      finishTurn(state, options, discard, true)
      expect(state.players[0].riichiAt !== undefined).toBe(legal)
      expect(state.match.points[0]).toBe(legal ? 0 : points)
      expect(state.match.riichiSticks).toBe(legal ? 1 : 0)
    },
  )

  it('applies the same rule to a bot that always takes riichi', () => {
    const { state, options } = round(900, false, true)
    beginTurn(state, options)
    finishTurn(state, options)
    expect(state.players[0].riichiAt).toBeUndefined()
    expect(state.match.points[0]).toBe(900)
    expect(state.match.riichiSticks).toBe(0)
  })

  it('takes no deposit if the declaration discard is ronned', () => {
    const { state, options } = round(1000, true)
    beginTurn(state, options)
    finishTurn(state, options, discard, true)
    expect(state.claim).toMatchObject({ kind: 'discard', seat: 1 })
    answerClaim(state, options, { kind: 'ron' })
    expect(state.win?.seat).toBe(1)
    expect(state.match.points[0]).toBe(1000)
    expect(state.match.riichiSticks).toBe(0)
  })

  it('preserves a recorded negative deposit without granting that permission to live play', () => {
    const { state, options } = round(900, false)
    const log: LogEntry[] = [{ kind: 'discard', seat: 0, ...discard, riichi: true }]
    expect(replayLog(state, options, log)).toBe(log.length)
    expect(state.log).toEqual(log)
    expect(state.match.points[0]).toBe(-100)
    expect(state.match.riichiSticks).toBe(1)
    expect(options.allowUnfundedRiichi).toBeUndefined()
  })
})
