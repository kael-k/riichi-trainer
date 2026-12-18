import { describe, expect, it } from 'vitest'
import type { Meld } from './agari'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { yakumanClues } from './reviewYakuman'
import { actionStats } from './table'
import { parseTenhou, type ParsedTile } from './tiles'
import { dealtIndices, wallWithHands, wallWithPinned } from './wall'
import type { LogEntry } from './round'

const id = (tile: string) => parseTenhou(tile)[0].id
const dragon = id('7z')
const set = (code: string, kind: Meld['kind'] = 'pon'): Meld => ({
  kind,
  tiles: parseTenhou(code),
})
const melds = [set('555z'), set('666z')]
const player = (visible: Meld[] = [], riichi = false) => ({
  melds: visible,
  riichi,
  nuki: 0,
  river: [],
})
type View = Parameters<typeof yakumanClues>[0]
function view(meldsForEast = melds, unseen = 3, chosen = '7z'): View {
  const seen = new Uint8Array(34)
  seen[id(chosen)] = 4 - unseen
  return {
    seat: 1,
    hand: handFromTenhou(chosen),
    match: createMatch(false),
    players: [player(meldsForEast), player(), player(), player()],
    wallLeft: 12,
    sanma: false,
    threats: [],
    seen,
  }
}

describe('daisangen feed diagnostic', () => {
  it('reports the third dragon and copies from the discarder’s public view', () => {
    expect(yakumanClues(view(), dragon)).toEqual([
      { kind: 'feed', yaku: 'daisangen', tile: dragon, unseenCopies: 3, wind: 0, calledSets: true },
    ])
    const actor = view(melds, 2)
    // A prior own discard blocks East’s immediate ron, not a pon. It has already been included
    // in the actor’s two accounted-for copies. Don’t double-count it or declare it safe to feed.
    const ownRiver = { ...actor.players[0], river: parseTenhou('7z') }
    expect(
      yakumanClues({ ...actor, players: [ownRiver, ...actor.players.slice(1)] }, dragon),
    ).toMatchObject([{ unseenCopies: 2 }])
  })

  it('does not infer from insufficient evidence, a dead pair, the wrong discard or the final draw', () => {
    expect(yakumanClues(view([set('555z')]), dragon)).toEqual([])
    expect(yakumanClues(view([set('555z'), set('111z')]), dragon)).toEqual([])
    expect(yakumanClues(view([set('555z'), set('777z')]), dragon)).toEqual([])
    expect(yakumanClues(view(melds, 1), dragon)).toEqual([])
    expect(yakumanClues(view(), id('1z'))).toEqual([])
    expect(yakumanClues({ ...view(), wallLeft: 0 }, dragon)).toEqual([])
    expect(yakumanClues({ ...view(), sanma: true }, dragon)).toEqual([])
    expect(yakumanClues({ ...view(), forbiddenDiscards: [dragon] }, dragon)).toEqual([])
  })

  it('excludes a four-meld opponent with no room to hold the third dragon pair', () => {
    const four = [...melds, set('123m', 'chi'), set('789p', 'chi')]
    expect(yakumanClues(view(four, 2), dragon)).toEqual([])
    expect(yakumanClues(view(four.slice(0, -1), 2), dragon)).toMatchObject([{ unseenCopies: 2 }])
  })

  it('distinguishes a closed kan from a called prior set without guessing liability', () => {
    const west = player([set('5555z', 'ankan'), set('666z')])
    expect(
      yakumanClues({ ...view(), players: [player(), player(), west, player()] }, dragon),
    ).toMatchObject([{ wind: 2, calledSets: false }])
    expect(yakumanClues(view([set('5555z', 'minkan'), set('666z')]), dragon)).toMatchObject([
      { wind: 0, calledSets: true },
    ])
    expect(
      yakumanClues(
        { ...view(), players: [player(melds, true), player(), player(), player()] },
        dragon,
      ),
    ).toEqual([])
    expect(
      yakumanClues({ ...view(), players: [player(), player(melds), player(), player()] }, dragon),
    ).toEqual([])
  })

  it('flags the fourth wind only when three different wind sets leave room to call', () => {
    const east = view([set('111z'), set('222z'), set('333z')], 3, '4z')
    const wind = id('4z')
    expect(yakumanClues(east, wind)).toEqual([
      { kind: 'feed', yaku: 'daisuushii', wind: 0, tile: wind, unseenCopies: 3, calledSets: true },
    ])
    expect(yakumanClues({ ...east, wallLeft: 0 }, wind)).toEqual([])
    expect(yakumanClues(view([set('111z'), set('222z'), set('555z')], 3, '4z'), wind)).toEqual([])
    expect(yakumanClues(view([set('111z'), set('222z'), set('333z')], 1, '4z'), wind)).toEqual([])
  })

  it('flags a feasible all-honours pair on even the final discard, but not genbutsu', () => {
    const honours = [set('111z'), set('222z'), set('333z'), set('666z')]
    const east = { ...view(honours, 1), wallLeft: 0 }
    expect(yakumanClues(east, dragon)).toEqual([
      { kind: 'pair', yaku: 'tsuuiisou', wind: 0, tile: dragon, unseenCopies: 1 },
    ])
    expect(yakumanClues(view(honours, 0), dragon)).toEqual([])
    expect(yakumanClues(view(honours.slice(1), 3, '7z'), dragon)).toEqual([])
    expect(
      yakumanClues({ ...east, discardHistory: [{ seat: 0, tile: parseTenhou('7z')[0] }] }, dragon),
    ).toEqual([])
    expect(
      yakumanClues({ ...east, threats: [{ seat: 0, discards: [], passed: [dragon] }] }, dragon),
    ).toEqual([])
  })

  it('requires every tile in the exposed sets and the possible pair to be green', () => {
    const green = [set('234s', 'chi'), set('666s'), set('888s'), set('666z')]
    expect(yakumanClues(view(green, 2, '4s'), id('4s'))).toEqual([
      { kind: 'pair', yaku: 'ryuuiisou', wind: 0, tile: id('4s'), unseenCopies: 2 },
    ])
    expect(yakumanClues(view(green, 3, '5s'), id('5s'))).toEqual([])
    expect(yakumanClues(view([set('345s', 'chi'), ...green.slice(1)], 2, '4s'), id('4s'))).toEqual(
      [],
    )
  })

  it('distinguishes a real fourth-wind feed from the subsequent all-honours ron possibility', () => {
    const pin = new Map<number, ParsedTile>()
    const hands = [
      '789p1s112233445z',
      '234m234p234s1234z',
      '789m156p345s1235z',
      '11789m68p178s344z',
    ]
    hands.forEach((hand, seat) =>
      parseTenhou(hand).forEach((t, i) => pin.set(dealtIndices(seat, 4)[i], t)),
    )
    parseTenhou('9s345p8s6m2s').forEach((t, i) => pin.set(52 + i, t))
    const wall = wallWithPinned(pin, false, false, 'native-daisuushii')
    const discard = (seat: number, code: string): LogEntry => ({
      kind: 'discard',
      seat,
      tile: parseTenhou(code)[0],
      fromDrawn: false,
      riichi: false,
    })
    const pon = (code: string): LogEntry => ({
      kind: 'call',
      seat: 0,
      from: 1,
      call: { kind: 'pon', from: [id(code), id(code)] },
    })
    const log: LogEntry[] = [
      discard(0, '9s'),
      discard(1, '1z'),
      pon('1z'),
      discard(0, '7p'),
      discard(1, '2z'),
      pon('2z'),
      discard(0, '8p'),
      discard(1, '3z'),
      pon('3z'),
      discard(0, '9p'),
      discard(1, '4z'),
      pon('4z'),
      discard(0, '1s'),
      discard(1, '8s'),
      discard(2, '5z'),
      { kind: 'win', seat: 0, from: 2 },
    ]
    const round = { wall, match: createMatch(false), log }
    const rules = { sanma: false, aka: false, kiriageMangan: false }
    expect(actionStats({ round, rules, at: 10, importedReplay: true })).toMatchObject({
      kind: 'discard',
      yakumanClues: [
        { kind: 'feed', yaku: 'daisuushii', wind: 0, tile: id('4z'), unseenCopies: 3 },
      ],
    })
    expect(actionStats({ round, rules, at: 14, importedReplay: true })).toMatchObject({
      kind: 'discard',
      yakumanClues: [{ kind: 'pair', yaku: 'tsuuiisou', wind: 0, tile: id('5z'), unseenCopies: 3 }],
    })
  })

  it('adds a clue only to imported playback, without changing any policy or model values', () => {
    const discard = (seat: number, code: string): LogEntry => ({
      kind: 'discard',
      seat,
      tile: parseTenhou(code)[0],
      fromDrawn: false,
      riichi: false,
    })
    const pon = (code: string): LogEntry => ({
      kind: 'call',
      seat: 0,
      from: 1,
      call: { kind: 'pon', from: [id(code), id(code)] },
    })
    // Exact actor POV: East calls two dragons off South. The third is in South's hand.
    // East does not hold the last pair in this synthetic wall; the review must not peek.
    const log = [
      discard(0, '9s'),
      discard(1, '5z'),
      pon('5z'),
      discard(0, '1s'),
      discard(1, '6z'),
      pon('6z'),
      discard(0, '5s'),
      discard(1, '7z'),
    ]
    const job = {
      round: {
        match: createMatch(false),
        log,
        wall: wallWithHands(
          [parseTenhou('123m147p159s5566z'), parseTenhou('234m678p234s1567z')],
          false,
          false,
          'daisangen-public-replay',
        ),
      },
      rules: { sanma: false, aka: false, kiriageMangan: false },
      at: log.length - 1,
    }
    const replay = actionStats({ ...job, importedReplay: true })
    expect(replay?.kind).toBe('discard')
    if (replay?.kind !== 'discard') throw new Error('expected a priced discard')
    const { yakumanClues: clues, ...rest } = replay
    expect(clues).toMatchObject([{ tile: dragon, wind: 0, calledSets: true }])
    expect(rest).toEqual(actionStats(job))
  })
})
