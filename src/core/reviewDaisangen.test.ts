import { describe, expect, it } from 'vitest'
import type { Meld } from './agari'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { daisangenFeeds } from './reviewDaisangen'
import { actionStats } from './table'
import { parseTenhou } from './tiles'
import { wallWithHands } from './wall'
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
type View = Parameters<typeof daisangenFeeds>[0]
function view(meldsForEast = melds, unseen = 3): View {
  const seen = new Uint8Array(34)
  seen[dragon] = 4 - unseen
  return {
    seat: 1,
    hand: handFromTenhou('7z'),
    match: createMatch(false),
    players: [player(meldsForEast), player(), player(), player()],
    wallLeft: 12,
    sanma: false,
    seen,
  }
}

describe('daisangen feed diagnostic', () => {
  it('reports the third dragon and copies from the discarder’s public view', () => {
    expect(daisangenFeeds(view(), dragon)).toEqual([
      { tile: dragon, unseenCopies: 3, wind: 0, twoCalledSets: true },
    ])
    const actor = view(melds, 2)
    // A prior own discard blocks East’s immediate ron, not a pon. It has already been included
    // in the actor’s two accounted-for copies. Don’t double-count it or declare it safe to feed.
    const ownRiver = { ...actor.players[0], river: parseTenhou('7z') }
    expect(
      daisangenFeeds({ ...actor, players: [ownRiver, ...actor.players.slice(1)] }, dragon),
    ).toMatchObject([{ unseenCopies: 2 }])
  })

  it('does not infer from insufficient evidence, a dead pair, the wrong discard or the final draw', () => {
    expect(daisangenFeeds(view([set('555z')]), dragon)).toEqual([])
    expect(daisangenFeeds(view([set('555z'), set('111z')]), dragon)).toEqual([])
    expect(daisangenFeeds(view([set('555z'), set('777z')]), dragon)).toEqual([])
    expect(daisangenFeeds(view(melds, 1), dragon)).toEqual([])
    expect(daisangenFeeds(view(), id('1z'))).toEqual([])
    expect(daisangenFeeds({ ...view(), wallLeft: 0 }, dragon)).toEqual([])
    expect(daisangenFeeds({ ...view(), sanma: true }, dragon)).toEqual([])
    expect(daisangenFeeds({ ...view(), forbiddenDiscards: [dragon] }, dragon)).toEqual([])
  })

  it('excludes a four-meld opponent with no room to hold the third dragon pair', () => {
    const four = [...melds, set('123m', 'chi'), set('789p', 'chi')]
    expect(daisangenFeeds(view(four, 2), dragon)).toEqual([])
    expect(daisangenFeeds(view(four.slice(0, -1), 2), dragon)).toMatchObject([{ unseenCopies: 2 }])
  })

  it('distinguishes a closed kan from a called prior set without guessing liability', () => {
    const west = player([set('5555z', 'ankan'), set('666z')])
    expect(
      daisangenFeeds({ ...view(), players: [player(), player(), west, player()] }, dragon),
    ).toMatchObject([{ wind: 2, twoCalledSets: false }])
    expect(daisangenFeeds(view([set('5555z', 'minkan'), set('666z')]), dragon)).toMatchObject([
      { wind: 0, twoCalledSets: true },
    ])
    expect(
      daisangenFeeds(
        { ...view(), players: [player(melds, true), player(), player(), player()] },
        dragon,
      ),
    ).toEqual([])
    expect(
      daisangenFeeds({ ...view(), players: [player(), player(melds), player(), player()] }, dragon),
    ).toEqual([])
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
    const { daisangenFeeds: clues, ...rest } = replay
    expect(clues).toMatchObject([{ tile: dragon, wind: 0, twoCalledSets: true }])
    expect(rest).toEqual(actionStats(job))
  })
})
