import { expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { heuristicIppatsuWindowOf, ippatsuClaimClock } from './heuristicIppatsuWindow'
import { answerClaim, finishTurn } from './round'
import { replayTo } from './table'
import boards from './testdata/heuristic-ippatsu-windows.json'
import { parseTenhou } from './tiles'

const rules = { sanma: false, aka: true, kiriageMangan: false }
const job = (which: number) => {
  const { match, wall, log, at, seat } = boards[which]
  return { round: { match, wall: parseTenhou(wall), log: decodeLog(log) }, rules, at, seat }
}

it('expires only after the riichi seat’s next own discard, not before its tsumo chance', () => {
  const active = ippatsuClaimClock(0, 1, 8, [2], false)
  expect(active.opportunities).toEqual([
    { step: 1, winner: 2, from: 1 },
    { step: 2, winner: 2 },
  ])
  const expired = ippatsuClaimClock(0, 1, 8, [], false)
  expect(expired.clock).toEqual(active.clock)
  expect(expired.opportunities).toEqual([])
  const awarded = ippatsuClaimClock(0, 1, 8, [2], true)
  expect(awarded.clock.slice(0, 2)).toEqual([
    { step: 0, seat: 1, phase: 'discard' },
    { step: 1, seat: 2, phase: 'draw' },
  ])
  expect(awarded.opportunities).toEqual([])
})

it('separates the actual same-finish premium from the public obligation to discard', () => {
  const source = job(0)
  const result = heuristicIppatsuWindowOf(source)
  if (!result.supported) throw new Error(result.reason)
  expect(result.activeSeats).toEqual([0])
  expect(result.pass.opportunities).toContainEqual({ step: 1, winner: 0, from: 1 })
  expect(result.awardedCall.opportunities).toEqual([])
  expect(result.owedCuts.some(({ immediateRonProbability }) => immediateRonProbability > 0)).toBe(
    true,
  )
  expect(result.observedMargin).toMatchObject({
    winner: 0,
    from: 1,
    deltas: [3800, -3800, 0, 0],
    callerPointsAvoided: 3800,
  })
  expect(result.observedMargin?.callerPlacementDelta).toBeGreaterThan(0)

  const truncated = heuristicIppatsuWindowOf({
    ...source,
    round: { ...source.round, log: source.round.log.slice(0, source.at + 1) },
  })
  expect(truncated).toEqual({ ...result, observedMargin: null })
  // Verify actual native award, not just the clock convention.
  const core = replayTo(source.round, source.rules, source.at)
  const literal = source.round.log[source.at]
  if (literal.kind !== 'discard') throw new Error('expected the offer')
  const options = { ...core.options, claims: true }
  finishTurn(
    core.round,
    options,
    { tile: literal.tile, fromDrawn: literal.fromDrawn },
    literal.riichi,
  )
  expect(core.round.players[0].ippatsu).toBe(true)
  while (core.round.claim?.kind === 'discard') {
    const actor = core.round.claim.seat
    answerClaim(core.round, options, actor === source.seat ? result.calls[0] : { kind: 'pass' })
  }
  expect(core.round.players[0].ippatsu).toBe(false)
  expect(core.round.players[1].drawn).toBeUndefined()
  expect(core.round.seat).toBe(1)
})

it('does not credit an interruption when an actual ron wins the original offered discard', () => {
  const source = job(1)
  const prefix = heuristicIppatsuWindowOf({
    ...source,
    round: { ...source.round, log: source.round.log.slice(0, source.at + 1) },
  })
  expect(prefix.supported).toBe(true) // The target had a legal meld before claims competed.
  expect(heuristicIppatsuWindowOf(source)).toEqual({
    supported: false,
    reason: 'recorded-ron-preempts-call',
  })
})
