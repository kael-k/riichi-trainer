import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { evTurnDecision, type SeatView } from './algorithm'
import { foldEv, foldRanking, heuristicDiscardRisks, rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { heuristicShadowOf, shadowFinalOrbit } from './heuristicShadow'
import { createMatch } from './match'
import { createRound, finishTurn, seatView } from './round'
import { actionStats, replayTo } from './table'
import { HONOR, PIN } from './tiles'
import { exchangeableBonus, riichiBonusPayoutFactor, unseenBonusInventory } from './unseenBonus'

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

  it('redistributes immediate riichi payouts only, leaving wait likelihoods and other prices alone', () => {
    const { view } = lastDiscard()
    const unadjusted = Object.create(view, { aka: { value: false } }) as SeatView
    const protectedRules = Object.create(view, { kiriageMangan: { value: true } }) as SeatView
    const mixedThreats = heuristicDiscardRisks(view, SOUTH)
    const before = heuristicDiscardRisks(unadjusted, SOUTH)
    expect(before.map((r) => r.seat)).toEqual([0, 1])
    expect(mixedThreats.map(({ seat, probability }) => ({ seat, probability }))).toEqual(
      before.map(({ seat, probability }) => ({ seat, probability })),
    )
    const hiddenHan = exchangeableBonus(
      unseenBonusInventory(view, true),
      13 - 3 * view.players[0].melds.length,
    ).han
    const honba = view.match.honba * 300
    expect(mixedThreats[0].points).toBeCloseTo(
      (before[0].points - honba) * riichiBonusPayoutFactor(hiddenHan) + honba,
      10,
    )
    expect(mixedThreats[0].points).not.toBe(before[0].points)
    expect(mixedThreats[1].points).toBe(before[1].points)
    expect(heuristicDiscardRisks(protectedRules, SOUTH)).toEqual(
      heuristicDiscardRisks(Object.create(protectedRules, { aka: { value: false } }), SOUTH),
    )
    const statistical = { model: STATISTICAL, objective: 'placement' } as const
    expect(rankDiscards(view, statistical)).toEqual(rankDiscards(unadjusted, statistical))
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
      { kind: 'exhaustive-tenpai-unknown', step: 0, probability: 1 - danger, ownTenpai: false },
    ])
    expect(shadow.scenarios['full-tsumogiri']).toEqual(events)
    const earlier = heuristicShadowOf({ ...job, at: 73 })
    if (!earlier.supported) throw new Error(earlier.reason)
    expect(earlier.clock.slice(-2)).toEqual([
      { step: 4, seat, phase: 'draw' },
      { step: 4, seat, phase: 'owed-discard' },
    ])
    expect(earlier.scenarios['no-release'][0]).toMatchObject({
      kind: 'immediate-deal-in',
      step: 0,
      from: seat,
    })
    const paid = earlier.scenarios['no-release'].filter((e) => e.kind === 'immediate-deal-in')
    expect(paid.reduce((sum, e) => sum + e.probability, 0)).toBeCloseTo(0.0045975, 7)
  })

  it('prices final throws only from surviving draws and can preserve a safe cut', () => {
    const { hand } = lastDiscard()
    const job = { round: hand, rules, at: 73 }
    const tsumogiri = heuristicShadowOf(job)
    const safest = heuristicShadowOf(job, { finalDiscardPolicy: 'safest' })
    if (!tsumogiri.supported || !safest.supported) throw new Error('missing threatened replay')
    const ts = tsumogiri.scenarios['half-tsumogiri']
    const safe = safest.scenarios['half-tsumogiri']
    expect(ts[0]).toEqual(safe[0]) // same actual first throw, against the same threat
    const danger = (rows: typeof ts) =>
      rows.filter((e) => e.kind === 'final-discard-deal-in').reduce((n, e) => n + e.probability, 0)
    expect(danger(ts)).toBeCloseTo(0.08587247, 7)
    expect(danger(safe)).toBeCloseTo(0.02657763, 7)
    const priced = ts.filter((e) => 'deltas' in e).filter((e) => e.kind === 'final-discard-deal-in')
    expect(priced.every((e) => e.step === 4 && e.from === seat && e.tile === e.drawnTile)).toBe(
      true,
    )
    expect(priced.some((e) => e.tile.red)).toBe(true)
    expect(safe.some((e) => e.kind === 'final-discard-deal-in' && e.tile !== e.drawnTile)).toBe(
      true,
    )
    for (const shadow of [tsumogiri, safest]) {
      for (const events of Object.values(shadow.scenarios)) {
        expect(events.reduce((n, e) => n + e.probability, 0)).toBeCloseTo(1, 12)
        for (const event of events) {
          if ('deltas' in event) {
            expect(event.deltas.reduce((n, delta) => n + delta, event.tableDelta)).toBeCloseTo(0)
          }
        }
      }
    }
    // Reconstruct the same disputed turn with no continuation log.
    const prefix = { ...hand, log: hand.log.slice(0, job.at + 1) }
    expect(heuristicShadowOf({ ...job, round: prefix }, { finalDiscardPolicy: 'safest' })).toEqual(
      safest,
    )
    // Shuffle latent wall order and exchange an unrevealed opponent copy with one
    // from the wall. Neither the exact own final draw nor any unknown opponent tile
    // may leak into the output through the native seat snapshot.
    const core = replayTo(hand, rules, job.at)
    const finalBag = core.round.liveWall
    finalBag.reverse()
    const opponent = core.round.players[0]
    const hidden = opponent.concealed[0]
    const swapped = finalBag[0]
    finalBag[0] = hidden
    opponent.concealed[0] = swapped
    opponent.hand.counts[hidden.id]--
    opponent.hand.counts[swapped.id]++
    const entry = hand.log[job.at]
    if (entry.kind !== 'discard') throw new Error('missing starting discard')
    expect(
      shadowFinalOrbit(seatView(core.round, core.options, seat), entry.tile, {
        aka: rules.aka,
        finalDiscardPolicy: 'safest',
      }),
    ).toEqual(safest)
  })

  it('makes a survived first cut safe to existing riichi but not to a changing open hand', () => {
    const { hand } = lastDiscard()
    const sixPin = { id: PIN + 5, red: false }
    const shadow = heuristicShadowOf(
      { round: hand, rules, at: 73 },
      { alternative: sixPin, finalDiscardPolicy: 'tsumogiri' },
    )
    if (!shadow.supported) throw new Error(shadow.reason)
    const events = shadow.scenarios['no-release']
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'immediate-deal-in', winner: 0, tile: sixPin }),
    )
    expect(events).toContainEqual(
      expect.objectContaining({ kind: 'final-discard-deal-in', winner: 1, tile: sixPin }),
    )
    expect(events).not.toContainEqual(
      expect.objectContaining({ kind: 'final-discard-deal-in', winner: 0, tile: sixPin }),
    )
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
