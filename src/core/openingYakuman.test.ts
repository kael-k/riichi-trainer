import { describe, expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { createMatch, settleRound } from './match'
import { createRound, replayLog, roundResult, type RoundOptions } from './round'
import { doraIndex, importTenhou } from './tenhouImport'
import { tenhouMatchLog } from './tenhouLog'
import { parseTenhou } from './tiles'
import { dealtIndices, fullWallSize, wallWithPinned } from './wall'

const pairs = '112288p113399s5z'
function replay(
  hands: Record<number, string>,
  draws: string,
  log: string,
  {
    dealer = 0,
    sanma = false,
    replacement,
  }: { dealer?: number; sanma?: boolean; replacement?: string } = {},
) {
  const seats = sanma ? 3 : 4
  const match = createMatch(sanma, { dealer, round: dealer + 1 })
  const rules = { sanma, aka: false, kiriageMangan: false, format: 'hanchan' as const }
  const options: RoundOptions = {
    ...rules,
    match,
    calls: true,
    claims: true,
    riichi: true,
    wins: true,
    calledKan: true,
  }
  const pinned = new Map<number, ReturnType<typeof parseTenhou>[number]>()
  for (const [s, hand] of Object.entries(hands)) {
    const tiles = parseTenhou(hand)
    expect(tiles).toHaveLength(13)
    dealtIndices(Number(s), seats).forEach((slot, i) => pinned.set(slot, tiles[i]))
  }
  parseTenhou(draws).forEach((tile, i) => pinned.set(13 * seats + i, tile))
  pinned.set(doraIndex(sanma, 0), parseTenhou('6z')[0])
  if (replacement) pinned.set(fullWallSize(sanma) - 1, parseTenhou(replacement)[0])
  const wall = wallWithPinned(pinned, sanma, false, 'opening-yakuman')
  const state = createRound(wall, seats, options)
  const entries = decodeLog(log)
  expect(replayLog(state, options, entries)).toBe(entries.length)
  expect(state.ended).toBe('win')
  return { state, rules, wall, match, log: entries }
}

describe('uninterrupted opening tsumo', () => {
  it.each([
    { dealer: 2, winner: 2, draws: '5z', log: 'W2T', yakuman: 'tenhou', total: 48000 },
    { dealer: 2, winner: 3, draws: '15z', log: 'D21zTW3T', yakuman: 'chiihou', total: 32000 },
  ])('scores $yakuman by seat wind even when seat 0 is not dealer', (c) => {
    const { state, rules, match, wall, log } = replay({ [c.winner]: pairs }, c.draws, c.log, c)
    expect(state.win?.score).toMatchObject({
      yakuman: [c.yakuman],
      yaku: [],
      payments: { total: c.total },
    })
    const settled = settleRound(match, roundResult(state)!, rules)
    const record = tenhouMatchLog(
      [{ match, wall, log, deltas: settled.deltas }],
      settled.match.points,
      rules,
      ['A', 'B', 'C', 'D'],
    )
    const imported = importTenhou(record)
    expect(imported).toMatchObject({ game: { rounds: [{ deltas: settled.deltas }] } })
    if ('error' in imported) throw new Error(imported.error)
    expect(imported.game.rounds[0].notice).toBeUndefined()
  })

  it.each([
    ['19m19p19s1234567z', '1m', 'kokushi'],
    ['1122334455667z', '7z', 'tsuuiisou'],
    ['111222333m999s1z', '1z', 'suuankou'],
  ])('stacks first-draw yakuman with %s', (hand, draw, yakuman) => {
    const { state } = replay({ 0: hand }, draw, 'W0T')
    expect(state.win?.score.yakuman).toEqual(expect.arrayContaining(['tenhou', yakuman]))
    expect(state.win?.score.payments.total).toBe(96000)
  })

  it('does not award Chiihou on ron, even before the winner has discarded', () => {
    expect(replay({ 1: pairs }, '5z', 'D05zTW10').state.win?.score.yakuman).toEqual([])
  })
  it('does not award Tenhou on the dealer’s next draw', () => {
    expect(
      replay({ 0: pairs }, '12345z', 'D01zTD12zTD23zTD34zTW0T').state.win?.score.yakuman,
    ).toEqual([])
  })
  it.each([
    ['chi', '2468m123p468s123z', 'C10H4s6s'],
    ['pon', '2468m123p558s123z', 'C10P5s5s'],
  ])('an earlier %s interrupts a third player’s first draw', (_kind, held, call) => {
    const { state } = replay({ 1: held, 2: pairs }, '5s5z', 'D05sT' + call + 'D11zW2T')
    expect(state.win?.score.yakuman).toEqual([])
  })
  it('an earlier ankan interrupts a nondealer’s first draw', () => {
    const { state } = replay({ 0: '111789m346p146s2z', 1: pairs }, '1m5z', 'A01mD01zTW1T', {
      replacement: '1z',
    })
    expect(state.win?.score.yakuman).toEqual([])
  })
  it('a prior Kita interrupts a nondealer’s first draw', () => {
    const { state } = replay({ 1: pairs }, '45z', 'K0D01zTW1T', { sanma: true, replacement: '1z' })
    expect(state.win?.score.yakuman).toEqual([])
  })
  it('winning the replacement for an opening Kita is not Tenhou', () => {
    const { state } = replay({ 0: pairs }, '4z', 'K0W0T', { sanma: true, replacement: '5z' })
    expect(state.win?.ctx.rinshan).toBe(true)
    expect(state.win?.score.yakuman).toEqual([])
  })
})
