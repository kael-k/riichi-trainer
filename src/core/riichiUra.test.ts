import { describe, expect, it } from 'vitest'
import { evTurnDecision, type SeatView } from './algorithm'
import { decodeLog } from './actionLog'
import { HOUOU } from './evModel'
import { hououDeclarationEdge } from './hououRiichi'
import { createMatch } from './match'
import { createRound, finishTurn, seatView } from './round'
import { actionStats, replayTo } from './table'
import { handFromTenhou } from './hand'
import { uraOutcomes } from './riichiUra'
import { scoreHand, type ScoreInput } from './score'
import { parseTenhou } from './tiles'

const id = (text: string) => parseTenhou(text)[0].id
function literalOutcomes(items: number[], take: number): number[][] {
  if (!take) return [[]]
  return items.flatMap((item, index) =>
    literalOutcomes(items.slice(index + 1), take - 1).map((tail) => [item, ...tail]),
  )
}

describe('Heuristic ura prior conditional on a particular winning copy', () => {
  for (const sanma of [false, true])
    for (const slots of [1, 2, 3, 4, 5])
      it(`agrees with every physical indicator subset: ${sanma ? 'sanma' : 'yonma'}, ${slots} slot(s)`, () => {
        // Closed kan is four physical bonus tiles, not three. 9m turns to 1m in both
        // variants, 1m turns to 9m only in sanma. West indicates extracted North.
        const concealed = parseTenhou('111m789p456s9m')
        const melds = [{ kind: 'ankan' as const, tiles: parseTenhou('3333s') }]
        const opposite = id('9m')
        const view: Pick<SeatView, 'hand' | 'melds' | 'nuki' | 'sanma' | 'doraIndicators'> = {
          hand: handFromTenhou('111m789p456s9m'),
          melds,
          nuki: sanma ? 2 : 0,
          sanma,
          doraIndicators: parseTenhou('12345p').slice(0, slots),
        }
        const pool = parseTenhou('199m278p22s333z').map((t) => t.id)
        const counts = new Uint8Array(34)
        for (const tile of pool) counts[tile]++
        const before = counts.slice()
        const actual = uraOutcomes(view, counts, opposite)
        expect(counts).toEqual(before)
        pool.splice(pool.indexOf(opposite), 1) // one of the two unseen 9m is our winning copy
        const sets = literalOutcomes(pool, slots)
        const input: ScoreInput = {
          concealed: [...concealed, { id: opposite, red: false }],
          melds,
          kita: view.nuki,
          ctx: {
            round: 27,
            seat: 28,
            winTile: opposite,
            tsumo: false,
            riichi: true,
            doubleRiichi: false,
            ippatsu: false,
            haitei: false,
            houtei: false,
            rinshan: false,
            chankan: false,
          },
          doraIndicators: view.doraIndicators.map((t) => t.id),
          uraIndicators: [],
          rules: { sanma, honba: 2, kiriageMangan: false },
        }
        const expected = new Map<number, number>()
        for (const indicators of sets) {
          const value = scoreHand({ ...input, uraIndicators: indicators })!.dora.ura
          expected.set(value, (expected.get(value) ?? 0) + 1)
        }
        expect(actual.map((row) => row.han).sort((a, b) => a - b)).toEqual(
          [...expected.keys()].sort((a, b) => a - b),
        )
        for (const row of actual) {
          expect(row.probability).toBeCloseTo(expected.get(row.han)! / sets.length, 12)
          expect(row.indicators).toHaveLength(slots)
          expect(scoreHand({ ...input, uraIndicators: row.indicators })!.dora.ura).toBe(row.han)
        }
      })
})

describe('the live declaration decision', () => {
  for (const double of [false, true]) {
    it(`prices the stick, every scored outcome and placement utility separately (double=${double})`, () => {
      const options = {
        sanma: false,
        aka: false,
        calls: false,
        wins: true,
        riichi: true,
        match: createMatch(false, { riichiSticks: 2, honba: 1 }),
      }
      const state = createRound([], 4, options, 'ura-utility')
      const concealed = parseTenhou('123456789p111s5z')
      const view = {
        ...seatView(state, options, 0),
        concealed,
        hand: handFromTenhou('123456789p111s5z'),
        river: [],
        furiten: true,
        turn: double ? 1 : 4,
        wallLeft: 4,
        doraIndicators: parseTenhou('34m'),
      }
      const bag = parseTenhou('355m228p13s4556z').map((t) => t.id)
      const win = id('5z')
      const unseen = new Uint8Array(34)
      for (const t of bag) unseen[t]++
      const board = {
        dealer: true,
        turn: view.turn,
        drawsLeft: 1,
        unseen,
        dora: [],
        tsumoChance: 0,
        rules: { sanma: false, kiriageMangan: false, honba: 1 },
      }
      const utility = (points: number) => Math.sign(points) * Math.sqrt(Math.abs(points))
      let expected = 0
      for (let k = 0; k < bag.length; k++) {
        if (bag[k] !== win) {
          expected += utility(-1000) / bag.length
          continue
        }
        const input: ScoreInput = {
          concealed: [...concealed, { id: win, red: false }],
          melds: [],
          kita: 0,
          doraIndicators: view.doraIndicators.map((t) => t.id),
          uraIndicators: [],
          rules: board.rules,
          ctx: {
            round: 27,
            seat: 27,
            tsumo: true,
            riichi: false,
            doubleRiichi: false,
            winTile: win,
            ippatsu: false,
            haitei: false,
            houtei: false,
            rinshan: false,
            chankan: false,
          },
        }
        const dama = utility(scoreHand(input)!.payments.total + 2000)
        const space = literalOutcomes(
          bag.filter((_, i) => i !== k),
          2,
        )
        for (const indicators of space) {
          const ready = scoreHand({
            ...input,
            ctx: { ...input.ctx, riichi: !double, doubleRiichi: double },
            uraIndicators: indicators,
          })!
          expected += (utility(ready.payments.total + 2000) - dama) / (bag.length * space.length)
        }
      }
      expect(hououDeclarationEdge(view, board, [], 0, null, utility)).toBeCloseTo(expected, 11)
    })
  }

  it('declares on the same 6s that Match review recommends, without reading the real ura stack', () => {
    const seed = 'ura-edge-holdout-v1-4-69'
    const rules = { sanma: false, aka: true, kiriageMangan: false, format: 'hanchan' as const }
    const match = createMatch(false, { pao: true })
    const options = {
      ...rules,
      match,
      calls: true,
      riichi: true,
      wins: true,
      calledKan: true,
      noKuikae: true,
    }
    const wall = createRound([], 4, options, seed).wall
    const log = decodeLog(
      'D07zD14pD21mTD35zD01mD15zD22zD31zTC03P1z1zD04pD11zD22sTD33zD02sD17zD25sD34zD09mD14zD28pTD33zTD07sTD10sD22pD31mD01sTD11sD29pD32sD01sTD15sTD20pTD33pD04zTD19pD25zTD32mTD01sTD11pD29pTD38sD08pTD16sR',
    )
    const at = log.length - 1
    const hand = { match, wall, log }
    const played = replayTo(hand, rules, at)
    const player = played.round.players[1]
    player.algorithm = 'ev'
    player.ev = { model: 'houou', objective: 'placement' }
    const view = seatView(played.round, played.options, 1)
    const opts = { model: HOUOU, objective: 'placement' as const }
    const decision = evTurnDecision(view, opts)
    expect(decision).toMatchObject({
      action: { kind: 'discard', tile: id('6s') },
      comparison: { branch: 'push', riichiOpportunity: expect.any(Number) },
    })
    // Swap the real hidden indicators with a different latent ordering. Neither the ranking
    // nor the eventual decision to buy the stick may consult it.
    played.round.uraStack.reverse()
    expect(evTurnDecision(seatView(played.round, played.options, 1), opts)).toEqual(decision)
    expect(
      actionStats({ round: hand, rules, at, hououObjective: 'placement' })?.policy,
    ).toMatchObject({ kind: 'turn', decision })
    expect(finishTurn(played.round, played.options)).toContainEqual({ kind: 'riichi', seat: 1 })
    expect(player.river.at(-1)).toMatchObject({ id: id('6s'), riichi: true })
  })
})
