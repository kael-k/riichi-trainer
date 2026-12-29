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

// Independent enumeration for a nondealer ordinary riichi after 20
// other exposed tiles. Include the discarded dragon and the winning copy.
function sumPayments(won: string, discard: string, sanma: boolean, tsumo: boolean) {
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
        seat: HONOR + 1,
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
          expect(decision.comparison?.dragonTie).toEqual({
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
      fixture('123456p234789s34z'),
    ])
      expect(evTurnDecision(control, options).comparison?.dragonTie).toBeUndefined()
    expect(evTurnDecision(v, { model: STATISTICAL }).comparison?.dragonTie).toBeUndefined()
    const green = evTurnDecision(fixture('223344666888s56z'), options)
    expect(green.comparison?.dragonTie).toBeUndefined()
    expect(green.action).toMatchObject({ kind: 'discard', tile: id('5z') })
  })
})
