import { describe, expect, it } from 'vitest'
import { createMatch, settleRound, type MatchState } from './match'
import { kanOptions, type SeatAlgorithm } from './policy'
import { mulberry32, type Rng } from './rng'
import {
  answerClaim,
  beginTurn,
  callAnkan,
  callKakan,
  callKita,
  createRound,
  finishTurn,
  NORTH,
  replayLog,
  roundResult,
  stepRound,
  type ClaimAnswer,
  type LogEntry,
  type PendingClaim,
  type RoundOptions,
  type RoundState,
  wallDrawnCount,
} from './round'
import { doraIndex, importTenhou, type ImportedGame, type ImportedRound } from './tenhouImport'
import {
  buildKyoku,
  tenhouMatchLog,
  tenhouTile,
  type TenhouRoundInput,
  type TenhouRules,
} from './tenhouLog'
import convlog from './testdata/convlog.json'
import { HONOR, parseTenhou, PIN, SOU } from './tiles'
import { completeWall, dealtIndices, wallWithHands, wallWithPinned } from './wall'

const YONMA: TenhouRules = { sanma: false, aka: true, kiriageMangan: false, format: 'hanchan' }
const SANMA: TenhouRules = { ...YONMA, sanma: true }

/** What `buildKyoku` replays an exported round with — and what a match plays it with. */
function matchOptions(rules: TenhouRules, match: MatchState): RoundOptions {
  return { ...rules, match, calls: true, riichi: true, wins: true, claims: true, calledKan: true }
}

function imported(json: unknown): ImportedGame {
  const result = importTenhou(json)
  if ('error' in result) throw new Error(`import failed: ${JSON.stringify(result)}`)
  return result.game
}

function replayed(round: ImportedRound, rules: TenhouRules) {
  const options = matchOptions(rules, round.match)
  const state = createRound(round.wall, rules.sanma ? 3 : 4, options)
  return { state, consumed: replayLog(state, options, round.log) }
}

/** Every wall slot the replayed engine read, ascending: the deal, each live draw, each replacement
 *  (`drawReplacement`'s pop/backfill), each flipped indicator, and the ura under each one a riichi
 *  win reads — what `revealed` has to cover, and all it may. */
function slotsRead(round: ImportedRound, rules: TenhouRules): number[] {
  const { state } = replayed(round, rules)
  const dealt = (rules.sanma ? 3 : 4) * 13
  const chunk = dealt + state.liveWallSnapshot.length
  const slots = Array.from({ length: dealt + wallDrawnCount(state) }, (_, i) => i)
  for (let r = 0; r < state.replacements; r++) {
    slots.push(r < 4 ? chunk + 13 - r : chunk - 1 - (r - 4))
  }
  state.doraIndicators.forEach((_, i) => slots.push(doraIndex(rules.sanma, i)))
  state.win?.uraIndicators.forEach((_, i) => slots.push(doraIndex(rules.sanma, i) + 1))
  return slots.sort((a, b) => a - b)
}

const revealedSlots = (round: ImportedRound) =>
  round.revealed.flatMap((shown, i) => (shown ? [i] : []))

function settled(state: RoundState, rules: TenhouRules): number[] {
  const rr = roundResult(state)
  if (!rr) throw new Error('round has not ended')
  return settleRound(state.match, rr, rules).deltas
}

/** Export, import, export again: the second file is the first, and every imported log is the
 *  played one with its `pass` entries — which replay infers — left out. */
function roundTrip(inputs: TenhouRoundInput[], rules: TenhouRules): ImportedGame {
  const names = ['A', 'B', 'C', 'D'].slice(0, rules.sanma ? 3 : 4)
  const points = inputs[inputs.length - 1].match.points
  const exported = JSON.parse(JSON.stringify(tenhouMatchLog(inputs, points, rules, names)))
  const game = imported(exported)
  expect(game.rules).toEqual(rules)
  expect(game.names).toEqual(names)
  game.rounds.forEach((round, i) => {
    expect(round.notice, `round ${i}`).toBeUndefined()
    expect(round.log, `round ${i}`).toEqual(inputs[i].log.filter((e) => e.kind !== 'pass'))
  })
  expect(tenhouMatchLog(game.rounds, points, rules, names)).toEqual(exported)
  return game
}

const KIRIAGE = { ...YONMA, kiriageMangan: true }

function preparedKiriageWin(kind: '30-tsumo' | '60-tsumo' | '60-ron' | '70-ron') {
  const match = createMatch(false, { honba: 1, riichiSticks: 1 })
  const tsumo = kind.endsWith('tsumo')
  const thirty = kind === '30-tsumo'
  const tile = (code: string) => parseTenhou(code)[0]
  const four = tsumo ? '2m' : '5m'
  const wait = kind === '60-ron' ? '5s' : '7z'
  // Tsumo: 3-han (sanankou + menzen tsumo). Ron: red five in an ankan replaces tsumo's han.
  // A dragon tanki adds pair fu on the ron, giving a plain 3/70 mangan control.
  const hand = thirty ? '340m2226p406678s' : `${tsumo ? '222' : '055'}m456999p333s${wait}`
  const live = thirty
    ? ['1m', '2z', '3z', '4z', '1m', '6p']
    : tsumo
      ? [four, '2z', '3z', '4z', wait]
      : [four, wait]
  const concealed = parseTenhou(hand)
  const pinned = new Map(dealtIndices(thirty ? 1 : 0, 4).map((i, j) => [i, concealed[j]]))
  live.forEach((code, i) => pinned.set(52 + i, tile(code)))
  pinned.set(doraIndex(false, 0), tile('1z'))
  pinned.set(doraIndex(false, 1), tile('3z'))
  pinned.set(135, tile('1m'))
  const discard = (seat: number, code: string): LogEntry => ({
    kind: 'discard',
    seat,
    tile: tile(code),
    fromDrawn: true,
    riichi: false,
  })
  const log: LogEntry[] = thirty
    ? [
        // South wins on its second draw: the first uninterrupted tsumo would be Chiihou.
        discard(0, '1m'),
        discard(1, '2z'),
        discard(2, '3z'),
        discard(3, '4z'),
        discard(0, '1m'),
        { kind: 'win', seat: 1 },
      ]
    : [
        { kind: 'ankan', seat: 0, tile: tile(four).id },
        discard(0, '1m'),
        ...(tsumo
          ? [
              discard(1, '2z'),
              discard(2, '3z'),
              discard(3, '4z'),
              { kind: 'win' as const, seat: 0 },
            ]
          : [discard(1, wait), { kind: 'win' as const, seat: 0, from: 1 }]),
      ]
  return { match, wall: wallWithPinned(pinned, false, true, kind), log }
}

function importFixture(input: Omit<TenhouRoundInput, 'deltas'>, rules = KIRIAGE) {
  const options = matchOptions(rules, input.match)
  const state = createRound(input.wall, 4, options)
  expect(replayLog(state, options, input.log)).toBe(input.log.length)
  const rr = roundResult(state)
  if (!rr || !state.win) throw new Error('fixture did not win')
  const settlement = settleRound(state.match, rr, rules)
  const names = ['East', 'South', 'West', 'North']
  const json = JSON.parse(
    JSON.stringify(
      tenhouMatchLog(
        [{ ...input, deltas: settlement.deltas }],
        settlement.match.points,
        rules,
        names,
      ),
    ),
  )
  return { json, settlement, score: state.win.score, names }
}

// A standard Tenhou ron with honba already in the deltas: 7,700 below the limit plus 300 honba.
const conventionalRon = { ...convlog, log: [convlog.log[4]] }
const fourThirtyRon = () => imported(conventionalRon).rounds[0]

describe('importTenhou — kiriage using only standard result fields', () => {
  it.each([
    ['30-ron', '満貫8000点', [8300, 0, 0, -8300]],
    ['30-tsumo', '満貫2000-4000点', [-4100, 9300, -2100, -2100]],
    ['60-ron', '満貫12000点', [13300, -12300, 0, 0]],
    ['60-tsumo', '満貫4000点∀', [13300, -4100, -4100, -4100]],
  ] as const)('round-trips %s including honba and the pot', (kind, label, deltas) => {
    const input = kind === '30-ron' ? fourThirtyRon() : preparedKiriageWin(kind)
    const { json, settlement, score, names } = importFixture(input)
    const han = kind.startsWith('30') ? 4 : 3
    const fu = kind.startsWith('30') ? 30 : 60
    expect(score).toMatchObject({ han, fu, limit: 'mangan' })
    expect(json.rule).toEqual({ disp: '南喰赤', aka51: 1, aka52: 1, aka53: 1 })
    expect(json.sc.filter((_: number, i: number) => i % 2 === 0)).toEqual(settlement.match.points)
    expect(json.log[0][16][1]).toEqual(deltas)
    expect(json.log[0][16][2][3]).toBe(label)

    const reread = imported(json)
    expect(reread.rules).toEqual(KIRIAGE)
    expect(reread.rounds[0].notice).toBeUndefined()
    expect(reread.rounds[0].deltas).toEqual(deltas)
    const { state } = replayed(reread.rounds[0], reread.rules)
    expect(state.win?.score).toMatchObject({ han, fu, limit: 'mangan', payments: score.payments })
    expect(tenhouMatchLog(reread.rounds, settlement.match.points, reread.rules, names)).toEqual(
      json,
    )
  })

  it('accepts an old app export whose mangan label included honba', () => {
    const { json } = importFixture(fourThirtyRon())
    json.log[0][16][2][3] = '満貫8300点'
    const game = imported(json)
    expect(game.rules.kiriageMangan).toBe(true)
    expect(game.rounds[0].notice).toBeUndefined()
  })

  it('never infers kiriage from a plain mangan or the unrounded official 4/30 record', () => {
    const { json, score } = importFixture(preparedKiriageWin('70-ron'))
    expect(score).toMatchObject({ han: 3, fu: 70, limit: 'mangan' })
    expect(imported(json).rules.kiriageMangan).toBe(false)
    const ordinary = imported(conventionalRon)
    expect(ordinary.rules.kiriageMangan).toBe(false)
    expect(ordinary.rounds[0].notice).toBeUndefined()
    const { state } = replayed(ordinary.rounds[0], ordinary.rules)
    expect(state.win?.score.limit).toBeUndefined()
    expect(ordinary.rounds[0].deltas).toEqual([8000, 0, 0, -8000])
  })

  it('keeps the mismatch when either the label or the full payout disagrees', () => {
    const { json } = importFixture(fourThirtyRon())
    const wrongPayer = structuredClone(json)
    wrongPayer.log[0][16][1] = [8300, 0, -8300, 0]
    const wrongLabel = structuredClone(json)
    wrongLabel.log[0][16][2][3] = '満貫9000点'
    for (const broken of [wrongPayer, wrongLabel]) {
      const game = imported(broken)
      expect(game.rules.kiriageMangan).toBe(false)
      expect(game.rounds[0].notice?.code).toBe('pays')
    }
  })

  it('does not infer a game-wide rule if another 4/30 hand uses the ordinary payout', () => {
    const { json } = importFixture(fourThirtyRon())
    const mixed = imported({ ...json, log: [...json.log, ...conventionalRon.log] })
    expect(mixed.rules.kiriageMangan).toBe(false)
    expect(mixed.rounds.map((round) => round.notice?.code)).toEqual(['pays', undefined])
  })
})

describe('importTenhou — a real record (convlog)', () => {
  const game = imported(convlog)
  const record = convlog.log as unknown[][]

  it('reads the header and every round’s starting match', () => {
    expect(game.rules).toEqual(YONMA)
    expect(game.names).toEqual(['上家', '私', '下家', '対面'])
    expect(game.rounds).toHaveLength(10)
    // [3,1,0]: the North seat's dealership, repeated once
    expect(game.rounds[4].match).toMatchObject({
      prevalentWind: HONOR,
      round: 4,
      dealer: 3,
      honba: 1,
      dealerRepeat: 1,
      riichiSticks: 0,
    })
    // [7,1,1]: South 4, a stick on the table
    expect(game.rounds[9].match).toEqual({
      prevalentWind: HONOR + 1,
      round: 4,
      dealer: 3,
      honba: 1,
      dealerRepeat: 0,
      riichiSticks: 1,
      points: [43800, 26400, 21700, 7100],
    })
  })

  it('replays every round, whole, to the ending the record names', () => {
    game.rounds.forEach((round, i) => {
      const { state, consumed } = replayed(round, game.rules)
      expect(consumed, `kyoku ${i}`).toBe(round.log.length)
      const result = record[i][16] as unknown[]
      if (result[0] === '和了') {
        const [who, from] = result[2] as number[]
        expect(state.win?.seat, `kyoku ${i}`).toBe(who)
        expect(state.win?.from ?? who, `kyoku ${i}`).toBe(from)
      } else {
        expect(state.ended, `kyoku ${i}`).toBe('exhaustive')
      }
    })
  })

  it('re-exports every haipai, take, discard and dora indicator verbatim', () => {
    game.rounds.forEach((round, i) => {
      const entry = buildKyoku(round, game.rules) as unknown[]
      expect(entry.slice(0, 16), `kyoku ${i}`).toEqual(record[i].slice(0, 16))
    })
  })

  it('re-exports the deltas the record wrote, riichi deposits left out', () => {
    // 0, 6, 8 and 9 each have a riichi, and their deltas match `settleRound`'s own
    game.rounds.forEach((round, i) => {
      if (round.notice) return
      const result = (buildKyoku(round, game.rules) as unknown[])[16] as unknown[]
      expect(result[1], `kyoku ${i}`).toEqual((record[i][16] as unknown[])[1])
    })
  })

  it('reveals the haipai, every draw, each flipped indicator and a riichi win’s ura — nothing else', () => {
    game.rounds.forEach((round, i) => {
      expect(round.revealed, `kyoku ${i}`).toHaveLength(round.wall.length)
      expect(revealedSlots(round), `kyoku ${i}`).toEqual(slotsRead(round, game.rules))
    })
    // the property is only as strong as what the rounds did: 0 is a riichi tsumo with its ura,
    // 1 has a kan (a second indicator and a replacement), and no ura
    const ura = doraIndex(false, 0) + 1
    expect(game.rounds[0].revealed[ura]).toBe(true)
    expect(game.rounds[1].revealed[ura]).toBe(false)
    expect(game.rounds[1].revealed[doraIndex(false, 1)]).toBe(true)
  })

  it('settles every round the way the record does', () => {
    // 3 and 5 each end on a riichi ronned on its declaration tile, 4 on an open ron of all runs
    expect(game.rounds.map((r) => r.notice)).toEqual(new Array(10).fill(undefined))
  })
})

/** Plays a round with every seat manual and a scripted, seeded hand on each decision — every kan
 *  and kita it may take, most calls, a riichi half the time — so the logs carry the actions no AI
 *  takes (daiminkan, kakan) alongside the ones it does, `pass` entries included. */
function playRecorded(seed: string, rules: TenhouRules, index: number): TenhouRoundInput {
  const players = rules.sanma ? 3 : 4
  const match = createMatch(rules.sanma, {
    prevalentWind: HONOR + (index % 2),
    round: (index % players) + 1,
    dealer: index % players,
    honba: index % 3,
    riichiSticks: index % 2,
  })
  const options: RoundOptions = {
    ...matchOptions(rules, match),
    algorithms: Array<SeatAlgorithm>(players).fill('manual'),
  }
  const state = createRound(completeWall([], rules.sanma, rules.aka, seed), players, options)
  const rng = mulberry32(seed)
  for (let guard = 0; guard < 1000 && !state.ended; guard++) {
    if (state.claim) {
      answerClaim(state, options, answer(state.claim, rng))
      continue
    }
    const seat = state.seat
    const player = state.players[seat]
    if (player.drawn === undefined) {
      beginTurn(state, options)
      if (state.claim || state.ended) continue
    }
    // the format has no kan or kita off the last tile, and neither does a table
    if (state.liveWall.length > 0) {
      const kan = player.riichiAt === undefined && kanOptions(player.hand, player.melds, true)[0]
      if (kan) {
        if (kan.kind === 'ankan') callAnkan(state, options, seat, kan.tile)
        else callKakan(state, options, seat, kan.tile)
        continue
      }
      if (rules.sanma && player.hand.counts[NORTH] > 0) {
        callKita(state, options, seat)
        continue
      }
    }
    finishTurn(state, options, undefined, rng() < 0.5)
  }
  if (!state.ended) throw new Error(`${seed} did not finish`)
  return { match, wall: state.wall, log: [...state.log], deltas: settled(state, rules) }
}

function answer(claim: PendingClaim, rng: Rng): ClaimAnswer {
  if (claim.kind === 'win') return { kind: 'tsumo' }
  if (claim.kind === 'abort') return { kind: rng() < 0.5 ? 'abort' : 'pass' }
  if (claim.options.some((o) => o.kind === 'ron') && rng() < 0.9) return { kind: 'ron' }
  for (const [kind, odds] of [
    ['minkan', 0.8],
    ['pon', 0.5],
    ['chi', 0.3],
  ] as const) {
    const option = claim.options.find((o) => o.kind === kind)
    if (option && rng() < odds) return { kind, from: option.from }
  }
  return { kind: 'pass' }
}

/** A pon or daiminkan naki re-written with its from-seat taken mod 3, the other sanma convention
 *  the importer reads. */
function nakiMod3(naki: string, seat: number): string {
  const tokens = naki.match(/[a-z]?\d\d/g)!
  const at = tokens.findIndex((t) => /^[pm]/.test(t))
  if (at < 0) return naki
  const pon = tokens[at][0] === 'p'
  const from = (seat + (pon ? 3 - at : [3, 2, -1, 1][at])) % 4
  const rel3 = (from - seat + 3) % 3 // 1 shimocha, 2 kamicha
  const marked = tokens.splice(at, 1)[0]
  tokens.splice(pon ? 3 - rel3 : rel3 === 2 ? 1 : 3, 0, marked)
  return tokens.join('')
}

describe('importTenhou — round trip through the exporter', () => {
  it.each([
    ['yonma', YONMA],
    ['sanma', SANMA],
  ])('%s: 20 played rounds export, import and re-export unchanged', (label, rules) => {
    const inputs = Array.from({ length: 20 }, (_, i) =>
      playRecorded(`tenhou-import-${label}-${i}`, rules, i),
    )
    const game = roundTrip(inputs, rules)
    game.rounds.forEach((round, i) => {
      expect(revealedSlots(round), `round ${i}`).toEqual(slotsRead(round, rules))
    })

    // the property is only as strong as what the rounds actually did
    const logs = inputs.flatMap((r) => r.log)
    const calls = new Set(logs.flatMap((e) => (e.kind === 'call' ? [e.call.kind] : [])))
    const kinds = new Set(logs.map((e) => e.kind))
    expect(calls).toContain('minkan')
    expect(calls).toContain('pon')
    expect(kinds).toContain('kakan')
    expect(kinds).toContain('ankan')
    expect(kinds).toContain('win')
    if (rules.sanma) expect(kinds).toContain('kita')
  })

  it('sanma: reads a ghost seat of [] and from-seats taken mod 3', () => {
    const inputs = Array.from({ length: 6 }, (_, i) =>
      playRecorded(`tenhou-import-mod3-${i}`, SANMA, i),
    )
    const exported = JSON.parse(
      JSON.stringify(tenhouMatchLog(inputs, inputs[0].match.points, SANMA, ['A', 'B', 'C'])),
    )
    exported.rule.disp = '南喰赤' // sanma now only from the ghost seat
    let rewritten = 0
    for (const kyoku of exported.log as unknown[][]) {
      kyoku[13] = []
      for (let seat = 0; seat < 3; seat++) {
        const takes = kyoku[5 + 3 * seat] as unknown[]
        takes.forEach((take, i) => {
          if (typeof take !== 'string') return
          takes[i] = nakiMod3(take, seat)
          if (takes[i] !== take) rewritten++
        })
      }
    }
    expect(rewritten).toBeGreaterThan(0) // some call genuinely reads differently mod 3
    const game = imported(exported)
    expect(game.rules.sanma).toBe(true)
    game.rounds.forEach((round, i) => {
      expect(round.log).toEqual(inputs[i].log.filter((e) => e.kind !== 'pass'))
    })
  })

  const handsWall = (seed: string, ...hands: string[]) =>
    wallWithHands(hands.map(parseTenhou), false, true, seed)

  it('round-trips a pon and the kakan on it', () => {
    // `tenhouLog.test.ts`'s own pon → kakan scenario
    const match = createMatch(false)
    const options: RoundOptions = {
      ...matchOptions(YONMA, match),
      algorithms: ['efficiency', 'manual'],
    }
    const wall = handsWall('tenhou-log-pon-kakan', '111456789m9s12p1z', '999s24689m2468p1z')
    const state = createRound(wall, 4, options)
    beginTurn(state, options)
    finishTurn(state, options, { tile: { id: SOU + 8, red: false }, fromDrawn: false })
    answerClaim(state, options, { kind: 'pon', from: [SOU + 8, SOU + 8] })
    beginTurn(state, options)
    callKakan(state, options, 1, SOU + 8)
    state.players.forEach((p) => (p.algorithm = 'tsumogiri'))
    for (const _ of stepRound(state, options)) void _

    const game = roundTrip([{ match, wall, log: state.log, deltas: settled(state, YONMA) }], YONMA)
    expect(game.rounds[0].log.slice(0, 3).map((e) => e.kind)).toEqual(['discard', 'call', 'kakan'])
  })

  it('keeps a red five the record kept out of a call', () => {
    // seat 1 holds the red 5p and both plain ones left: it pons seat 0's 5p with the plain pair,
    // keeping the red — which it throws next, so a call spending it would fail the census
    const match = createMatch(false)
    const options: RoundOptions = {
      ...matchOptions(YONMA, match),
      algorithms: ['efficiency', 'manual'],
    }
    const wall = handsWall('tenhou-import-keep-red', '123456789m5p111z', '055p123456789s2z')
    const state = createRound(wall, 4, options)
    beginTurn(state, options)
    finishTurn(state, options, { tile: { id: PIN + 4, red: false }, fromDrawn: false })
    answerClaim(state, options, { kind: 'pon', from: [PIN + 4, PIN + 4], keepRed: true })
    beginTurn(state, options)
    finishTurn(state, options, { tile: { id: PIN + 4, red: true }, fromDrawn: false })
    state.players.forEach((p) => (p.algorithm = 'tsumogiri'))
    for (const _ of stepRound(state, options)) void _

    const game = roundTrip([{ match, wall, log: state.log, deltas: settled(state, YONMA) }], YONMA)
    expect(game.rounds[0].log[1]).toEqual({
      kind: 'call',
      seat: 1,
      from: 0,
      call: { kind: 'pon', from: [PIN + 4, PIN + 4], keepRed: true },
    })
  })
})

const codes = (hand: string) => parseTenhou(hand).map(tenhouTile)

/** One East 1 kyoku from tenhou-notation hands; `seats` are each seat's takes and discards,
 *  already in the format's own codes. */
function kyoku(hands: string[], seats: unknown[][][], result: unknown[]): unknown[] {
  return [
    [0, 0, 0],
    [25000, 25000, 25000, 25000],
    codes('9p'),
    [],
    ...hands.flatMap((hand, s) => [codes(hand), ...seats[s]]),
    result,
  ]
}

const file = (...log: unknown[][]) => ({
  name: ['A', 'B', 'C', 'D'],
  rule: { disp: '南喰赤' },
  log,
})

// every seat holds one East; each draws an honour and throws its East
const WINDS = ['123456789m123p1z', '123456789m456p1z', '123456789m789p1z', '123456789s123s1z']
const fourWinds = (result: unknown[]) =>
  kyoku(
    WINDS,
    [
      [[42], [41]],
      [[43], [41]],
      [[44], [41]],
      [[45], [41]],
    ],
    result,
  )

describe('importTenhou — abortive and unsupported endings', () => {
  const only = (json: unknown) => imported(json).rounds[0]
  const east = (seat: number): LogEntry => ({
    kind: 'discard',
    seat,
    tile: { id: HONOR, red: false },
    fromDrawn: false,
    riichi: false,
  })

  it('suufon renda: appends the validated abort after the four opening discards', () => {
    const round = only(file(fourWinds(['四風連打'])))
    expect(round.notice).toBeUndefined()
    expect(round.log).toEqual([
      east(0),
      east(1),
      east(2),
      east(3),
      { kind: 'abort', seat: 3, reason: 'four-winds' },
    ])
    const { consumed, state } = replayed(round, YONMA)
    expect(consumed).toBe(5)
    expect(roundResult(state)).toEqual({ ended: 'abort', abortReason: 'four-winds' })
  })

  it('double ron: stops at the discard both seats won on', () => {
    // a single discard into two winners — the importer stops before the ending, so whether the
    // hands could really ron it is the engine's business, not this test's
    const round = only(
      file(
        kyoku(
          WINDS,
          [
            [[42], [41]],
            [[], []],
            [[], []],
            [[], []],
          ],
          [
            '和了',
            [-1000, 1000, 0, 0],
            [1, 0, 1, '1000点'],
            [-1000, 0, 1000, 0],
            [2, 0, 2, '1000点'],
          ],
        ),
      ),
    )
    expect(round.notice).toEqual({ code: 'doubleRon' })
    expect(round.log).toEqual([east(0)])
  })

  it('chankan: drops the kan the ron interrupted', () => {
    const round = only(
      file(
        kyoku(
          ['111456789m9s12p1z', '999s24689m2468p1z', '345m345p345s2223z', '345m345p345s3444z'],
          [
            [[47], [39]],
            [['p393939'], ['k39393939']],
            [[], []],
            [[], []],
          ],
          ['和了', [0, -1000, 1000, 0], [2, 1, 2, '1000点']],
        ),
      ),
    )
    expect(round.notice).toEqual({ code: 'chankan' })
    expect(round.log.map((e) => e.kind)).toEqual(['discard', 'call'])
    expect(replayed(round, YONMA).consumed).toBe(2)
  })

  it('nagashi mangan: the whole hand, without the payment', () => {
    const match = createMatch(false)
    const options: RoundOptions = { ...matchOptions(YONMA, match), wins: false, riichi: false }
    const wall = completeWall([], false, true, 'tenhou-import-nagashi')
    const state = createRound(wall, 4, options)
    for (const _ of stepRound(state, options)) void _
    expect(state.ended).toBe('exhaustive')
    const input = { match, wall, log: state.log, deltas: settled(state, YONMA) }
    const entry = buildKyoku(input, YONMA)
    entry[16] = ['流し満貫', [12000, -4000, -4000, -4000]]

    const round = only(file(entry))
    expect(round.notice).toEqual({ code: 'nagashiMangan' })
    expect(round.log).toEqual(state.log.filter((e) => e.kind !== 'pass'))
    expect(round.deltas).toEqual([12000, -4000, -4000, -4000])
  })
})

describe('importTenhou — malformed input', () => {
  it.each([
    ['not an object', null, { error: 'notTenhou' }],
    ['no rounds', { log: [] }, { error: 'notTenhou' }],
    ['a code that is no tile', file(fourWinds(['四風連打']).with(5, [10])), 'notTenhou'],
    ['an ending nobody plays', file(fourWinds(['八連荘'])), 'notTenhou'],
    // a fifth East, as the dora indicator
    ['five copies of a tile', file(fourWinds(['四風連打']).with(2, [41])), 'tiles'],
    // seat 0 throws a chun it never held
    ['a discard of a tile never held', file(fourWinds(['四風連打']).with(6, [47])), 'tiles'],
  ])('%s', (_label, json, expected) => {
    const result = importTenhou(json)
    expect(result).toEqual(typeof expected === 'string' ? { error: expected, kyoku: 0 } : expected)
  })

  it('a red five under a ruleset without them', () => {
    const json = {
      ...file(fourWinds(['四風連打']).with(4, codes('123406789m123p1z'))),
      rule: { disp: '南喰', aka51: 0, aka52: 0, aka53: 0 },
    }
    expect(importTenhou(json)).toEqual({ error: 'rules', kyoku: 0 })
  })

  it('names the round that failed', () => {
    const json = file(fourWinds(['四風連打']), fourWinds(['四風連打']).with(5, [10]))
    expect(importTenhou(json)).toEqual({ error: 'notTenhou', kyoku: 1 })
  })
})
