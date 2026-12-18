import { describe, expect, it } from 'vitest'
import { rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { heuristicFourWindsOf } from './heuristicFourWinds'
import { createMatch, settleRound } from './match'
import {
  beginTurn,
  createRound,
  finishTurn,
  roundResult,
  seatView,
  type RoundOptions,
} from './round'
import type { StatsJob } from './table'
import { parseTenhou } from './tiles'
import { dealtIndices, wallWithPinned } from './wall'

const wind = parseTenhou('2z')[0]
const fixtureHands = [
  '123456789m123p2z',
  '123456789m456p2z',
  '123456789m789p2z',
  '123456p234789s2z',
]
const match = createMatch(false, { honba: 2, dealerRepeat: 1, riichiSticks: 1 })
const opts: RoundOptions = {
  sanma: false,
  aka: false,
  match,
  calls: true,
  riichi: true,
  wins: true,
  claims: false,
  algorithms: ['manual', 'manual', 'manual', 'ev'],
  ev: [undefined, undefined, undefined, { model: 'houou', objective: 'points' }],
}
function position(options = opts, wrongWind = false, widerWait = false) {
  const pinned = new Map(
    fixtureHands.flatMap((h, seat) => {
      const held =
        wrongWind && seat === 2
          ? h.replace('2z', '3z')
          : widerWait && seat === 3
            ? '23456p789s23p55s2z'
            : h
      const hand = parseTenhou(held)
      return dealtIndices(seat, 4).map((i, col) => [i, hand[col]] as const)
    }),
  )
  pinned.set(55, parseTenhou(widerWait ? '1p' : '5p')[0])
  const state = createRound(
    wallWithPinned(pinned, false, false, 'four-winds-heuristic'),
    4,
    options,
  )
  for (let seat = 0; seat < 3; seat++) {
    beginTurn(state, options, true)
    const tile = wrongWind && seat === 2 ? parseTenhou('3z')[0] : wind
    finishTurn(state, options, { tile, fromDrawn: false })
  }
  beginTurn(state, options, true)
  return state
}

const declaredOpportunity = (state: ReturnType<typeof position>, options = opts) =>
  rankDiscards(seatView(state, options, 3), { model: HOUOU, exhaustive: true })
    .find((row) => row.tile === wind.id)!
    .terms.some((term) => term.kind === 'riichiOpportunity')

describe('Heuristic four-winds audit', () => {
  it('keeps the exact draw transfer separate from a matched comparison of non-triggering cuts', () => {
    const state = position()
    // Deliberately use a row that did not throw the wind: this is a counterfactual at the same frame.
    const action = {
      kind: 'discard',
      seat: 3,
      tile: parseTenhou('5p')[0],
      fromDrawn: true,
      riichi: false,
    } as const
    const job: StatsJob = {
      round: { match, log: [...state.log, action], wall: state.wall },
      rules: { sanma: false, aka: false, kiriageMangan: false },
      at: state.log.length,
    }
    const report = heuristicFourWindsOf(job)
    expect(report.supported).toBe(true)
    if (!report.supported) throw new Error(report.reason)

    const result = finishTurn(state, opts, { tile: wind, fromDrawn: false })
    expect(result.map((event) => event.kind)).toEqual(['discard', 'abort'])
    expect(report.tile).toBe(wind.id)
    expect(report.ifNoRon).toEqual(
      settleRound(state.match, roundResult(state)!, { format: 'hanchan', sanma: false }),
    )
    expect(report.ifNoRon).toMatchObject({
      deltas: [0, 0, 0, 0],
      over: false,
      match: { dealer: 0, honba: 3, dealerRepeat: 2, riichiSticks: 1, points: match.points },
    })
    for (const cmp of Object.values(report.comparison)) {
      expect(cmp.playOn.tile).not.toBe(wind.id)
      expect(Number.isFinite(cmp.playOn.estimate)).toBe(true)
      expect(cmp.abortScoreDelta).toBe(0)
      expect(cmp.redealEdgeToTieIfNoRon).toBe(cmp.playOn.estimate)
    }
    expect(heuristicFourWindsOf(job, { fourWindsDraw: false })).toEqual({
      supported: false,
      reason: 'abortive-draw-disabled',
    })
    expect(heuristicFourWindsOf({ ...job, rules: { ...job.rules, sanma: true } }).supported).toBe(
      false,
    )
  })

  it('does not price or pay Heuristic riichi on the exact fourth wind', () => {
    const state = position()
    expect(seatView(state, opts, 3).fourWindsDiscard).toBe(wind.id)
    expect(declaredOpportunity(state)).toBe(false)
    expect(finishTurn(state, opts, { tile: wind, fromDrawn: false }).map((e) => e.kind)).toEqual([
      'discard',
      'abort',
    ])
    expect(state.match.riichiSticks).toBe(match.riichiSticks)
    expect(state.match.points).toEqual(match.points)
  })

  it.each([
    { label: 'abort disabled', config: { abortiveDraws: false }, wrongPrior: false },
    { label: 'four winds opted out', config: { fourWindsDraw: false }, wrongPrior: false },
    { label: 'different first wind', config: {}, wrongPrior: true },
  ])('keeps normal Heuristic riichi when $label', ({ config, wrongPrior }) => {
    const options = { ...opts, ...config }
    const state = position(options, wrongPrior)
    expect(seatView(state, options, 3).fourWindsDiscard).toBeUndefined()
    expect(declaredOpportunity(state, options)).toBe(true)
    expect(finishTurn(state, options, { tile: wind, fromDrawn: false }).map((e) => e.kind)).toEqual(
      ['riichi', 'discard'],
    )
    expect(state.match.riichiSticks).toBe(match.riichiSticks + 1)
  })

  it('does not activate on a public interruption or in sanma', () => {
    const interrupted = position()
    interrupted.players[1].melds.push({ kind: 'ankan', tiles: parseTenhou('1111s') })
    expect(seatView(interrupted, opts, 3).fourWindsDiscard).toBeUndefined()
    expect(declaredOpportunity(interrupted)).toBe(true)

    const threePlayerRules = { ...opts, sanma: true }
    expect(seatView(position(), threePlayerRules, 3).fourWindsDiscard).toBeUndefined()
  })

  it('does not touch Statistical pricing or prevent a human from declaring', () => {
    const enabled = seatView(position(), opts, 3)
    const off = { ...opts, fourWindsDraw: false }
    const disabled = seatView(position(off), off, 3)
    const statutory = { model: STATISTICAL, exhaustive: true }
    expect(rankDiscards(enabled, statutory)).toEqual(rankDiscards(disabled, statutory))

    const stats = {
      ...opts,
      ev: [undefined, undefined, undefined, { model: 'statistical', objective: 'points' }],
    } satisfies RoundOptions
    const statsState = position(stats, false, true)
    expect(
      finishTurn(statsState, stats, { tile: wind, fromDrawn: false }).map((e) => e.kind),
    ).toEqual(['riichi', 'discard', 'abort'])
    expect(statsState.match.riichiSticks).toBe(match.riichiSticks + 1)

    const manual: RoundOptions = { ...opts, algorithms: ['manual', 'manual', 'manual', 'manual'] }
    const state = position(manual)
    expect(
      finishTurn(state, manual, { tile: wind, fromDrawn: false }, true).map((e) => e.kind),
    ).toEqual(['riichi', 'discard', 'abort'])
    expect(state.match.riichiSticks).toBe(match.riichiSticks + 1)
  })
})
