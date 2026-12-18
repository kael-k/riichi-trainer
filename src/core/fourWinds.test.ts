import { describe, expect, it } from 'vitest'
import { decodeLog, encodeLog } from './actionLog'
import { createMatch, settleRound } from './match'
import {
  answerClaim,
  beginTurn,
  callAnkan,
  createRound,
  finishTurn,
  replayLog,
  roundResult,
  wallDrawnCount,
  type LogEntry,
  type RoundOptions,
} from './round'
import { replayTo } from './table'
import { importTenhou } from './tenhouImport'
import { buildKyoku, tenhouTile } from './tenhouLog'
import { parseTenhou } from './tiles'
import { wallWithHands } from './wall'

const south = parseTenhou('2z')[0]
const options: RoundOptions = {
  sanma: false,
  aka: true,
  format: 'tonpuu',
  match: createMatch(false),
  calls: true,
  riichi: true,
  wins: true,
  algorithms: ['manual', 'manual', 'manual', 'manual'],
}
const rules = { sanma: false, aka: true, kiriageMangan: false }
const format = 'tonpuu'

const hands = ['123456789m123p2z', '123456789m456p2z', '123456789m789p2z', '123456789s123s2z']
const synthetic = {
  name: ['A', 'B', 'C', 'D'],
  rule: { disp: '般東喰赤', aka: 1 },
  log: [
    [
      [1, 1, 0],
      [26500, 24000, 23500, 26000],
      [39],
      [],
      ...hands.flatMap((hand, seat) => [
        parseTenhou(hand).map(tenhouTile),
        [[45, 46, 47, 44][seat]],
        [42],
      ]),
      ['四風連打'],
    ],
  ],
}

function importSynthetic() {
  const imported = importTenhou(synthetic)
  if ('error' in imported) throw new Error(JSON.stringify(imported))
  return imported.game
}

describe('four identical first-wind discards', () => {
  it('plays a Tenhou6 fixture live and imports, encodes, replays and exports the same draw', () => {
    const imported = importSynthetic()
    const recorded = imported.rounds[0]
    expect(recorded.notice).toBeUndefined()
    expect(recorded.deltas).toEqual([0, 0, 0, 0])
    expect(recorded.log.at(-1)).toEqual({ kind: 'abort', seat: 0, reason: 'four-winds' })
    const opts = { ...options, match: recorded.match }
    const live = createRound(recorded.wall, 4, opts)
    for (const e of recorded.log) {
      if (e.kind !== 'discard') continue
      beginTurn(live, opts)
      expect(live.seat).toBe(e.seat)
      const events = finishTurn(live, opts, { tile: e.tile, fromDrawn: e.fromDrawn })
      if (e.seat === 0) {
        expect(events.at(-1)).toEqual({ kind: 'abort', seat: 0, reason: 'four-winds' })
      } else expect(live.ended).toBeUndefined()
    }
    expect(live.log).toEqual(recorded.log)
    const log = decodeLog(encodeLog(recorded.log))
    expect(log).toEqual(recorded.log)
    expect(encodeLog(log).endsWith('F0')).toBe(true)
    const pastFourth = replayTo(recorded, rules, 4).round
    expect(pastFourth.ended).toBeUndefined()
    expect(pastFourth.players[1].drawn).toBeUndefined()
    expect(wallDrawnCount(pastFourth)).toBe(4)
    const ended = replayTo({ ...recorded, log }, rules, log.length).round
    expect(wallDrawnCount(ended)).toBe(4)
    const rr = roundResult(ended)
    expect(rr).toEqual({ ended: 'abort', abortReason: 'four-winds' })
    if (!rr) throw new Error('expected abort')
    const next = settleRound(ended.match, rr, { sanma: false, format })
    expect(next.deltas).toEqual([0, 0, 0, 0])
    expect(next.match).toMatchObject({ dealer: 1, round: 2, honba: 2 })
    expect(next.match.points).toEqual(recorded.match.points)
    const reexported = buildKyoku({ ...recorded, log, deltas: next.deltas }, imported.rules)
    expect(reexported).toEqual(synthetic.log[0])
  })

  it('carries the riichi deposit on the fourth wind without any noten settlement', () => {
    const opts = {
      ...options,
      match: createMatch(false, { honba: 2, dealerRepeat: 1, riichiSticks: 1 }),
    }
    const state = createRound(
      wallWithHands(hands.map(parseTenhou), false, true, 'four-winds-riichi'),
      4,
      opts,
    )
    for (let seat = 0; seat < 4; seat++) {
      beginTurn(state, opts, true)
      const events = finishTurn(state, opts, { tile: south, fromDrawn: false }, seat === 3)
      if (seat === 3) expect(events.map((e) => e.kind)).toEqual(['riichi', 'discard', 'abort'])
    }
    const rr = roundResult(state)
    if (!rr) throw new Error('expected abort')
    const settled = settleRound(state.match, rr, { sanma: false, format })
    expect(settled.deltas).toEqual([0, 0, 0, 0])
    expect(settled.match).toMatchObject({
      dealer: 0,
      dealerRepeat: 2,
      honba: 3,
      riichiSticks: 2,
      points: [25000, 25000, 25000, 24000],
    })
  })

  it('lets old markerless games play through and rejects forged or premature markers', () => {
    const recorded = importSynthetic().rounds[0]
    const opts = { ...options, match: recorded.match, fourWindsDraw: false }
    const state = createRound(recorded.wall, 4, opts)
    const old = recorded.log.slice(0, 4)
    expect(replayLog(state, opts, old)).toBe(4)
    expect(state.ended).toBeUndefined()
    beginTurn(state, opts, true)
    const drawn = state.players[state.seat].drawn
    if (!drawn) throw new Error('expected legacy fifth draw')
    finishTurn(state, opts, { tile: drawn, fromDrawn: true })
    const received = replayTo({ ...recorded, log: state.log }, rules, state.log.length).round
    expect(received.log).toEqual(state.log)
    expect(received.ended).toBeUndefined()
    for (const forged of [
      [...old.slice(0, 3), { kind: 'abort', seat: 3, reason: 'four-winds' }],
      [...old, { kind: 'abort', seat: 3, reason: 'four-winds' }],
    ] satisfies LogEntry[][]) {
      const intended = createRound(recorded.wall, 4, opts)
      expect(replayLog(intended, opts, forged)).toBe(forged.length - 1)
      expect(intended.ended).toBeUndefined()
    }
  })

  it('lets a genuine opening-wind ron finish through the native claim flow', () => {
    const starters = [
      '123456789m123p1z',
      '19m19p19s1234567z',
      '123456789m456p2z',
      '123456789s123s3z',
    ]
    const opts = { ...options, claims: true }
    const state = createRound(
      wallWithHands(starters.map(parseTenhou), false, true, 'not-premature-four-winds'),
      4,
      opts,
    )
    beginTurn(state, opts, true)
    finishTurn(state, opts, { tile: parseTenhou('1z')[0], fromDrawn: false })
    expect(state.claim).toMatchObject({
      kind: 'discard',
      seat: 1,
      options: expect.arrayContaining([expect.objectContaining({ kind: 'ron' })]),
    })
    answerClaim(state, opts, { kind: 'ron' })
    while (state.claim?.kind === 'discard') answerClaim(state, opts, { kind: 'pass' })
    expect(roundResult(state)).toMatchObject({ ended: 'win', win: { seat: 1, from: 0 } })
    expect(state.log.some((e) => e.kind === 'abort')).toBe(false)
  })

  it('does not trigger for an interrupted first go-around', () => {
    const hints = ['111123456p789s2z', '123456789m111s2z', '2345678p23455s2z', '23456789s1234m2z']
    const opts = { ...options, wins: false }
    const wall = wallWithHands(hints.map(parseTenhou), false, true, 'four-winds-opening-ankan')
    const state = createRound(wall, 4, opts)
    beginTurn(state, opts)
    expect(callAnkan(state, opts, 0, parseTenhou('1p')[0].id).some((e) => e.kind === 'ankan')).toBe(
      true,
    )
    for (let seat = 0; seat < 4; seat++) {
      if (seat > 0) beginTurn(state, opts)
      finishTurn(state, opts, { tile: south, fromDrawn: false })
    }
    expect(state.discards.map((e) => e.tile.id)).toEqual(Array(4).fill(south.id))
    expect(state.ended).toBeUndefined()
  })

  it('does not trigger for four dragons or for sanma', () => {
    const recorded = importSynthetic().rounds[0]
    const white = parseTenhou('5z')[0]
    const swap = (id: number) => (id === south.id ? white.id : id === white.id ? south.id : id)
    const wall = recorded.wall.map((tile) => ({ ...tile, id: swap(tile.id) }))
    const opts = { ...options, match: recorded.match }
    const yonma = createRound(wall, 4, opts)
    for (let i = 0; i < 4; i++) {
      beginTurn(yonma, opts, true)
      finishTurn(yonma, opts, { tile: white, fromDrawn: false })
    }
    expect(yonma.ended).toBeUndefined()
    const three = { ...opts, sanma: true, match: createMatch(true) }
    const hands = ['123456789p123s2z', '123456789p456s2z', '123456789s111z2z'].map(parseTenhou)
    const sanma = createRound(wallWithHands(hands, true, true, 'not-a-three-winds-draw'), 3, three)
    for (let i = 0; i < 3; i++) {
      beginTurn(sanma, three, true)
      finishTurn(sanma, three, { tile: south, fromDrawn: false })
    }
    expect(sanma.ended).toBeUndefined()
  })
})
