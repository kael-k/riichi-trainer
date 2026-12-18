import { describe, expect, it } from 'vitest'
import { createMatch, settleRound } from './match'
import { calledSetPao } from './pao'
import { createRound, replayLog, roundResult, type LogEntry, type RoundOptions } from './round'
import { buildKyoku } from './tenhouLog'
import { parseTenhou, type ParsedTile } from './tiles'
import { dealtIndices, wallWithPinned } from './wall'

const tile = (code: string) => parseTenhou(code)[0]
const call = (code: string, from: number, kind: 'pon' | 'minkan' = 'pon', seat = 0): LogEntry => ({
  kind: 'call',
  seat,
  from,
  call: { kind, from: Array.from({ length: kind === 'pon' ? 2 : 3 }, () => tile(code).id) },
})
const discard = (seat: number, code: string): LogEntry => ({
  kind: 'discard',
  seat,
  tile: tile(code),
  fromDrawn: false,
  riichi: false,
})

describe('called-set liability', () => {
  it('uses the third called dragon’s source even after a kakan or a later discard', () => {
    const log: LogEntry[] = [
      call('5z', 1),
      call('6z', 2),
      call('7z', 3, 'minkan'),
      { kind: 'kakan', seat: 0, tile: tile('5z').id },
      discard(1, '3m'),
      { kind: 'win', seat: 0, from: 1 },
    ]
    expect(calledSetPao(log, 0, ['daisangen', 'tsuuiisou'])).toEqual({ seat: 3, yaku: 'daisangen' })
    expect(calledSetPao(log, 0, ['tsuuiisou'])).toBeUndefined()
    expect(calledSetPao(log, 1, ['daisangen'])).toBeUndefined()
  })

  it('supports four called wind sets, not little four winds or a wind merely concealed', () => {
    const log: LogEntry[] = [call('3z', 2), call('4z', 1), call('1z', 3), call('2z', 1)]
    expect(calledSetPao(log, 0, ['daisuushii'])).toEqual({ seat: 1, yaku: 'daisuushii' })
    expect(calledSetPao(log, 0, ['shousuushii'])).toBeUndefined()
    expect(calledSetPao(log.slice(1), 0, ['daisuushii'])).toBeUndefined()
    expect(
      calledSetPao([{ kind: 'ankan', seat: 0, tile: tile('3z').id }, ...log.slice(1)], 0, [
        'daisuushii',
      ]),
    ).toBeUndefined()
  })
})

const rules = { sanma: false, aka: false, kiriageMangan: false, format: 'hanchan' } as const
function position(mode: 'tsumo' | 'same-ron' | 'split-ron', enabled: boolean, stacked: boolean) {
  const hands = [
    stacked ? '789p1222556677z' : '123m789p1556677z',
    '234m234p234s1567z',
    '789m156p345s1234z',
    '11789m68p178s334z',
  ]
  const pins = new Map<number, ParsedTile>()
  hands.forEach((code, seat) => {
    parseTenhou(code).forEach((t, i) => pins.set(dealtIndices(seat, 4)[i], t))
  })
  parseTenhou('9s345p8s6m2s1z').forEach((t, i) => pins.set(52 + i, t))
  const wall = wallWithPinned(pins, false, false, 'native-pao')
  const match = createMatch(false, { honba: 3, riichiSticks: 2, ...(enabled && { pao: true }) })
  const log: LogEntry[] = [
    discard(0, '9s'),
    discard(1, '5z'),
    call('5z', 1),
    discard(0, '7p'),
    discard(1, '6z'),
    call('6z', 1),
    discard(0, '8p'),
    discard(1, '7z'),
    call('7z', 1),
    discard(0, '9p'),
  ]
  if (mode === 'tsumo') {
    log.push(discard(1, '8s'), discard(2, '6m'), discard(3, '2s'), { kind: 'win', seat: 0 })
  } else if (mode === 'same-ron') {
    log.push(discard(1, '1z'), { kind: 'win', seat: 0, from: 1 })
  } else {
    log.push(discard(1, '8s'), discard(2, '1z'), { kind: 'win', seat: 0, from: 2 })
  }
  const options: RoundOptions = {
    ...rules,
    match,
    calls: true,
    riichi: true,
    wins: true,
    claims: true,
    calledKan: true,
  }
  const state = createRound(wall, 4, options)
  expect(replayLog(state, options, log)).toBe(log.length)
  const result = roundResult(state)
  if (result?.ended !== 'win') throw new Error('expected a winning replay')
  expect(state.win?.score.yakuman).toEqual(stacked ? ['daisangen', 'tsuuiisou'] : ['daisangen'])
  return { wall, match, log, result, settlement: settleRound(state.match, result, rules) }
}

describe('native pao replay and settlement', () => {
  it.each([
    ['tsumo', false, [50900, -48900, 0, 0]],
    ['same-ron', false, [50900, -48900, 0, 0]],
    ['split-ron', false, [50900, -24900, -24000, 0]],
    ['split-ron', true, [98900, -48900, -48000, 0]],
  ] as const)(
    'settles %s (stacked: %s), including honba and the existing stick pot',
    (mode, stacked, deltas) => {
      const replay = position(mode, true, stacked)
      expect(replay.result.win?.pao).toEqual({ seat: 1, yaku: 'daisangen' })
      expect(replay.settlement.deltas).toEqual(deltas)
      expect(replay.settlement.match.pao).toBe(true)
      expect(replay.settlement.match.riichiSticks).toBe(0)
      const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
      expect(sum(replay.settlement.match.points)).toBe(sum(replay.match.points) + 2000)
      const exported = buildKyoku({ ...replay, deltas: replay.settlement.deltas }, rules).at(-1)
      expect(exported).toEqual([
        '和了',
        deltas,
        [
          0,
          mode === 'tsumo' ? 0 : mode === 'same-ron' ? 1 : 2,
          1,
          expect.any(String),
          'Daisangen(役満)',
          ...(stacked ? ['Tsuuiisou(役満)'] : []),
        ],
      ])
      expect(() => buildKyoku({ ...replay, deltas: [0, 0, 0, 0] }, rules)).toThrow(
        'native pao settlement deltas do not match',
      )
    },
  )

  it('leaves an old native record and its Tenhou6 export on the ordinary settlement', () => {
    const replay = position('split-ron', false, false)
    expect(replay.result.win?.pao).toBeUndefined()
    expect(replay.settlement.deltas).toEqual([50900, 0, -48900, 0])
    expect(replay.settlement.match.pao).toBeUndefined()
    expect(() => buildKyoku({ ...replay, deltas: replay.settlement.deltas }, rules)).not.toThrow()
  })
})
