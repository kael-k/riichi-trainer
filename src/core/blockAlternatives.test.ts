import { describe, expect, it } from 'vitest'
import { evTurnDecision } from './algorithm'
import { blockAlternatives, progressProfile } from './blockAlternatives'
import { ordinaryProjection } from './closedRoutes'
import { evaluateDiscards } from './efficiency'
import { rankDiscards, reconsiderBlock } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { createRound, seatView } from './round'
import { parseTenhou } from './tiles'

const id = (code: string) => parseTenhou(code)[0].id
const points = { model: HOUOU, objective: 'points' as const }
const placement = { model: HOUOU, objective: 'placement' as const }

// Only the public state of South's decision. The linked Match test exercises
// the actual pass and draw, placement review and exhaustive points table.
function fixture(tiles = '14688m2233p0s2346z', indicator = '2m', exposed = '4p', repeat = true) {
  const options = {
    match: repeat
      ? createMatch(false, {
          points: [28000, 24000, 24000, 24000],
          honba: 1,
          dealerRepeat: 1,
          pao: true,
        })
      : createMatch(false),
    format: 'hanchan' as const,
    aka: true,
    sanma: false,
    kiriageMangan: false,
    wins: true,
    calls: true,
    riichi: true,
  }
  const state = createRound([], 4, options, 'block-control')
  const seat = state.players[1]
  seat.hand = handFromTenhou(tiles)
  seat.concealed = parseTenhou(tiles)
  seat.drawn = seat.concealed.at(-1)
  state.visible.fill(0)
  state.doraIndicators = parseTenhou(indicator)
  for (const t of parseTenhou(indicator + exposed)) state.visible[t.id]++
  state.liveWall.length = 68
  return seatView(state, options, 1)
}

describe('Comparing ordinary blocks on a seven-pairs tie', () => {
  it('keeps the block and live value honors without changing raw prices or classic grades', () => {
    const v = fixture(),
      classic = evaluateDiscards(v.hand, v.seen)
    const raw = rankDiscards(v, { ...points, exhaustive: true })
    expect(raw[0].tile).toBe(id('4m'))
    expect(raw[0].ev).toBeCloseTo(155.3024, 3)
    expect(raw.find((r) => r.tile === id('3z'))!.ev).toBeCloseTo(38.938, 3)
    for (const opts of [points, placement]) {
      const decision = evTurnDecision(v, opts)
      expect(decision.action).toMatchObject({ kind: 'discard', tile: id('3z') })
      expect(decision.comparison?.branch).toBe('push')
      const block = decision.comparison!.block!
      expect(block).toMatchObject({
        from: id('4m'),
        target: 3,
        before: 4344 / 14280,
        after: 10548 / 14280,
        overallBefore: 4578 / 14280,
        overallAfter: 5636 / 14280,
      })
      expect(block.exchangeAfter).toBeGreaterThan(block.exchangeBefore)
      expect(block.exchangeAfter).toBeCloseTo(opts === points ? 567.177 : 0.6794, 3)
    }
    expect(rankDiscards(v, { ...points, exhaustive: true })).toEqual(raw)
    expect(evaluateDiscards(v.hand, v.seen)).toEqual(classic)
    expect(evTurnDecision(v, { model: STATISTICAL }).comparison?.block).toBeUndefined()
  })

  it('compares physical first-draw distributions without privileging a particular wind', () => {
    const view = fixture()
    function profile(code: string) {
      const counts = view.hand.counts.slice()
      counts[id(code)]--
      const hand = { counts, melds: 0 }
      const p = progressProfile(hand, view.seen, 3, 2)
      expect(p.ordinary).toBe(ordinaryProjection(hand, view.seen, 17, 3).twoDrawProgress)
      return p
    }
    const west = profile('3z'),
      broken = profile('4m')
    expect(west).toEqual(profile('4z'))
    expect(west.normal).toHaveLength(120)
    expect(west.normal.every((n, i) => n > broken.normal[i])).toBe(true)
    expect(west.mixed.every((n, i) => n >= broken.mixed[i])).toBe(true)
    expect(west.mixed.filter((n, i) => n > broken.mixed[i])).toHaveLength(40)
    // Change which wind is a value honor, leaving the shape identical.
    expect(
      evTurnDecision({ ...view, seatWind: id('3z'), prevalentWind: id('2z') }, points).action,
    ).toMatchObject({ kind: 'discard', tile: id('4z') })
  })

  it('declines a bonus loss, unequal public counts, open or threatened tables and forced cuts', () => {
    const view = fixture(),
      ranked = rankDiscards(view, points)
    const pair = [ranked[0], ranked.find((r) => r.tile === id('3z'))!]
    expect(blockAlternatives(view, pair)).toBeDefined()
    const seen = view.seen.slice()
    seen[id('3z')]++
    const threats = [{ seat: 2, discards: [id('4p')], passed: [], riichiTurn: 1 }]
    for (const overrides of [
      { sanma: true },
      { riichi: true },
      { drawn: undefined },
      { seen },
      { threats },
      { doraIndicators: parseTenhou('2z') },
      { doraIndicators: parseTenhou('3m') },
      { players: view.players.map((p, i) => (i === 2 ? { ...p, riichi: true } : p)) },
    ]) {
      expect(blockAlternatives({ ...view, ...overrides }, pair)).toBeUndefined()
    }
    expect(
      evTurnDecision({ ...view, forbiddenDiscards: [id('3z')] }, points).comparison?.block,
    ).toBeUndefined()
  })

  it('keeps the original decision when exchanges do not confirm the short horizon', () => {
    const v = fixture('114m229p3066s2346z', '7m', '', false)
    const ranked = rankDiscards(v, placement)
    expect(ranked[0].tile).toBe(id('3s'))
    expect(blockAlternatives(v, ranked)?.alternatives.some((a) => a.row.tile === id('2z'))).toBe(
      true,
    )
    expect(reconsiderBlock(v, placement, ranked)).toBeUndefined()
    const decision = evTurnDecision(v, placement)
    expect(decision.action).toMatchObject({ kind: 'discard', tile: id('3s') })
    expect(decision.comparison?.block).toBeUndefined()
  })

  it('works on a second shape with a different cut and indicator', () => {
    // First actual policy disagreement from the frozen structural sample.
    const v = fixture('24458m11667p69s57z', '3p', '', false)
    const decision = evTurnDecision(v, placement)
    expect(decision.action).toMatchObject({ kind: 'discard', tile: id('5z') })
    expect(decision.comparison?.block?.from).toBe(id('2m'))
  })
})
