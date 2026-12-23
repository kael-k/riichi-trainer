import { describe, expect, it } from 'vitest'
import { evTurnDecision } from './algorithm'
import { rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { handFromTenhou, type Hand } from './hand'
import { createMatch } from './match'
import { handOutlook, type ScoringContext } from './probability'
import { finishTurn, playRound, seatView } from './round'
import { shanten } from './shanten'
import { actionStats, replayTo } from './table'
import { HONOR, NUM_TILE_TYPES, parseTenhou } from './tiles'

const rules = { aka: true, sanma: false, kiriageMangan: false }
const id = (s: string) => parseTenhou(s)[0].id
const scoring: ScoringContext = {
  round: HONOR,
  seat: HONOR + 3,
  doraIndicators: [],
  rules: { ...rules, honba: 0 },
}

// Independent of the search's improving-draw list, candidate pruning, memo and tie policy.
// Starting two shanten away with two draws, the only successful sequence is
// draw -> choose a discard -> draw into structural tenpai. Count ordered PHYSICAL draws.
function favorablePairs(hand: Hand, seen: Uint8Array) {
  const counts = hand.counts.slice()
  const trial = { ...hand, counts }
  const copies = Array.from(seen, (n) => 4 - n)
  const pool = copies.reduce((a, b) => a + b, 0)
  let favorable = 0
  for (let first = 0; first < NUM_TILE_TYPES; first++) {
    if (!copies[first]) continue
    counts[first]++
    let best = 0
    for (let cut = 0; cut < NUM_TILE_TYPES; cut++) {
      if (!counts[cut]) continue
      counts[cut]--
      if (shanten(trial) === 1) {
        let next = 0
        for (let last = 0; last < NUM_TILE_TYPES; last++) {
          const n = copies[last] - Number(first === last)
          if (n <= 0) continue
          counts[last]++
          if (shanten(trial) <= 0) next += n
          counts[last]--
        }
        best = Math.max(best, next)
      }
      counts[cut]++
    }
    favorable += copies[first] * best
    counts[first]--
  }
  return [favorable, pool * (pool - 1)] as const
}

describe('Heuristic zero-win continuations', () => {
  it('chooses the better attainable draw payment in play and replay, not the lowest-ID future cut', () => {
    // Fixed control: all seats discard their draws, producing a quiet but physically legal late wall.
    // Action 59 offers 3m/6m versus Haku; no yaku or bonus could turn two draws into a win.
    const match = createMatch(false, { pao: true })
    const native = playRound('winless-tenpai-quiet-control-v1-03-4', 4, {
      ...rules,
      match,
      calls: false,
      riichi: false,
      wins: true,
      algorithms: ['tsumogiri', 'tsumogiri', 'tsumogiri', 'tsumogiri'],
    }).state
    const round = { match, wall: native.wall, log: native.log }
    const at = 59
    const core = replayTo(round, rules, at)
    const seat = 3
    const view = seatView(core.round, core.options, seat)
    const o = { model: HOUOU, objective: 'placement' } as const
    const ranked = rankDiscards(view, o)
    expect(view.wallLeft).toBe(10)
    for (const [code, ways] of [
      ['3m', 174],
      ['6m', 174],
      ['5z', 158],
    ] as const) {
      const tile = id(code)
      const counts = view.hand.counts.slice()
      counts[tile]--
      const hand = { ...view.hand, counts }
      expect(shanten(hand)).toBe(2)
      expect(favorablePairs(hand, view.seen)).toEqual([ways, 3782])
      const row = ranked.find((row) => row.tile === tile)!
      expect(row.outlook).toMatchObject({ exact: true, soloWin: 0, score: 0 })
      expect(row.outlook!.soloTenpai).toBeCloseTo(ways / 3782, 12)
    }
    // The opt-in is deliberately not shared by Statistical.
    const statistical = rankDiscards(view, { ...o, model: STATISTICAL })
    expect(statistical[0].tile).toBe(id('5z'))
    expect(statistical.find((r) => r.tile === id('3m'))!.outlook!.soloTenpai).toBeCloseTo(
      132 / 3782,
      12,
    )
    expect(evTurnDecision(view, o).action).toMatchObject({ kind: 'discard', tile: id('3m') })
    expect(actionStats({ round, rules, at, hououObjective: 'placement' })).toMatchObject({
      policy: { kind: 'turn', decision: { action: { kind: 'discard', tile: id('3m') } } },
    })
    core.round.players[seat].algorithm = 'ev'
    core.round.players[seat].ev = { model: 'houou', objective: 'placement' }
    finishTurn(core.round, core.options)
    expect(core.round.log[at]).toMatchObject({ kind: 'discard', seat, tile: { id: id('3m') } })
  })
  it('does not trade a scored win for tenpai or change an unscored win/tenpai objective', () => {
    const hand = handFromTenhou('123m456p78s11z2z5s9m')
    const seen = hand.counts.slice()
    for (const objective of ['score', 'win', 'tenpai'] as const) {
      const before = handOutlook(hand, seen, false, 6, { objective, scoring })
      const after = handOutlook(hand, seen, false, 6, {
        objective,
        scoring,
        keepWinlessTenpai: true,
      })
      expect(before.score).toBeGreaterThan(0)
      expect(after.score).toBe(before.score)
      expect(after.soloWin).toBe(before.soloWin)
      expect(after).toEqual(before)
      expect(after.soloTenpai).toBeGreaterThanOrEqual(before.soloTenpai)
    }
  })
})
