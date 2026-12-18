import { expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { ALGORITHMS } from './algorithm'
import { rankCalls, rankDiscards } from './ev'
import { HOUOU } from './evModel'
import { inferHououThreats } from './hououThreat'
import { createMatch } from './match'
import { createRound, finishTurn, seatView } from './round'
import { replayTo } from './table'

const cases = [
  {
    seed: 'houou-fifth-a227-28-4-0',
    round: 4,
    dealer: 3,
    points: [27800, 39000, 19500, 13700],
    wind: 28,
    prefix:
      'D31mD02pD14zD21zD31zD01mD15zD23zD33zD05sD19mD22zTD34zD09sD13sD21zTD35zD09pD16zTD27zD33zTD07zTD16zTD23zTD31sTD07mD17sTD29mD37zD03sD18sTD21zTD31sTD02pTD16sTD24sD32pD02sTD15pTC01P5p5pD06m',
    remaining: 31,
    expected: 'pass',
  },
  {
    seed: 'houou-fifth-a223-27-2-0',
    round: 2,
    dealer: 1,
    points: [25000, 32700, 17300, 25000],
    prefix:
      'D12zD23zTD31zD06zC20P6z6zD22mD36mD09mD15zD24mTD35zTD02zTD17zC31P7z7zD30pD01mD12zTD25pTD31mD01pD19pTD22pTD33zTD06pD12sTD25zTD31pTD07mTD19sTC21P9s9sD29pD39pD03pTD17zTD24pTD38pD04pTD14mD24zTD37pTD01zTD16mC21H7m8mD22sD35mTC03H3m4mD01s',
    remaining: 33,
    expected: 'chi',
  },
  {
    seed: 'houou-fifth-b347-27-3-0',
    round: 3,
    dealer: 2,
    points: [28500, 16000, 27300, 28200],
    prefix:
      'D22zD32mD01zD11zD23zD34pD08sD19sTD24zD32pTD06zD13zD27zD38mTD07zD12pD24mD34mTC03H3m5mD01mD13mD28pD35sD05mD15zTD21pD36sC03P6s6sD05zD15zTD27zTD36pTC03H4p5pD02sD15mD29mD38sD03mTD17mD29sD34sTC03H3s5sD03s',
    remaining: 35,
    expected: 'chi',
  },
]

// Actual offers, forced onto the identical public state even when the new policy would pass.
// The recorded call also lets us compare its hypothetical price to the real mandatory cut.
it.each(cases)(
  'replays the claim and ensuing discard from $seed',
  ({ seed, round, dealer, points, prefix, remaining, expected, wind }) => {
    const match = createMatch(false, {
      round,
      dealer,
      points,
      prevalentWind: wind ?? 27,
    })
    const rules = { sanma: false, aka: true, kiriageMangan: false }
    const wall = createRound(
      [],
      4,
      { ...rules, match, calls: true, riichi: true, wins: true },
      seed,
    ).wall
    const log = decodeLog(prefix)
    const hand = { wall, log, match },
      at = log.length - 2
    const before = replayTo(hand, rules, at)
    const view = (core: typeof before) => {
      // Imported replays default to statistical; run the configured live Houou seat.
      core.round.players[0].ev = { model: 'houou', objective: 'placement' }
      core.options.format = 'hanchan'
      return seatView(core.round, core.options, 0)
    }
    const v = view(before),
      offered = v.discardHistory!.at(-1)!
    expect(v.wallLeft).toBe(remaining)
    if (seed.includes('a223')) expect(inferHououThreats(v).length).toBeGreaterThan(0)
    const left = offered.seat === 3
    const opts = { model: HOUOU, objective: 'placement' as const }
    const rows = rankCalls(v, offered.tile, left, opts)
    const chosen = ALGORITHMS.ev.call(v, offered.tile, left)
    expect(chosen?.kind ?? 'pass').toBe(expected)
    const loggedCall = log[at]
    if (loggedCall.kind !== 'call') throw new Error('expected a recorded call')
    const recorded = rows.find(
      (r) =>
        r.call?.kind === loggedCall.call.kind && r.call.from.join() === loggedCall.call.from.join(),
    )!
    const after = replayTo(hand, rules, at + 1)
    const push = rankDiscards(view(after), opts)[0]
    expect(push.ev).toBeCloseTo(recorded.ev)
    after.round.players[0].algorithm = 'ev'
    const previous = after.round.log.length
    finishTurn(after.round, after.options)
    const actual = after.round.log[previous]
    expect(actual).toMatchObject({ kind: 'discard', seat: 0, tile: { id: push.tile } })
  },
)
