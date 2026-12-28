import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { evTurnDecision } from './algorithm'
import { competingClosedRoutes, ordinaryProjection, ordinaryRouteOutlook } from './closedRoutes'
import { analyzeDiscards } from './discardAnalysis'
import { evaluateDiscards } from './efficiency'
import { rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { createRound, seatView } from './round'
import { chiitoiShanten, shanten, standardShanten } from './shanten'
import { actionStats, replayTo } from './table'
import { parseTenhou } from './tiles'
const rules = { aka: true, sanma: false, kiriageMangan: false, format: 'hanchan' as const }
const recorded = {
  match: createMatch(false, {
    round: 4,
    dealer: 3,
    honba: 2,
    dealerRepeat: 1,
    points: [35900, 19700, 18100, 26300],
    pao: true,
  }),
  wall: parseTenhou(
    '6p9m4p2s2791m4z34m3z2p41z6s6p08m3p33z9p9s2m63s2p8m3s7m80s5z3p67s4p4s7m14z1p7z1p5m6z79p32s7p726z2m9p3m5s54m5s4p4s30p41z16m8p5m7s3264931m5s8p2z9m6z85p8m7z7911s7p1z6p3s5z4m2s7z273p2z4p6z8p5z1p8s1m61s5p79s3z6m2s5p1s7m8s2z8m5z6p94s6m8s12p4s9p',
  ),
  log: decodeLog('D31zD02zTD14pD23zC12P3z3zD19mD27zD33sD09p'),
}
function fixture() {
  const core = replayTo(recorded, rules, recorded.log.length - 1)
  core.options.format = 'hanchan'
  return seatView(core.round, core.options, 0)
}
const id = (code: string) => parseTenhou(code)[0].id
function after(view: ReturnType<typeof fixture>, tile: number) {
  const counts = view.hand.counts.slice()
  counts[tile]--
  return { ...view.hand, counts }
}
/** Exact public two-draw oracle, choosing the intervening discard before the second draw. */
function twoDraws(
  view: ReturnType<typeof fixture>,
  discard: number,
  distance = shanten,
  target = 2,
) {
  const hand = after(view, discard),
    pool = Uint8Array.from(view.seen, (n) => 4 - n)
  const total = pool.reduce((sum, n) => sum + n, 0)
  let successful = 0
  for (let a = 0; a < 34; a++) {
    if (!pool[a]) continue
    hand.counts[a]++
    const copies = pool[a]--
    let best = 0
    for (let cut = 0; cut < 34; cut++) {
      if (!hand.counts[cut]) continue
      hand.counts[cut]--
      let ways = 0
      for (let b = 0; b < 34; b++) {
        if (!pool[b]) continue
        hand.counts[b]++
        if (distance(hand) <= target) ways += pool[b]
        hand.counts[b]--
      }
      best = Math.max(best, ways)
      hand.counts[cut]++
    }
    successful += copies * best
    pool[a]++
    hand.counts[a]--
  }
  return { successful, total: total * (total - 1) }
}
describe('Deep closed Yonma competing routes', () => {
  it('prices the ordinary route of the shared wall in live and replay decisions', () => {
    const view = fixture(),
      nineM = id('9m'),
      nineP = id('9p')
    const shape = evaluateDiscards(view.hand, view.seen, false)
    expect(shape.find((r) => r.discard === nineM)).toMatchObject({ shanten: 3, ukeireCount: 20 })
    expect(shape.find((r) => r.discard === nineP)).toMatchObject({ shanten: 3, ukeireCount: 19 })
    expect(view.seen[id('7m')]).toBe(0)
    expect(chiitoiShanten(after(view, nineM))).toBe(3)
    expect(chiitoiShanten(after(view, nineP))).toBe(3)
    expect(standardShanten(after(view, nineM))).toBe(5)
    expect(standardShanten(after(view, nineP))).toBe(4)
    const drawDora = after(view, nineP)
    drawDora.counts[id('7m')]++
    expect(standardShanten(drawDora)).toBe(3)
    expect(shanten(drawDora)).toBe(3)
    for (const objective of ['points', 'placement'] as const) {
      const opts = { model: HOUOU, objective }
      const shortlist = rankDiscards(view, opts),
        full = rankDiscards(view, { ...opts, exhaustive: true })
      const m = shortlist.find((r) => r.tile === nineM)!,
        p = shortlist.find((r) => r.tile === nineP)!
      expect(p.ev).toBeGreaterThan(m.ev)
      expect(p).toEqual(full.find((r) => r.tile === nineP))
      expect(p.outlook).toEqual(ordinaryRouteOutlook(after(view, nineP), view.seen, 15))
      expect(p.terms.filter((t) => t.kind === 'win')).toHaveLength(1)
      expect(p.terms.reduce((n, t) => n + t.points, 0)).toBeCloseTo(p.ev)
      expect(evTurnDecision(view, opts).action).toMatchObject({ kind: 'discard', tile: id('5z') })
      expect(
        actionStats({
          round: recorded,
          rules,
          at: recorded.log.length - 1,
          hououObjective: objective,
        })?.policy,
      ).toMatchObject({ decision: { action: { kind: 'discard', tile: id('5z') } } })
    }
    const evidence = analyzeDiscards(view).candidates.find((r) => r.tile.id === nineP)!
    expect(evidence.offense.method).toBe('collapsed-chain')
    expect(evidence.offense.expectedGain.value).toBeNull()
    expect(evidence.offense.ordinaryAlternative?.shanten).toBe(4)
    expect(evidence.offense.ordinaryAlternative?.selfDrawWinByHorizon.value).toBeCloseTo(
      0.11322913800522841,
      12,
    )
    expect(
      evidence.offense.ordinaryAlternative?.withExchanges.selfDrawWinByHorizon.value,
    ).toBeCloseTo(0.12022003188882184, 12)
    expect(
      rankDiscards(view, { model: STATISTICAL }).every((r) => r.outlook?.route === undefined),
    ).toBe(true)
    expect(evaluateDiscards(view.hand, view.seen, false)).toEqual(shape)
    expect(twoDraws(view, nineM)).toEqual({ successful: 4128, total: 12432 })
    expect(twoDraws(view, nineP)).toEqual({ successful: 6198, total: 12432 })
  })
  it('keeps a wider wait only after spending an actual draw on the exchange', () => {
    // 24s needs 3s, which is exhausted. 5s can leave 45s and 6s can leave 46s.
    // The only winning orders in this reduced pool are 56s and 65s.
    const hand = handFromTenhou('123456m123p2477s')
    const seen = new Uint8Array(34).fill(4)
    for (const tile of parseTenhou('56s4z')) seen[tile.id]--
    expect(ordinaryRouteOutlook(hand, seen, 2).soloWin).toBe(0)
    expect(ordinaryProjection(hand, seen, 1).outlook.soloWin).toBe(0)
    expect(ordinaryProjection(hand, seen, 2).outlook.soloWin).toBeCloseTo(2 / 6, 12)
    expect(ordinaryProjection(hand, seen, 2).outlook.soloTenpai).toBeCloseTo(1, 12)
    seen[id('5s')]++
    expect(ordinaryProjection(hand, seen, 2).outlook.soloWin).toBe(0)
  })

  it('counts isolated redraws when a concealed quad masks a fifth-copy wait', () => {
    const hand = handFromTenhou('1111m234567p123s')
    expect(standardShanten(hand)).toBe(1)
    const seen = hand.counts.slice()
    expect(ordinaryRouteOutlook(hand, seen, 1).soloTenpai).toBe(1)
    expect(ordinaryProjection(hand, seen, 2, 0).twoDrawProgress).toBe(1)
    expect(ordinaryProjection(hand, seen, 1, 0).twoDrawProgress).toBeNull()
  })

  it('values an intact block despite a seven-pairs tie and gives every cut the same target', () => {
    const options = { ...rules, match: createMatch(false), wins: true, calls: true, riichi: true }
    const state = createRound([], 4, options, 'redraw-control')
    const seat = state.players[1]
    const tiles = '14688m2233p0s3457z'
    seat.hand = handFromTenhou(tiles)
    seat.concealed = parseTenhou(tiles)
    seat.drawn = seat.concealed.at(-1)
    state.doraIndicators = parseTenhou('2m')
    state.visible.fill(0)
    for (const t of parseTenhou('2m4p')) state.visible[t.id]++
    state.liveWall.length = 68
    const v = seatView(state, options, 1)
    const classic = evaluateDiscards(v.hand, v.seen)
    expect(classic.filter((c) => c.shanten === 3 && c.ukeireCount === 21)).toHaveLength(8)
    const rows = analyzeDiscards(v).candidates
    const route = (tile: string) =>
      rows.find((r) => r.tile.id === id(tile))!.offense.ordinaryAlternative!
    for (const [tile, ways] of [
      ['3z', 10548],
      ['4m', 4344],
      ['6m', 3478],
      ['0s', 8609],
    ] as const) {
      expect(twoDraws(v, id(tile), standardShanten, 3)).toEqual({ successful: ways, total: 14280 })
      const row = rows.find((r) => r.tile.id === id(tile))!.offense
      expect(row.expectedGain.value).toBeNull()
      expect(route(tile).targetShanten).toBe(3)
      expect(route(tile).twoDrawProgress.value).toBeCloseTo(ways / 14280, 12)
    }
    // Equal public counts give equal shape value. No call-order or wind priority.
    expect(route('3z')).toEqual(route('4z'))
    const seen = v.seen.slice()
    seen[id('3z')] += 2
    const odds = (tile: string) =>
      ordinaryProjection(after(v, id(tile)), seen, 17, 3).twoDrawProgress!
    expect(odds('3z')).toBeGreaterThan(odds('4z'))
    const win = (tile: string) => route(tile).withExchanges.selfDrawWinByHorizon.value!
    for (const cut of ['4m', '6m', '0s']) {
      expect(win('3z')).toBeGreaterThan(win(cut))
      expect(route('3z').twoDrawProgress.value).toBeGreaterThan(route(cut).twoDrawProgress.value!)
    }
    // The playing estimate remains available even when the two projections disagree.
    expect(route('4m').selfDrawWinByHorizon.value).toBeGreaterThan(
      route('3z').selfDrawWinByHorizon.value!,
    )
    expect(evaluateDiscards(v.hand, v.seen)).toEqual(classic)
  })

  it('excludes exact, standard-dominant, melded, sanma, kokushi-dominant and short-horizon roots', () => {
    const v = fixture(),
      check = (h: typeof v.hand, sanma = false, draws = 15, depth = 2) =>
        competingClosedRoutes(h, sanma, draws, depth)
    expect(check(v.hand)).toBe(true)
    expect(check(v.hand, true)).toBe(false)
    expect(check(v.hand, false, 1)).toBe(false)
    expect(check(v.hand, false, 15, 3)).toBe(false)
    expect(check(handFromTenhou('19m19p19s11234567z'))).toBe(false)
    expect(check(handFromTenhou('123456m123p234s11z'))).toBe(false)
    expect(check(handFromTenhou('123456m1257p8s3z5z5z'))).toBe(false)
    expect(check({ ...v.hand, melds: 1 })).toBe(false)
  })
  it('conserves and bounds probability mass even when all improving copies are exhausted', () => {
    const v = fixture()
    for (const cut of ['9p', '9m', '5z']) {
      const hand = after(v, id(cut)),
        seen = v.seen.slice(),
        snapshot = { counts: Array.from(hand.counts), seen: Array.from(seen) }
      for (const estimate of [
        ordinaryRouteOutlook,
        (h: typeof hand, s: typeof seen, n: number) => {
          const projected = ordinaryProjection(h, s, n)
          expect(projected.baseline).toEqual(ordinaryRouteOutlook(h, s, n))
          return projected.outlook
        },
      ]) {
        let earlier = { soloWin: 0, soloTenpai: 0 }
        for (const draws of [0, 2, 5, 10, 15]) {
          const out = estimate(hand, seen, draws)
          expect(out.soloTenpai).toBeGreaterThanOrEqual(earlier.soloTenpai - 1e-12)
          expect(out.soloWin).toBeGreaterThanOrEqual(earlier.soloWin - 1e-12)
          expect(out.soloWin).toBeLessThanOrEqual(out.soloTenpai)
          expect(out.soloTenpai).toBeLessThanOrEqual(1 + 1e-12)
          if (draws < standardShanten(hand)) expect(out.soloTenpai).toBe(0)
          if (draws <= standardShanten(hand)) expect(out.soloWin).toBe(0)
          expect(out.score).toBeUndefined()
          earlier = out
        }
        expect({ counts: Array.from(hand.counts), seen: Array.from(seen) }).toEqual(snapshot)
        expect(estimate(hand, new Uint8Array(34).fill(4), 15)).toMatchObject({
          soloWin: 0,
          soloTenpai: 0,
        })
      }
    }
  })
})
