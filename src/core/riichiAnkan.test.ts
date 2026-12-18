import { afterEach, describe, expect, it, vi } from 'vitest'
import { ALGORITHMS } from './algorithm'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { canAnkan, waits } from './policy'
import {
  beginTurn,
  callAnkan,
  createRound,
  finishTurn,
  replayLog,
  seatWaits,
  type LogEntry,
  type RoundOptions,
} from './round'
import { parseTenhou, type ParsedTile } from './tiles'
import { dealtIndices, wallWithPinned } from './wall'

const options: RoundOptions = {
  sanma: false,
  aka: false,
  match: createMatch(false),
  calls: false,
  riichi: true,
  wins: false,
  abortiveDraws: false,
  algorithms: ['manual', 'manual', 'manual', 'manual'],
}
const tile = (notation: string) => parseTenhou(notation)[0]
const opening = parseTenhou('1234z').map<LogEntry>((t, seat) => ({
  kind: 'discard',
  seat,
  tile: t,
  fromDrawn: true,
  riichi: seat === 0,
}))

function lockedRound(tenpai: string, drawn: ParsedTile) {
  const hand = parseTenhou(tenpai)
  const pinned = new Map(dealtIndices(0, 4).map((slot, i) => [slot, hand[i]]))
  parseTenhou('1234z').forEach((t, i) => pinned.set(52 + i, t))
  pinned.set(56, drawn)
  pinned.set(135, tile('6z'))
  const state = createRound(wallWithPinned(pinned, false, false, 'riichi-ankan-test'), 4, options)
  expect(replayLog(state, options, opening)).toBe(opening.length)
  expect(state.players[0].riichiAt).toBe(0)
  beginTurn(state, options)
  return state
}

afterEach(() => vi.restoreAllMocks())

describe('ankan after riichi', () => {
  it('rejects a kan that would take away the 5m wait without mutating the hand or wall', () => {
    const state = lockedRound('1113444m123p789s', tile('4m'))
    const before = parseTenhou('235m').map((t) => t.id)
    expect(seatWaits(state.players[0], false)).toEqual(before)
    expect(waits(handFromTenhou('1113m123p789s', 1), false)).toEqual(before.slice(0, 2))
    expect(callAnkan(state, options, 0, tile('4m').id)).toEqual([])
    expect(state.players[0].melds).toHaveLength(0)
    expect(state.players[0].drawn).toEqual(tile('4m'))
    expect(state.log).toHaveLength(opening.length)
  })

  it('rejects using four locked copies instead of the tile just drawn (okuri-kan)', () => {
    const hand = handFromTenhou('111123m456p789s5z6z')
    expect(canAnkan(hand, tile('1m').id, { drawn: tile('6z').id, sanma: false })).toBe(false)
  })

  it('allows a wait-preserving kan through the engine and tsumogiris its replacement', () => {
    const state = lockedRound('222345m123p789s5z', tile('2m'))
    const before = seatWaits(state.players[0], false)
    expect(before).toEqual([tile('5z').id])
    expect(callAnkan(state, options, 0, tile('2m').id).map((e) => e.kind)).toEqual([
      'ankan',
      'draw',
    ])
    expect(seatWaits(state.players[0], false)).toEqual(before)
    finishTurn(state, options, { tile: tile('5z'), fromDrawn: false })
    expect(state.log.at(-1)).toMatchObject({
      kind: 'discard',
      tile: tile('6z'),
      fromDrawn: true,
    })
  })

  it.each([
    ['222345m123p789s5z', '2m', true],
    ['1113444m123p789s', '4m', false],
  ] as const)(
    'validates a bot-proposed ankan for %s through the same engine guard',
    (hand, draw, legal) => {
      const drawn = tile(draw)
      const state = lockedRound(hand, drawn)
      state.players[0].algorithm = 'efficiency'
      vi.spyOn(ALGORITHMS.efficiency, 'turn').mockReturnValue({ kind: 'ankan', tile: drawn.id })
      const events = finishTurn(state, options)
      expect(events.some((event) => event.kind === 'ankan')).toBe(legal)
      expect(state.log.at(-1)).toMatchObject({
        kind: 'discard',
        tile: legal ? tile('6z') : drawn,
        fromDrawn: true,
      })
    },
  )

  it('still replays an old record that contains a wait-changing kan', () => {
    const live = lockedRound('1113444m123p789s', tile('4m'))
    const state = createRound(live.wall, 4, options)
    const log: LogEntry[] = [...opening, { kind: 'ankan', seat: 0, tile: tile('4m').id }]
    expect(replayLog(state, options, log)).toBe(log.length)
    expect(state.log).toEqual(log)
    expect(state.players[0].melds).toHaveLength(1)
  })
})
