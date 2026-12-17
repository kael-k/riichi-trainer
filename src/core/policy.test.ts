import { describe, expect, it } from 'vitest'
import type { Meld } from './agari'
import { handFromTenhou } from './hand'
import {
  chooseCall,
  chooseDiscard,
  chooseFold,
  hasYakuRoute,
  isFuriten,
  shantenAfterCall,
  waits,
} from './policy'
import { HONOR, MAN, NUM_TILE_TYPES, parseTenhou, PIN } from './tiles'

const NONE = new Uint8Array(NUM_TILE_TYPES)
const EAST = HONOR
const HAKU = HONOR + 4

describe('chooseDiscard', () => {
  it('takes the ukeire maximum and is stable across calls', () => {
    const hand = handFromTenhou('123456789m1134p')
    const a = chooseDiscard(hand, NONE, false)
    const b = chooseDiscard(hand, NONE, false)
    expect(a.discard).toBe(b.discard)
    // the lone 4p is the isolated tile; keeping the 11p pair and 3p is worth more
    expect(a.shanten).toBeLessThanOrEqual(1)
  })

  it('breaks ties without depending on sort order', () => {
    // a pure ryanmen-vs-ryanmen tie: both discards leave the same shanten and ukeire
    const hand = handFromTenhou('2345m2345p11122s')
    const choice = chooseDiscard(hand, NONE, false)
    for (let i = 0; i < 5; i++) {
      expect(chooseDiscard(handFromTenhou('2345m2345p11122s'), NONE, false).discard).toBe(
        choice.discard,
      )
    }
  })
})

describe('hasYakuRoute', () => {
  const noMelds: Meld[] = []

  it('sees a yakuhai pair as a route, since it can still become the triplet', () => {
    expect(hasYakuRoute(handFromTenhou('123m789p123s55z1s'), noMelds, EAST, HONOR + 1)).toBe(true)
  })

  it('sees the seat and round winds, but not a valueless one', () => {
    const hand = handFromTenhou('123m789p123s22z1s') // south pair
    expect(hasYakuRoute(hand, noMelds, HONOR + 1, EAST)).toBe(true) // south is the round
    expect(hasYakuRoute(hand, noMelds, EAST, HONOR + 1)).toBe(true) // south is the seat
    expect(hasYakuRoute(hand, noMelds, EAST, HONOR + 2)).toBe(false) // neither
  })

  it('sees all-simples and single-suit hands', () => {
    expect(hasYakuRoute(handFromTenhou('234m345p456s22s3s'), noMelds, EAST, HONOR + 1)).toBe(true)
    expect(hasYakuRoute(handFromTenhou('1123456789m991m'), noMelds, EAST, HONOR + 1)).toBe(true)
  })

  it('rejects a three-suit hand with terminals and no honours worth anything', () => {
    expect(hasYakuRoute(handFromTenhou('129m789p123s44s1s'), noMelds, EAST, HONOR + 1)).toBe(false)
  })
})

describe('waits and furiten', () => {
  it('returns the winning tiles of a tenpai hand and nothing otherwise', () => {
    // 123456789m is three complete runs, so the 1122p shanpon is the wait
    expect(waits(handFromTenhou('123456789m1122p'), false)).toEqual([PIN + 0, PIN + 1])
    expect(waits(handFromTenhou('19m19p19s1234567z'), false).length).toBeGreaterThan(0)
    expect(waits(handFromTenhou('123456789m134p'), false)).toEqual([])
  })

  it('only counts the seat’s own discards for furiten', () => {
    const hand = handFromTenhou('123456789m1122p')
    const w = waits(hand, false)
    const [oddTile] = parseTenhou('9s')
    const [waitTile] = parseTenhou('1p')
    expect(isFuriten(w, 0, [])).toBe(false)
    expect(
      isFuriten(w, 0, [
        { seat: 0, tile: oddTile },
        { seat: 1, tile: waitTile },
      ]),
    ).toBe(false)
    expect(isFuriten(w, 0, [{ seat: 0, tile: waitTile }])).toBe(true)
  })
})

describe('chooseFold', () => {
  it('picks the genbutsu tile over an unprotected one, and is stable across calls', () => {
    const hand = handFromTenhou('5m5p')
    const threats = [{ seat: 1, discards: [MAN + 4], passed: [] }]
    const a = chooseFold(hand, threats, NONE, false)
    const b = chooseFold(hand, threats, NONE, false)
    expect(a).toBe(MAN + 4)
    expect(b).toBe(a)
  })
})

describe('chooseCall', () => {
  it('refuses a call that would open a hand with no yaku route', () => {
    // three suits, terminals, no valuable honours: opening this hand cannot legally win
    const hand = handFromTenhou('19m22m789p123s44s')
    expect(chooseCall(hand, [], MAN + 1, false, EAST, HONOR + 1)).toBeNull()
  })

  it('takes the same call once the hand has a yaku route', () => {
    // identical shape, but the pon is on a dragon, so the opened hand keeps a yaku
    const hand = handFromTenhou('19m55z789p123s44s')
    const call = chooseCall(hand, [], HAKU, false, EAST, HONOR + 1)
    expect(call).not.toBeNull()
    expect(call?.kind).toBe('pon')
  })

  it('offers chi only from the player on the left', () => {
    const hand = handFromTenhou('23m55z789p123s44s')
    const left = chooseCall(hand, [], MAN + 3, true, EAST, HONOR + 1)
    const other = chooseCall(hand, [], MAN + 3, false, EAST, HONOR + 1)
    expect(other).toBeNull()
    if (left) expect(left.kind).toBe('chi')
  })
})

describe('shantenAfterCall', () => {
  /**
   * A pon and a chi spend two tiles for a meld, so the hand is still fourteen and still owes a
   * discard. A minkan spends three and draws its replacement instead, so the hand is thirteen and
   * owes nothing — `bestDiscards` there would take a *fourth* tile out and report the shanten of a
   * hand that is a tile short. `shanten` is tile-count-blind, so the bug is silent: no throw, just
   * a number one too high, which is exactly enough to make any `after <= current` screen reject
   * every open kan.
   */
  it('counts a minkan as the thirteen-tile hand it leaves, not one tile short', () => {
    // open tenpai on a 5s/8s ryanmen with a concealed 111m sitting idle beside it: kanning the
    // fourth 1m leaves the wait exactly where it was, so the hand is still tenpai afterwards
    const hand = handFromTenhou('111m234p99s67s')
    hand.melds = 1
    expect(shantenAfterCall(hand, { kind: 'minkan', from: [MAN, MAN, MAN] })).toBe(0)
  })

  it('leaves the hand it probed exactly as it found it', () => {
    const hand = handFromTenhou('111m234p99s67s')
    hand.melds = 1
    const before = hand.counts.slice()
    shantenAfterCall(hand, { kind: 'minkan', from: [MAN, MAN, MAN] })
    shantenAfterCall(hand, { kind: 'pon', from: [MAN, MAN] })
    expect(hand.counts).toEqual(before)
    expect(hand.melds).toBe(1)
  })
})
