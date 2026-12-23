import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { createMatch } from './match'
import {
  answerClaim,
  beginTurn,
  callKita,
  canDeclareKyuushu,
  createRound,
  reconsiderClaim,
  replayLog,
  type RoundOptions,
} from './round'
import { doraIndex } from './tenhouImport'
import { parseTenhou } from './tiles'
import { dealtIndices, fullWallSize, wallWithPinned } from './wall'

const options: RoundOptions = {
  sanma: true,
  aka: false,
  match: createMatch(true),
  calls: true,
  claims: true,
  riichi: true,
  wins: true,
  algorithms: ['manual', 'manual', 'manual'],
}

const afterRiichi =
  '1234p4z7p4s3z687356p78s7p3z8p55z1p7z9p95521s366z9p1m59p36s9m146z2s9m9p2s27z1s3p3s4p7z1p1m5z42s6z6s4z7s5p4z8p1m1p99m3s5z4s2z6s8p74688s2p95s1m7p87s2z9s6p3z64p13s5p17z232p21z59s1z4p1s'
const beforeRiichi =
  '12348937p5z86p4s56p78s9p3z9m73z6s7z6p95526s2p3z1m32p123s2p74z1s5p6s4p6z1469p464z3s1z1p584s3p3s5p1m367z4s8p5z4p6s4z995488s2z1m7p5z7s1p9m16z77s22z7p92s1m131s5p9m2s8p21z9p9m7p51z'

describe('sanma kita interrupts the turn', () => {
  it.each([
    {
      wall: afterRiichi,
      log: 'D01zTRK1D11sT',
      doubleRiichi: true,
      payment: 5800,
    },
    {
      wall: beforeRiichi,
      log: 'K0D01zTRD11sT',
      doubleRiichi: false,
      payment: 12000,
    },
  ])(
    'replays the North extraction and prices the correct riichi (double: $doubleRiichi)',
    ({ wall, log, doubleRiichi, payment }) => {
      const state = createRound(parseTenhou(wall), 3, options)
      const entries = decodeLog(log)
      expect(replayLog(state, options, entries)).toBe(entries.length)
      expect(state.claim).toMatchObject({ kind: 'discard', seat: 0 })
      answerClaim(state, options, { kind: 'ron' })
      expect(state.win?.ctx).toMatchObject({ riichi: !doubleRiichi, doubleRiichi })
      expect(state.win?.score.yaku.map((yaku) => yaku.name)).toContain(
        doubleRiichi ? 'doubleRiichi' : 'riichi',
      )
      expect(state.win?.score.yaku.some((yaku) => yaku.name === 'ippatsu')).toBe(!doubleRiichi)
      expect(state.win?.score.payments.total).toBe(payment)
    },
  )

  it('cancels the extracting seat’s ippatsu before scoring its replacement win', () => {
    const hand = parseTenhou('123456789p2345s')
    const pinned = new Map(dealtIndices(0, 3).map((slot, i) => [slot, hand[i]]))
    pinned.set(39, parseTenhou('4z')[0])
    pinned.set(fullWallSize(true) - 1, parseTenhou('2s')[0])
    const wall = wallWithPinned(pinned, true, false, 'kita-rinshan-ippatsu')
    const state = createRound(wall, 3, options)
    state.players[0].riichiAt = 0
    state.players[0].ippatsu = true
    beginTurn(state, options)
    expect(state.claim).toBeUndefined()

    callKita(state, options, 0)
    expect(state.claim).toMatchObject({ kind: 'win', seat: 0 })
    answerClaim(state, options, { kind: 'tsumo' })
    expect(state.win?.ctx).toMatchObject({ rinshan: true, ippatsu: false })
    expect(state.win?.score.yaku.map((yaku) => yaku.name)).toContain('rinshan')
    expect(state.win?.score.yaku.some((yaku) => yaku.name === 'ippatsu')).toBe(false)
  })

  it.each(['efficiency', 'tsumogiri'] as const)(
    'hands the same scored replacement to a new %s controller to accept or decline',
    (algorithm) => {
      const hand = parseTenhou('112288p113399s5z')
      const pinned = new Map(dealtIndices(0, 3).map((slot, i) => [slot, hand[i]]))
      pinned.set(39, parseTenhou('4z')[0])
      pinned.set(fullWallSize(true) - 1, parseTenhou('5z')[0])
      pinned.set(doraIndex(true, 0), parseTenhou('6z')[0])
      const wall = wallWithPinned(pinned, true, false, 'kita-seven-pairs')
      const state = createRound(wall, 3, options)
      beginTurn(state, options)
      callKita(state, options, 0)
      const offer = state.claim
      expect(offer?.kind).toBe('win')
      if (offer?.kind !== 'win') throw new Error('expected a replacement tsumo offer')
      expect(offer.win.score).toMatchObject({ han: 5, payments: { total: 8000 } })

      state.players[0].algorithm = algorithm
      const events = reconsiderClaim(state, options)
      expect(state.claim).toBeUndefined()
      if (algorithm === 'tsumogiri') {
        expect(events).toEqual([])
        expect(state.ended).toBeUndefined()
        expect(state.players[0].drawn).toEqual(offer.tile)
      } else {
        expect(events).toEqual([{ kind: 'win', win: offer.win }])
        expect(state.win).toEqual(offer.win)
        const replay = createRound(wall, 3, options)
        expect(replayLog(replay, options, state.log)).toBe(state.log.length)
        expect(replay.win).toEqual(state.win)
      }
    },
  )

  it('interrupts another seat’s otherwise legal nine-orphans opening offer', () => {
    const hand = parseTenhou('1199m19p19s12345z')
    const pinned = new Map(dealtIndices(1, 3).map((slot, i) => [slot, hand[i]]))
    pinned.set(39, parseTenhou('4z')[0])
    pinned.set(40, parseTenhou('5s')[0])
    const wall = wallWithPinned(pinned, true, false, 'kita-kyuushu')
    const state = createRound(wall, 3, options)
    // The hand is within one own draw of an otherwise valid first-turn abort.
    state.seat = 1
    beginTurn(state, options)
    expect(canDeclareKyuushu(state, options, 1)).toBe(true)
    expect(state.claim?.kind).toBe('abort')

    const after = createRound(wall, 3, options)
    beginTurn(after, options)
    if (after.claim?.kind === 'abort') answerClaim(after, options, { kind: 'pass' })
    expect(callKita(after, options, 0).some((event) => event.kind === 'kita')).toBe(true)
    after.seat = 1
    beginTurn(after, options)
    expect(canDeclareKyuushu(after, options, 1)).toBe(false)
    expect(after.claim).toBeUndefined()
  })
})
