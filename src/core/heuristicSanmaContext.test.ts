import { describe, expect, it } from 'vitest'
import { unseenFiveMask } from './aka'
import { dealInRisk } from './dealIn'
import { rankDiscards, foldEv, foldRanking } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { createRound, seatView } from './round'
import { parseTenhou } from './tiles'

const opts = { model: HOUOU, exhaustive: true, objective: 'points' as const }
function snapshot(tiles: string, river = '', indicator = '1z') {
  const options = {
    aka: true,
    sanma: true,
    calls: true,
    wins: true,
    riichi: true,
    match: createMatch(true),
  }
  const state = createRound([], 3, options, 'sanma-context')
  state.turn = 5
  state.liveWall.length = 18
  state.doraIndicators = parseTenhou(indicator)
  const p = state.players[0]
  p.hand = handFromTenhou(tiles)
  p.concealed = parseTenhou(tiles)
  state.players[1].river = parseTenhou(river)
  state.visible = new Uint8Array(34)
  for (const t of [...state.doraIndicators, ...state.players[1].river]) state.visible[t.id]++
  return { state, options, view: seatView(state, options, 0) }
}

describe('Sanma Heuristic public context', () => {
  it('never includes a red manzu five; red copies already seen are not priced again', () => {
    const { view } = snapshot('123789p123789s5p5s', '0s')
    expect(unseenFiveMask(view)).toBe(2)
    const v = { ...view, riichiEnabled: false }
    const rows = rankDiscards(v, opts)
    const a = rows.find((r) => r.tile === parseTenhou('5s')[0].id)!.outlook!
    const b = rows.find((r) => r.tile === parseTenhou('5p')[0].id)!.outlook!
    // Both holds retain the same tanki width if we account for the other 5p publicly.
    expect(a.score! / a.soloWin).toBeGreaterThan(b.score! / b.soloWin)
  })

  it('prices the sanma tenpai transfer at a 2,000-point marginal swing, not yonma 3,000', () => {
    const { view } = snapshot('123789p123789s5p5s')
    const v = { ...view, wallLeft: 0, riichiEnabled: false }
    const row = rankDiscards(v, opts).find((r) => r.tile === parseTenhou('5s')[0].id)!
    expect(row.terms.find((t) => t.kind === 'tenpai')?.value).toBe(2000)
    const legacy = rankDiscards(v, { ...opts, model: STATISTICAL }).find(
      (r) => r.tile === row.tile,
    )!
    expect(legacy.terms.find((t) => t.kind === 'tenpai')?.value).toBe(3000)
  })

  it('passes sanma indicator targets and visible north extractions into opponent pricing', () => {
    const { state, options } = snapshot('123789p123789s5p5s', '', '1m3z')
    state.players[1].nuki = parseTenhou('44z')
    state.visible[30] += 2
    const v = { ...seatView(state, options, 0), threats: [{ seat: 1, discards: [], passed: [] }] }
    const observations: { targets: readonly number[]; nuki: number | undefined }[] = []
    const model = {
      ...HOUOU,
      dealInCost(
        threat: Parameters<typeof HOUOU.dealInCost>[0],
        board: Parameters<typeof HOUOU.dealInCost>[1],
      ) {
        observations.push({ targets: board.dora, nuki: threat.nuki })
        return 1000
      },
    }
    rankDiscards(v, { ...opts, model })
    expect(observations.length).toBeGreaterThan(0)
    for (const seen of observations) expect(seen).toEqual({ targets: [8, 30], nuki: 2 })
  })

  it('conditions sanma riichi waits on publicly revealed fixed groups', () => {
    for (const fixed of [1, 3, 4]) {
      const { state, options } = snapshot('123789p123789s5p5s')
      const melds = ['4444p', '4444s', '6666z', '2222z'].slice(0, fixed).map((tiles) => ({
        kind: 'ankan' as const,
        tiles: parseTenhou(tiles),
      }))
      state.players[1].melds = melds
      for (const meld of melds) for (const tile of meld.tiles) state.visible[tile.id]++
      const threat = { seat: 1, discards: [], passed: [] }
      const view = { ...seatView(state, options, 0), threats: [threat], riichiEnabled: false }
      const expected = dealInRisk(threat, view.seen, true, HOUOU.priorFor(true), {
        readiness: 1,
        weight: ({ shape }) =>
          Number(
            shape !== 'kokushi' &&
              (fixed < 4 || shape === 'tanki') &&
              (fixed < 3 || shape !== 'sanmenchan'),
          ),
      })
      const unconstrained = dealInRisk(threat, view.seen, true, HOUOU.priorFor(true))
      const rows = rankDiscards(view, opts)
      expect(
        rows.some((row) => Math.abs(row.dealIn - unconstrained[row.tile].probability) > 1e-8),
      ).toBe(true)
      for (const row of rows) expect(row.dealIn).toBeCloseTo(expected[row.tile].probability, 10)
    }
  })

  it('cannot lose the last discard exposure when unable to draw again', () => {
    const { view } = snapshot('123789p123789s5p5s')
    const v = { ...view, wallLeft: 2, threats: [{ seat: 1, discards: [], passed: [] }] }
    expect(foldEv(v, opts)).toEqual(foldRanking(v, opts)[0])
    expect(foldEv(v, opts).dealIn).toBeGreaterThan(0)
  })
})
