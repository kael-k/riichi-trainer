import { describe, it, expect } from 'vitest'
import { decodeLog } from './actionLog'
import { ALGORITHMS } from './algorithm'
import { rankDiscards, foldEv, foldRanking } from './ev'
import { HOUOU } from './evModel'
import { handFromTenhou } from './hand'
import { createMatch } from './match'
import { availableCalls, kuikaeDiscards } from './policy'
import { beginTurn, createRound, finishTurn, replayLog, seatView, type RoundOptions } from './round'
import { snapshotTable } from './table'
import { parseTenhou } from './tiles'

describe('Tenhou post-call discard legality', () => {
  it.each([
    ['3m', '45m', '36m'],
    ['6p', '45p', '63p'],
    ['5p', '46p', '5p'],
    ['3m', '12m', '3m'],
    ['7m', '89m', '7m'],
    ['1s', '23s', '14s'],
    ['9s', '78s', '96s'],
  ])('chi %s with %s forbids %s', (called, from, forbidden) => {
    const ids = (s: string) => parseTenhou(s).map((t) => t.id)
    expect(kuikaeDiscards(ids(called)[0], { kind: 'chi', from: ids(from) })).toEqual(ids(forbidden))
  })
  it('pon forbids the called kind, even a red copy; kan takes a replacement instead', () => {
    expect(kuikaeDiscards(4, { kind: 'pon', from: [4, 4] })).toEqual([parseTenhou('0m')[0].id])
    expect(kuikaeDiscards(4, { kind: 'minkan', from: [4, 4, 4] })).toEqual([])
  })
  it('does not even offer a chi with no legal discard in the remaining hand', () => {
    const h = handFromTenhou('4566s', 3),
      six = parseTenhou('6s')[0].id
    const call = { kind: 'chi', from: parseTenhou('45s').map((t) => t.id) }
    expect(availableCalls(h, six, true, true, false)).toContainEqual(call)
    expect(availableCalls(h, six, true, true, true)).not.toContainEqual(call)
  })

  // Exact game-state prefixes from two audited hanchan: both bots originally chi'd and
  // immediately discarded a second copy of the taken tile (including a chi using red 5s).
  const positions = [
    {
      seed: 'houou-audit-h2-27-2-0',
      wind: 27,
      points: [25000, 24000, 24000, 27000],
      encoded:
        'D14zTD23zD34zA07mD04zD19sTD25zD36mD01sD15zD21mD31sD04mD12sD21pD39mD09mTD13mD27zD33mD05mTD12mTD22mD31sTD04mTD17sTD25mD33zTD02mTD11zTD29mD31sTD05zTD17zTD28mRD32mTD08sD13pC01P3p3pD02zD16zTD25mTD35zTD01zTD11mD23zTD32zD08mD11mD23mTD31pTD07zTD16zD24pTC32P4p4pD32pD02zTD19sTD27sTC32H5s6sD36sC03H4s5s',
      bad: 23,
    },
    {
      seed: 'houou-audit-h3-28-2-0',
      wind: 28,
      points: [21000, 31700, 10600, 36700],
      encoded:
        'D19pC01P9p9pD09sD11zD21mD33zD02sC10H1s3sD12pD21zD31pD05mTD16pD29pD38pD01pD12sTD29sTD37pTC03H5p6p',
      bad: 15,
    },
  ]
  it.each(positions)(
    'the real Match position $seed: both price and play only legal cuts',
    ({ seed, wind, points, encoded, bad }) => {
      const opts: RoundOptions = {
        sanma: false,
        aka: true,
        calls: true,
        wins: true,
        riichi: true,
        claims: true,
        calledKan: true,
        noKuikae: true,
        match: createMatch(false, { dealer: 1, prevalentWind: wind, round: 2, points }),
        algorithms: ['manual', 'manual', 'manual', 'manual'],
        ev: [{ model: 'houou', objective: 'placement' }],
      }
      const state = createRound([], 4, opts, seed)
      const log = decodeLog(encoded)
      expect(replayLog(state, opts, log)).toBe(log.length)
      beginTurn(state, opts)
      const v = seatView(state, opts, 0)
      const mask = v.forbiddenDiscards!
      expect(mask).toContain(bad)
      expect(snapshotTable({ round: state, options: opts }).forbiddenDiscards).toEqual(mask)
      const held = v.concealed.find((t) => t.id === bad)!
      expect(held).toBeDefined()
      const options = { model: HOUOU, objective: 'placement' as const }
      for (const ranked of [
        rankDiscards(v, options),
        rankDiscards(v, { ...options, exhaustive: true }),
        foldRanking(v, options),
      ]) {
        expect(ranked.length).toBeGreaterThan(0)
        expect(ranked.some((x) => mask.includes(x.tile))).toBe(false)
      }
      expect(mask).not.toContain(foldEv(v, options).tile)
      const action = ALGORITHMS.ev.turn(v)
      expect(action.kind).toBe('discard')
      if (action.kind !== 'discard') throw Error('not a discard')
      expect(mask).not.toContain(action.tile)
      const prior = state.log.length
      expect(finishTurn(state, opts, { tile: held, fromDrawn: false })).toEqual([])
      expect(state.log.length).toBe(prior)
      // Historical logs retain even the old move; the restriction does NOT survive the actual discard.
      const illegal = {
        kind: 'discard' as const,
        seat: 0,
        tile: held,
        fromDrawn: false,
        riichi: false,
      }
      const replay = createRound([], 4, opts, seed)
      expect(replayLog(replay, opts, [...log, illegal])).toBe(log.length + 1)
      expect(replay.log.at(-1)).toEqual(illegal)
      const legal = v.concealed.find((t) => t.id === action.tile)!
      expect(
        finishTurn(state, opts, { tile: legal, fromDrawn: false }).some(
          (e) => e.kind === 'discard',
        ),
      ).toBe(true)
      expect(seatView(state, opts, 0).forbiddenDiscards).toBeUndefined()
    },
  )
})
