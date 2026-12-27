import { describe, expect, it } from 'vitest'
import { evTurnDecision } from './algorithm'
import { evaluateDiscards } from './efficiency'
import { rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { createRound, seatView } from './round'
import { parseTenhou } from './tiles'

const id = (code: string) => parseTenhou(code)[0].id
const opts = { model: HOUOU, objective: 'points' } as const

// A controlled public pool, one ordinary self-draw, no calls or declarations to come.
function position(sanma: boolean, tiles: string, opened?: string) {
  const players = sanma ? 3 : 4
  const options = {
    sanma,
    aka: false,
    riichi: false,
    wins: true,
    calls: false,
    match: createMatch(sanma),
  }
  const state = createRound([], players, options, 'ready-cuts')
  const seat = state.players[1]
  if (opened) seat.melds = [{ kind: sanma ? 'pon' : 'chi', tiles: parseTenhou(opened) }]
  seat.hand = handFromTenhou(tiles, seat.melds.length)
  seat.concealed = parseTenhou(tiles)
  seat.drawn = seat.concealed.at(-1)
  state.doraIndicators = parseTenhou('6p')
  state.visible.fill(0)
  for (const t of [...state.doraIndicators, ...seat.melds.flatMap((m) => m.tiles)])
    state.visible[t.id]++
  state.liveWall.length = players + 1
  return seatView(state, options, 1)
}

describe('Heuristic discards into tenpai', () => {
  it.each([
    {
      sanma: false,
      opened: '234m',
      tiles: '3457p3456789s',
      cut: '9s',
      outs: 3,
      pool: 121,
      payout: 4000,
    },
    {
      sanma: true,
      opened: '333s',
      tiles: '12334567p234s',
      cut: '1p',
      outs: 2,
      pool: 93,
      payout: 1500,
    },
  ])(
    'finds the only ordinary win with $opened open',
    ({ sanma, opened, tiles, cut, outs, pool, payout }) => {
      const v = position(sanma, tiles, opened)
      const options = evaluateDiscards(v.hand, v.seen, sanma)
      const fast = options.slice(0, 3)
      const rows = rankDiscards(v, opts)
      // Include even the fifth tenpai option in sanma, without expanding to deeper cuts.
      expect(new Set(rows.map((r) => r.tile))).toEqual(
        new Set(options.filter((o) => o.shanten === 0).map((o) => o.discard)),
      )
      expect(rows.filter((r) => r.outlook!.soloWin > 0).map((r) => r.tile)).toEqual([id(cut)])
      // The three widest alternatives are all tenpai without a qualifying yaku.
      for (const { discard, shanten } of fast) {
        expect(shanten).toBe(0)
        expect(rows.find((r) => r.tile === discard)?.outlook?.soloWin).toBe(0)
      }
      expect(rows[0].tile).toBe(id(cut))
      expect(rows[0].outlook?.soloWin).toBeCloseTo(outs / pool, 12)
      expect(rows[0].outlook?.score).toBeCloseTo((outs * payout) / pool, 10)
      expect(rows[0]).toEqual(rankDiscards(v, { ...opts, exhaustive: true })[0])
      for (const objective of ['points', 'placement'] as const)
        expect(evTurnDecision(v, { model: HOUOU, objective }).action).toMatchObject({
          kind: 'discard',
          tile: id(cut),
        })
      expect(
        rankDiscards(v, { model: STATISTICAL })
          .map((r) => r.tile)
          .sort(),
      ).toEqual(fast.map((r) => r.discard).sort())
    },
  )

  it('can keep a narrower closed wait for its payment, while retaining the safe cuts', () => {
    const v = position(false, '112334445566p99s')
    const rows = rankDiscards(v, opts)
    const widest = rows.find((r) => r.tile === id('1p'))!
    expect(rows[0].tile).toBe(id('4p'))
    expect(rows[0].outlook!.soloWin).toBeLessThan(widest.outlook!.soloWin)
    expect(rows[0].outlook!.score).toBeGreaterThan(widest.outlook!.score!)
    const danger = { ...v, threats: [{ seat: 2, discards: [id('9s')], passed: [], riichiTurn: 4 }] }
    const priced = rankDiscards(danger, opts)
    expect(priced.find((r) => r.tile === id('9s'))?.dealIn).toBe(0)
    expect(priced.map((r) => r.tile)).toContain(id('4p'))
    expect(
      rankDiscards({ ...v, forbiddenDiscards: [id('4p')] }, opts).map((r) => r.tile),
    ).not.toContain(id('4p'))
    expect(rankDiscards({ ...v, riichi: true }, opts)).toHaveLength(3)
  })
})
