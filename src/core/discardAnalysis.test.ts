import { describe, expect, it } from 'vitest'
import { analyzeDiscards, analyzeDiscardSnapshot } from './discardAnalysis'
import { createMatch } from './match'
import { beginTurn, createRound, seatView } from './round'
import { discardAnalysisSnapshotOf } from './table'
import { handFromTenhou } from './hand'
import { inTileSet, parseTenhou } from './tiles'
import { scoreHand } from './score'
import type { SeatView } from './algorithm'

const tileId = (tile: string) => parseTenhou(tile)[0].id
function snapshot(sanma = false) {
  const options = {
    aka: true,
    sanma,
    calls: true,
    wins: true,
    riichi: true,
    match: createMatch(sanma),
  }
  const state = createRound([], sanma ? 3 : 4, options, 'discard-evidence')
  const own = sanma ? '123789p123789s05p' : '123m789p123789s05p'
  const seat = state.players[0]
  seat.hand = handFromTenhou(own)
  seat.concealed = parseTenhou(own)
  seat.drawn = seat.concealed.at(-1)
  state.liveWall.length = sanma ? 3 : 4
  state.turn = 8
  state.doraIndicators = parseTenhou('1z')
  state.visible = new Uint8Array(34)
  state.visible[tileId('1z')]++
  return { state, options, view: seatView(state, options, 0) }
}

function withThreats(view: SeatView, count: number): SeatView {
  return {
    ...view,
    players: view.players.map((p, i) => ({ ...p, riichi: i > 0 && i <= count })),
    threats: Array.from({ length: count }, (_, i) => ({
      seat: i + 1,
      discards: [tileId('1z')],
      passed: [],
      riichiTurn: 6,
    })),
  }
}

describe('discard analysis contract', () => {
  for (const sanma of [false, true]) {
    it(`distinguishes red/plain, groups equivalent copies, reports unknown opponents and conserves conditional values (${sanma})`, () => {
      const { view } = snapshot(sanma)
      const priorHand = view.hand.counts.slice()
      const analysis = analyzeDiscards(view)
      const fives = analysis.candidates.filter((row) => row.tile.id === tileId('5p'))
      expect(fives).toHaveLength(2)
      expect(fives.map((row) => row.tile.red)).toEqual([false, true])
      expect(fives.map((row) => row.shanten)).toEqual([0, 0])
      expect(fives[0].ukeireCount).toBe(fives[1].ukeireCount)
      expect(fives[0].offense.horizonOwnDraws).toBe(1)
      expect(fives[0].offense.pointsIfWin.value!).toBeGreaterThan(
        fives[1].offense.pointsIfWin.value!,
      )
      for (const row of fives) {
        const { pointsIfWin, expectedGain, selfDrawWinByHorizon } = row.offense
        expect(expectedGain.value).toBeCloseTo(pointsIfWin.value! * selfDrawWinByHorizon.value!)
        expect(row.defense.scope).toBe('unavailable')
        expect(row.defense.anyRonRisk.value).toBeNull()
        expect(row.defense.immediateExpectedLoss.value).toBeNull()
        expect(row.opponents.every((opponent) => opponent.readiness.value === null)).toBe(true)
      }
      expect(view.hand.counts).toEqual(priorHand)
    })

    it(`separates modeled risk from unknown risk, and single-winner shares conserve loss (${sanma})`, () => {
      const { view } = snapshot(sanma)
      const analysis = analyzeDiscards(withThreats(view, 2))
      const row = analysis.candidates.find((item) => item.tile.id === tileId('5p'))!
      const sum = row.opponents.reduce((a, b) => a + (b.attributedRonRisk.value ?? 0), 0)
      expect(sum).toBeGreaterThan(0)
      expect(sum).toBeLessThanOrEqual(1)
      expect(row.defense.modeledUnionRisk.value).toBeCloseTo(sum)
      expect(row.defense.modeledExpectedLoss.value).toBeCloseTo(
        row.opponents.reduce((a, b) => a + (b.immediateExpectedLoss.value ?? 0), 0),
      )
      const priced = row.opponents.filter((opponent) => opponent.readiness.value === 1)
      expect(priced).toHaveLength(2)
      expect(
        priced.every((opponent) => opponent.attributedRonRisk.value! <= opponent.rawRonRisk.value!),
      ).toBe(true)
      expect(row.defense.scope).toBe(sanma ? 'all-opponents' : 'partial')
      if (!sanma) expect(row.defense.anyRonRisk.value).toBeNull()
    })
  }

  it.each([false, true])(
    'matches an independent one-draw physical-count and scorer oracle (sanma=%s)',
    (sanma) => {
      const { view } = snapshot(sanma)
      const kind = tileId('5p')
      const pool = view.seen.reduce(
        (sum, count, id) => sum + (inTileSet(id, sanma) ? 4 - count : 0),
        0,
      )
      const expectedWin = (4 - view.seen[kind]) / pool
      const rows = analyzeDiscards(view).candidates.filter(({ tile }) => tile.id === kind)
      for (const row of rows) {
        const held = view.concealed.slice()
        held.splice(
          held.findIndex((tile) => tile.id === kind && tile.red === row.tile.red),
          1,
        )
        // Both physical fives started in our hand, so every unseen winning five is plain.
        const scored = scoreHand({
          concealed: [...held, { id: kind, red: false }],
          melds: [],
          doraIndicators: view.doraIndicators.map((t) => t.id),
          uraIndicators: [],
          kita: 0,
          rules: { sanma, honba: 0, kiriageMangan: false },
          ctx: {
            round: view.prevalentWind,
            seat: view.seatWind,
            winTile: kind,
            tsumo: true,
            riichi: false,
            doubleRiichi: false,
            ippatsu: false,
            rinshan: false,
            chankan: false,
            haitei: false,
            houtei: false,
          },
        })
        expect(scored).not.toBeNull()
        expect(row.offense.selfDrawWinByHorizon.value).toBeCloseTo(expectedWin, 12)
        expect(row.offense.pointsIfWin.value).toBeCloseTo(scored!.payments.total, 8)
        expect(row.offense.expectedGain.value).toBeCloseTo(expectedWin * scored!.payments.total, 10)
      }
    },
  )

  it('captures only an actual discard decision at the table boundary', () => {
    const options = {
      aka: true,
      sanma: false,
      calls: true,
      wins: false,
      riichi: true,
      match: createMatch(false),
    }
    const state = createRound([], 4, options, 'analysis-boundary')
    const core = { round: state, options }
    expect(discardAnalysisSnapshotOf(core, 0)).toBeNull()
    beginTurn(state, options)
    const seat = state.seat
    const job = discardAnalysisSnapshotOf(core, seat)
    expect(job?.view.seat).toBe(seat)
    expect(discardAnalysisSnapshotOf(core, (seat + 1) % 4)).toBeNull()
    expect(analyzeDiscardSnapshot(job!).candidates.length).toBeGreaterThan(0)
    state.ended = 'exhaustive'
    expect(discardAnalysisSnapshotOf(core, seat)).toBeNull()
    expect(analyzeDiscardSnapshot(job!).candidates.length).toBeGreaterThan(0)
  })

  it('uses called-away own-river facts even for an otherwise unpriced opponent', () => {
    const { view } = snapshot()
    const evidence = analyzeDiscards({
      ...view,
      discardHistory: view.players.slice(1).map((_, i) => ({
        seat: i + 1,
        tile: parseTenhou('1m')[0],
      })),
    })
    const row = evidence.candidates.find((item) => item.tile.id === tileId('1m'))!
    expect(row.defense.anyRonRisk).toEqual({ value: 0, origin: 'rule' })
    expect(row.defense.immediateExpectedLoss.value).toBe(0)
    expect(row.opponents.every((opponent) => opponent.conditionalPointsLost.value === null)).toBe(
      true,
    )
  })

  it('exposes ruled-out sequence hypotheses without asserting the tile is completely safe', () => {
    const { view } = snapshot()
    const seen = view.seen.slice()
    // All four 2m visible rules out 23m waiting on 1m, not a 1m pair.
    seen[tileId('2m')] = 4
    const row = analyzeDiscards(withThreats({ ...view, seen }, 1)).candidates.find(
      (item) => item.tile.id === tileId('1m'),
    )!
    const enemy = row.opponents[0]
    expect(enemy.geometry.tier).toBe('noChance')
    expect(enemy.rawRonRisk.value).toBeGreaterThan(0)
    expect(enemy.waitHypotheses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ shape: 'ryanmen', dead: 'kabe', probability: 0 }),
      ]),
    )
  })

  it('shows open inference as provisional, not a known tenpai or observed legal-ron rate', () => {
    const { view } = snapshot()
    const melds = [
      { kind: 'pon' as const, tiles: parseTenhou('555z') },
      { kind: 'chi' as const, tiles: parseTenhou('456s') },
    ]
    const seen = view.seen.slice()
    for (const meld of melds) for (const tile of meld.tiles) seen[tile.id]++
    const players = view.players.map((p, seat) => (seat === 1 ? { ...p, melds, river: [] } : p))
    const row = analyzeDiscards({ ...view, players, seen, turn: 10 }).candidates.find(
      (item) => item.tile.id === tileId('5p'),
    )!
    expect(row.opponents[0].readiness.origin).toBe('heuristic-uncalibrated')
    expect(row.opponents[0].readiness.value).toBeGreaterThan(0)
    expect(row.opponents[0].readiness.value).toBeLessThan(1)
    expect(row.opponents[0].openRead?.openMelds).toBe(2)
    expect(row.defense.anyRonRisk.value).toBeNull()
  })

  it('filters forbidden cuts and respects locked riichi physical tsumogiri', () => {
    const { view } = snapshot()
    expect(
      analyzeDiscards({ ...view, forbiddenDiscards: [tileId('5p')] }).candidates.some(
        (item) => item.tile.id === tileId('5p'),
      ),
    ).toBe(false)
    const drawn = parseTenhou('0p')[0]
    const locked = analyzeDiscards({ ...view, riichi: true, drawn }).candidates
    expect(locked).toHaveLength(1)
    expect(locked[0].tile).toEqual(drawn)
    expect(locked[0].offense.expectedGain.value).toBeNull()
  })

  it('does not mistake an empty hypothesis distribution for zero risk', () => {
    const { view } = snapshot()
    const seen = view.seen.slice()
    // Deliberately impossible synthetic visibility stress: no modeled hand survives.
    seen.fill(4)
    const row = analyzeDiscards(withThreats({ ...view, seen }, 1)).candidates[0]
    expect(row.opponents[0].geometry.tier).not.toBe('genbutsu')
    expect(row.opponents[0].rawRonRisk.value).toBeNull()
    expect(row.opponents[0].attributedRonRisk.value).toBeNull()
    expect(row.defense.scope).toBe('unavailable')
  })

  it('conditions physical red winning-tile severity and preserves the old baseline separately', () => {
    const { view } = snapshot()
    const doraIndicators = parseTenhou('44p')
    const seen = view.seen.slice()
    for (const tile of doraIndicators) seen[tile.id]++
    const analyzed = analyzeDiscards(withThreats({ ...view, doraIndicators, seen }, 1))
    const fives = analyzed.candidates.filter((row) => row.tile.id === tileId('5p'))
    expect(fives.map((row) => row.winningTileBonusHan)).toEqual([2, 3])
    expect(fives[0].opponents[0].threatAveragePointsLost).toEqual(
      fives[1].opponents[0].threatAveragePointsLost,
    )
    expect(fives[0].opponents[0].payoutBasis).toBe('candidate-conditioned-completions')
    expect(fives[1].opponents[0].conditionalPointsLost.value!).toBeGreaterThan(
      fives[0].opponents[0].conditionalPointsLost.value!,
    )
    expect(fives[0].opponents[0].modeledLegalRonRisk).toEqual(
      fives[1].opponents[0].modeledLegalRonRisk,
    )
  })

  it('uses the sanma terminal-only manzu dora cycle for visible bonus facts', () => {
    const { view } = snapshot(true)
    const concealed = parseTenhou('19m123789p12345s5p')
    const hand = handFromTenhou('19m123789p12345s5p')
    const doraIndicators = parseTenhou('11m9m')
    const seen = hand.counts.slice()
    for (const tile of doraIndicators) seen[tile.id]++
    const rows = analyzeDiscards({ ...view, concealed, hand, doraIndicators, seen }).candidates
    expect(rows.find((row) => row.tile.id === tileId('9m'))?.winningTileBonusHan).toBe(2)
    expect(rows.find((row) => row.tile.id === tileId('1m'))?.winningTileBonusHan).toBe(1)
  })

  it('prices one-seat solitaire as having no opponents and no ron risk', () => {
    const { view } = snapshot()
    const result = analyzeDiscards({ ...view, players: [view.players[0]] })
    const row = result.candidates[0]
    expect(row.opponents).toEqual([])
    expect(row.defense.scope).toBe('all-opponents')
    expect(row.defense.anyRonRisk).toEqual({ value: 0, origin: 'rule' })
    expect(row.defense.immediateExpectedLoss).toEqual({ value: 0, origin: 'rule' })
    expect(row.offense.horizonOwnDraws).toBe(view.wallLeft)
  })

  it('labels sanma unconfirmed non-bonus yaku and provisional source separately', () => {
    const { view } = snapshot(true)
    const melds = [
      { kind: 'pon' as const, tiles: parseTenhou('111m') },
      { kind: 'pon' as const, tiles: parseTenhou('999m') },
    ]
    const seen = view.seen.slice()
    for (const meld of melds) for (const tile of meld.tiles) seen[tile.id]++
    const players = view.players.map((p, seat) => (seat === 1 ? { ...p, melds, river: [] } : p))
    const row = analyzeDiscards({ ...view, players, seen, turn: 10 }).candidates.find(
      (item) => item.tile.id === tileId('5p'),
    )!
    const opponent = row.opponents[0]
    expect(opponent.yakuEvidence).toBe('unconfirmed')
    expect(opponent.riskBasis).toBe('sanma-provisional-shape-prior')
    // The rare legal completions in this synthetic open case can have sparse support.
    expect(opponent.completionScenario).not.toBeNull()
    expect(opponent.threatAveragePointsLost.value).not.toBeNull()
    if (opponent.completionScenario!.meanPoints === null)
      expect(opponent.payoutBasis).toBe('sanma-provisional-threat-average')
    else expect(opponent.payoutBasis).toBe('candidate-conditioned-completions')
    expect(opponent.ronRiskIfTenpai.value! * opponent.readiness.value!).toBeCloseTo(
      opponent.rawRonRisk.value!,
    )
  })

  it('conditional threat pricing is invariant to the actual hidden hand and ura stack', () => {
    const { state, options } = snapshot()
    state.players[1].riichiAt = 1
    const before = analyzeDiscards(seatView(state, options, 0))
    expect(before.candidates.some((row) => row.opponents[0].completionScenario !== null)).toBe(true)
    state.players[1].hand = handFromTenhou('1112223334445p')
    state.players[1].concealed = parseTenhou('1112223334445p')
    state.uraStack = parseTenhou('44p')
    expect(analyzeDiscards(seatView(state, options, 0))).toEqual(before)
  })

  it('does not read hidden round state or return references into the public snapshot', () => {
    const { state, options, view } = snapshot()
    const before = analyzeDiscards(view)
    state.players[1].hand = handFromTenhou('1112223334445p')
    state.players[1].concealed = parseTenhou('1112223334445p')
    expect(analyzeDiscards(seatView(state, options, 0))).toEqual(before)
    before.candidates[0].tile.red = !before.candidates[0].tile.red
    expect(analyzeDiscards(view).candidates[0].tile.red).not.toBe(before.candidates[0].tile.red)
  })
})
