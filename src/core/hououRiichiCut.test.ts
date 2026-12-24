import { describe, expect, it } from 'vitest'
import { evTurnDecision, type SeatView } from './algorithm'
import { rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { seatView, finishTurn } from './round'
import { actionStats, replayTo } from './table'
import { importTenhou } from './tenhouImport'
import seed from './testdata/houou-riichi-cut.json'

const result = importTenhou(seed)
if (!('game' in result)) throw new Error('invalid v47 replay')
const round = result.game.rounds[0]
const rules = result.game.rules
// East 1 dealer, actual 11th discard (the old policy threw 7m). Freeze the game, not
// the EV numbers. The hand includes a red 5s and two plain copies of the same kind.
const at = round.log.findIndex(
  (e, i) =>
    e.kind === 'discard' &&
    e.seat === 0 &&
    round.log.slice(0, i).filter((d) => d.kind === 'discard' && d.seat === 0).length === 10,
)
const opts = { model: HOUOU, objective: 'placement' as const }
function fixture() {
  const core = replayTo(round, rules, at)
  const p = core.round.players[0]
  p.algorithm = 'ev'
  p.ev = { model: 'houou', objective: 'placement' }
  return { ...core, view: seatView(core.round, core.options, 0) }
}
const edge = (view: SeatView, tile: number) =>
  rankDiscards(view, { ...opts, exhaustive: true })
    .find((r) => r.tile === tile)
    ?.terms.find((t) => t.kind === 'riichiOpportunity')?.points
const sixSou = 23
describe('Houou prices the opportunity to declare on this discard', () => {
  it('takes the 5m/8m wait in the live finishTurn path and the same replay policy', () => {
    const { round: state, options, view } = fixture()
    // This replay's unaccounted red 5m now makes the wider wait worthwhile
    // even in dama. Keep the original declaration-only contrast by showing the
    // red in the existing public 567m chi (same shape, outs and risk).
    const players = view.players.map((p) => ({
      ...p,
      melds: p.melds.map((m) => ({
        ...m,
        tiles: m.tiles.map((t) => (t.id === 4 ? { ...t, red: true } : t)),
      })),
    }))
    expect(evTurnDecision({ ...view, riichiEnabled: false }, opts).action).toMatchObject({
      tile: sixSou,
    })
    expect(evTurnDecision({ ...view, players, riichiEnabled: false }, opts).action).toMatchObject({
      tile: 6,
    })
    expect(evTurnDecision({ ...view, players }, opts).action).toMatchObject({ tile: sixSou })
    const parsed = actionStats({ round, rules, at, hououObjective: 'placement' })
    expect(parsed?.policy).toMatchObject({
      kind: 'turn',
      decision: {
        action: { tile: sixSou },
        comparison: { branch: 'push', riichiOpportunity: expect.any(Number) },
      },
    })
    expect(finishTurn(state, options)).toContainEqual({ kind: 'riichi', seat: 0 })
    expect(state.players[0].river.at(-1)).toMatchObject({ id: sixSou, riichi: true })
    expect(state.players[0].concealed.filter((t) => t.id === 22)).toEqual(
      expect.arrayContaining([{ id: 22, red: true }]),
    )
  })
  it('requires a legal immediate declaration and a live wait', () => {
    const { view } = fixture()
    const unseen = Uint8Array.from(view.seen)
    unseen[4] = unseen[7] = 4 // both 5m and 8m accounted for
    expect(edge(view, sixSou)).toBeGreaterThan(0)
    for (const v of [
      { ...view, riichiEnabled: false },
      { ...view, wallLeft: 3 },
      { ...view, match: { ...view.match, points: [900, ...view.match.points.slice(1)] } },
      { ...view, seen: unseen },
    ])
      expect(edge(v, sixSou)).toBeUndefined()
    // A non-declared visibility-only variant still has only the independent statistical price.
    expect(rankDiscards(view, { model: STATISTICAL })).toEqual(
      rankDiscards({ ...view, riichiEnabled: false }, { model: STATISTICAL }),
    )
  })
  it('prices a retained red five when the discarded kind also has a plain copy', () => {
    const { view } = fixture()
    const hand = { ...view.hand, counts: Uint8Array.from(view.hand.counts) }
    const fiveSou = 22
    hand.counts[sixSou]--
    hand.counts[fiveSou]++
    const concealed = [...view.concealed]
    concealed[concealed.findIndex((t) => t.id === sixSou)] = { id: fiveSou, red: false }
    const seen = Uint8Array.from(view.seen)
    seen[fiveSou] = 4
    // Both cuts leave exactly the original 13-tile hand, including its red 5s.
    expect(edge({ ...view, hand, concealed, seen }, fiveSou)).toBeCloseTo(
      edge({ ...view, seen }, sixSou)!,
      10,
    )
  })
  it('does not count a ron on a wait made furiten by the discard itself', () => {
    const { view } = fixture()
    // With one chance left to declare, the original 6s discard earns a small positive
    // opportunity. Replace that spare 6s with 5m: throwing 5m leaves the very same
    // waiting shape but now even a discard of 8m cannot win it.
    const hand = { ...view.hand, counts: Uint8Array.from(view.hand.counts) }
    hand.counts[sixSou]--
    hand.counts[4]++
    const concealed = [...view.concealed]
    concealed[concealed.findIndex((t) => t.id === sixSou)] = { id: 4, red: false }
    const seen = Uint8Array.from(view.seen)
    seen[4]++
    expect(edge({ ...view, wallLeft: 7 }, sixSou)).toBeGreaterThan(0)
    expect(edge({ ...view, wallLeft: 7, hand, concealed, seen }, 4)).toBeUndefined()
    const history = [...(view.discardHistory ?? []), { seat: 0, tile: { id: 4, red: false } }]
    expect(edge({ ...view, wallLeft: 7, discardHistory: history }, sixSou)).toBeUndefined()
  })
})
