import { describe, expect, it } from 'vitest'
import type { Meld } from './agari'
import { scoreHand, type ScoreInput, type ScoringRules } from './score'
import { HONOR, MAN, parseTenhou, PIN } from './tiles'
import type { WinContext } from './yaku'

const NO_RULES: ScoringRules = { kiriageMangan: false, honba: 0, sanma: false }

function ctx(overrides: Partial<WinContext> = {}): WinContext {
  return {
    round: HONOR,
    seat: HONOR, // dealer by default
    tsumo: false,
    riichi: false,
    doubleRiichi: false,
    ippatsu: false,
    haitei: false,
    houtei: false,
    rinshan: false,
    chankan: false,
    winTile: PIN + 7,
    ...overrides,
  }
}

describe('scoreHand', () => {
  it('scores a dealer riichi-pinfu-tanyao ron as 3han/30fu/5800', () => {
    const input: ScoreInput = {
      concealed: parseTenhou('234567m456678p33s'),
      melds: [],
      ctx: ctx({ riichi: true }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    const result = scoreHand(input)!
    expect(result.han).toBe(3)
    expect(result.fu).toBe(30)
    expect(result.yaku.map((y) => y.name).sort()).toEqual(['pinfu', 'riichi', 'tanyao'])
    expect(result.payments).toEqual({ main: 5800, total: 5800 })
  })

  it('pinfu ron is exactly 30 fu: base + closed ron, and no other fu source may apply', () => {
    const input: ScoreInput = {
      // 234m 567m 456p 678p 33s, ron on 8p: every set a run, ryanmen wait, plain-simple pair —
      // so nothing but the 20 base and the 10 closed-ron bonus is allowed to count
      concealed: parseTenhou('234567m456678p33s'),
      melds: [],
      ctx: ctx(),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    const result = scoreHand(input)!
    expect(result.yaku.map((y) => y.name)).toContain('pinfu')
    expect(result.fuExact).toBe(30) // exact, not merely rounding up to 30
    expect(result.fu).toBe(30)
    expect(result.fuItems).toEqual([
      { reason: 'base', fu: 20 },
      { reason: 'closedRon', fu: 10 },
    ])
  })

  it('pinfu tsumo is always exactly 20 fu, never rounded', () => {
    const input: ScoreInput = {
      concealed: parseTenhou('234567m456678p33s'),
      melds: [],
      ctx: ctx({ tsumo: true, seat: HONOR + 1 }), // non-dealer
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    const result = scoreHand(input)!
    expect(result.fu).toBe(20)
    expect(result.fuExact).toBe(20)
  })

  it('an open ron of all runs is 30 fu, floored rather than left at 20', () => {
    // chi 234m, then 567m 456p 678p 33s ron on 8p: pinfu's shape, opened — no fu past the base,
    // and the closed-ron 10 is gone with the menzen. Tanyao is the yaku (open tanyao is legal)
    const input: ScoreInput = {
      concealed: parseTenhou('567m456678p33s'),
      melds: [{ kind: 'chi', tiles: parseTenhou('234m') }],
      ctx: ctx({ seat: HONOR + 1 }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    const result = scoreHand(input)!
    expect(result.yaku.map((y) => y.name)).toEqual(['tanyao'])
    expect(result.fu).toBe(30)
    expect(result.fuExact).toBe(30)
    expect(result.fuItems).toEqual([
      { reason: 'base', fu: 20 },
      { reason: 'openPinfu', fu: 10 },
    ])
    expect(result.payments.total).toBe(1000) // 1 han 30 fu, not 1 han 20 fu's 700

    // tsumo has its 2 fu, which round to 30 by themselves: no floor item
    const tsumo = scoreHand({ ...input, ctx: ctx({ seat: HONOR + 1, tsumo: true }) })!
    expect(tsumo.fuItems.map((i) => i.reason)).toEqual(['base', 'tsumo'])
    expect(tsumo.fu).toBe(30)
  })

  it('denies pinfu when a set is a triplet, even on a ryanmen wait', () => {
    // 111m 456s 678p 888p 33p ron on 8p: the wait is ryanmen and the pair is worthless, but
    // two triplets rule pinfu out — the hand has no yaku at all, so it isn't a legal win
    const input: ScoreInput = {
      concealed: parseTenhou('111m456s67888833p'),
      melds: [],
      ctx: ctx({ round: HONOR + 2, seat: HONOR + 2, winTile: PIN + 7 }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    expect(scoreHand(input)).toBeNull()
  })

  it('scores iipeikou with a concealed kan but not with the same kan open', () => {
    // 123m 123m 456p 22s with a 9s kan. Ron on 6p is ryanmen, but the kan rules out pinfu.
    const input: ScoreInput = {
      concealed: parseTenhou('112233m456p22s'),
      melds: [{ kind: 'ankan', tiles: parseTenhou('9999s') }],
      ctx: ctx({ seat: HONOR + 1, winTile: PIN + 5 }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    expect(scoreHand(input)).toMatchObject({
      yaku: [{ name: 'iipeikou', han: 1 }],
      han: 1,
      fu: 70,
      payments: { main: 2300, total: 2300 },
    })
    expect(scoreHand({ ...input, ctx: { ...input.ctx, riichi: true } })).toMatchObject({
      yaku: [
        { name: 'riichi', han: 1 },
        { name: 'iipeikou', han: 1 },
      ],
      han: 2,
      fu: 70,
      payments: { main: 4500, total: 4500 },
    })
    expect(
      scoreHand({ ...input, melds: [{ kind: 'minkan', tiles: input.melds[0].tiles }] }),
    ).toBeNull()
  })

  it('chiitoitsu is always flat 25 fu', () => {
    // odd, non-adjacent ranks (1/3/5/7/9m) plus two honor pairs: no 3 consecutive ranks
    // share a suit and no count ever reaches 3, so no standard reading exists at all —
    // decompose() can only offer the chiitoi arrangement.
    const input: ScoreInput = {
      concealed: parseTenhou('1133557799m5566z'),
      melds: [],
      ctx: ctx({ winTile: HONOR + 5, seat: HONOR + 1 }), // ron completes the hatsu pair
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    const result = scoreHand(input)!
    expect(result.fu).toBe(25)
    expect(result.yaku.some((y) => y.name === 'chiitoitsu')).toBe(true)
  })

  it.each([
    { tsumo: false, total: 32000 },
    { tsumo: true, total: 32000 },
  ])('scores seven honor pairs as all honors (tsumo: $tsumo)', ({ tsumo, total }) => {
    const result = scoreHand({
      concealed: parseTenhou('11223344556677z'),
      melds: [],
      ctx: ctx({ winTile: HONOR + 6, seat: HONOR + 1, tsumo, riichi: true, ippatsu: true }),
      doraIndicators: [HONOR + 5],
      uraIndicators: [HONOR + 2],
      kita: 0,
      rules: NO_RULES,
    })
    expect(result).toMatchObject({
      han: 13,
      limit: 'yakuman',
      yakuman: ['tsuuiisou'],
      yaku: [],
      dora: { dora: 2, ura: 2, aka: 0, kita: 0 },
      payments: { total },
    })
  })

  it.each([
    { rinshan: false, han: 4, each: 3200 },
    { rinshan: true, han: 5, each: 4000 },
  ])(
    'scores seven pairs after kita (winning on replacement: $rinshan)',
    ({ rinshan, han, each }) => {
      const result = scoreHand({
        concealed: parseTenhou('112288p113399s55z'),
        melds: [],
        ctx: ctx({ tsumo: true, winTile: HONOR + 4, rinshan }),
        doraIndicators: [HONOR + 5],
        uraIndicators: [],
        kita: 1,
        rules: { ...NO_RULES, sanma: true },
      })!
      // An earlier extraction still counts as bonus dora but does not earn rinshan on a later draw.
      expect(result.yaku.map((y) => y.name)).toEqual([
        'chiitoitsu',
        'menzenTsumo',
        ...(rinshan ? ['rinshan'] : []),
      ])
      expect(result).toMatchObject({ han, fu: 25, payments: { main: each, total: 2 * each } })
    },
  )

  it('keeps the ordinary chiitoitsu and honroutou reading with terminals from different suits', () => {
    const result = scoreHand({
      concealed: parseTenhou('11m99p1122334455z'),
      melds: [],
      ctx: ctx({ winTile: HONOR + 4, seat: HONOR + 1 }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    })
    expect(result).toMatchObject({
      han: 4,
      fu: 25,
      yakuman: [],
      yaku: [
        { name: 'chiitoitsu', han: 2 },
        { name: 'honroutou', han: 2 },
      ],
      payments: { total: 6400 },
    })
  })

  it('still stacks all honors with the other yakuman in a standard hand', () => {
    const result = scoreHand({
      concealed: parseTenhou('11122233344455z'),
      melds: [],
      ctx: ctx({ winTile: HONOR + 4, seat: HONOR + 1 }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    })
    expect(result?.yakuman).toEqual(['suuankou', 'daisuushii', 'tsuuiisou'])
    expect(result?.payments.total).toBe(96000)
  })

  it('kiriage mangan rounds exactly 4han/30fu up to a flat mangan, nothing else', () => {
    // open hand: pon 222s (0 han, 2 fu) + closed chun triplet (1 han yakuhai, 8 fu, honor) +
    // a complete man run + a ryanmen-won pin run (0 fu each, non-overlapping so the winning
    // tile can't ambiguously read as a different, higher-fu block) + a plain pair —
    // fu = 20 + 8 + 2 = 30 exactly. Dora on the indicator before chun (hatsu) turns the chun
    // triplet into 3 extra han, reaching 4 han without touching the fu shape at all.
    const shape: ScoreInput = {
      concealed: parseTenhou('234m678p55s777z'),
      melds: [{ kind: 'pon', tiles: parseTenhou('222s') }],
      ctx: ctx({ winTile: PIN + 7, seat: HONOR + 1 }), // ron on 8p, ryanmen 67p->678p
      doraIndicators: [HONOR + 5], // hatsu indicator -> chun is dora
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    const plain = scoreHand(shape)!
    expect(plain.han).toBe(4)
    expect(plain.fu).toBe(30)
    expect(plain.limit).toBeUndefined()

    const kiriage = scoreHand({ ...shape, rules: { ...NO_RULES, kiriageMangan: true } })!
    expect(kiriage.fu).toBe(30)
    expect(kiriage.limit).toBe('mangan')
    expect(kiriage.payments.total).toBeGreaterThan(plain.payments.total)
  })

  it.each([
    { sanma: true, indicator: '1m', pair: '99m', bonus: 2 },
    { sanma: true, indicator: '9m', pair: '11m', bonus: 2 },
    { sanma: false, indicator: '1m', pair: '99m', bonus: 0 },
    { sanma: false, indicator: '1m', pair: '22m', bonus: 2 },
    { sanma: false, indicator: '9m', pair: '11m', bonus: 2 },
  ])(
    'scores $indicator dora and ura for $pair (sanma: $sanma)',
    ({ sanma, indicator, pair, bonus }) => {
      // Riichi pinfu ron. Both indicator slots show the same tile, so dora and ura must agree.
      const id = parseTenhou(indicator)[0].id
      const result = scoreHand({
        concealed: parseTenhou(pair + '123456p234789s'),
        melds: [],
        ctx: ctx({ riichi: true, seat: HONOR + 1, winTile: PIN }),
        doraIndicators: [id],
        uraIndicators: [id],
        kita: 0,
        rules: { ...NO_RULES, sanma },
      })!
      expect(result.dora.dora).toBe(bonus)
      expect(result.dora.ura).toBe(bonus)
      expect(result.payments.total).toBe(bonus ? 12000 : 2000)
    },
  )

  it.each([
    { riichi: false, doubleRiichi: false, expectedUra: 0 },
    { riichi: true, doubleRiichi: false, expectedUra: 3 },
    { riichi: false, doubleRiichi: true, expectedUra: 3 },
  ])(
    'counts held and extracted North for indicated dora ($riichi/$doubleRiichi)',
    ({ riichi, doubleRiichi, expectedUra }) => {
      const result = scoreHand({
        // The held and extracted Norths are dora for each West indicator.
        // The held pair preserves pinfu for this seat, even with no declaration.
        concealed: parseTenhou('123456p234789s44z'),
        melds: [],
        ctx: ctx({ winTile: PIN, riichi, doubleRiichi }),
        doraIndicators: [HONOR + 2, HONOR + 2],
        uraIndicators: [HONOR + 2],
        kita: 1,
        rules: { ...NO_RULES, sanma: true },
      })
      expect(result?.dora).toEqual({ dora: 6, aka: 0, ura: expectedUra, kita: 1 })
    },
  )

  it.each([
    { indicator: HONOR + 2, expected: 3900, dora: 1 },
    { indicator: MAN, expected: 2000, dora: 0 },
  ])(
    'scores a sole extracted North against indicator $indicator',
    ({ indicator, expected, dora }) => {
      const result = scoreHand({
        concealed: parseTenhou('12345556p234789s'),
        melds: [],
        ctx: ctx({ winTile: PIN, seat: HONOR + 1 }),
        doraIndicators: [indicator],
        uraIndicators: [],
        kita: 1,
        rules: { ...NO_RULES, sanma: true },
      })
      expect(result).toMatchObject({
        han: 2 + dora,
        fu: 30,
        yaku: [{ name: 'pinfu', han: 1 }],
        dora: { dora, aka: 0, ura: 0, kita: 1 },
        payments: { total: expected },
      })
    },
  )

  it('non-dealer tsumo splits dealer 2x / other non-dealers 1x each (yonma)', () => {
    const input: ScoreInput = {
      concealed: parseTenhou('234567m456678p33s'),
      melds: [],
      ctx: ctx({ tsumo: true, seat: HONOR + 1 }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    const result = scoreHand(input)!
    // 3han (riichi/pinfu/tanyao don't all apply without riichi -> just pinfu+tanyao = 2han here,
    // but the split arithmetic under test doesn't depend on which combo produced it)
    const basic = result.fu * 2 ** (2 + result.han)
    expect(result.payments.fromDealer).toBe(Math.ceil((2 * basic) / 100) * 100)
    expect(result.payments.main).toBe(Math.ceil(basic / 100) * 100)
    expect(result.payments.total).toBe(result.payments.fromDealer! + result.payments.main * 2)
  })

  it('non-dealer tsumo in sanma only has one other non-dealer payer', () => {
    const input: ScoreInput = {
      concealed: parseTenhou('234567m456678p33s'),
      melds: [],
      ctx: ctx({ tsumo: true, seat: HONOR + 1 }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: { ...NO_RULES, sanma: true },
    }
    const result = scoreHand(input)!
    expect(result.payments.total).toBe(result.payments.fromDealer! + result.payments.main)
  })

  it('scores kokushi as a flat yakuman payout', () => {
    const input: ScoreInput = {
      concealed: parseTenhou('119m19p19s1234567z'),
      melds: [],
      ctx: ctx({ winTile: MAN, seat: HONOR + 1 }), // ron on the second 1m
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    const result = scoreHand(input)!
    expect(result.yakuman).toEqual(['kokushi'])
    expect(result.limit).toBe('yakuman')
    expect(result.payments).toEqual({ main: 32000, total: 32000 })
  })

  it('returns null for a complete hand with no legal yaku', () => {
    const meld: Meld = { kind: 'pon', tiles: parseTenhou('999s') }
    const input: ScoreInput = {
      concealed: parseTenhou('123m456p789p11z'),
      melds: [meld],
      ctx: ctx({ winTile: PIN + 6, seat: HONOR + 1, round: HONOR + 2 }),
      doraIndicators: [],
      uraIndicators: [],
      kita: 0,
      rules: NO_RULES,
    }
    expect(scoreHand(input)).toBeNull()
  })

  it('counts dora, aka and kita on top of yaku han', () => {
    const input: ScoreInput = {
      concealed: parseTenhou('234567m456678p33s'),
      melds: [],
      ctx: ctx({ riichi: true }),
      doraIndicators: [parseTenhou('1m')[0].id], // dora is 2m — two of them in this hand
      uraIndicators: [],
      kita: 1,
      rules: NO_RULES,
    }
    const result = scoreHand(input)!
    expect(result.dora.dora).toBe(1) // one 2m in the hand
    expect(result.dora.kita).toBe(1)
    expect(result.han).toBe(3 + 1 + 1) // riichi+pinfu+tanyao, +1 dora, +1 kita
  })
})
