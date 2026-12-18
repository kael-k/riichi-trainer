import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { evTurnDecision, type SeatView } from './algorithm'
import { foldEv, foldRanking } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { heuristicShadowOf } from './heuristicShadow'
import { createMatch } from './match'
import { createRound, finishTurn, seatView } from './round'
import { actionStats, replayTo } from './table'
import { HONOR, PIN } from './tiles'

const fixture =
  'D22zD32zD01pD14zD23zD31mD09sD18mD26zD36zD03zTD11mD27zD33mD01zD13pD29mD31zD01mTD14mD22pD39mD02pD18pTD25mTD36zTD05sD17mTD23mD31sD08pRD11zTD29pTD31pD05pTD13pTD23zTD35sD04sTC10P4s4sD12mD28mTC32H6m7mD31pD05zTC10P5z5zD14mD26mTD33pD05mTD19sTD22pD34mTD05zTD14zTD23mTD38pD05pTD12mTD22sTD32mTD04zTD12mTD26zTD32pD04pTC10H5p6pD18mD29pD31mTD07zTD17mD24pTD37zD06sTD19mTD23zTD34p'
const at = 77
const seat = 3
const SOUTH = HONOR + 1
const FOUR_PIN = PIN + 3
const rules = { sanma: false, aka: true, kiriageMangan: false }
const opts = { model: HOUOU, objective: 'placement' } as const

function lastDiscard() {
  const match = createMatch(false, {
    prevalentWind: SOUTH,
    round: 3,
    dealer: 2,
    points: [28400, 20600, 42600, 8400],
  })
  const wall = createRound(
    [],
    4,
    { ...rules, match, calls: true, riichi: true, wins: true },
    'strength-v1-p04-28-3-0',
  ).wall
  const hand = { match, wall, log: decodeLog(fixture) }
  const core = replayTo(hand, rules, at)
  core.round.players[seat].algorithm = 'ev'
  core.round.players[seat].ev = { model: 'houou', objective: 'placement' }
  return { hand, core, view: seatView(core.round, core.options, seat) }
}

describe('Houou folding a discard that is already owed', () => {
  it('values the actual ron payee before the last throw in both play and replay', () => {
    // Real frozen South 3: seat 1 shows three melds and four dora; seat 0 declared riichi.
    // 4p is genbutsu to seat 0 but relatively expensive to seat 1. South has a slightly
    // higher combined chance of ron, but much less exposure to the visible expensive hand.
    const { hand, core, view } = lastDiscard()
    expect(view.wallLeft).toBe(0)
    expect(view.threats.map((t) => t.seat)).toEqual([0])
    const priorCut = foldRanking(view, opts).find((row) => row.tile === FOUR_PIN)!
    const fold = foldEv(view, opts)
    expect(fold.tile).toBe(SOUTH)
    expect(fold.dealIn).toBeGreaterThan(priorCut.dealIn)
    expect(fold.ev).toBeGreaterThan(priorCut.ev)
    expect(fold.terms.filter((t) => t.kind === 'dealIn').map((t) => t.seat)).toEqual([0, 1])
    expect(fold.terms.some((t) => t.kind === 'danger')).toBe(false)

    expect(hand.log[at]).toMatchObject({ kind: 'discard', seat, tile: { id: FOUR_PIN } })
    const reviewed = actionStats({ round: hand, rules, at, hououObjective: 'placement' })
    expect(reviewed).toMatchObject({
      kind: 'discard',
      policy: { kind: 'turn', decision: { action: { kind: 'discard', tile: SOUTH } } },
    })
    finishTurn(core.round, core.options)
    expect(core.round.log[at]).toMatchObject({ kind: 'discard', seat, tile: { id: SOUTH } })
  })

  it('keeps actual payee risk at step zero even with no live draw left', () => {
    const { hand, view } = lastDiscard()
    const job = { round: hand, rules, at }
    const shadow = heuristicShadowOf(job)
    if (!shadow.supported) throw new Error(shadow.reason)
    expect(shadow.clock).toEqual([{ step: 0, seat, phase: 'owed-discard' }])
    const events = shadow.scenarios['no-release']
    const danger = foldRanking(view, opts).find((row) => row.tile === FOUR_PIN)!.dealIn
    expect(events).toEqual([
      expect.objectContaining({
        kind: 'immediate-deal-in',
        winner: 1,
        from: seat,
        probability: danger,
      }),
      { kind: 'exhaustive-tenpai-unknown', step: 0, probability: 1 - danger },
    ])
    expect(shadow.scenarios['full-tsumogiri']).toEqual(events)
    const earlier = heuristicShadowOf({ ...job, at: 73 })
    if (!earlier.supported) throw new Error(earlier.reason)
    expect(earlier.clock).toHaveLength(5)
    expect(earlier.scenarios['no-release'][0]).toMatchObject({
      kind: 'immediate-deal-in',
      step: 0,
      from: seat,
    })
    const paid = earlier.scenarios['no-release'].filter((e) => e.kind === 'immediate-deal-in')
    expect(paid.reduce((sum, e) => sum + e.probability, 0)).toBeCloseTo(0.0045975, 7)
  })

  it('keeps all legal after-call cuts in scope even when no new physical tile was drawn', () => {
    const { view } = lastDiscard()
    const afterCall: SeatView = Object.create(view, {
      drawn: { value: undefined },
      wallLeft: { value: 3 },
      forbiddenDiscards: { value: [SOUTH] },
    })
    const chosen = foldEv(afterCall, opts)
    expect(chosen).toEqual(foldRanking(afterCall, opts)[0])
    expect(chosen.tile).toBe(FOUR_PIN)
    expect(chosen.terms).toContainEqual(expect.objectContaining({ kind: 'dealIn', seat: 1 }))
  })

  it('does not invent a throw when holding 13 tiles or change earlier turns or Statistical', () => {
    const { view } = lastDiscard()
    const counts = view.hand.counts.slice()
    counts[SOUTH]--
    const thirteen = Object.create(view, {
      hand: { value: { ...view.hand, counts } },
      drawn: { value: undefined },
    }) as SeatView
    expect(foldEv(thirteen, opts).terms.every((t) => t.kind === 'notWinning')).toBe(true)
    const prior = Object.create(view, { wallLeft: { value: 4 } }) as SeatView
    expect(foldEv(prior, opts).tile).toBe(FOUR_PIN)
    expect(evTurnDecision(prior, opts).action).toMatchObject({ kind: 'discard' })
    expect(
      foldEv(view, { ...opts, model: STATISTICAL }).terms.every((t) => t.kind === 'notWinning'),
    ).toBe(true)
  })
})
