import { describe, expect, it } from 'vitest'
import type { SeatView } from './algorithm'
import { handFromTenhou } from './hand'
import { FEATURE_NAMES, learnedFeatures, learnedPosition } from './learnedFeatures'
import { createMatch } from './match'
import { beginTurn, createRound, seatView, type RoundOptions } from './round'
import { HONOR, parseTenhou } from './tiles'

const options: RoundOptions = {
  aka: true,
  sanma: false,
  calls: true,
  wins: true,
  riichi: true,
  calledKan: true,
  noKuikae: true,
  format: 'hanchan',
  match: createMatch(false, { prevalentWind: HONOR + 1, round: 4, dealer: 3 }),
}

function example(tiles = '123m789p123789s05p') {
  const state = createRound([], 4, options, 'learned-discard')
  state.seat = 2
  state.liveWall.length = 14
  state.doraIndicators = parseTenhou('4p')
  state.visible.fill(0)
  state.visible[12]++
  const actor = state.players[2]
  actor.hand = handFromTenhou(tiles)
  actor.concealed = parseTenhou(tiles)
  actor.drawn = actor.concealed.at(-1)
  return state
}

const column = (name: string) => FEATURE_NAMES.indexOf(name)

describe('learned discard features', () => {
  it('is invariant to hidden hands, wall order, ura and unrelated private state', () => {
    const state = createRound([], 4, options, 'private-information')
    beginTurn(state, options)
    const before = learnedPosition(seatView(state, options, state.seat))!
    const expected = learnedFeatures(before)
    const first = state.players[0]
    state.players[0] = state.players[1]
    state.players[1] = first
    state.liveWall.reverse()
    state.uraStack.reverse()
    const view = seatView(state, options, state.seat)
    const fail = () => {
      throw new Error('read hidden information or an existing model')
    }
    for (const key of ['ev', 'wall', 'uraStack', 'threats'])
      Object.defineProperty(view, key, { get: fail })
    for (const player of view.players) Object.defineProperty(player, 'concealed', { get: fail })
    const after = learnedPosition(view)
    expect(after).toEqual(before)
    expect(learnedFeatures(after!)).toEqual(expected)
    expect(expected.length).toBeGreaterThan(1)
  })

  it('matches replay inputs, preserves red variants and counts dead copies once', () => {
    const state = example()
    const view = seatView(state, options, 2)
    const p = learnedPosition(view)!
    expect(p).toMatchObject({
      seat: 2,
      dealer: 3,
      round: 7,
      scores: [25000, 25000, 25000, 25000],
      hand: [0, 1, 2, 15, 16, 17, 18, 19, 20, 24, 25, 26, 35, 13],
      indicators: [12],
      wallLeft: 14,
    })
    const copy = structuredClone(p)
    const rows = learnedFeatures(p)
    expect(p).toEqual(copy)
    expect(learnedFeatures(JSON.parse(JSON.stringify(p)))).toEqual(rows)
    expect(new Set(FEATURE_NAMES).size).toBe(FEATURE_NAMES.length)
    for (const { x } of rows) {
      expect(x).toHaveLength(FEATURE_NAMES.length)
      expect(x.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true)
    }
    const plain = rows.find((row) => row.tile === 13)!
    const red = rows.find((row) => row.tile === 35)!
    for (const row of [plain, red]) {
      expect(row).toMatchObject({ shanten: 0, ukeire: 2 })
      expect(row.x[column('furitenWait')]).toBe(1)
      expect(row.x[column('dora')]).toBeGreaterThan(0)
    }
    expect(red.x[column('red')]).toBe(1)
    expect(plain.x[column('red')]).toBe(0)
    expect(plain.x[column('bonusKept')]).toBeGreaterThan(red.x[column('bonusKept')])
    state.match.points[2] = 0
    state.players[2].concealed.pop()
    expect(p).toEqual(copy)
  })

  it('orders genbutsu clockwise and retains called discards without counting them twice', () => {
    const state = example()
    const called = parseTenhou('5p')[0]
    state.discards.push({ seat: 3, tile: called })
    state.players[0].melds.push({ kind: 'chi', tiles: parseTenhou('456p') })
    for (const tile of parseTenhou('28p')) {
      state.discards.push({ seat: 0, tile })
      state.players[0].river.push(tile)
    }
    for (const tile of parseTenhou('45628p')) state.visible[tile.id]++
    const p = learnedPosition(seatView(state, options, 2))!
    expect(p.rivers[3]).toEqual([13])
    expect(p.seen[13]).toBe(3)
    const fives = learnedFeatures(p).filter((row) => row.tile === 13 || row.tile === 35)
    expect(fives).toHaveLength(2)
    for (const row of fives) {
      expect(row.ukeire).toBe(1)
      expect(row.safe).toEqual([true, false, false])
      expect(row.x[column('genbutsu1')]).toBe(1)
      expect(row.x[column('suji2')]).toBe(1)
      expect(row.x[column('genbutsu2')]).toBe(0)
    }
  })

  it('groups equivalent copies, masks kuikae by kind and preserves a four-tile kan', () => {
    const state = example('05p11234678s1z')
    const actor = state.players[2]
    actor.drawn = undefined
    actor.melds.push({ kind: 'chi', tiles: parseTenhou('345p') })
    actor.hand.melds = 1
    state.players[0].melds.push({ kind: 'ankan', tiles: parseTenhou('0555m') })
    state.discards.push({ seat: 1, tile: parseTenhou('5p')[0] })
    for (const t of parseTenhou('345p0555m')) state.visible[t.id]++
    const view = seatView(state, options, 2)
    const p = learnedPosition({ ...view, forbiddenDiscards: [13, 10] })!
    expect(p.melds[0]).toEqual([[34, 4, 4, 4]])
    expect(p.seen[4]).toBe(4)
    expect(p.legal).toEqual([18, 19, 20, 21, 23, 24, 25, 27])
    expect(learnedFeatures(p).map((row) => row.tile)).toEqual(p.legal)
    const all = learnedPosition(seatView(example('055m05p05s1234567z'), options, 2))!
    expect(all.legal).toEqual([4, 13, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36])
  })

  it('declines unsupported tables, locked hands and non-discard moments', () => {
    const view = seatView(example(), options, 2)
    const unsupported: Partial<SeatView>[] = [
      { sanma: true },
      { players: view.players.slice(1) },
      { format: 'tonpuu' },
      { format: undefined },
      { aka: false },
      { kiriageMangan: true },
      { riichiEnabled: false },
      { calledKan: false },
      { noKuikae: false },
      { riichi: true },
      { declarationDiscard: 0 },
      { discardHistory: undefined },
      { concealed: view.concealed.slice(1) },
      { forbiddenDiscards: view.concealed.map((t) => t.id) },
    ]
    for (const overrides of unsupported) {
      expect(learnedPosition({ ...view, ...overrides })).toBeNull()
    }
  })
})
