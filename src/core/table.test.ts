import { describe, expect, it, vi } from 'vitest'
import { ALGORITHMS } from './algorithm'
import { assessDiscards } from './danger'
import { evaluateDiscards } from './efficiency'
import { rankCalls } from './ev'
import { EV_MODELS } from './evModel'
import { tileCount } from './hand'
import { createMatch } from './match'
import {
  beginTurn,
  canChi,
  seatView,
  createRound,
  findRound,
  finishTurn,
  playRound,
  type RoundOptions,
} from './round'
import type { SeatAlgorithm } from './policy'
import { importTenhou } from './tenhouImport'
import { tenhouTile } from './tenhouLog'
import convlog from './testdata/convlog.json'
import openRead from './testdata/houou-open-read.json'
import tenpaiSurvival from './testdata/houou-tenpai-survival.json'
import { MAN, NUM_TILE_TYPES, parseTenhou, PIN, SOU } from './tiles'
import { DEAD_WALL_SIZE, INITIAL_HAND_SIZE, wallWithHands } from './wall'
import {
  actingSeat,
  actionStats,
  analysisOf,
  foldRankingOf,
  goRound,
  pushRankingOf,
  replayTo,
  seatRead,
  seenBy,
  snapshotTable,
  splitDrawn,
  type ReplayRules,
  type TableCore,
} from './table'

// wraps the real implementations in vi.fn so laziness can be proved by call count, not inspection
// — every other test in this file still gets the real analysis, since these pass through
vi.mock('./efficiency', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./efficiency')>()
  return { ...actual, evaluateDiscards: vi.fn(actual.evaluateDiscards) }
})
vi.mock('./danger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./danger')>()
  return { ...actual, assessDiscards: vi.fn(actual.assessDiscards) }
})

const YONMA: RoundOptions = {
  sanma: false,
  aka: true,
  match: createMatch(false),
  calls: true,
  riichi: true,
  wins: true,
}

/** `RoundOptions.algorithms` naming just the manual seats — every other seat defaults to
 *  `'efficiency'`, same as an absent entry does. */
function manual(...seats: number[]): SeatAlgorithm[] {
  const algorithms: SeatAlgorithm[] = Array(Math.max(...seats) + 1).fill('efficiency')
  for (const seat of seats) algorithms[seat] = 'manual'
  return algorithms
}

describe('seenBy', () => {
  it('equals visible + hand counts, clamped, at every turn of 20 seeded matches', () => {
    for (let i = 0; i < 20; i++) {
      const round = createRound([], 4, YONMA, `table-seenby-${i}`)
      const core: TableCore = { round, options: YONMA }
      // a hand is ~18 turns; the bound is a backstop against a rule bug spinning forever
      for (let guard = 0; guard < 80 && !round.ended; guard++) {
        beginTurn(round, YONMA)
        finishTurn(round, YONMA)
        const player = round.players[0]
        const seen = seenBy(core, 0)
        for (let id = 0; id < NUM_TILE_TYPES; id++) {
          const unclamped = round.visible[id] + player.hand.counts[id]
          expect(seen[id], `tile ${id} in seed table-seenby-${i}`).toBe(Math.min(4, unclamped))
          expect(
            unclamped,
            `tile ${id} in seed table-seenby-${i} never exceeds 4`,
          ).toBeLessThanOrEqual(4)
        }
        expect(Math.max(...seen)).toBeLessThanOrEqual(4)
      }
    }
  })
})

// what stops the go-round loop is a *manual* seat, not `seatIndex` — the two coincide in every
// single-manual-seat setup, which is what these fixtures spell out
const YOU_AT_0: RoundOptions = { ...YONMA, algorithms: manual(0) }

describe('goRound', () => {
  it('leaves round.seat at the manual seat when the hand is still running', () => {
    const round = createRound([], 4, YOU_AT_0, 'table-goround-1')
    const core: TableCore = { round, options: YOU_AT_0 }
    beginTurn(round, YOU_AT_0)
    finishTurn(round, YOU_AT_0)
    goRound(core)
    expect(round.ended !== undefined || round.seat === 0).toBe(true)
  })

  it('stops at whichever manual seat comes first, not only at seatIndex', () => {
    // seat 2 is manual and seat 0 is the one the board is drawn from: the loop must hand the
    // turn over at seat 2 rather than playing straight past it back round to seat 0
    const options: RoundOptions = { ...YONMA, algorithms: manual(0, 2) }
    const round = createRound([], 4, options, 'table-goround-multi')
    const core: TableCore = { round, options }
    beginTurn(round, options)
    finishTurn(round, options)
    goRound(core)
    expect(round.ended !== undefined || round.seat === 2).toBe(true)
  })

  it('is a no-op on a one-seat round', () => {
    const options: RoundOptions = { ...YOU_AT_0, calls: false, riichi: false }
    const round = createRound([], 1, options, 'table-goround-solo')
    const core: TableCore = { round, options }
    const before = round.turn
    goRound(core)
    expect(round.seat).toBe(0)
    expect(round.turn).toBe(before)
  })

  it('plays the hand out when no seat is manual, and still terminates', () => {
    // nothing here can stop the loop by being manual, so this is both the autoplay case
    // (every seat on an algorithm, watching a hand play itself) and the check that `stepRound`'s own
    // 400-turn backstop catches a rule bug that never hands the turn back
    const options: RoundOptions = { ...YONMA }
    const round = createRound([], 4, options, 'table-goround-guard')
    const core: TableCore = { round, options }
    goRound(core)
    expect(round.ended).toBeDefined()
  })
})

describe('actingSeat', () => {
  it('returns seatIndex when only that seat is manual', () => {
    const round = createRound([], 4, YOU_AT_0, 'table-acting-1')
    const core: TableCore = { round, options: YOU_AT_0 }
    expect(actingSeat(core)).toBe(0)
  })

  it('returns the other manual seat once the turn reaches it, not seatIndex', () => {
    // same setup as goRound's "stops at whichever manual seat comes first" case: the board is
    // drawn from seat 0, but once the turn hands to seat 2 (also manual) the acting seat has to
    // follow the turn, not the board
    const options: RoundOptions = { ...YONMA, algorithms: manual(0, 2) }
    const round = createRound([], 4, options, 'table-acting-2')
    const core: TableCore = { round, options }
    beginTurn(round, options)
    finishTurn(round, options)
    goRound(core)
    expect(round.seat).toBe(2)
    expect(actingSeat(core)).toBe(2)
  })
})

describe('snapshotTable', () => {
  it("names the drawn tile and whose it is, leaving it mixed into that seat's hand", () => {
    const round = createRound([], 4, YONMA, 'table-snap-1')
    const core: TableCore = { round, options: YONMA }
    beginTurn(round, YONMA)
    const snap = snapshotTable(core)
    const drawn = round.players[round.seat].drawn
    expect(snap.drawn).toEqual({ seat: round.seat, tile: drawn })
    // the snapshot no longer splits one privileged seat's hand — `hands[seat]` keeps every tile
    // and a page separates the 14th itself with `splitDrawn`, which is what lets perspective move
    expect(snap.hands[round.seat].some((t) => t.id === drawn!.id)).toBe(true)
    const split = splitDrawn(snap.hands[round.seat], drawn)
    expect(split.tiles.some((t) => t.id === drawn!.id && t.red === drawn!.red)).toBe(false)
  })

  it('leaves drawn undefined between turns', () => {
    const round = createRound([], 4, YONMA, 'table-snap-nodraw')
    const core: TableCore = { round, options: YONMA }
    const snap = snapshotTable(core)
    expect(round.players[round.seat].drawn).toBeUndefined()
    expect(snap.drawn).toBeUndefined()
  })

  it("reports whose turn it is, and every seat's algorithm", () => {
    const options: RoundOptions = { ...YONMA, algorithms: manual(0, 2) }
    const round = createRound([], 4, options, 'table-snap-seat')
    const snap = snapshotTable({ round, options })
    expect(snap.seat).toBe(round.seat)
    expect(snap.algorithms).toEqual(['manual', 'efficiency', 'manual', 'efficiency'])
  })

  it('mirrors every seat with one entry per player, for both 4-seat and 3-seat tables', () => {
    const match4 = createRound([], 4, YONMA, 'table-snap-4')
    const snap4 = snapshotTable({ round: match4, options: YONMA })
    expect(snap4.rivers.length).toBe(match4.players.length)
    expect(snap4.hands.length).toBe(match4.players.length)
    expect(snap4.melds.length).toBe(match4.players.length)
    expect(snap4.nuki.length).toBe(match4.players.length)
    expect(snap4.riichi.length).toBe(match4.players.length)

    const sanma = { ...YONMA, sanma: true }
    const match3 = createRound([], 3, sanma, 'table-snap-3')
    const snap3 = snapshotTable({ round: match3, options: sanma })
    expect(snap3.rivers.length).toBe(match3.players.length)
  })

  it('copies every array defensively: mutating the round after a snapshot leaves it unchanged', () => {
    const round = createRound([], 4, { ...YONMA, wins: false }, 'table-snap-copy')
    const core: TableCore = { round, options: { ...YONMA, wins: false } }
    beginTurn(round, core.options)
    finishTurn(round, core.options)
    const before = snapshotTable(core)
    const riversBefore = before.rivers.map((r) => [...r])
    const handsBefore = before.hands.map((h) => [...h])

    goRound(core)
    if (!round.ended) beginTurn(round, core.options)
    if (!round.ended) finishTurn(round, core.options)

    expect(before.rivers).toEqual(riversBefore)
    expect(before.hands).toEqual(handsBefore)
  })
})

describe('splitDrawn', () => {
  const tiles = parseTenhou('123456789m11p').map((t) => ({ id: t.id, red: t.red }))

  it('passes tiles through unchanged when nothing is drawn', () => {
    expect(splitDrawn(tiles, undefined)).toEqual({ tiles, drawn: undefined })
  })

  it('splices the matching tile out of tiles, wherever it sits in sort order', () => {
    const drawn = tiles[3] // a tile mid-array, not the last — the sort order a real hand ships in
    const { tiles: rest, drawn: split } = splitDrawn(tiles, drawn)
    expect(split).toEqual(drawn)
    expect(rest.length).toBe(tiles.length - 1)
    expect(rest).not.toContainEqual(drawn)
  })

  it('returns drawn as given, and tiles unchanged, when the tile is not found', () => {
    const stray = { id: 33, red: false } // outside `tiles`'s own kinds
    expect(splitDrawn(tiles, stray)).toEqual({ tiles, drawn: stray })
  })
})

describe('analysisOf', () => {
  it('caches .ranked: reading it twice returns the identical array reference', () => {
    const round = createRound([], 4, YONMA, 'table-analysis-1')
    const core: TableCore = { round, options: YONMA }
    beginTurn(round, YONMA)
    const analysis = analysisOf(core, 0)
    expect(analysis.ranked).toBe(analysis.ranked)
  })

  it('never calls evaluateDiscards when only .danger is read', () => {
    vi.clearAllMocks()
    const round = createRound([], 4, YONMA, 'table-analysis-2')
    const core: TableCore = { round, options: YONMA }
    beginTurn(round, YONMA)
    void analysisOf(core, 0).danger
    expect(vi.mocked(evaluateDiscards)).not.toHaveBeenCalled()
  })

  it('never calls assessDiscards when only .ranked is read', () => {
    vi.clearAllMocks()
    const round = createRound([], 4, YONMA, 'table-analysis-3')
    const core: TableCore = { round, options: YONMA }
    beginTurn(round, YONMA)
    void analysisOf(core, 0).ranked
    expect(vi.mocked(assessDiscards)).not.toHaveBeenCalled()
  })

  it('returns a distinct object each call, so an earlier capture keeps its pre-throw numbers', () => {
    const round = createRound([], 4, YONMA, 'table-analysis-4')
    const core: TableCore = { round, options: YONMA }
    beginTurn(round, YONMA)
    expect(analysisOf(core, 0)).not.toBe(analysisOf(core, 0))
  })

  it('with nobody in riichi, .danger still returns one entry per held kind', () => {
    const round = createRound([], 4, { ...YONMA, riichi: false }, 'table-analysis-5')
    const core: TableCore = { round, options: { ...YONMA, riichi: false } }
    beginTurn(round, core.options)
    const player = round.players[0]
    const distinctKinds = player.hand.counts.filter((c) => c > 0).length
    expect(analysisOf(core, 0).danger.length).toBe(distinctKinds)
  })
})

describe('pushRankingOf / foldRankingOf', () => {
  it('return null off the live hand, not the fourteen-tile one', () => {
    const round = createRound([], 4, YONMA, 'push-ranking-1')
    const core: TableCore = { round, options: YONMA }
    // before `beginTurn`, seat 0 holds thirteen — nothing to rank yet
    expect(pushRankingOf(core, 0)).toBeNull()
    expect(foldRankingOf(core, 0)).toBeNull()
  })

  it('price every held tile, not a candidate subset', () => {
    const round = createRound([], 4, YONMA, 'push-ranking-2')
    const core: TableCore = { round, options: YONMA }
    beginTurn(round, YONMA)
    const distinctKinds = round.players[0].hand.counts.filter((c) => c > 0).length
    // `pushRankingOf` forces `exhaustive: true` regardless of what it is asked — efficiency's own
    // request is "rate every possible discard", not the cheap candidate union an `'ev'` seat plays
    // with
    expect(pushRankingOf(core, 0)).toHaveLength(distinctKinds)
    expect(foldRankingOf(core, 0)).toHaveLength(distinctKinds)
  })
})

describe('seatRead', () => {
  // seat 1 is tanki tenpai on 2s (two complete runs each in man/pin, plus the single wait) —
  // the same hand `round.test.ts`'s furiten regression tests use
  const wall = wallWithHands(
    [
      parseTenhou('189m189p2s123456z'),
      parseTenhou('234567m234567p2s'),
      parseTenhou('111222333m111p7z'),
      parseTenhou('444555666m222p7z'),
    ],
    false,
    true,
    'seat-read',
  )

  it('reads no tenpai, no waits and no furiten for a seat far from tenpai', () => {
    const round = createRound(wall, 4, YONMA, 'seat-read-1')
    expect(seatRead(round, 0, false)).toEqual({ tenpai: false, waits: [], furiten: false })
  })

  it('reads tenpai, the wait and its remaining copies for a seat one tile from a hand', () => {
    const round = createRound(wall, 4, YONMA, 'seat-read-2')
    const read = seatRead(round, 1, false)
    expect(read.tenpai).toBe(true)
    // 4 copies of 2s total, minus the one already in seat 1's own hand
    expect(read.waits).toEqual([{ tile: SOU + 1, remaining: 3 }])
    expect(read.furiten).toBe(false)
  })

  it('reads furiten from an own discard no longer in the visible river', () => {
    const round = createRound(wall, 4, YONMA, 'seat-read-3')
    round.discards.push({ seat: 1, tile: { id: SOU + 1, red: false } })
    expect(seatRead(round, 1, false).furiten).toBe(true)
  })

  it('reads furiten for a seat that missed a win on this tenpai', () => {
    const round = createRound(wall, 4, YONMA, 'seat-read-4')
    round.players[1].missedWin = true
    expect(seatRead(round, 1, false).furiten).toBe(true)
  })

  // The read runs on the *live* hand, which holds fourteen for the whole time the acting seat is
  // deciding — and `waits` on fourteen answers the union of every tenpai-producing discard's wait
  // rather than the hand's own. `123m456m789m 11p 22p` is a 1p/2p shanpon; draw a 3p and throwing
  // the 2p instead would wait 1p/4p, so the union carries a 4p this seat is not waiting on at all.
  // A 4p in its own river then lit the furiten mark for the length of the turn and cleared it the
  // moment the reader discarded, which is the phantom furiten the trainer was reported for.
  it('reads the thirteen it is keeping, not the fourteen it is holding', () => {
    const shanpon = wallWithHands(
      [
        parseTenhou('189m189p2s123456z'),
        parseTenhou('123456789m1122p'),
        parseTenhou('111222333m111p7z'),
        parseTenhou('444555666m222p7z'),
      ],
      false,
      true,
      'seat-read-drawn',
    )
    // seat 1's own first draw is the second tile off the live wall (the dealer draws first), so
    // the 3p is swapped into that slot from wherever the fill put it — inside the live wall only,
    // since the dealt block is the pinned hands and the last 14 are the dead wall's stacks
    const draw = 4 * INITIAL_HAND_SIZE + 1
    const spare = shanpon.findIndex(
      (t, i) => i > draw && i < shanpon.length - DEAD_WALL_SIZE && t.id === PIN + 2,
    )
    ;[shanpon[draw], shanpon[spare]] = [shanpon[spare], shanpon[draw]]

    // nothing may react to the dealer's discard, or seat 1 reaches its draw having called instead
    const quiet: RoundOptions = { ...YONMA, calls: false, riichi: false, wins: false }
    const round = createRound(shanpon, 4, quiet, 'seat-read-drawn')
    beginTurn(round, quiet)
    finishTurn(round, quiet)
    beginTurn(round, quiet)
    expect(round.seat).toBe(1)
    expect(round.players[1].drawn?.id).toBe(PIN + 2)

    expect(seatRead(round, 1, false).waits.map((w) => w.tile)).toEqual([PIN, PIN + 1])
    // the 4p the union would have claimed as a wait
    round.discards.push({ seat: 1, tile: { id: PIN + 3, red: false } })
    expect(seatRead(round, 1, false).furiten).toBe(false)
    // and a real one still reads
    round.discards.push({ seat: 1, tile: { id: PIN, red: false } })
    expect(seatRead(round, 1, false).furiten).toBe(true)
  })
})

const SANMA: RoundOptions & ReplayRules = {
  sanma: true,
  aka: true,
  kiriageMangan: false,
  match: createMatch(true),
  calls: true,
  riichi: true,
  wins: true,
}

/** The convlog fixture's real hanchan (`tenhouImport.test.ts` holds it to the record). Round 0:
 *  seat 0 pons at 14, seat 2 declares at 37 and tsumos. Round 1: seat 3 daiminkans at 26, and
 *  seat 1's chi at 34 is one `rankCalls` prunes. Round 7: seat 2 ankans at 13. */
const fixture = (() => {
  const result = importTenhou(convlog)
  if ('error' in result) throw new Error(`fixture failed to import: ${result.error}`)
  return result.game
})()

describe('replayTo', () => {
  const { rules, rounds } = fixture
  const counts = (core: TableCore) => core.round.players.map((p) => tileCount(p.hand))

  it('hands the dealer its fourteenth at position 0', () => {
    const core = replayTo(rounds[0], rules, 0)
    expect(actingSeat(core)).toBe(rounds[0].match.dealer)
    expect(counts(core)).toEqual([14, 13, 13, 13])
    expect(core.round.players[0].drawn).toBeDefined()
  })

  it('leaves a ponning seat its fourteen-equivalent, drawing nothing', () => {
    expect(rounds[0].log[14]).toMatchObject({ kind: 'call', seat: 0, call: { kind: 'pon' } })
    const core = replayTo(rounds[0], rules, 15)
    expect(actingSeat(core)).toBe(0)
    // `tileCount` counts a meld as three: fourteen-equivalent, eleven of them in hand
    expect(counts(core)).toEqual([14, 13, 13, 13])
    expect(core.round.players[0].concealed).toHaveLength(11)
    expect(core.round.players[0].drawn).toBeUndefined()
  })

  it('holds the replacement after an ankan, in the same turn', () => {
    expect(rounds[7].log[13]).toMatchObject({ kind: 'ankan', seat: 2 })
    const core = replayTo(rounds[7], rules, 14)
    expect(actingSeat(core)).toBe(2)
    expect(tileCount(core.round.players[2].hand)).toBe(14)
    expect(core.round.players[2].melds).toHaveLength(1)
    expect(core.round.players[2].drawn).toBeDefined()
  })

  it('holds the replacement after a kita, in the same turn', () => {
    const found = findRound('replay-to-kita', 3, SANMA, ({ state }) => {
      const k = state.log.findIndex(
        (e, i) => e.kind === 'kita' && state.log[i + 1]?.kind === 'discard',
      )
      return k < 0 ? null : { state, k }
    })
    expect(found).not.toBeNull()
    const { state, k } = found!.result
    const seat = state.log[k].seat
    const core = replayTo({ match: SANMA.match, wall: state.wall, log: state.log }, SANMA, k + 1)
    expect(actingSeat(core)).toBe(seat)
    expect(core.round.players[seat].nuki).toHaveLength(1)
    expect(tileCount(core.round.players[seat].hand)).toBe(14)
    expect(core.round.players[seat].drawn).toBeDefined()
  })

  it('stops at a call with its claim still open and nobody drawn', () => {
    expect(rounds[1].log[26]).toMatchObject({ kind: 'call', seat: 3, from: 1 })
    const core = replayTo(rounds[1], rules, 26)
    expect(core.round.claim).toMatchObject({ kind: 'discard', from: 1 })
    expect(counts(core)).toEqual([13, 13, 13, 13])
    expect(core.round.log).toHaveLength(26)
  })

  it('plays the round out at the end of the log', () => {
    const core = replayTo(rounds[0], rules, rounds[0].log.length)
    expect(core.round.ended).toBe('win')
    expect(core.round.win?.seat).toBe(2)
    expect(replayTo(rounds[8], rules, rounds[8].log.length).round.ended).toBe('exhaustive')
  })

  it('leaves a round cut before a double ron on its open claim, nobody passed and nobody drawn', () => {
    // seat 0 throws its East into three ittsuu hands, each waiting on the East pair; the record
    // names two winners, an ending the engine does not model, so the import stops at the discard
    const codes = (hand: string) => parseTenhou(hand).map(tenhouTile)
    const result = importTenhou({
      name: ['A', 'B', 'C', 'D'],
      rule: { disp: '南喰赤' },
      log: [
        [
          [0, 0, 0],
          [25000, 25000, 25000, 25000],
          codes('9p'),
          [],
          ...[
            ['123456789m123p1z', [42], [41]],
            ['123456789m456p1z', [], []],
            ['123456789m789p1z', [], []],
            ['123456789s123s1z', [], []],
          ].flatMap(([hand, takes, discards]) => [codes(hand as string), takes, discards]),
          ['和了', [-1000, 1000, 0, 0], [1, 0, 1, ''], [-1000, 0, 1000, 0], [2, 0, 2, '']],
        ],
      ],
    })
    if ('error' in result) throw new Error(result.error)
    const [round] = result.game.rounds
    expect(round.notice).toEqual({ code: 'doubleRon' })

    const core = replayTo(round, result.game.rules, round.log.length)
    expect(core.round.ended).toBeUndefined()
    expect(core.round.claim).toMatchObject({ kind: 'discard', from: 0, seat: 1 })
    expect(core.round.players.map((p) => p.missedWin)).toEqual([false, false, false, false])
    expect(counts(core)).toEqual([13, 13, 13, 13])
    expect(core.round.players.every((p) => p.drawn === undefined)).toBe(true)
  })
})

describe('actionStats', () => {
  it('uses Heuristic as the default EV seat in both rulesets', () => {
    for (const [players, options] of [
      [4, YONMA],
      [3, SANMA],
    ] as const) {
      const state = createRound(
        [],
        players,
        { ...options, algorithms: ['ev'] },
        'new-default-model',
      )
      expect(state.players[0].ev).toEqual({ model: 'houou', objective: 'placement' })
    }
  })
  const { rules, rounds } = fixture
  const job = (round: number, at: number) => ({ round: rounds[round], rules, at })

  it.each(['placement', 'points'] as const)(
    'reports the live Houou turn under its own %s objective',
    (objective) => {
      // H1, East 1, first discard from the Mortal audit. The live shortlist and an exhaustive
      // points push need not even contain the same best tile; compare the policy to the real
      // engine turn, not to a golden tile that would break when the heuristic improves.
      const options: RoundOptions = {
        ...YONMA,
        calledKan: true,
        algorithms: ['ev'],
        ev: [{ model: 'houou', objective }],
      }
      const core = createRound([], 4, options, 'houou-audit-h1-27-1-0')
      beginTurn(core, options)
      finishTurn(core, options)
      const made = core.log[0]
      if (made.kind !== 'discard') throw new Error('expected opening discard')
      const round = { match: options.match, wall: core.wall, log: core.log }
      const stats = actionStats({ round, rules, at: 0, hououObjective: objective })
      expect(stats?.policy).toMatchObject({
        source: 'live',
        objective,
        kind: 'turn',
        decision: {
          action: { kind: 'discard', tile: made.tile.id },
          comparison: {
            branch: expect.stringMatching(/^(push|fold)$/),
            push: expect.any(Number),
            fold: expect.any(Number),
          },
        },
      })
      expect(stats?.models.map((p) => p.objective)).toEqual(['points'])
      expect(actionStats({ round, rules, at: 0 })?.policy).toMatchObject({
        source: 'reference',
        objective: 'placement',
      })
    },
  )

  it('reconstructs call versus pass with the playing policy, not the exhaustive points column', () => {
    for (const [round, at] of [
      [0, 14],
      [1, 34],
    ]) {
      const request = job(round, at)
      const made = request.round.log[at]
      if (made.kind !== 'call') throw new Error('expected a call')
      const core = replayTo(request.round, request.rules, at)
      core.round.players[made.seat].ev = { model: 'houou', objective: 'placement' }
      const view = seatView(core.round, core.options, made.seat)
      const call = ALGORITHMS.ev.call(
        view,
        core.round.discards.at(-1)!.tile,
        canChi(core.round, core.options, made.seat, made.from),
      )
      expect(actionStats(request)?.policy).toMatchObject({
        kind: 'reaction',
        call,
        passValue: expect.any(Number),
        source: 'reference',
      })
    }
  })

  it('counts a publicly offered red five in both live and replay Houou call pricing', () => {
    const options: RoundOptions = {
      ...YONMA,
      calledKan: true,
      noKuikae: true,
      algorithms: ['efficiency', 'efficiency', 'ev'],
      ev: [
        { model: 'statistical', objective: 'placement' },
        { model: 'statistical', objective: 'placement' },
        { model: 'houou', objective: 'placement' },
      ],
    }
    // East 1, seat 2 holds 667m666678p408s7z as seat 1 throws a red 5m.
    const { state } = playRound(
      'houou-fresh-red-calls-23',
      4,
      options,
      (event) => event.kind === 'discard' && event.seat === 1 && event.tile.red,
    )
    const chi = { kind: 'chi', from: [MAN + 5, MAN + 6] }
    const round = { match: options.match, wall: state.wall, log: state.log }
    const at = round.log.length - 1
    expect(round.log[at]).toEqual({ kind: 'call', seat: 2, from: 1, call: chi })
    expect(state.players[2].melds[0]).toEqual({ kind: 'chi', tiles: parseTenhou('067m') })

    const replay = replayTo(round, rules, at)
    const view = seatView(replay.round, replay.options, 2)
    const red = replay.round.discards.at(-1)!.tile
    const plain = { id: red.id, red: false }
    const houou = { model: EV_MODELS.houou, objective: 'placement' as const }
    const withRed = rankCalls(view, red, true, houou)
    const withPlain = rankCalls(view, plain, true, houou)
    expect(withRed[0].call).toEqual(chi)
    expect(withPlain[0].call).toBeNull()
    expect(withRed.find((row) => row.call === null)).toEqual(withPlain[0])
    const statistical = { ...houou, model: EV_MODELS.statistical }
    expect(rankCalls(view, red, true, statistical)).toEqual(
      rankCalls(view, plain, true, statistical),
    )

    const stats = actionStats({ round, rules, at, hououObjective: 'placement' })
    const call = rankCalls(view, red, true, { model: EV_MODELS.houou })[0]
    expect(stats?.policy).toMatchObject({
      source: 'live',
      kind: 'reaction',
      call: chi,
      bestCallValue: withRed[0].ev,
      passValue: withPlain[0].ev,
    })
    expect(stats?.models.find((model) => model.model === 'houou')).toMatchObject({
      call: call.ev,
      best: { call: chi, ev: call.ev },
    })
  })

  it('keeps a strong chi but passes two marginal calls against threats in the frozen v79 replay', () => {
    // The second round's 4p chi and 7p pon are what the former policy actually chose.
    const imported = importTenhou(tenpaiSurvival)
    if ('error' in imported) throw new Error(imported.error)
    const { rules, rounds } = imported.game
    for (const [roundIndex, at, kind] of [
      [0, 25, 'chi'],
      [1, 40, null],
      [1, 59, null],
    ] as const) {
      const round = rounds[roundIndex]
      expect(round.log[at].kind).toBe('call')
      const stats = actionStats({ round, rules, at, hououObjective: 'placement' })
      if (stats?.policy?.kind !== 'reaction') throw new Error('expected reaction policy')
      expect(stats.policy.call?.kind ?? null).toBe(kind)
      const margin = stats.policy.bestCallValue! - stats.policy.passValue
      if (kind === null) expect(margin).toBeLessThanOrEqual(0)
      else expect(margin).toBeGreaterThan(0)
    }
  })

  it('explains the public read on the dealer in H4 without attributing it to statistics', () => {
    const imported = importTenhou(openRead)
    if ('error' in imported) throw new Error(imported.error)
    const {
      rules,
      rounds: [round],
    } = imported.game
    const at = round.log.findIndex(
      (entry, index) =>
        index >= 40 && entry.kind === 'discard' && entry.seat === 0 && entry.tile.id === PIN + 8,
    )
    expect(at).toBeGreaterThanOrEqual(40)
    const stats = actionStats({ round, rules, at })
    if (stats?.kind !== 'discard') throw new Error('expected a discard')
    const dealer = stats.policy?.openReads?.find((r) => r.seat === round.match.dealer)
    expect(dealer).toMatchObject({
      wind: 0,
      evidence: { openMelds: 2, flush: { suit: 'p' } },
      recorded: { tile: PIN + 8 },
    })
    expect(stats.efficiency?.recorded).toEqual({ tile: PIN + 8, shanten: 1, unseen: 19 })
    expect(dealer!.recorded!.risk).toBeGreaterThan(0)
    expect(dealer!.lossIfRon).toBeGreaterThan(0)
    expect(stats.models.map((m) => m.model)).toEqual(['houou'])
    expect(stats.models[0]).toMatchObject({ chosen: { dealIn: expect.any(Number) } })
    const legacy = actionStats({ round, rules, at, includeLegacyReference: true })
    expect(legacy?.models.find((m) => m.model === 'statistical')).toMatchObject({
      chosen: { dealIn: 0 },
    })
  })

  it('prices a late one-open opponent as a provisional read on discards and calls', () => {
    const imported = importTenhou(openRead)
    if ('error' in imported) throw new Error(imported.error)
    const {
      rules,
      rounds: [round],
    } = imported.game
    const discard = actionStats({ round, rules, at: 53 })
    expect(discard?.kind).toBe('discard')
    expect(discard?.policy?.openReads?.map(({ seat, rowWatch }) => ({ seat, rowWatch }))).toEqual([
      { seat: 2, rowWatch: 3 }, // The dealer's 13th discard includes one called away.
      { seat: 3, rowWatch: 3 },
    ])
    expect(discard?.policy?.openReads?.find((r) => r.seat === 3)).toMatchObject({
      evidence: { openMelds: 1, tenpai: 0.35, flush: { confidence: 0.25 } },
      recorded: { risk: expect.any(Number) },
      lossIfRon: expect.any(Number),
    })
    expect(discard?.policy?.openWatches).toBeUndefined()
    const call = actionStats({ round, rules, at: 58 })
    expect(call?.kind).toBe('call')
    expect(call?.policy?.openReads).toMatchObject([
      { seat: 3, wind: 1, rowWatch: 3, evidence: { openMelds: 1, tenpai: 0.36 } },
    ])
    expect(call?.policy?.openWatches).toBeUndefined()
  })

  it('keeps earlier priced reads below the row threshold and counts called-away discards', () => {
    const { rounds, rules } = fixture
    const stats = actionStats({ round: rounds[1], rules, at: 30 })
    expect(stats?.kind).toBe('call')
    expect(stats?.policy?.openReads?.map(({ seat, rowWatch }) => ({ seat, rowWatch }))).toEqual([
      { seat: 0, rowWatch: 2 }, // Seven historical discards but six tiles in the river.
      { seat: 3, rowWatch: undefined }, // Two melds in row one; existing read stays priced.
    ])
    expect(stats?.policy?.openWatches).toBeUndefined()
  })

  it('prices a public discard under one model, with no modeled deal-in and no tier on a quiet board', () => {
    const thrown = rounds[0].log[0]
    const stats = actionStats(job(0, 0))
    if (thrown.kind !== 'discard' || stats?.kind !== 'discard')
      throw new Error('expected a discard')
    expect(stats.danger).toBeUndefined()
    expect(stats.models.map((m) => m.model)).toEqual(['houou'])
    expect(
      actionStats({ ...job(0, 0), includeLegacyReference: true })?.models.map((m) => m.model),
    ).toEqual(['statistical', 'houou'])
    for (const m of stats.models) {
      expect(m).toMatchObject({ objective: 'points', unsupported: false })
      if (m.unsupported) continue
      expect(m.chosen.tile).toBe(thrown.tile.id)
      expect(m.chosen.dealIn).toBe(0)
      expect(m.best.ev).toBeGreaterThanOrEqual(m.chosen.ev)
    }
  })

  it('projects a revealed native actor only when requested; never an imported filler view', () => {
    const options = {
      ...YONMA,
      format: 'hanchan' as const,
      calledKan: true,
      noKuikae: true,
      riichi: true,
      wins: true,
    }
    const state = playRound(
      'learned-worker-view',
      4,
      options,
      (event) => event.kind === 'discard',
    ).state
    const round = { match: options.match, wall: state.wall, log: state.log }
    const at = state.log.findIndex((entry) => entry.kind === 'discard')
    const job = {
      round,
      rules: { sanma: false, aka: true, kiriageMangan: false },
      at,
      learnedFormat: 'hanchan' as const,
    }
    const revealed = actionStats(job)
    expect(revealed?.kind).toBe('discard')
    if (!revealed || revealed.kind !== 'discard') throw new Error('expected discard')
    expect(revealed.learnedSnapshot?.view.format).toBe('hanchan')
    expect(revealed.learnedSnapshot?.view.concealed).toHaveLength(14)
    for (const seat of revealed.learnedSnapshot!.view.players)
      expect(seat).not.toHaveProperty('concealed')
    expect(revealed.learnedSnapshot).not.toHaveProperty('wall')
    expect(actionStats({ ...job, learnedFormat: undefined })).not.toHaveProperty('learnedSnapshot')
    expect(actionStats({ ...job, importedReplay: true })).not.toHaveProperty('learnedSnapshot')
    expect(actionStats({ ...job, learnedFormat: 'tonpuu' })).not.toHaveProperty('learnedSnapshot')
  })

  it('reads deal-in and a tier into a riichi', () => {
    // seat 0's first throw into seat 2's riichi (declared at 37) that is not genbutsu
    expect(rounds[0].log[43]).toMatchObject({ kind: 'discard', seat: 0 })
    const stats = actionStats(job(0, 43))
    if (stats?.kind !== 'discard') throw new Error('expected discard stats')
    expect(stats.danger).toBeDefined()
    expect(stats.danger!.tier).not.toBe('genbutsu')
    for (const m of stats.models) if (!m.unsupported) expect(m.chosen.dealIn).toBeGreaterThan(0)
  })

  it("has nothing to say about a declared seat's tsumogiri", () => {
    expect(rounds[0].log[41]).toMatchObject({ kind: 'discard', seat: 2 })
    expect(actionStats(job(0, 41))).toBeNull()
  })

  it('prices a call against the pass and shows a route only the Houou screen admits', () => {
    const pon = actionStats(job(0, 14))
    if (pon?.kind !== 'call') throw new Error('expected call stats')
    for (const m of pon.models) {
      if (m.unsupported) throw new Error('yonma is supported')
      expect(m.call).toEqual(expect.any(Number))
      expect(m.pass).toEqual(expect.any(Number))
      expect(m.best.ev).toBeGreaterThanOrEqual(Math.max(m.call!, m.pass))
    }

    const chi = actionStats(job(1, 34))
    if (chi?.kind !== 'call') throw new Error('expected call stats')
    expect(chi.models.map((m) => m.model)).toEqual(['houou'])
    const reference = actionStats({ ...job(1, 34), includeLegacyReference: true })
    expect(reference?.models.find((m) => m.model === 'statistical')).toMatchObject({
      unsupported: false,
      call: null,
    })
    expect(chi.models.find((m) => m.model === 'houou')).toMatchObject({
      unsupported: false,
      call: expect.any(Number),
    })
  })

  it('compares the legal shape after a recorded call to passing, without looking at the next draw', () => {
    const pon = actionStats(job(0, 14))
    expect(pon?.efficiency).toEqual({
      pass: { shanten: 1, unseen: 9 },
      bestAfter: { tile: 3, shanten: 1, unseen: 12 },
    })
    const chi = actionStats(job(1, 34))
    expect(chi?.efficiency).toEqual({
      pass: { shanten: 1, unseen: 13 },
      bestAfter: { tile: SOU + 4, shanten: 0, unseen: 4 },
    })
    const kan = actionStats(job(1, 26))
    expect(kan?.efficiency).toEqual({
      pass: { shanten: 1, unseen: 11 },
      bestAfter: null,
      beforeReplacement: { shanten: 1, unseen: 11 },
    })
  })

  it('prices sanma with the independent Heuristic and labels the reference policy', () => {
    const { state } = playRound('action-stats-sanma', 3, SANMA)
    const at = state.log.findIndex((e) => e.kind === 'discard')
    const round = { match: SANMA.match, wall: state.wall, log: state.log }
    const stats = actionStats({ round, rules: SANMA, at })
    expect(stats?.models).toEqual([
      expect.objectContaining({ model: 'houou', objective: 'points', unsupported: false }),
    ])
    expect(stats?.policy).toMatchObject({ source: 'reference', objective: 'placement' })
    expect(
      actionStats({ round, rules: SANMA, at, includeLegacyReference: true })?.models.map(
        (m) => m.model,
      ),
    ).toEqual(['statistical', 'houou'])
  })
})
