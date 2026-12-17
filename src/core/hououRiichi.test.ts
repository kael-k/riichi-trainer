import { describe, expect, it } from 'vitest'
import { ALGORITHMS } from './algorithm'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { createRound, finishTurn, seatView, type RoundOptions } from './round'
import { parseTenhou } from './tiles'

// H1 East 3, seat 1: the sixth discard (7m) leaves a non-furiten 7s kanchan.
// 7s is dora; the hand cannot ron without riichi. Only own hand and public observations.
const seat = 1
const hand = '123567m44p23468s'
function fixture() {
  const options: RoundOptions = {
    sanma: false,
    aka: true,
    calls: false,
    wins: false,
    riichi: true,
    match: createMatch(false, { round: 3, dealer: 2, points: [41000, 11000, 23000, 25000] }),
    algorithms: ['efficiency', 'ev', 'efficiency', 'efficiency'],
    ev: [undefined, { model: 'houou', objective: 'placement' }],
  }
  const state = createRound([], 4, options, 'audit-ric')
  state.seat = seat
  state.turn = 6
  state.liveWall.length = 46
  state.players[seat].concealed = parseTenhou(hand)
  state.players[seat].hand = handFromTenhou(hand)
  state.players[seat].river = parseTenhou('2m19p4z4s')
  state.discards = state.players[seat].river.map((tile) => ({ seat, tile }))
  state.doraIndicators = parseTenhou('6s')
  const seen = [
    2, 2, 1, 0, 1, 1, 1, 0, 0, 2, 2, 0, 2, 0, 0, 0, 0, 2, 1, 3, 1, 2, 0, 3, 0, 1, 0, 2, 1, 2, 2, 1,
    2, 0,
  ]
  state.visible = Uint8Array.from(seen, (x, i) => x - state.players[seat].hand.counts[i])
  return { state, options }
}
describe('Houou declaration in the live policy', () => {
  it('buys the ron route on the audit wait after the actual discard', () => {
    const { state, options } = fixture()
    const seven = parseTenhou('7m')[0]
    const player = state.players[seat]
    player.hand.counts[seven.id]++
    player.concealed.push(seven)
    player.drawn = seven
    // Passing on a previous turn doesn't poison a declaration made on the turn it expires.
    player.missedWin = true
    const ev = finishTurn(state, options, { tile: seven, fromDrawn: true })
    expect(ev).toContainEqual({ kind: 'riichi', seat })
    expect(player.missedWin).toBe(false)
  })
  it('removes the ron option if the declaring discard is itself a wait, even if another copy is live', () => {
    const { state, options } = fixture()
    const seven = parseTenhou('7s')[0].id
    const base = seatView(state, options, seat)
    const after = seatView(state, options, seat, seven)
    expect(base.furiten).toBe(false)
    expect(after.furiten).toBe(true)
    expect(after.seen[seven]).toBe(base.seen[seven] + 1)
    expect(base.seen[seven]).toBe(0)
    // Unseen != guaranteed in the wall. Make all copies accounted for: no purchase is rational.
    state.visible[seven] = 4
    expect(ALGORITHMS.ev.riichi(seatView(state, options, seat))).toBe(false)
  })
  it('stays dama when the same legal ron and tsumo already pay yakuman', () => {
    const { state, options } = fixture()
    const v = seatView(state, options, seat)
    const concealed = parseTenhou('555666777z123m1p')
    const hand = handFromTenhou('555666777z123m1p')
    expect(ALGORITHMS.ev.riichi({ ...v, hand, concealed, seen: hand.counts, furiten: false })).toBe(
      false,
    )
  })
  it('does not automatically declare weak no-yaku tenpai with only one orbit left', () => {
    const { state, options } = fixture()
    state.liveWall.length = 4
    expect(ALGORITHMS.ev.riichi(seatView(state, options, seat))).toBe(false)
  })
})
