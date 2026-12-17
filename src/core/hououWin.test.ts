import { describe, expect, it } from 'vitest'
import { handFromTenhou } from './hand'
import { createMatch, settleRound, type MatchFormat } from './match'
import { ranks } from './placement'
import { createRound, finishTurn, roundResult, type RoundOptions } from './round'
import { HONOR, NUM_TILE_TYPES, parseTenhou, SOU } from './tiles'

const WIN_TILE = { id: SOU + 4, red: false }
const WINNER = 0
const SCORES = [25000, 28000, 14000, 33000]

/** Same non-dealer tenpai and candidate, with either the seat ahead or behind discarding 5s. */
function offerRon(
  from: number,
  {
    format = 'hanchan',
    wind = HONOR + 1,
    algorithm = 'ev',
    model = 'houou',
    objective = 'placement',
  }: {
    format?: MatchFormat
    wind?: number
    algorithm?: 'ev' | 'efficiency'
    model?: 'houou' | 'statistical'
    objective?: 'placement' | 'points'
  } = {},
) {
  const match = createMatch(false, {
    dealer: 3,
    prevalentWind: wind,
    round: 4,
    points: [...SCORES],
  })
  const options: RoundOptions = {
    sanma: false,
    aka: true,
    format,
    match,
    calls: false,
    riichi: false,
    wins: true,
    algorithms: [algorithm, 'manual', 'manual', 'manual'],
    ev: [{ model, objective }],
  }
  const state = createRound([], 4, options, 'houou-same-ron-payer')
  state.seat = from
  state.turn = 5
  state.liveWall = state.liveWall.slice(0, 49)
  state.doraIndicators = parseTenhou('1s')
  state.visible = new Uint8Array(NUM_TILE_TYPES)
  state.visible[SOU] = 1

  const winner = state.players[WINNER]
  winner.concealed = parseTenhou('234m23455p34678s')
  winner.hand = handFromTenhou('234m23455p34678s')
  winner.drawn = undefined
  const discarder = state.players[from]
  discarder.concealed = parseTenhou('147m159p679s1234z5s')
  discarder.hand = handFromTenhou('147m159p679s1234z5s')
  discarder.drawn = WIN_TILE
  finishTurn(state, options, { tile: WIN_TILE, fromDrawn: true })
  const result = roundResult(state)
  const settlement = result ? settleRound(state.match, result, { sanma: false, format }) : undefined
  return { state, settlement }
}

describe('Houou win placement', () => {
  it('takes the rank-changing ron, not the same payment from fourth in all-last', () => {
    // The efficiency bot accepts any legal win, exposing the real scorer and settlement.
    const forcedSecond = offerRon(1, { algorithm: 'efficiency' })
    const forcedThird = offerRon(2, { algorithm: 'efficiency' })
    expect(forcedSecond.state.win?.score.payments.total).toBe(2000)
    expect(forcedThird.state.win?.score.payments.total).toBe(2000)
    expect(forcedSecond.settlement?.over).toBe(true)
    expect(forcedThird.settlement?.over).toBe(true)
    expect(forcedSecond.settlement?.match.points).toEqual([27000, 26000, 14000, 33000])
    expect(forcedThird.settlement?.match.points).toEqual([27000, 28000, 12000, 33000])
    expect(ranks(forcedSecond.settlement!.match.points)[WINNER]).toBe(2)
    expect(ranks(forcedThird.settlement!.match.points)[WINNER]).toBe(3)

    const took = offerRon(1)
    const passed = offerRon(2)
    expect(took.state.win?.from).toBe(1)
    expect(passed.state.ended).toBeUndefined()
    expect(passed.state.players[WINNER].missedWin).toBe(true)
  })

  it('keeps the statistical and points comparisons seat-blind', () => {
    expect(offerRon(1, { model: 'statistical' }).state.win?.score.payments.total).toEqual(
      offerRon(2, { model: 'statistical' }).state.win?.score.payments.total,
    )
    expect(offerRon(1, { objective: 'points' }).state.win?.score.payments.total).toEqual(
      offerRon(2, { objective: 'points' }).state.win?.score.payments.total,
    )
  })

  it('treats an East 4 win as terminal in tonpuu but not in hanchan', () => {
    const short = offerRon(1, { format: 'tonpuu', wind: HONOR })
    expect(short.state.win?.from).toBe(1)
    expect(short.settlement?.over).toBe(true)

    const long = offerRon(1, { format: 'hanchan', wind: HONOR, algorithm: 'efficiency' })
    expect(long.state.win?.score).toEqual(short.state.win?.score)
    expect(long.settlement?.match.points).toEqual(short.settlement?.match.points)
    expect(long.settlement?.over).toBe(false)
    // The same payment need not settle for second with a whole South round left to play.
    expect(offerRon(1, { format: 'hanchan', wind: HONOR }).state.ended).toBeUndefined()
  })
})
