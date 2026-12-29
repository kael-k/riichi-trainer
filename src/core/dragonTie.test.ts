import { describe, expect, it } from 'vitest'
import { evTurnDecision } from './algorithm'
import { rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { createRound, seatView } from './round'
import { scoreHand } from './score'
import { HONOR, inTileSet, parseTenhou } from './tiles'

const id = (s: string) => parseTenhou(s)[0].id
const options = { model: HOUOU, objective: 'points' as const }

function fixture(code = '123456p234789s56z', sanma = false, extra = '', indicator = '8p') {
  const rules = {
    match: createMatch(sanma),
    format: 'hanchan' as const,
    aka: false,
    sanma,
    kiriageMangan: false,
    wins: true,
    calls: true,
    riichi: true,
  }
  const state = createRound([], sanma ? 3 : 4, rules, 'dragon-pair')
  const p = state.players[0]
  p.hand = handFromTenhou(code)
  p.concealed = parseTenhou(code)
  p.drawn = p.concealed.at(-1)
  state.visible.fill(0)
  state.doraIndicators = parseTenhou(indicator)
  for (const t of parseTenhou(indicator + extra)) state.visible[t.id]++
  state.liveWall.length = sanma ? 54 : 69
  return seatView(state, rules, 0)
}

// Independent enumeration for an ordinary riichi after 20
// other exposed tiles. Include the discarded honor and the winning copy.
function sumPayments(
  won: string,
  discard: string,
  sanma: boolean,
  tsumo: boolean,
  seat = HONOR + 1,
) {
  const concealed = parseTenhou(won)
  const remaining = Uint8Array.from({ length: 34 }, (_, i) => (inTileSet(i, sanma) ? 4 : 0))
  const visible = parseTenhou('8p11119999m112233445566p' + discard)
  for (const t of [...concealed, ...visible]) remaining[t.id]--
  const winTile = concealed.at(-1)!.id
  let sum = 0
  for (const [indicator, copies] of remaining.entries()) {
    if (!copies) continue
    const result = scoreHand({
      concealed,
      melds: [],
      doraIndicators: [id('8p')],
      uraIndicators: [indicator],
      kita: 0,
      rules: { sanma, honba: 0, kiriageMangan: false },
      ctx: {
        round: HONOR,
        seat,
        winTile,
        tsumo,
        riichi: true,
        doubleRiichi: false,
        ippatsu: false,
        haitei: false,
        houtei: false,
        chankan: false,
        rinshan: false,
      },
    })
    sum += copies * result!.payments.total
  }
  expect(remaining.reduce((a, b) => a + b, 0)).toBe(sanma ? 72 : 100)
  return sum
}

describe('A single dragon wait after a tied riichi discard', () => {
  for (const sanma of [false, true]) {
    it(`follows the full indicator cycle in ${sanma ? 'sanma' : 'yonma'} without changing EV`, () => {
      for (const [pair, cut, keep, indicator] of [
        ['56z', '6z', '5z', '7z'],
        ['67z', '7z', '6z', '5z'],
        ['57z', '5z', '7z', '6z'],
      ]) {
        const v = fixture('123456p234789s' + pair, sanma)
        for (const objective of ['points', 'placement'] as const) {
          const opts = { model: HOUOU, objective }
          const [a, b] = rankDiscards(v, opts)
          expect(a.ev).toBe(b.ev)
          expect(a.terms).toEqual(b.terms)
          expect([a.tile, b.tile]).toEqual([id(cut), id(keep)])
          const decision = evTurnDecision(v, opts)
          expect(decision.action).toMatchObject({ kind: 'discard', tile: id(cut) })
          expect(decision.comparison?.honorTie).toEqual({
            kept: id(keep),
            indicator: id(indicator),
            otherIndicator: id(keep),
            copies: 4,
            otherCopies: 3,
          })
        }
      }
    })
    it(`checks one physical ura slot with the actual ${sanma ? 'sanma' : 'yonma'} scorer`, () => {
      const white = sumPayments('123456p234789s55z', '6z', sanma, true)
      const green = sumPayments('123456p234789s66z', '5z', sanma, true)
      expect(white - green).toBe(sanma ? 4400 : 5900)
      // A later Red triplet can reverse the preference on a different route.
      const laterWhite = sumPayments('123456p789s77755z', '6z', sanma, false)
      const laterGreen = sumPayments('123456p789s77766z', '5z', sanma, false)
      expect(laterGreen - laterWhite).toBe(4800)
    })
  }

  it('requires an immediate declaration, tied value, unexposed dragons and a quiet board', () => {
    const v = fixture()
    for (const control of [
      { ...v, riichiEnabled: false },
      { ...v, wallLeft: 3 },
      { ...v, match: createMatch(false, { points: [900, 25000, 25000, 25000] }) },
      { ...v, players: v.players.map((p, i) => (i === 1 ? { ...p, riichi: true } : p)) },
      { ...v, threats: [{ seat: 1, discards: [id('4p')], passed: [], riichiTurn: 1 }] },
      fixture(undefined, false, '7z'),
      fixture(undefined, false, '5z'),
      fixture(undefined, false, '56z'),
      fixture(undefined, false, '', '7z'),
      fixture(undefined, false, '', '8p7s'),
      fixture('138p134589s23456z'),
      fixture('123456p234789s45z'),
    ])
      expect(evTurnDecision(control, options).comparison?.honorTie).toBeUndefined()
    expect(evTurnDecision(v, { model: STATISTICAL }).comparison?.honorTie).toBeUndefined()
    const green = evTurnDecision(fixture('223344666888s56z'), options)
    expect(green.comparison?.honorTie).toBeUndefined()
    expect(green.action).toMatchObject({ kind: 'discard', tile: id('5z') })
  })
})

describe('Immediate riichi on a guest wind', () => {
  // East in East round. For the independent payment check use a nondealer
  // holding two different guest winds in yonma, and the East dealer in sanma.
  for (const sanma of [false, true]) {
    it(`keeps South and cuts West with both signals aligned (${sanma ? 'sanma' : 'yonma'})`, () => {
      const v = fixture('123456p234789s23z', sanma)
      for (const objective of ['points', 'placement'] as const) {
        const opts = { model: HOUOU, objective }
        const [first, second] = rankDiscards(v, opts)
        expect(first.terms).toEqual(second.terms)
        expect(first.ev).toBe(second.ev)
        expect([first.tile, second.tile]).toEqual([id('3z'), id('2z')])
        const decision = evTurnDecision(v, opts)
        expect(decision.action).toMatchObject({ kind: 'discard', tile: id('3z') })
        expect(decision.comparison?.honorTie).toEqual({
          kept: id('2z'),
          indicator: id('1z'),
          otherIndicator: id('2z'),
          copies: 4,
          otherCopies: 3,
          earlierReturn: true,
        })
      }
      const seat = sanma ? HONOR : id('4z')
      const waitSouth = sumPayments('123456p234789s22z', '3z', sanma, true, seat)
      const waitWest = sumPayments('123456p234789s33z', '2z', sanma, true, seat)
      expect(waitSouth - waitWest).toBe(sanma ? 5800 : 5900)
    })
  }

  it('counts the West in hand even after it becomes a discard', () => {
    const v = fixture('123456p234789s34z')
    expect(evTurnDecision(v, options).comparison?.honorTie).toMatchObject({
      kept: id('3z'),
      indicator: id('2z'),
      otherIndicator: id('3z'),
      copies: 4,
      otherCopies: 3,
    })
    // Before committing to riichi, a later South triplet could leave only
    // one indicator for West. Three Wests can still indicate North.
    const laterWest = sumPayments('123456p789s22233z', '4z', false, false)
    const laterNorth = sumPayments('123456p789s22244z', '3z', false, false)
    expect(laterNorth).toBeGreaterThan(laterWest)
    const exposed = fixture('123456p234789s34z', false, '34z')
    expect(evTurnDecision(exposed, options).comparison?.honorTie).toMatchObject({
      copies: 4,
      otherCopies: 2,
      earlierReturn: true,
    })
  })

  it('vetoes a timing conflict only while a pon is possible, including across North → East', () => {
    // North in South round. East is next, West is upstream. North indicates
    // East and South indicates West. With a North out, ura favors cutting East.
    // Two suited dora keep the immediate riichi term positive even with
    // one winning copy. Pad to 19 prior discards in North's fifth turn.
    const north = (extra: string) => ({
      ...fixture(
        '123234p234789s13z',
        false,
        extra + (extra === '41133z' ? '11112222333344m' : '111122223333444455m'),
        '2p',
      ),
      seat: 3,
      seatWind: id('4z'),
      prevalentWind: id('2z'),
      dealer: false,
      match: createMatch(false, { prevalentWind: id('2z') }),
      turn: 5,
      wallLeft: 50,
    })
    const conflict = north('4z')
    const [a, b] = rankDiscards(conflict, options)
    expect(a.ev).toBe(b.ev)
    expect(a.terms.some((t) => t.kind === 'riichiOpportunity' && t.points > 0)).toBe(true)
    expect(a.honorTie).toBeUndefined()
    // Only one copy of each guest remains. Neither can be called for pon.
    const single = evTurnDecision(north('41133z'), options)
    expect(single.comparison?.honorTie).toEqual({
      kept: id('3z'),
      indicator: id('2z'),
      otherIndicator: id('4z'),
      copies: 4,
      otherCopies: 3,
    })
    // Reverse predecessor visibility. The two tests now agree on cutting West.
    const aligned = evTurnDecision(north('2z'), options)
    expect(aligned.action).toMatchObject({ kind: 'discard', tile: id('3z') })
    expect(aligned.comparison?.honorTie).toMatchObject({ indicator: id('4z'), earlierReturn: true })
  })

  it('leaves conflicting, asymmetric, non-riichi and bonus hands alone', () => {
    const v = fixture('123456p234789s23z')
    for (const control of [
      fixture('123456p234789s24z'), // equally available predecessors
      fixture('123456p234789s23z', false, '1z'), // also tied, 3 vs 3
      fixture('123456p234789s23z', false, '2z'), // unequal waits
      fixture('123456p234789s23z', false, '', '1z'), // South dora
      fixture('123456p234789s23z', false, '', '8p9p'),
      fixture('123456p234789s12z'), // both seat and round East
      { ...v, seatWind: id('2z'), dealer: false },
      { ...v, prevalentWind: id('3z') },
      fixture('123456p234s44423z'), // another wind group
      fixture('123456p234789s34z', true), // North can be extracted
      { ...fixture('123456p234789s23z', true), nuki: 1 },
      { ...v, river: parseTenhou('2z') },
      { ...v, riichiEnabled: false },
      { ...v, wallLeft: 3 },
      { ...v, players: v.players.map((p, i) => (i === 2 ? { ...p, riichi: true } : p)) },
      fixture('14688m2233p0s2346z'),
    ])
      expect(evTurnDecision(control, options).comparison?.honorTie).toBeUndefined()
    expect(evTurnDecision(v, { model: STATISTICAL }).comparison?.honorTie).toBeUndefined()
  })
})
