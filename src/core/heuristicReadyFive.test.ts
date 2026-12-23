import { describe, expect, it } from 'vitest'
import { akaBit, unseenFiveMask } from './aka'
import { evTurnDecision, type SeatView } from './algorithm'
import { decodeLog } from './actionLog'
import { rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { handFromTenhou } from './hand'
import { hououDeclarationEdge } from './hououRiichi'
import { createMatch } from './match'
import { handOutlook } from './probability'
import { createRound, finishTurn, seatView } from './round'
import { actionStats, replayTo } from './table'
import { parseTenhou } from './tiles'

const rules = { aka: true, sanma: false, kiriageMangan: false, format: 'hanchan' as const }
const opts = { model: HOUOU, objective: 'points' as const }
function snapshot(tiles: string, river: string) {
  const options = { ...rules, calls: true, wins: true, riichi: true, match: createMatch(false) }
  const state = createRound([], 4, options, 'ready-five')
  state.doraIndicators = parseTenhou('1z')
  state.turn = 5
  state.liveWall.length = 32
  const seat = state.players[0]
  seat.hand = handFromTenhou(tiles)
  seat.concealed = parseTenhou(tiles)
  state.players[1].river = parseTenhou(river)
  state.visible = new Uint8Array(34)
  for (const t of [...state.doraIndicators, ...state.players[1].river]) state.visible[t.id]++
  return { state, options, view: seatView(state, options, 0) }
}
describe('Heuristic: the actual copy that wins a closed ready hand', () => {
  it('chooses the higher-paying wait at equal availability, reversing when the shown red changes suits', () => {
    for (const [river, good, bad] of [
      ['5m0p', 13, 4],
      ['0m5p', 4, 13],
    ] as const) {
      const { view } = snapshot('123m789p123789s5m5p', river)
      const v = { ...view, drawn: view.concealed.at(-1) }
      const rows = rankDiscards(v, opts),
        winner = rows.find((r) => r.tile === good)!.outlook!,
        other = rows.find((r) => r.tile === bad)!.outlook!
      // Each tanki has two possibilities; only one wait contains a red:
      // dealer tsumo pays 500-all ordinarily or 1,000-all with the red.
      expect(winner.soloWin).toBe(other.soloWin)
      expect(winner.score! / winner.soloWin).toBeCloseTo((1500 + 3000) / 2)
      expect(other.score! / other.soloWin).toBeCloseTo(1500)
      expect(evTurnDecision(v, opts).action).toMatchObject({ kind: 'discard', tile: good })
      const stat = { ...opts, model: STATISTICAL }
      expect(rankDiscards(v, stat)).toEqual(rankDiscards({ ...v, aka: false }, stat))
      expect(rankDiscards({ ...v, aka: undefined }, opts)).toEqual(
        rankDiscards({ ...v, aka: false }, opts),
      )
    }
  })

  it('chooses the better of equally wide tanki waits across suits, public copy counts and wall depths', () => {
    for (const [a, b, c] of ['mps', 'msp', 'pms', 'psm', 'smp', 'spm']) {
      for (const visibleRed of [a, b])
        for (const count of [1, 2]) {
          const river = (suit: string) =>
            '5'.repeat(count - 1) + (suit === visibleRed ? '0' : '5') + suit
          const { view } = snapshot(
            '123' + a + '789' + b + '123789' + c + '5' + a + '5' + b,
            river(a) + river(b),
          )
          for (const wallLeft of [16, 32, 48]) {
            const v = { ...view, drawn: view.concealed.at(-1), riichiEnabled: false, wallLeft }
            // Both singles have the same legal wins and number of copies. Only one
            // of the two waits can still pay one more han; keep that one.
            expect(evTurnDecision(v, opts).action).toMatchObject({
              kind: 'discard',
              tile: parseTenhou('5' + visibleRed)[0].id,
            })
          }
        }
    }
  })

  it('prices 0, 1/3, 1/2 and 1 red per winning five, including the probability of a payment threshold', () => {
    for (const [river, fraction] of [
      ['0m', 0],
      ['', 1 / 3],
      ['5m', 1 / 2],
      ['55m', 1],
    ] as const) {
      const { view: v } = snapshot('123m789p123789s5m', river)
      const out = handOutlook(v.hand, v.seen, false, 5, {
        scoring: {
          round: v.prevalentWind,
          seat: v.seatWind,
          doraIndicators: [27],
          rules: { ...rules, honba: 0 },
          readyUnseenAka: () => unseenFiveMask(v),
        },
        thresholds: [2600],
      })
      expect(out.score! / out.soloWin).toBeCloseTo(1500 + 1500 * fraction)
      expect(out.winAtLeast![0] / out.soloWin).toBeCloseTo(fraction)
    }
  })

  it('keeps the declaration discard, indicator, called tile and held red out of the unknown pool', () => {
    const { state, options, view } = snapshot('123m789p123789s5m', '')
    const red = parseTenhou('0m')[0],
      bit = akaBit(red.id)
    expect(unseenFiveMask(view) & bit).toBe(bit)
    for (const v of [
      seatView(state, options, 0, red),
      { ...view, doraIndicators: [red] },
      { ...view, concealed: [red] },
      {
        ...view,
        players: [
          { ...view.players[0], melds: [{ kind: 'chi' as const, tiles: parseTenhou('406m') }] },
        ],
      },
    ])
      expect(unseenFiveMask(v as SeatView) & bit).toBe(0)
  })

  it('applies nonlinear declaration utility to each physical payment, not its mean', () => {
    // All three waits below are the same tanki shape and two physical outs. In the
    // controls the winning five is plain; marking a retained 5p red instead yields
    // exactly the all-red payment for every ron/tsumo, dama/riichi branch.
    const { view: v } = snapshot('123m456p123789s5m', '5m')
    const { view: one } = snapshot('123m406p123789s5m', '0m')
    const { view: none } = snapshot('123m456p123789s5m', '0m')
    function edge(view: SeatView) {
      const unseen = Uint8Array.from(view.seen, (x) => 4 - x)
      const board = {
        dealer: view.dealer,
        turn: view.turn,
        drawsLeft: 8,
        rules: { ...rules, honba: 0 },
        unseen,
        dora: [],
        tsumoChance: 0,
      }
      return hououDeclarationEdge(
        view,
        board,
        [],
        0,
        null,
        (x) => Math.sign(x) * Math.sqrt(Math.abs(x)),
      )
    }
    expect(edge(one)).not.toBeCloseTo(edge(none))
    expect(edge(v)).toBeCloseTo((edge(one) + edge(none)) / 2, 10)
  })
  it('the live match and the stats worker choose 6p in the frozen dealer hand', () => {
    const recorded = {
      match: createMatch(false, {
        round: 3,
        dealer: 2,
        points: [14900, 36000, 20900, 28200],
        pao: true,
      }),
      wall: parseTenhou(
        '0p79s1p93m46s1m3p62s2z41s2p63m4p2z7m7z6m9p1m5z7m64p7s0m0s35z3s12p3m8p33s83m6p5m947s47z1s7p8s8p1m2p1m5p9m2p2m5z4s2m3p2m7p9s7z24m8s9p4m5s9m4p6m6z5s6p8m6z94m1s46m56p4z2s63z9p4z6s13z73p5m27z178s8p1z3p22s78m48p4z1p8s8m3s51p3z7p5z69s9p2z7m6z5s1z5m1z',
      ),
      log: decodeLog(
        'D23pD39sD02zD16sD28sD32zD03zD19mD26sD32pD06mD18pD23pTD35zD07pTD19pD25zD37pD01mD18sTD29pTD38pD09mD19mTD27zC12P7z7zD12mC31P2m2mD31sD06mTD19sD25sTD34sD04zD13mD24pR',
      ),
    }
    const at = recorded.log.length - 1
    const core = replayTo(recorded, rules, at)
    core.options.format = 'hanchan'
    const seat = core.round.players[2]
    seat.algorithm = 'ev'
    seat.ev = { model: 'houou', objective: 'placement' }
    const view = seatView(core.round, core.options, 2)
    const rows = rankDiscards(view, { model: HOUOU, objective: 'placement' })
    const out = rows.find((r) => r.tile === 14)!.outlook!
    expect(out.score! / out.soloWin).toBeCloseTo(3750)
    expect(
      actionStats({ round: recorded, rules, at, hououObjective: 'placement' })?.policy,
    ).toMatchObject({ kind: 'turn', decision: { action: { kind: 'discard', tile: 14 } } })
    finishTurn(core.round, core.options)
    expect(seat.river.at(-1)?.id).toBe(14)
  })
})
