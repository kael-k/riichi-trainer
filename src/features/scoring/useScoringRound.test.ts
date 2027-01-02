import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createMatch } from '../../core/match'
import { playWall } from '../../core/round'
import { mulberry32 } from '../../core/rng'
import { scoreHand, type ScoreResult } from '../../core/score'
import {
  HONOR,
  parseTenhou,
  PIN,
  SOU,
  serializeTenhouOrdered,
  type ParsedTile,
} from '../../core/tiles'
import type { WinContext } from '../../core/yaku'
import { completeWall } from '../../core/wall'
import * as walls from '../../core/wall'
import { useLog } from '../../store/log'
import { decodeScoringUrl, type ScoringUrl } from './scoringUrl'
import { scoringDetail, useScoringRound, type Answer, type ScoringOptions } from './useScoringRound'

const FULL: ScoringOptions = {
  sanma: false,
  table: true,
  aka: true,
  kiriageMangan: false,
  exactFu: false,
  ignoreFuOnLimit: false,
  testHan: true,
  testFu: true,
  testPoints: true,
}

/** A genuinely random hand — no wall pinned: with no wall in the link, the
 *  trainer loops fresh random-wall matches rather than reproducing from a seed. */
const EMPTY_WALL: ParsedTile[] = []
function generated(): ScoringUrl {
  return { wall: EMPTY_WALL, situation: null }
}

/** A deterministic wall a test can pin, replacing the old seed-only setup — `completeWall`
 *  keeps backing reproducible test fixtures even though seeds are dropped as the shared/URL
 *  record. */
function fixtureWall(seed: string, sanma = false, aka = true): ScoringUrl {
  return { wall: completeWall([], sanma, aka, seed), situation: null }
}

/** Hands come from a simulated match now, so they arrive a tick later than they used to. */
async function deal(urlData: ScoringUrl, options: ScoringOptions = FULL) {
  const { result } = renderHook(() => useScoringRound(urlData, options))
  await waitFor(() => expect(result.current.loading).toBe(false))
  return result
}

/** A scored hand, through the real scorer — the grouping under test is about what `ScoreResult`
 *  actually carries, so nothing here is a hand-written stand-in for it. */
function scored(tenhou: string, winTile: number, overrides: Partial<WinContext> = {}): ScoreResult {
  return scoreHand({
    concealed: parseTenhou(tenhou),
    melds: [],
    ctx: {
      round: HONOR,
      seat: HONOR,
      tsumo: false,
      riichi: false,
      doubleRiichi: false,
      ippatsu: false,
      haitei: false,
      houtei: false,
      rinshan: false,
      chankan: false,
      winTile,
      ...overrides,
    },
    doraIndicators: [],
    uraIndicators: [],
    kita: 0,
    rules: { kiriageMangan: false, honba: 0, sanma: false },
  })!
}

/** The order the sections come out in, by key — the reader's whole complaint was that they didn't
 *  come out in any. */
function keys(actual: ScoreResult, answer: Answer = {}) {
  return scoringDetail(actual, answer, FULL, false).map((line) => line.key)
}

describe('scoringDetail', () => {
  it('leads with the graded fields, then the yaku, then the fu — each list under its header', () => {
    // dealer riichi/pinfu/tanyao ron: 3 han, 30 fu, both lists non-empty
    const actual = scored('234567m456678p33s', PIN + 7, { riichi: true })
    const order = keys(actual)

    const fields = order.filter((k) => k === 'log.scoring.field').length
    expect(fields).toBe(3) // han, fu, points — every field FULL puts under test
    expect(order.slice(0, fields).every((k) => k === 'log.scoring.field')).toBe(true)

    const yaku = order.indexOf('log.detail.yaku')
    const fu = order.indexOf('log.detail.fu')
    expect(yaku).toBe(fields)
    expect(fu).toBeGreaterThan(yaku)
    // every line between the two headers is a yaku/bonus line, and the fu section runs to the end
    expect(order.slice(yaku + 1, fu).every((k) => k === 'log.scoring.detailLine')).toBe(true)
    expect(order.at(-1)).toMatch(/^log\.detail\.fuTotal/)
  })

  it('tones only the fields that were answered wrong', () => {
    const actual = scored('234567m456678p33s', PIN + 7, { riichi: true })
    const detail = scoringDetail(
      actual,
      { han: actual.han + 1, fu: actual.fu, points: actual.payments.main },
      FULL,
      false,
    )
    const fields = detail.filter((line) => line.key === 'log.scoring.field')

    expect(fields[0].tone).toBe('error')
    expect(fields[0].params).toMatchObject({ answer: actual.han + 1 })
    expect(fields.slice(1).map((line) => line.tone)).toEqual([undefined, undefined])
  })

  it('states the rounding as its own line, and says nothing about it when there is none', () => {
    // 111m closed terminal triplet + a tanki on the pair, self-drawn: 20 + 2 + 8 + 2 = 32 fu
    const rounded = scored('111m234567p23499s', SOU + 8, { tsumo: true })
    expect(rounded.fuExact).not.toBe(rounded.fu)
    const total = scoringDetail(rounded, {}, FULL, true).at(-1)!
    expect(total.key).toBe('log.detail.fuTotal')
    expect(total.params).toEqual({ exact: rounded.fuExact, fu: rounded.fu })

    // pinfu ron is exactly 30: there is no rounding to explain
    const exact = scored('234567m456678p33s', PIN + 7, { riichi: true })
    expect(exact.fuExact).toBe(exact.fu)
    expect(keys(exact).at(-1)).toBe('log.detail.fuTotalExact')
  })

  it('gives a yakuman no Yaku header: the hand is not a list of yaku adding up', () => {
    const kokushi = scored('119m19p19s1234567z', 0)
    expect(kokushi.yakuman).not.toHaveLength(0)
    const order = keys(kokushi)
    expect(order).not.toContain('log.detail.yaku')
    expect(order).toContain('log.scoring.detailLine')
  })
})

describe('useScoringRound', () => {
  it('deals a selected native win from the fresh trainer and replays its exact grade without searching', async () => {
    const candidates = [1, 5, 12].map((id) => completeWall([], false, true, `scoring-test-${id}`))
    const offered = [...candidates]
    const dealWall = vi.spyOn(walls, 'completeWall').mockImplementation(() => {
      if (!offered.length) throw new Error('unexpected wall search')
      return offered.shift()!
    })
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.8)
    try {
      const first = await deal(generated())
      expect(dealWall).toHaveBeenCalledTimes(3)
      expect(first.current.round!.wall).toEqual(candidates[2])
      expect(first.current.actual!.yaku.map((y) => y.name)).toContain('sanshokuDoujun')
      const params = new URLSearchParams(first.current.situationQuery())
      const replay = await deal(decodeScoringUrl(params))
      expect(replay.current.round!.log).toEqual(first.current.round!.log)
      expect(replay.current.situation).toEqual(first.current.situation)
      expect(replay.current.actual).toEqual(first.current.actual)
      expect(dealWall).toHaveBeenCalledTimes(3)
    } finally {
      roll.mockRestore()
      dealWall.mockRestore()
    }
  })

  it('deals a hand with a precomputed score', async () => {
    const result = await deal(fixtureWall('round-seed'))
    expect(result.current.situation!.concealed.length).toBeGreaterThan(0)
    expect(result.current.actual!.payments.total).toBeGreaterThan(0)
    expect(result.current.checked).toBe(false)
  })

  it('deals it from a real match, with rivers behind it', async () => {
    const result = await deal(fixtureWall('match-seed'))
    expect(result.current.round).not.toBeNull()
    // the winner is a seat at that table, and somebody has discarded by the time a hand is won
    expect(result.current.round!.players.length).toBe(4)
    expect(result.current.round!.players.some((p) => p.river.length > 0)).toBe(true)
    expect(result.current.seat).toBeGreaterThanOrEqual(0)
    expect(result.current.seat).toBeLessThan(4)
  })

  // what a share link and the log's rewind button both ride on: the query a round dumps has to
  // deal that very hand back, not merely a hand from a related wall
  it('replays the hand its own situationQuery names, han and fu included', async () => {
    const a = await deal(fixtureWall('share-seed'))
    const query = new URLSearchParams(a.current.situationQuery())
    const b = await deal(decodeScoringUrl(query))
    expect(b.current.situation!.concealed).toEqual(a.current.situation!.concealed)
    expect(b.current.actual!.han).toBe(a.current.actual!.han)
    expect(b.current.actual!.fu).toBe(a.current.actual!.fu)
  })

  // Both fixtures are 4 han / 30 fu ron: a dealer hand named by its tiles and a non-dealer
  // win played out from a wall. Legacy links pick up the sender's rule; re-sharing freezes it.
  it.each([
    { kind: 'hand', kiriageMangan: true, payment: 12000 },
    { kind: 'hand', kiriageMangan: false, payment: 11600 },
    { kind: 'wall', kiriageMangan: true, payment: 8000 },
    { kind: 'wall', kiriageMangan: false, payment: 7700 },
  ])(
    'pins kiriage=$kiriageMangan for a shared or rewound $kind',
    async ({ kind, kiriageMangan, payment }) => {
      const link =
        kind === 'hand'
          ? decodeScoringUrl(
              new URLSearchParams('hand=234567m456678p33s&win=8p&flags=riichi&dora=3m'),
            )
          : fixtureWall('kiriage-21')
      const sender = await deal(link, { ...FULL, kiriageMangan })
      const query = sender.current.situationQuery()
      expect(sender.current.actual).toMatchObject({ han: 4, fu: 30, payments: { main: payment } })
      expect(useLog.getState().entries.at(-1)?.situation).toBe(query)
      act(() => sender.current.check({ han: 4, fu: 30, points: payment }))
      expect(useLog.getState().entries.at(-1)?.situation).toBe(query)
      const decoded = decodeScoringUrl(new URLSearchParams(query))
      const recipient = await deal(decoded, { ...FULL, kiriageMangan: !kiriageMangan })
      expect(recipient.current.actual).toEqual(sender.current.actual)
      expect(recipient.current.situationQuery()).toBe(query)
      act(() => recipient.current.check({ han: 4, fu: 30, points: payment }))
      expect(recipient.current.lastResult?.correct).toBe(true)
    },
  )

  it('grades the North indicator bonus as regular dora without swallowing kita', async () => {
    const link = decodeScoringUrl(
      new URLSearchParams('hand=12345556p234789s&win=1p&dora=3z&nuki=1&seat=S&sanma=1'),
    )
    const result = await deal(link, { ...FULL, sanma: true })
    act(() => result.current.check({ han: 3, fu: 30, points: 3900 }))
    expect(result.current.lastResult?.correct).toBe(true)
    expect(result.current.actual?.dora).toEqual({ dora: 1, aka: 0, ura: 0, kita: 1 })
  })

  it('is reproducible from the same wall', async () => {
    // a wall that itself contains a legal win, so both hooks resolve it directly rather than
    // falling through to two independently-random searches
    const wall = winningWall('repeat-seed')
    const a = await deal({ wall, situation: null })
    const b = await deal({ wall, situation: null })
    expect(a.current.situation!.concealed).toEqual(b.current.situation!.concealed)
    expect(a.current.actual!.han).toBe(b.current.actual!.han)
  })

  it('grades a fully correct answer', async () => {
    const result = await deal(fixtureWall('grade-seed'))
    const actual = result.current.actual!
    const split = actual.payments.fromDealer !== undefined
    act(() =>
      result.current.check(
        split
          ? {
              han: actual.han,
              fu: actual.fu,
              pointsMain: actual.payments.main,
              pointsFromDealer: actual.payments.fromDealer,
            }
          : { han: actual.han, fu: actual.fu, points: actual.payments.main },
      ),
    )
    expect(result.current.checked).toBe(true)
    expect(result.current.lastResult?.correct).toBe(true)
    expect(result.current.correctCount).toBe(1)
    expect(result.current.totalCount).toBe(1)
  })

  it('grades a wrong han as incorrect overall, even with fu/points right', async () => {
    const result = await deal(fixtureWall('wrong-seed'))
    const actual = result.current.actual!
    act(() =>
      result.current.check({ han: actual.han + 1, fu: actual.fu, points: actual.payments.main }),
    )
    expect(result.current.lastResult?.correctHan).toBe(false)
    expect(result.current.lastResult?.correct).toBe(false)
  })

  it('skips a disabled test entirely: wrong fu still grades correct when testFu is off', async () => {
    const result = await deal(fixtureWall('skip-seed'), { ...FULL, testFu: false })
    const actual = result.current.actual!
    act(() => result.current.check({ han: actual.han, fu: -1, points: actual.payments.main }))
    expect(result.current.lastResult?.correctFu).toBe(true)
    expect(result.current.lastResult?.correct).toBe(true)
  })

  it('grades the exact (pre-rounding) fu when exactFu is on', async () => {
    const result = await deal(fixtureWall('exact-seed'), { ...FULL, exactFu: true })
    const actual = result.current.actual!
    act(() =>
      result.current.check({ han: actual.han, fu: actual.fu, points: actual.payments.main }),
    )
    // if the rounded and exact fu differ, only the exact one should have graded as correct
    if (actual.fu !== actual.fuExact) expect(result.current.lastResult?.correctFu).toBe(false)
  })

  it('next() deals a fresh hand and resets checked/elapsed', async () => {
    const result = await deal(generated())
    const first = result.current.situation
    // let the clock run, so "reset" is something the next hand actually has to undo
    await waitFor(() => expect(result.current.elapsedNow()).toBeGreaterThan(80))
    act(() => result.current.check({ han: 0, fu: 0, points: 0 }))
    expect(result.current.checked).toBe(true)
    const before = result.current.elapsedNow()

    act(() => result.current.next())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.checked).toBe(false)
    expect(result.current.elapsedNow()).toBeLessThan(before)
    expect(result.current.situation).not.toEqual(first)
  })

  it('clearing the log resets the score and the average', async () => {
    const result = await deal(fixtureWall('log-seed'))
    const actual = result.current.actual!
    act(() =>
      result.current.check({ han: actual.han, fu: actual.fu, points: actual.payments.main }),
    )
    expect(result.current.totalCount).toBe(1)

    act(() => useLog.getState().clear())
    expect(result.current.correctCount).toBe(0)
    expect(result.current.totalCount).toBe(0)
    expect(result.current.averageTime).toBe(0)
  })

  it('deals sanma hands without 2m-8m', async () => {
    const result = await deal(fixtureWall('sanma-seed', true), { ...FULL, sanma: true })
    expect(result.current.situation!.concealed.some((t) => t.id >= 1 && t.id <= 7)).toBe(false)
    expect(result.current.round?.players.length).toBe(3)
  })

  it('reuses a pinned URL situation instead of generating one', async () => {
    const pinned: ScoringUrl = {
      wall: [],
      situation: {
        concealed: parseTenhou('234567m456678p33s'),
        melds: [],
        ctx: {
          round: HONOR,
          seat: HONOR,
          tsumo: false,
          riichi: true,
          doubleRiichi: false,
          ippatsu: false,
          haitei: false,
          houtei: false,
          rinshan: false,
          chankan: false,
          winTile: PIN + 7,
        },
        doraIndicators: [],
        uraIndicators: [],
        kita: 0,
        honba: 0,
      },
    }
    const result = await deal(pinned)
    expect(result.current.situation!.concealed).toEqual(pinned.situation!.concealed)
    expect(result.current.actual!.payments.total).toBe(5800) // dealer riichi-pinfu-tanyao ron
    expect(result.current.invalidLink).toBe(false)
    // a pinned hand has no match behind it, so the board falls back to winds and melds only
    expect(result.current.round).toBeNull()
  })

  it.each([
    { flags: '', extraYaku: [], answer: { han: 2, points: 1600 } },
    { flags: 'houtei', extraYaku: ['houtei'], answer: { han: 3, points: 3200 } },
    {
      flags: 'tsumo',
      extraYaku: ['menzenTsumo'],
      answer: { han: 3, pointsMain: 800, pointsFromDealer: 1600 },
    },
    {
      flags: 'tsumo-haitei',
      extraYaku: ['menzenTsumo', 'haitei'],
      answer: { han: 4, pointsMain: 1600, pointsFromDealer: 3200 },
    },
  ])('grades seven pairs with win flags "$flags"', async ({ flags, extraYaku, answer }) => {
    // South wins on the red dragon; no flush, dora, or standard-hand interpretation.
    const params = new URLSearchParams({ hand: '1144m6699p2255s77z', win: '7z', seat: 'S', flags })
    const result = await deal(decodeScoringUrl(params))
    expect(new Set(result.current.actual!.yaku.map((y) => y.name))).toEqual(
      new Set(['chiitoitsu', ...extraYaku]),
    )
    act(() => result.current.check({ ...answer, fu: 25 }))
    expect(result.current.lastResult?.correct).toBe(true)
  })

  it.each([
    { hand: '222233334444m77p', win: '7p', shape: 'four identical sequences' },
    { hand: '223344m556677p88s', win: '8s', shape: 'two distinct sequence pairs' },
  ])('grades ryanpeikou with $shape', async ({ hand, win }) => {
    const params = new URLSearchParams({ hand, win, seat: 'S', sanma: '0', kiriage: '0' })
    const result = await deal(decodeScoringUrl(params))
    expect(result.current.invalidLink).toBe(false)
    expect(result.current.actual).toMatchObject({
      yaku: [
        { name: 'tanyao', han: 1 },
        { name: 'ryanpeikou', han: 3 },
      ],
      fuExact: 32,
      limit: 'mangan',
    })
    act(() => result.current.check({ han: 4, fu: 40, points: 8000 }))
    expect(result.current.lastResult?.correct).toBe(true)
  })

  // regression: a link (or a rewind, which pushes the same params) named exactly one hand, and
  // `next()` used to keep re-posing it forever because the pinned branch had no handIndex guard
  it('next() moves off a pinned situation onto a freshly generated hand', async () => {
    const pinned: ScoringUrl = {
      wall: [],
      situation: {
        concealed: parseTenhou('234567m456678p33s'),
        melds: [],
        ctx: {
          round: HONOR,
          seat: HONOR,
          tsumo: false,
          riichi: true,
          doubleRiichi: false,
          ippatsu: false,
          haitei: false,
          houtei: false,
          rinshan: false,
          chankan: false,
          winTile: PIN + 7,
        },
        doraIndicators: [],
        uraIndicators: [],
        kita: 0,
        honba: 0,
      },
    }
    const result = await deal(pinned)
    expect(result.current.situation!.concealed).toEqual(pinned.situation!.concealed)

    act(() => result.current.next())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.situation!.concealed).not.toEqual(pinned.situation!.concealed)
    expect(result.current.invalidLink).toBe(false)
  })

  // same regression, for a pinned wall rather than a pinned situation — the other branch that
  // used to have no handIndex guard
  it('next() moves off a pinned wall onto a freshly generated hand', async () => {
    const wall = winningWall('pinned-wall-next-seed')
    const result = await deal({ wall, situation: null, kiriageMangan: true })
    const first = result.current.situation
    expect(new URLSearchParams(result.current.situationQuery()).get('kiriage')).toBe('1')

    act(() => result.current.next())
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.situation).not.toEqual(first)
    expect(new URLSearchParams(result.current.situationQuery()).get('kiriage')).toBe('0')
    expect(result.current.invalidLink).toBe(false)
  })

  it('falls back to a generated hand when the pinned situation has no legal win', async () => {
    const yakuless: ScoringUrl = {
      wall: [],
      situation: {
        // 111m 456s 678p 888p 33p ron: complete, but two triplets kill pinfu and nothing else
        // applies, so it isn't a win at all
        concealed: parseTenhou('111m456s67888833p'),
        melds: [],
        ctx: {
          round: HONOR + 2,
          seat: HONOR + 2,
          tsumo: false,
          riichi: false,
          doubleRiichi: false,
          ippatsu: false,
          haitei: false,
          houtei: false,
          rinshan: false,
          chankan: false,
          winTile: PIN + 7,
        },
        doraIndicators: [],
        uraIndicators: [],
        kita: 0,
        honba: 0,
      },
    }
    const result = await deal(yakuless)
    expect(result.current.invalidLink).toBe(true)
    expect(result.current.situation!.concealed).not.toEqual(yakuless.situation!.concealed)
    expect(result.current.actual!.payments.total).toBeGreaterThan(0)
  })

  it('falls back to a generated hand when a pinned wall has no legal win', async () => {
    const wall = nonWinningWall('no-win-wall-seed')
    const result = await deal({ wall, situation: null })
    expect(result.current.invalidLink).toBe(true)
    expect(result.current.actual!.payments.total).toBeGreaterThan(0)
  })
})

// searches wall-fill seed suffixes (mirroring `core/round.test.ts`'s `findRound` pattern) for one
// whose *own* deal ends in a win, so "reproducible from the same wall" doesn't depend on the
// non-deterministic random-search fallback landing on the same result twice
function winningWall(seed: string): ParsedTile[] {
  for (let i = 0; i < 40; i++) {
    const attemptSeed = i === 0 ? seed : `${seed}#${i}`
    const wall = completeWall([], FULL.sanma, FULL.aka, attemptSeed)
    if (hasWin(wall)) return wall
  }
  throw new Error(`no winning wall found for seed ${seed}`)
}

// the inverse of `winningWall`: a deal that itself reaches exhaustive draw (or no scoreable win),
// so the "pinned wall has no legal win" test deterministically exercises the fallback path rather
// than hoping a hand-picked wall happens not to win
function nonWinningWall(seed: string): ParsedTile[] {
  for (let i = 0; i < 200; i++) {
    const attemptSeed = i === 0 ? seed : `${seed}#${i}`
    const wall = completeWall([], FULL.sanma, FULL.aka, attemptSeed)
    if (!hasWin(wall)) return wall
  }
  throw new Error(`no non-winning wall found for seed ${seed}`)
}

// re-derives the same round `useScoringRound`'s own `roundOptions` would, so this check tells the
// truth about what the hook itself will see when handed the wall
function hasWin(wall: ParsedTile[]): boolean {
  const rng = mulberry32(`${serializeTenhouOrdered(wall)}:round`)
  const prevalentWind = HONOR + Math.floor(rng() * 4)
  const outcome = playWall(wall, 4, {
    sanma: FULL.sanma,
    aka: FULL.aka,
    match: createMatch(FULL.sanma, { prevalentWind }),
    calls: true,
    riichi: true,
    wins: true,
  })
  return outcome.state.win !== undefined
}

describe('selected scoring generation policy', () => {
  it('persists the effective learned generator in a wall link independently of the local preference', async () => {
    const { replayScoringWall } = await import('./scoringDeal')
    const rules = { ...FULL, model: 'avoid-last' as const }
    const wall = Array.from({ length: 12 }, (_, i) =>
      completeWall([], false, true, 'scoring-specialist-replay-' + i),
    ).find((w) => replayScoringWall(w, rules))
    expect(wall).toBeDefined()
    const expected = replayScoringWall(wall!, rules)!
    const first = await deal(
      { situation: null, wall: wall!, model: rules.model },
      { ...FULL, model: 'balanced' },
    )
    expect(first.current.round?.log).toEqual(expected.round.log)
    const params = new URLSearchParams(first.current.situationQuery())
    expect(params.get('model')).toBe('avoid-last')
    const replay = await deal(decodeScoringUrl(params), { ...FULL, model: 'classic' })
    expect(replay.current.round?.log).toEqual(first.current.round?.log)
    expect(replay.current.actual).toEqual(first.current.actual)
  })
})
