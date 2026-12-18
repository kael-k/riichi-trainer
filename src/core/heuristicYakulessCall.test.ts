import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { handFromTenhou } from './hand'
import { shadowFinalOrbitAfterPass } from './heuristicShadow'
import { heuristicYakulessCallOf } from './heuristicYakulessCall'
import { seatView } from './round'
import { replayTo } from './table'
import c419 from './testdata/heuristic-shadow-c419.json'
import c433 from './testdata/heuristic-yakuless-c433.json'
import ponExamples from './testdata/heuristic-yakuless-pon.json'
import { parseTenhou } from './tiles'

const rules = { aka: true, sanma: false, kiriageMangan: false }
const round = { match: c433.match, wall: parseTenhou(c433.wall), log: decodeLog(c433.log) }
const job = { round, rules, at: c433.at, seat: c433.seat }

describe('replay-only yakuless chi/pon diagnostics', () => {
  it('finds a clear conditional chi at the last live tile without inventing an ordinary yaku', () => {
    const result = heuristicYakulessCallOf(job)
    if (!result.supported) throw new Error(result.reason)
    expect(result.wallLeft).toBe(1)
    expect(result.pass.clock).toEqual([
      { step: 1, seat: 2, phase: 'draw' },
      { step: 1, seat: 2, phase: 'owed-discard' },
    ])
    expect(result.cuts).toHaveLength(1)
    const cut = result.cuts[0]
    expect(cut).toMatchObject({
      call: { kind: 'chi', from: parseTenhou('24p').map(({ id }) => id) },
      discard: parseTenhou('1s')[0],
      currentPolicyAllowsMeld: false,
      comparison: 'call-over-pass',
    })
    expect(cut.clock).toEqual([
      { step: 0, seat: 2, phase: 'owed-discard' },
      { step: 1, seat: 3, phase: 'draw' },
    ])
    // The archived contrast is a well-separated conditional result, not a frozen cash
    // table. It stays separated when the immediate riichi payout is redistributed.
    expect(
      cut.outcomes[0].bounds['no-release'].low - result.pass.outcomes[0].bounds['no-release'].high,
    ).toBeGreaterThan(3)
    expect(
      cut.outcomes[0].pointBounds['no-release'].low -
        result.pass.outcomes[0].pointBounds['no-release'].high,
    ).toBeGreaterThan(1750)
    expect(cut.outcomes[0].shadow.scenarios['no-release'].some((e) => e.kind === 'own-ron')).toBe(
      false,
    )
    expect(cut.outcomes[0].shadow.scenarios['full-tsumogiri']).toContainEqual(
      expect.objectContaining({ kind: 'own-ron', step: 1, from: 3, winner: 2 }),
    )
    expect(round.log.slice(job.at + 1).at(-1)).toMatchObject({ kind: 'win', from: 2 })
    for (const b of [result.pass, cut]) {
      for (const { shadow } of b.outcomes) {
        for (const events of Object.values(shadow.scenarios)) {
          expect(events.reduce((n, event) => n + event.probability, 0)).toBeCloseTo(1, 12)
          for (const event of events) {
            if ('deltas' in event) {
              expect(event.deltas.reduce((n, delta) => n + delta, event.tableDelta)).toBeCloseTo(0)
            }
          }
        }
      }
    }
  })

  it('can prefer or reject an otherwise filtered yakuless pon, depending on the position', () => {
    for (const example of ponExamples) {
      const result = heuristicYakulessCallOf({
        rules,
        round: {
          match: example.match,
          wall: parseTenhou(example.wall),
          log: decodeLog(example.log),
        },
        at: example.at,
        seat: example.seat,
      })
      if (!result.supported) throw new Error(result.reason)
      expect(result.cuts).toContainEqual(
        expect.objectContaining({
          call: expect.objectContaining({ kind: 'pon' }),
          currentPolicyAllowsMeld: false,
          comparison: example.comparison,
        }),
      )
    }
  })

  it('depends on the public offer, not on a recorded claim, new declaration, or later outcome', () => {
    const log = round.log.slice(0, job.at + 1)
    expect(heuristicYakulessCallOf({ ...job, round: { ...round, log } })).toEqual(
      heuristicYakulessCallOf(job),
    )
    const source = log[job.at]
    if (source.kind !== 'discard') throw new Error('missing source discard')
    expect(
      heuristicYakulessCallOf({
        ...job,
        round: { ...round, log: [...log.slice(0, -1), { ...source, riichi: true }] },
      }),
    ).toEqual({ supported: false, reason: 'new-riichi-offer' })
  })

  it('declining a yakuless completion suppresses a later houtei ron', () => {
    const core = replayTo(round, rules, job.at)
    const base = seatView(core.round, core.options, 3)
    const shape = '234m678p45s11z'
    const meld = { kind: 'chi', tiles: parseTenhou('123m') } as const
    const withOffer = (offer: string) =>
      shadowFinalOrbitAfterPass(
        {
          ...base,
          wallLeft: 2,
          concealed: parseTenhou(shape),
          hand: handFromTenhou(shape, 1),
          melds: [meld],
          discardHistory: [{ seat: 0, tile: parseTenhou(offer)[0] }],
          furiten: false,
        },
        0,
        rules,
      )
    const control = withOffer('9p')
    const missed = withOffer('3s')
    if (!control.supported || !missed.supported) throw new Error('expected a supported pass')
    expect(control.scenarios['full-tsumogiri']).toContainEqual(
      expect.objectContaining({ kind: 'own-ron', step: 2, from: 2 }),
    )
    expect(missed.scenarios['full-tsumogiri'].some((e) => e.kind === 'own-ron')).toBe(false)
  })

  it('keeps temporary furiten after a pass, and does not remove the final own tsumo', () => {
    const archived = {
      match: c419.match,
      wall: parseTenhou(c419.wall),
      log: decodeLog(c419.log),
    }
    const core = replayTo(archived, rules, c419.at)
    const view = seatView(core.round, core.options, 3)
    const [cut] = parseTenhou('1s')
    const counts = view.hand.counts.slice()
    counts[cut.id]--
    const concealed = [...view.concealed]
    concealed.splice(
      concealed.findIndex((t) => t.id === cut.id),
      1,
    )
    const pass = shadowFinalOrbitAfterPass(
      {
        ...view,
        concealed,
        hand: { ...view.hand, counts },
        discardHistory: [{ seat: 1, tile: parseTenhou('9p')[0] }],
        furiten: true,
      },
      1,
      rules,
    )
    if (!pass.supported) throw new Error(pass.reason)
    expect(pass.clock.map(({ step, seat }) => [step, seat])).toEqual([
      [1, 2],
      [2, 3],
      [2, 3],
    ])
    const events = pass.scenarios['full-tsumogiri']
    expect(events.some((e) => e.kind === 'own-ron')).toBe(false)
    expect(events.some((e) => e.kind === 'own-tsumo' && e.step === 2)).toBe(true)
    expect(events.reduce((sum, e) => sum + e.probability, 0)).toBeCloseTo(1, 12)
  })
})
