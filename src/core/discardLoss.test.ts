import { describe, expect, it } from 'vitest'
import type { Meld } from './agari'
import type { SeatView } from './algorithm'
import { analyzeDiscards } from './discardAnalysis'
import { conditionalDiscardLoss, priorityRonShares } from './discardLoss'
import { dealInRisk, type DealInTerm } from './dealIn'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { createRound, seatView } from './round'
import { HONOR, inTileSet, parseTenhou } from './tiles'

const tile = (notation: string) => parseTenhou(notation)[0]
const meld = (kind: Meld['kind'], notation: string): Meld => ({
  kind,
  tiles: parseTenhou(notation),
})

function fixture({
  sanma = false,
  melds,
  indicators = '1z',
  nuki = 0,
  honba = 0,
  dealer = 0,
  pao,
  own = sanma ? '123789p123789s05p' : '234m789p123789s05p',
  wallLeft = 12,
}: {
  sanma?: boolean
  melds: Meld[]
  indicators?: string
  nuki?: number
  honba?: number
  dealer?: number
  pao?: SeatView['players'][number]['paoLiability']
  own?: string
  wallLeft?: number
}) {
  const match = {
    ...createMatch(sanma),
    dealer,
    honba,
    ...(pao !== undefined && { pao: true as const }),
  }
  const options = { aka: true, sanma, calls: true, riichi: true, wins: true, match }
  const state = createRound([], sanma ? 3 : 4, options, 'loss-oracle')
  const base = seatView(state, options, 0)
  const concealed = parseTenhou(own)
  const doraIndicators = parseTenhou(indicators)
  const seen = new Uint8Array(34)
  for (const item of [...concealed, ...doraIndicators, ...melds.flatMap((group) => group.tiles)])
    seen[item.id]++
  seen[HONOR + 3] += nuki
  for (let id = 0; id < 34; id++) if (!inTileSet(id, sanma)) seen[id] = 4
  expect(Math.max(...seen)).toBeLessThanOrEqual(4)
  const view: SeatView = {
    ...base,
    match,
    seatWind: HONOR + ((0 - dealer + base.players.length) % base.players.length),
    dealer: dealer === 0,
    doraIndicators,
    concealed,
    hand: handFromTenhou(own),
    turn: 12,
    wallLeft,
    seen,
    threats: [],
    players: base.players.map((p, i) =>
      i === 1 ? { ...p, melds, nuki, paoLiability: pao, river: [], riichi: false } : p,
    ),
  }
  return view
}
const row = (view: SeatView, notation: string) => {
  const physical = tile(notation)
  return analyzeDiscards(view)
    .candidates.find(
      (choice) => choice.tile.id === physical.id && choice.tile.red === physical.red,
    )!
    .opponents.find((enemy) => enemy.seat === 1)!
}

describe('candidate-specific loss', () => {
  const open = [meld('chi', '123m'), meld('chi', '789m'), meld('chi', '123s'), meld('pon', '555z')]

  it('matches hand-calculated four-fixed-meld ron values for red/plain and honba', () => {
    const view = fixture({ melds: open, honba: 2 })
    const plain = row(view, '5p')
    const red = row(view, '0p')
    // Yakuhai, 20+4+2 -> 30 fu. 1 han 1000 / 2 han 2000, plus 600 honba.
    expect(plain.conditionalPointsLost.value).toBe(1600)
    expect(red.conditionalPointsLost.value).toBe(2600)
    expect(plain.completionScenario).toMatchObject({
      method: 'exact-four-fixed-melds',
      feasible: 2,
      legal: 2,
      legalShare: 1,
    })
    expect(plain.rawRonRisk).toEqual(red.rawRonRisk)
    expect(plain.modeledLegalRonRisk).toEqual(red.modeledLegalRonRisk)
    expect(plain.threatAveragePointsLost).toEqual(red.threatAveragePointsLost)
    expect(red.immediateExpectedLoss.value!).toBeGreaterThan(plain.immediateExpectedLoss.value!)
  })

  it('prices repeated indicator dora and dealer rounding without multiplying points blindly', () => {
    const view = fixture({ melds: open, indicators: '44p', dealer: 1, honba: 1 })
    // Pair of dora: four dora han + yakuhai = dealer mangan, red = haneman.
    expect(row(view, '5p').conditionalPointsLost.value).toBe(12300)
    expect(row(view, '0p').conditionalPointsLost.value).toBe(18300)
  })

  it('rounds a 4-han 30-fu score only when the actual kiriage rule is enabled', () => {
    const view = fixture({ melds: open, indicators: '7z' })
    expect(row(view, '5p').conditionalPointsLost.value).toBe(7700)
    expect(row({ ...view, kiriageMangan: true }, '5p').conditionalPointsLost.value).toBe(8000)
  })

  it('applies sanma North indicator + kita and the haneman cap to physical variants', () => {
    const pon = [meld('pon', '111m'), meld('pon', '999m'), meld('pon', '222p'), meld('pon', '333s')]
    const view = fixture({ sanma: true, melds: pon, nuki: 2, indicators: '3z', honba: 1 })
    // Toitoi 2 han; 2 kita and 2 North dora = 6 han. Red adds one han but
    // both scores stay in haneman, payer pays whole ron and 300 honba.
    expect(row(view, '5p').conditionalPointsLost.value).toBe(12300)
    expect(row(view, '0p').conditionalPointsLost.value).toBe(12300)
  })

  it('does not manufacture a legal open win out of bonus han, but houtei is a real yaku', () => {
    const exposed = [
      meld('chi', '123m'),
      meld('chi', '456p'),
      meld('chi', '789s'),
      meld('chi', '456s'),
    ]
    const view = fixture({ melds: exposed, own: '234m789p123789s05p', indicators: '44p' })
    const plain = row(view, '5p')
    expect(plain.rawRonRisk.value!).toBeGreaterThan(0)
    expect(plain.modeledLegalRonRisk).toEqual({ value: 0, origin: 'rule' })
    expect(plain.conditionalPointsLost.value).toBeNull()
    expect(row(view, '0p').modeledLegalRonRisk.value).toBe(0)
    expect(row({ ...view, wallLeft: 0 }, '0p').conditionalPointsLost.value!).toBeGreaterThan(0)
  })

  it('matches native pao split, same-payer and unknown-liability cases', () => {
    const exposed = [
      meld('pon', '555z'),
      meld('pon', '666z'),
      meld('pon', '777z'),
      meld('chi', '123m'),
    ]
    // Do not use the default 7z indicator with three exposed Chun + disjoint own hand;
    // 1z is independent. A yakuman ignores the red/ordinary bonus.
    const view = fixture({
      melds: exposed,
      indicators: '1z',
      honba: 1,
      pao: { seat: 2, yaku: 'daisangen' },
    })
    expect(row(view, '5p').conditionalPointsLost.value).toBe(16000)
    expect(row(view, '0p').conditionalPointsLost.value).toBe(16000)
    const direct = {
      ...view,
      players: view.players.map((p, i) =>
        i === 1 ? { ...p, paoLiability: { seat: 0, yaku: 'daisangen' as const } } : p,
      ),
    }
    expect(row(direct, '5p').conditionalPointsLost.value).toBe(32300)
    const unknown = {
      ...view,
      players: view.players.map((p, i) => (i === 1 ? { ...p, paoLiability: undefined } : p)),
    }
    expect(row(unknown, '5p').conditionalPointsLost.value).toBeNull()
    expect(row(unknown, '5p').immediateExpectedLoss.value).toBeNull()
  })

  it('conditions compatible hidden completions on the existing public flush read', () => {
    const view = fixture({ melds: [meld('chi', '123p'), meld('chi', '789p')] })
    const term: DealInTerm = {
      shape: 'ryanmen',
      seat: 1,
      holds: parseTenhou('34p').map((t) => t.id),
      waits: parseTenhou('25p').map((t) => t.id),
      weight: 1,
      ways: 1,
      probability: 1,
    }
    const flush = conditionalDiscardLoss(view, 1, tile('5p'), [term], {
      tenpai: 0.8,
      openMelds: 2,
      yakuhaiHan: 0,
      visibleDora: 0,
      flush: { suit: 'p', confidence: 1, honoursMelded: false },
    })
    expect(flush.feasible).toBe(64)
    expect(flush.legal).toBe(64)
    // All completions are at least half flush (2 han), or full flush (5 han).
    expect(flush.minPoints!).toBeGreaterThanOrEqual(2000)
    expect(flush.meanPointsSimulationSE).not.toBeNull()
  })

  it('rejects extra full-hand furiten without treating no legal sample as a zero-risk proof', () => {
    const view = fixture({
      melds: [meld('pon', '555z'), meld('pon', '666z')],
      own: '234m1789p123789s5p',
    })
    // Conditional on the listed 23p ryanmen waits, the only feasible leftover
    // set/pair are 456p/11z. The actual full wait also includes 7p (furiten).
    const remaining = new Uint8Array(34)
    for (const t of parseTenhou('23456p11z')) remaining[t.id]++
    const seen = Uint8Array.from(remaining, (n) => 4 - n)
    const setup = {
      ...view,
      seen,
      players: view.players.map((p, i) => (i === 1 ? { ...p, river: [tile('7p')] } : p)),
      discardHistory: [{ seat: 1, tile: tile('7p') }],
    }
    const term: DealInTerm = {
      shape: 'ryanmen',
      seat: 1,
      holds: parseTenhou('23p').map((t) => t.id),
      waits: parseTenhou('14p').map((t) => t.id),
      weight: 1,
      ways: 1,
      probability: 1,
    }
    const result = conditionalDiscardLoss(setup, 1, tile('1p'), [term])
    expect(result.feasible).toBeGreaterThanOrEqual(8)
    expect(result.legal).toBe(0)
    expect(result.legalShare).toBeNull()
    expect(result.meanPoints).toBeNull()
  })

  it('keeps the analysis-only five-tile sanmenchan geometry out of the historical model', () => {
    const seen = new Uint8Array(34)
    seen[tile('4p').id] = 4
    const threat = { seat: 1, discards: [], passed: [] }
    const historical = dealInRisk(threat, seen, false)
    const corrected = dealInRisk(threat, seen, false, undefined, {
      readiness: 1,
      completeSanmenchan: true,
      weight: () => 1,
    })
    const term = (risks: typeof historical) =>
      risks[tile('1p').id].terms.find(
        (t) => t.shape === 'sanmenchan' && t.waits.includes(tile('7p').id),
      )!
    expect(term(historical).probability).toBeGreaterThan(0)
    expect(term(historical).holds).toHaveLength(4)
    expect(term(corrected)).toMatchObject({ probability: 0, ways: 0, dead: 'kabe' })
    expect(term(corrected).holds).toHaveLength(5)
  })

  it.each([3, 4])(
    'matches exhaustive independent claim-mask settlement oracle for %i seats',
    (players) => {
      for (let discarder = 0; discarder < players; discarder++) {
        const raw = Array.from({ length: players }, (_, seat) => ({
          seat,
          risk: (seat + 1) / 7,
        })).filter((r) => r.seat !== discarder)
        const expected = new Map(raw.map((r) => [r.seat, 0]))
        for (let mask = 0; mask < 2 ** raw.length; mask++) {
          let mass = 1
          const winners: number[] = []
          raw.forEach(({ seat, risk }, i) => {
            if (mask & (1 << i)) {
              mass *= risk
              winners.push(seat)
            } else mass *= 1 - risk
          })
          winners.sort(
            (a, b) => ((a - discarder + players) % players) - ((b - discarder + players) % players),
          )
          if (winners.length) expected.set(winners[0], expected.get(winners[0])! + mass)
        }
        const got = priorityRonShares(discarder, players, raw)
        for (const [seat, risk] of expected) expect(got.get(seat)).toBeCloseTo(risk, 12)
      }
    },
  )
})
