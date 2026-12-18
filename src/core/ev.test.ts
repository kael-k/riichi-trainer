import { describe, expect, it } from 'vitest'
import type { SeatView } from './algorithm'
import { decodeLog } from './actionLog'
import type { ThreatView } from './danger'
import {
  bestCall,
  DEFAULT_EV_SEAT,
  foldEv,
  foldRanking,
  keepEv,
  rankCalls,
  rankDiscards,
  riichiWorthIt,
  tsumoChance,
  winWorthIt,
  type DiscardEv,
} from './ev'
import { EV_MODELS } from './evModel'
import { handFromTenhou, handToTiles } from './hand'
import { createMatch } from './match'
import { dealInRisk } from './dealIn'
import { HONOR, MAN, NUM_TILE_TYPES, PIN, parseTenhou, SOU, type TileId } from './tiles'
import { scoreHand } from './score'
import { hououCallCuts, scheduledPassDraws } from './hououCall'
import { kuikaeDiscards } from './policy'
import { TILES_PER_KIND } from './wall'
import { seatView } from './round'
import { replayTo } from './table'

const { statistical, houou } = EV_MODELS

/** Every hand here is the fourteen-tile mid-turn one, which is what `rankDiscards` is asked. */
const FOURTEEN = '123456789m12344p'
/** Junk in every suit with a few honours to hide behind — the hand that should give up. Not
 *  terminals-and-honours: thirteen orphan kinds is a kokushi tenpai, and the DP prices it as the
 *  yakuman it is. */
const TERMINALS = '147m258p369s11223z'
/** Three runs, a pair and a ryanmen: tenpai on 5s/8s, the hand that should push. */
const TENPAI = '234m234p234s55677s'
/** The same shape on an honour shanpon — four winning tiles instead of six. */
const THIN_TENPAI = '234m234p234s55667z'

function ids(tenhou: string): TileId[] {
  return parseTenhou(tenhou).map((tile) => tile.id)
}

/** A seat mid-turn, holding fourteen tiles, with whatever threats the test names. Everything a
 *  real `seatView` would carry, filled in plainly — `ev.ts` reads the hand, the board and the
 *  threats and nothing else. */
function viewOf(
  tenhou: string,
  threats: ThreatView[] = [],
  overrides: Partial<SeatView> = {},
): SeatView {
  const hand = handFromTenhou(tenhou)
  const seen = new Uint8Array(NUM_TILE_TYPES)
  for (const tile of handToTiles(hand)) seen[tile.id]++
  for (const threat of threats) for (const tile of threat.discards) seen[tile]++
  const concealed = handToTiles(hand)
  return {
    seat: 0,
    hand,
    concealed,
    drawn: concealed[concealed.length - 1],
    melds: [],
    river: [],
    riichi: false,
    nuki: 0,
    players: [0, 1, 2, 3].map(() => ({ river: [], melds: [], riichi: false, nuki: 0 })),
    prevalentWind: HONOR,
    seatWind: HONOR + 1,
    dealer: false,
    turn: 8,
    wallLeft: 40,
    doraIndicators: [{ id: SOU + 0, red: false }],
    sanma: false,
    kiriageMangan: false,
    calledKan: false,
    match: createMatch(false),
    seen,
    threats,
    furiten: false,
    ev: DEFAULT_EV_SEAT,
    ...overrides,
  }
}

/** A riichi seat whose river is these tiles. */
function threatOf(discards: string, seat = 1, riichiTurn = 6): ThreatView {
  return { seat, discards: ids(discards), passed: [], riichiTurn }
}

/** The seat as `Algorithm.riichi` sees it: the discard is already made, so the hand is thirteen
 *  tiles — the last one of the string is dropped. */
function declared(tenhou: string, wallLeft: number): SeatView {
  const tiles = parseTenhou(tenhou)
  const view = viewOf(tenhou, [], { wallLeft })
  view.hand.counts[tiles[tiles.length - 1].id]--
  return { ...view, drawn: undefined, concealed: handToTiles(view.hand) }
}

/** The unseen pool as `ev.ts` derives it, for a test that has to undo the walk's own discounting. */
function unseenOf(view: SeatView): Uint8Array {
  const unseen = new Uint8Array(NUM_TILE_TYPES)
  for (let id = 0; id < NUM_TILE_TYPES; id++) unseen[id] = TILES_PER_KIND - view.seen[id]
  return unseen
}

function poolOf(view: SeatView): number {
  return unseenOf(view).reduce((total, copies) => total + copies, 0)
}

function evOf(ranked: DiscardEv[], tenhou: string): DiscardEv | undefined {
  return ranked.find((entry) => entry.tile === ids(tenhou)[0])
}

describe('rankDiscards', () => {
  it('adds up: every entry is the sum of its own terms, which is what makes it explainable', () => {
    for (const entry of rankDiscards(viewOf(FOURTEEN), { model: statistical })) {
      const sum = entry.terms.reduce((total, term) => total + term.points, 0)
      expect(entry.ev).toBeCloseTo(sum, 9)
      for (const term of entry.terms)
        expect(term.points).toBeCloseTo(term.probability * term.value, 9)
    }
  })

  // The regression this pins: `Outlook.score` is the *unconditional* expectation, P(win) times
  // what the hand pays when it wins
  // (`docs/model/push-fold.md#a-value-is-not-an-expectation`). A term is a probability times what the
  // outcome is *worth*, so pairing `soloWin` with `score` counts P(win) twice and shrinks every
  // push quadratically. Every other test here checks that a row adds up, which the double-count
  // preserved — only the magnitude of `value` catches it.
  it('prices a win at what it pays, not at the expected points — P(win) enters exactly once', () => {
    let checked = 0
    for (const entry of rankDiscards(viewOf(TENPAI), { model: statistical })) {
      const win = entry.terms.find((term) => term.kind === 'win')
      if (!win || entry.outlook?.score === undefined || entry.outlook.soloWin === 0) continue
      // no honba and no sticks on a fresh match, so the value is the conditional win alone
      expect(win.value).toBeCloseTo(entry.outlook.score / entry.outlook.soloWin, 6)
      expect(win.value).toBeGreaterThan(entry.outlook.score)
      checked++
    }
    expect(checked).toBeGreaterThan(0)
  })

  it('prices no deal-in at all when nobody has declared', () => {
    const ranked = rankDiscards(viewOf(FOURTEEN), { model: statistical })
    expect(ranked.length).toBeGreaterThan(0)
    for (const entry of ranked) {
      expect(entry.dealIn).toBe(0)
      expect(entry.terms.some((term) => term.kind === 'dealIn')).toBe(false)
    }
  })

  it('names the seat every deal-in term belongs to', () => {
    const view = viewOf(FOURTEEN, [threatOf('1z2z3z', 1), threatOf('5z6z7z', 2)])
    const ranked = rankDiscards(view, { model: statistical })
    const seats = new Set(
      ranked.flatMap((entry) =>
        entry.terms.filter((term) => term.kind === 'dealIn').map((term) => term.seat),
      ),
    )
    expect(seats.has(1) || seats.has(2)).toBe(true)
  })

  // The reason the candidate set is a union rather than the efficiency prefilter alone: a
  // push/fold decision that never prices the fold option is not a decision.
  it('prices safe tiles as well as fast ones, and both come out of the same ranking', () => {
    const threat = threatOf('1z', 1)
    const view = viewOf(TERMINALS, [threat])
    const ranked = rankDiscards(view, { model: statistical })
    // 1z is in their river, so it cannot deal in
    expect(evOf(ranked, '1z')?.dealIn).toBe(0)
    expect(ranked.some((entry) => entry.dealIn > 0)).toBe(true)
  })

  it('is a total order, so two tiles worth the same never depend on sort stability', () => {
    const view = viewOf(FOURTEEN, [threatOf('1z')])
    const once = rankDiscards(view, { model: statistical }).map((entry) => entry.tile)
    const twice = rankDiscards(view, { model: statistical }).map((entry) => entry.tile)
    expect(twice).toEqual(once)
  })

  it('is pure: the same view gives the same numbers', () => {
    const view = viewOf(FOURTEEN, [threatOf('1z')])
    const once = rankDiscards(view, { model: houou }).map((entry) => entry.ev)
    const twice = rankDiscards(view, { model: houou }).map((entry) => entry.ev)
    expect(twice).toEqual(once)
  })

  // The disagreement is the product: two models that always agreed would not be worth shipping two
  // of. They price the same probabilities differently because they price the same costs
  // differently, and the pure one prices opponents cheap.
  it('answers differently under the two models', () => {
    const view = viewOf(FOURTEEN, [threatOf('1z2z')])
    const pure = rankDiscards(view, { model: statistical })
    const measured = rankDiscards(view, { model: houou })
    expect(measured.map((entry) => entry.ev)).not.toEqual(pure.map((entry) => entry.ev))
  })

  it('prices every held tile when asked to be exhaustive', () => {
    const view = viewOf(FOURTEEN)
    const all = rankDiscards(view, { model: statistical, exhaustive: true })
    const union = rankDiscards(view, { model: statistical })
    expect(all.length).toBeGreaterThan(union.length)
    expect(all.length).toBe(new Set(handToTiles(view.hand).map((tile) => tile.id)).size)
  })
})

describe('the push and fold branches', () => {
  it('folds a hopeless hand against a riichi, and pushes a tenpai one', () => {
    const threat = threatOf('1z2z3z4z')
    const hopeless = viewOf(TERMINALS, [threat])
    const tenpai = viewOf(TENPAI, [threat])
    expect(foldEv(hopeless, { model: houou }).ev).toBeGreaterThan(
      rankDiscards(hopeless, { model: houou })[0].ev,
    )
    expect(rankDiscards(tenpai, { model: houou })[0].ev).toBeGreaterThan(
      foldEv(tenpai, { model: houou }).ev,
    )
  })

  it('throws the safest tile it holds when it folds, and says what that costs', () => {
    const threat = threatOf('1z2z3z')
    const view = viewOf(TERMINALS, [threat])
    const fold = foldEv(view, { model: statistical })
    const risks = dealInRisk(threat, view.seen, false, statistical.prior)
    for (const tile of handToTiles(view.hand)) {
      expect(risks[fold.tile].probability).toBeLessThanOrEqual(risks[tile.id].probability + 1e-12)
    }
    expect(fold.ev).toBeLessThan(0)
    expect(fold.terms.some((term) => term.kind === 'notWinning')).toBe(true)
  })

  it('costs nothing to fold with no threats but the noten penalty', () => {
    const fold = foldEv(viewOf(TERMINALS), { model: statistical })
    expect(fold.ev).toBe(-1500)
  })

  // `docs/model/push-fold.md#folding-is-not-free`: the price of folding is the whole sequence,
  // not this turn's tile. The turns
  // the hand's own genbutsu cover cost nothing and come first; after that the rate is set by what
  // the unseen pool keeps supplying, and the published betaori band is 3-5% a turn.
  it('prices the fold turn by turn: free while the genbutsu last, then a steady rate', () => {
    const threat = threatOf('1z2z3z')
    const view = viewOf(TERMINALS, [threat], { wallLeft: 48 })
    const fold = foldEv(view, { model: statistical })
    const priced = fold.terms.filter((term) => term.kind === 'dealIn')
    expect(priced.length).toBeGreaterThan(3)

    // the hand holds 1z 2z 3z, all three in their river, so its first turns are genbutsu and are
    // charged nothing at all — a fold with three safe tiles in hand is three turns of breathing
    // room, not a per-turn constant
    const drawsLeft = Math.floor(48 / 4)
    expect(priced.length).toBeLessThan(drawsLeft)

    // every term prices the same deal-in, so the whole sequence lives in the probabilities
    const cost = priced.map((term) => term.points / term.probability)
    expect(cost.every((each) => Math.abs(each - cost[0]) < 1e-9)).toBe(true)

    // and the steady rate, undoing the survival discount the walk applies as it goes
    let alive = 1
    for (const term of priced) {
      const risk = term.probability / alive
      expect(risk).toBeGreaterThan(0.02)
      expect(risk).toBeLessThan(0.06)
      alive *= 1 - term.probability / alive
      alive *=
        1 -
        tsumoChance(
          [dealInRisk(threat, view.seen, false, statistical.prior)],
          unseenOf(view),
          poolOf(view),
        )
    }
  })

  // the half that was missing before: a folding hand draws more safe tiles, so a fatter unseen
  // pool is a cheaper fold even though the hand and the threat are identical
  it('replenishes safe tiles out of the unseen pool', () => {
    const threat = threatOf('1z2z3z')
    const short = viewOf(TERMINALS, [threat], { wallLeft: 12 })
    const long = viewOf(TERMINALS, [threat], { wallLeft: 12 })
    // same number of turns to survive; the only difference is how much of the wall is unaccounted
    // for, which is what the draw can bring
    for (let id = 0; id < NUM_TILE_TYPES; id++) short.seen[id] = TILES_PER_KIND
    for (const tile of handToTiles(short.hand)) short.seen[tile.id] = TILES_PER_KIND
    expect(foldEv(long, { model: statistical }).ev).toBeGreaterThan(
      foldEv(short, { model: statistical }).ev,
    )
  })

  // the identity's `P_exhaustive × tenpai_payment`, which `giveUpCost` cannot carry: it is the
  // *give-up* price, and a hand that has given up is noten by construction. A pushing hand that
  // does not win may still be tenpai when the wall runs out, and then the penalty is collected
  // rather than paid — a swing of twice the penalty against what `notWinning` already charged.
  it('collects the tenpai payment on the push branch, and never on the fold', () => {
    const view = viewOf(TENPAI)
    const entry = rankDiscards(view, { model: statistical })[0]
    const tenpai = entry.terms.find((term) => term.kind === 'tenpai')
    expect(tenpai).toBeDefined()
    expect(tenpai!.value).toBe(3000)
    expect(tenpai!.probability).toBeGreaterThan(0)
    expect(tenpai!.probability).toBeLessThan(1)
    expect(foldEv(view, { model: statistical }).terms.some((t) => t.kind === 'tenpai')).toBe(false)
  })

  it.each([3, 4, 16])(
    'requires Houou tenpai credit to survive ron with %i live tiles left',
    (wallLeft) => {
      const threat = threatOf('1z2z3z')
      const view = viewOf(TENPAI, [threat], { wallLeft })
      const draws = Math.floor(wallLeft / 4)
      const from = (model: typeof houou) => rankDiscards(view, { model, exhaustive: true })
      const hououCut = from(houou).find(
        (entry) => entry.dealIn > 0 && entry.terms.some((term) => term.kind === 'tenpai'),
      )!
      expect(hououCut).toBeDefined()
      for (const model of [houou, statistical]) {
        const cut = from(model).find((entry) => entry.tile === hououCut.tile)!
        const risks = dealInRisk(threat, view.seen, false, model.prior)
        const tsumoSurvival = (1 - tsumoChance([risks], unseenOf(view), poolOf(view))) ** draws
        const held = [...new Set(handToTiles(view.hand).map((tile) => tile.id))]
        const futureRisk =
          held.reduce((total, id) => total + risks[id].probability, 0) / held.length
        const ronSurvival =
          model === houou
            ? (1 - risks[cut.tile].probability) * (1 - futureRisk) ** Math.max(0, draws - 1)
            : 1
        const tenpai = cut.terms.find((term) => term.kind === 'tenpai')!
        const stillTenpai = cut.outlook!.soloTenpai - cut.outlook!.soloWin
        expect(tenpai.probability).toBeCloseTo(stillTenpai * tsumoSurvival * ronSurvival, 10)
      }
    },
  )

  it('counts all future modeled discards but no immediate one when Houou passes', () => {
    const threat = threatOf('1z2z3z')
    const draws = 3
    const tile = parseTenhou('4m')[0]
    const view = viewOf('234m234p2345567s', [threat], { wallLeft: draws * 4, drawn: undefined })
    view.seen[tile.id]++
    const pass = rankCalls(view, tile, true, { model: houou }).find((row) => row.call === null)!
    const risks = dealInRisk(threat, view.seen, false, houou.prior)
    const held = [...new Set(handToTiles(view.hand).map((known) => known.id))]
    const futureRisk = held.reduce((total, id) => total + risks[id].probability, 0) / held.length
    const raw = pass.outlook!.soloTenpai - pass.outlook!.soloWin
    const tsumo = tsumoChance([risks], unseenOf(view), poolOf(view))
    expect(pass.terms.find((term) => term.kind === 'tenpai')!.probability).toBeCloseTo(
      raw * ((1 - tsumo) * (1 - futureRisk)) ** draws,
      10,
    )
  })

  it('does not reduce Houou tenpai credit when there are no priced threats', () => {
    const entry = rankDiscards(viewOf(TENPAI), { model: houou })[0]
    const raw = entry.outlook!.soloTenpai - entry.outlook!.soloWin
    expect(raw).toBeGreaterThan(0)
    expect(entry.terms.find((term) => term.kind === 'tenpai')?.probability).toBe(raw)
  })
})

describe('foldRanking', () => {
  it('ranks a genbutsu above a live non-suji, same as the tier model would', () => {
    const threat = threatOf('1z2z3z')
    const view = viewOf(TERMINALS, [threat])
    const ranked = foldRanking(view, { model: statistical })
    // 1z is the threat's own discard: dead safe. 9s never appears in TERMINALS' visible tiles or
    // the threat's river, so it is live — the fold branch must not rank it above the genbutsu
    const safe = evOf(ranked, '1z')!
    const live = evOf(ranked, '9s')!
    expect(ranked.indexOf(safe)).toBeLessThan(ranked.indexOf(live))
  })

  it('agrees with foldEv about which tile the branch leads with', () => {
    // `foldEv` prices the fold *policy* and its own immediate turn blends in a hypothetical safer
    // draw (`turnRisks`' `'safe'` formula, shared with every later turn); `foldRanking` prices a
    // *committed* tile and its immediate term is the real cost of that exact one, so the two
    // numbers are not required to match — only the tile they each lead with is the same fact asked
    // two ways, and the sign (a fold is always a loss once anyone is unaccounted for) agrees too
    const threat = threatOf('1z2z3z')
    const view = viewOf(TERMINALS, [threat])
    const ranking = foldRanking(view, { model: statistical })
    const policy = foldEv(view, { model: statistical })
    expect(ranking[0].tile).toBe(policy.tile)
    expect(Math.sign(ranking[0].ev)).toBe(Math.sign(policy.ev))
  })

  it('prices every held tile under both models, without borrowing one from the other', () => {
    const threat = threatOf('1z2z3z')
    const view = viewOf(TERMINALS, [threat])
    const pure = foldRanking(view, { model: statistical })
    const measured = foldRanking(view, { model: houou })
    // same candidates (both read the same public river), different magnitude (different
    // dealInCost/giveUpCost sources, and a different prior can legitimately reorder them) —
    // proving the model is actually wired through rather than one borrowing the other's numbers
    expect(new Set(pure.map((entry) => entry.tile))).toEqual(
      new Set(measured.map((entry) => entry.tile)),
    )
    expect(pure[0].ev).not.toBeCloseTo(measured[0].ev, 0)
  })

  it('is a flat ranking with no threats but the noten penalty', () => {
    const ranked = foldRanking(viewOf(TERMINALS), { model: statistical })
    for (const entry of ranked) {
      expect(entry.ev).toBe(-1500)
      expect(entry.dealIn).toBe(0)
    }
  })

  it('never carries a win or tenpai term — a fold is noten by construction', () => {
    const threat = threatOf('1z2z3z')
    const ranked = foldRanking(viewOf(TERMINALS, [threat]), { model: statistical })
    for (const entry of ranked) {
      expect(entry.terms.some((term) => term.kind === 'win' || term.kind === 'tenpai')).toBe(false)
    }
  })
})

describe('the objective', () => {
  /** South 4, and this seat is last by a mile — where placement and points stop agreeing. */
  function allLast(tenhou: string, threats: ThreatView[] = []): SeatView {
    return viewOf(tenhou, threats, {
      match: createMatch(false, {
        prevalentWind: HONOR + 1,
        round: 4,
        points: [8000, 32000, 30000, 30000],
      }),
    })
  }

  it('still adds up: every entry is the sum of its own terms in either currency', () => {
    const view = allLast(FOURTEEN, [threatOf('1z2z3z')])
    for (const objective of ['points', 'placement'] as const) {
      for (const entry of rankDiscards(view, { model: statistical, objective })) {
        const sum = entry.terms.reduce((total, term) => total + term.points, 0)
        expect(entry.ev).toBeCloseTo(sum, 9)
        for (const term of entry.terms)
          expect(term.points).toBeCloseTo(term.probability * term.value, 9)
      }
    }
  })

  it('reports in the currency it was asked for, and they are not the same number', () => {
    const view = allLast(TENPAI)
    const points = rankDiscards(view, { model: statistical, objective: 'points' })[0]
    const placement = rankDiscards(view, { model: statistical, objective: 'placement' })[0]
    // result points run to a few tens over a whole hanchan where hand points run to thousands
    expect(Math.abs(placement.ev)).toBeLessThan(Math.abs(points.ev) / 10)
  })

  // the reason a deal-in term carries its seat: under placement the same points lost to the seat
  // above you and to the seat below you are two different decisions
  it('cares which seat it deals into, but only under placement', () => {
    const above = allLast(FOURTEEN, [threatOf('1z2z3z', 1)])
    const below = allLast(FOURTEEN, [threatOf('1z2z3z', 3)])
    const dealInOf = (view: SeatView, objective: 'points' | 'placement'): number => {
      const ranked = rankDiscards(view, { model: statistical, objective })
      const term = ranked.flatMap((entry) => entry.terms).find((each) => each.kind === 'dealIn')
      return term!.value
    }
    expect(dealInOf(above, 'points')).toBeCloseTo(dealInOf(below, 'points'), 9)
    expect(dealInOf(above, 'placement')).not.toBeCloseTo(dealInOf(below, 'placement'), 6)
  })

  it('leaves the points objective exactly where it was', () => {
    const view = viewOf(FOURTEEN, [threatOf('1z2z3z')])
    const implicit = rankDiscards(view, { model: statistical })
    const explicit = rankDiscards(view, { model: statistical, objective: 'points' })
    expect(explicit.map((entry) => [entry.tile, entry.ev])).toEqual(
      implicit.map((entry) => [entry.tile, entry.ev]),
    )
  })
})

describe('the riichi declaration', () => {
  it('declares on a good wait with the hand still to run', () => {
    expect(riichiWorthIt(declared(TENPAI, 60), { model: houou })).toBe(true)
  })

  it('will not pay a stick the hand has no time left to win back', () => {
    expect(riichiWorthIt(declared(TENPAI, 4), { model: houou })).toBe(false)
  })

  it('also values the extra han on a wide-open honour shanpon (sanshoku already allows dama ron)', () => {
    expect(riichiWorthIt(declared(THIN_TENPAI, 60), { model: houou })).toBe(true)
  })

  // The statistical path still hands riichiUplift the conditional value, not P(win) times it.
  //
  // This hand pays 10 633 when it lands (sanshoku + pinfu + tsumo + dora), so even the last draw
  // of the wall is worth a 1000 stick: 7.4% of it clears the stick with room to spare. That is the
  // discriminating case — pairing `soloWin` with the unconditional `score` priced the hand at 784
  // instead of 10 633 and declined here.
  it('declares under the statistical model even on the last draw, for a hand worth 10k', () => {
    expect(riichiWorthIt(declared(TENPAI, 60), { model: statistical })).toBe(true)
    expect(riichiWorthIt(declared(TENPAI, 4), { model: statistical })).toBe(true)
  })
})

describe('tsumoChance', () => {
  it('is the chance a threat draws one of its own waits, and rises with a second threat', () => {
    const unseen = new Uint8Array(NUM_TILE_TYPES).fill(TILES_PER_KIND)
    let pool = 0
    for (const count of unseen) pool += count
    const seen = new Uint8Array(NUM_TILE_TYPES)
    const one = dealInRisk(threatOf('1z'), seen, false, statistical.prior)
    const two = dealInRisk(threatOf('9p', 2), seen, false, statistical.prior)
    const single = tsumoChance([one], unseen, pool)
    const double = tsumoChance([one, two], unseen, pool)
    expect(single).toBeGreaterThan(0)
    expect(single).toBeLessThan(0.1)
    expect(double).toBeGreaterThan(single)
    expect(tsumoChance([], unseen, pool)).toBe(0)
  })
})

it('leaves the hand exactly as it found it', () => {
  const view = viewOf(FOURTEEN, [threatOf('1z')])
  const before = Array.from(view.hand.counts)
  rankDiscards(view, { model: statistical })
  foldEv(view, { model: statistical })
  expect(Array.from(view.hand.counts)).toEqual(before)
  void PIN
})

describe('the branch that throws nothing', () => {
  /** The same tenpai hand `TENPAI` describes, one tile lighter: the shape a seat is left holding
   *  once it has thrown, and the shape every decision that is not a discard is weighed from. */
  const THIRTEEN = '234m234p234s5567s'

  it('prices a thirteen-tile hand, which rankDiscards cannot be asked about at all', () => {
    const view = viewOf(THIRTEEN)
    expect(() => rankDiscards(view)).toThrow(/mid-turn/)
    expect(Number.isFinite(keepEv(view))).toBe(true)
  })

  it('charges no deal-in for a turn it throws nothing on, and still charges the later ones', () => {
    const threats = [threatOf('123p456p')]
    const held = keepEv(viewOf(THIRTEEN, threats))
    const quiet = keepEv(viewOf(THIRTEEN))
    // a threat still costs the hand something over the turns it has left, even on a turn where
    // this seat put no tile on the table
    expect(held).toBeLessThan(quiet)
  })

  it('takes the fold when folding is what the hand is worth', () => {
    // junk against a declared threat: there is no win to wait for, so the better branch is the
    // one that gives up, and a thirteen-tile hand must be able to reach it like any other
    const view = viewOf('147m258p369s1122z', [threatOf('123p456p')])
    expect(keepEv(view)).toBeGreaterThanOrEqual(foldEv(view).ev)
  })
})

describe('rankCalls', () => {
  /** `78999m` with a 9m coming from the left: chi, pon and kan are all legal at once, which is the
   *  three-way comparison a shanten rule cannot make — every one of them is shanten-neutral or
   *  better, and only their *value* separates them.
   *
   *  The haku pair is load-bearing rather than decoration. Open, this hand holds a terminal in two
   *  suits and so can never be tanyao or a flush, and `yakuRoute` is right to refuse a call that
   *  would leave a hand unable to win at all — with `11s` there instead, every one of the three is
   *  screened out before it is ever priced, and correctly so. */
  const THREE_WAY = '78999m234p567p55z'

  /** Thirteen tiles, not fourteen: a call is answered before this seat has drawn anything. */
  function callView(overrides: Partial<SeatView> = {}): SeatView {
    return viewOf(THREE_WAY, [], { calledKan: true, ...overrides })
  }

  it('counts the draws scheduled to this seat if the remaining wall plays out', () => {
    // An independent seat-by-seat deal, including wraparound and the incomplete final orbit.
    for (let seat = 0; seat < 4; seat++) {
      for (let from = 0; from < 4; from++) {
        if (from === seat) continue
        for (let wallLeft = 0; wallLeft <= 12; wallLeft++) {
          const view = callView({
            seat,
            wallLeft,
            discardHistory: [{ seat: from, tile: { id: MAN, red: false } }],
          })
          const natural = (first: number, count: number) =>
            Array.from({ length: count }, (_, i) => (first + i) % 4).filter((s) => s === seat)
              .length
          expect(scheduledPassDraws(view, (from + 1) % 4 === seat)).toBe(
            natural(from + 1, wallLeft),
          )
        }
      }
    }
  })

  it('prices the last draw only for a quiet Houou pass in a chi/pon-only window', () => {
    const view = viewOf('23444m234456p66s', [], { calledKan: false, wallLeft: 1, drawn: undefined })
    const offered = MAN + 3
    const forModel = (model: typeof houou, from: number, extras: Partial<SeatView> = {}) =>
      rankCalls(
        { ...view, ...extras, discardHistory: [{ seat: from, tile: { id: offered, red: false } }] },
        offered,
        from === 3,
        { model },
      )
    const win = (rows: ReturnType<typeof rankCalls>, kind: string) =>
      rows.find((row) => (row.call?.kind ?? 'pass') === kind)?.outlook?.soloWin
    const left = forModel(houou, 3)
    expect(win(left, 'pass')).toBeGreaterThan(0)
    expect(win(left, 'pon')).toBe(0)
    expect(win(left, 'chi')).toBe(0)
    const across = forModel(houou, 2)
    expect(win(across, 'pass')).toBe(0)
    expect(win(forModel(houou, 3, { calledKan: true }), 'pass')).toBe(0)
    expect(win(forModel(houou, 3, { calledKan: true }), 'minkan')).toBe(0)
    const threatened = forModel(houou, 3, { threats: [threatOf('1s')] })
    expect(win(threatened, 'pass') ?? 0).toBe(0)
    for (const kind of ['pass', 'pon', 'chi']) expect(win(forModel(statistical, 3), kind)).toBe(0)
  })

  it('prices chi, pon and kan against the pass, all in one ranking', () => {
    const ranked = rankCalls(callView(), MAN + 8, true)
    const kinds = ranked.map((row) => row.call?.kind ?? 'pass')

    expect(new Set(kinds)).toEqual(new Set(['chi', 'pon', 'minkan', 'pass']))
    // and it really is a ranking: descending, with no two rows depending on sort stability
    for (let i = 1; i < ranked.length; i++)
      expect(ranked[i - 1].ev).toBeGreaterThanOrEqual(ranked[i].ev)
  })

  it('adds up, the way a discard does: every row is the sum of its own terms', () => {
    for (const row of rankCalls(callView(), MAN + 8, true)) {
      const summed = row.terms.reduce((total, term) => total + term.points, 0)
      // the kan row carries its dora uplift on top of its terms, which is the one row that does
      const uplift = row.call?.kind === 'minkan' ? row.ev - summed : 0
      expect(row.ev - uplift).toBeCloseTo(summed, 9)
      for (const term of row.terms)
        expect(term.points).toBeCloseTo(term.probability * term.value, 9)
    }
  })

  it('offers nothing at all when no call is legal, and pays for no pricing to say so', () => {
    expect(rankCalls(callView(), PIN + 8, true)).toEqual([])
    expect(bestCall(callView(), PIN + 8, true)).toBeNull()
  })

  it('never offers a chi from anywhere but the left', () => {
    const kinds = rankCalls(callView(), MAN + 8, false).map((row) => row.call?.kind ?? 'pass')
    expect(kinds).not.toContain('chi')
  })

  it('leaves the hand it priced exactly as it found it', () => {
    const view = callView()
    const before = view.hand.counts.slice()
    rankCalls(view, MAN + 8, true)
    expect(view.hand.counts).toEqual(before)
    expect(view.hand.melds).toBe(0)
  })

  it('is a decision, not a preference: a call has to beat the pass rather than tie it', () => {
    const ranked = rankCalls(callView(), MAN + 8, true)
    const best = ranked[0]
    const pass = ranked.find((row) => row.call === null)!
    const taken = bestCall(callView(), MAN + 8, true)
    if (best.call === null || best.ev <= pass.ev) expect(taken).toBeNull()
    else expect(taken).toEqual(best.call)
  })

  it('answers differently under the two models, the same as every other priced decision', () => {
    // a threat is what separates them: on a quiet board the two models agree by construction,
    // since everything they disagree about is a cost nobody is imposing yet
    const threats = [threatOf('123p456p')]
    const under = (model: 'statistical' | 'houou') =>
      rankCalls(callView({ threats }), MAN + 8, true, { model: EV_MODELS[model] }).map((r) => r.ev)
    expect(under('statistical')).not.toEqual(under('houou'))
  })
})

describe('Houou call routes after the mandatory discard', () => {
  function chiCase(hand: string, claim: string, own: string, overrides: Partial<SeatView> = {}) {
    const [tile] = ids(claim)
    const [a, b] = ids(own)
    const view = viewOf(hand, [], { drawn: undefined, ...overrides })
    view.seen[tile]++ // the offered discard is public
    const counts = view.hand.counts.slice()
    counts[a]--
    counts[b]--
    const after: SeatView = {
      ...view,
      hand: { counts, melds: 1 },
      concealed: handToTiles({ counts, melds: 1 }),
      melds: [{ kind: 'chi', tiles: parseTenhou(claim + own) }],
    }
    const rows = (model: typeof houou) => rankCalls(view, tile, true, { model })
    const thisChi = (row: ReturnType<typeof rankCalls>[number]) =>
      row.call?.kind === 'chi' && row.call.from[0] === a && row.call.from[1] === b
    const held = Array.from(counts.keys()).filter((id) => counts[id] > 0)
    return { rows, thisChi, after, cuts: () => hououCallCuts(after, held) }
  }

  it('admits open tanyao after cutting East; keeps pass and leaves the statistical gate alone', () => {
    const f = chiCase('234m3466p45678s1z', '2p', '34p')
    expect(f.cuts().get(HONOR)).toEqual({ distance: 0, route: 'tanyao' })
    expect(f.rows(houou).some(f.thisChi)).toBe(true)
    expect(f.rows(houou).some((r) => r.call === null)).toBe(true)
    expect(f.rows(statistical).some(f.thisChi)).toBe(false)
    expect(rankDiscards(f.after, { model: houou }).some((r) => r.tile === HONOR)).toBe(true)
    // All the scoring waits have vanished: a complete-looking decomposition is not live.
    for (const tile of ids('36s')) f.after.seen[tile] = TILES_PER_KIND
    expect(f.cuts().has(HONOR)).toBe(false)
  })

  it('excludes a forbidden follow-up even if cutting it would have an offensive route', () => {
    const f = chiCase('234m34566p45678s', '2p', '34p')
    const [five] = ids('5p')
    expect(f.cuts().has(five)).toBe(true)
    const forbidden = kuikaeDiscards(ids('2p')[0], { kind: 'chi', from: ids('34p') })
    expect(forbidden).toContain(five)
    const actual = { ...f.after, noKuikae: true, forbiddenDiscards: forbidden }
    expect(rankDiscards(actual, { model: houou }).some((r) => r.tile === five)).toBe(false)
  })

  it('recognises the actual open ittsuu wait even though it is not a rough route category', () => {
    const f = chiCase('135m66p12345678s', '2m', '13m')
    const [five] = ids('5m')
    expect(f.cuts().get(five)).toEqual({ distance: 0, route: 'other' })
    expect(f.rows(houou).some(f.thisChi)).toBe(true)
    expect(f.rows(statistical).some(f.thisChi)).toBe(false)
    // 3s and 6s still complete the shape, but neither has ittsuu or any open yaku.
    f.after.seen[ids('9s')[0]] = TILES_PER_KIND
    expect(f.cuts().has(five)).toBe(false)
  })

  it('cannot count two concealed triplets as a toitoi route after fixing a chi', () => {
    const f = chiCase('11156m1999p34s33z', '2s', '34s')
    expect(f.cuts().has(ids('1p')[0])).toBe(false)
    expect(f.rows(houou).some(f.thisChi)).toBe(false)
    expect(f.rows(statistical).some(f.thisChi)).toBe(true)
  })
})

describe('winWorthIt', () => {
  /** A completed hand and its real score, which is what `tryWin` hands the algorithm. */
  function candidate(view: SeatView, tenhou: string) {
    const tiles = parseTenhou(tenhou)
    const winTile = tiles[tiles.length - 1]
    const score = scoreHand({
      concealed: tiles,
      melds: [],
      ctx: {
        round: view.prevalentWind,
        seat: view.seatWind,
        tsumo: true,
        riichi: false,
        doubleRiichi: false,
        ippatsu: false,
        haitei: false,
        houtei: false,
        rinshan: false,
        chankan: false,
        winTile: winTile.id,
      },
      doraIndicators: view.doraIndicators.map((tile) => tile.id),
      uraIndicators: [],
      kita: 0,
      rules: { kiriageMangan: false, honba: 0, sanma: false },
    })
    return { tile: winTile, score: score! }
  }

  it('takes an ordinary win rather than playing a tenpai hand on', () => {
    const won = '234m234p234s55588s'
    const view = viewOf(won)
    expect(winWorthIt(view, candidate(view, won))).toBe(true)
  })
})

describe('known Houou red fives', () => {
  const hand = '34066m40779p0678s'
  const plain = '34566m45779p5678s'

  function seenWithPublicTiles(tenhou: string, publicTiles: string): Uint8Array {
    const seen = new Uint8Array(NUM_TILE_TYPES)
    for (const tile of parseTenhou(tenhou + publicTiles)) seen[tile.id]++
    return seen
  }

  // Matched decision: seed houou-audit-h4, East 2 honba 3, fourth discard.
  const hououReplay = (tenhou: string) =>
    viewOf(tenhou, [], {
      concealed: parseTenhou(tenhou),
      doraIndicators: parseTenhou('8p'),
      turn: 4,
      wallLeft: 56,
      seatWind: HONOR + 3,
      match: createMatch(false, {
        round: 2,
        dealer: 1,
        honba: 3,
        points: [9900, 60000, 13100, 17000],
      }),
      seen: seenWithPublicTiles(tenhou, '189m8p1112257s114457z'),
    })

  it('keeps the red 5s over the otherwise equal 8s in the audited replay', () => {
    const opts = { model: houou, objective: 'placement' as const }
    const shaped = rankDiscards(hououReplay(hand), opts)
    const normal = rankDiscards(hououReplay(plain), opts)
    expect(normal[0].tile).toBe(SOU + 4)
    expect(shaped[0].tile).toBe(SOU + 7)
    const keep = evOf(shaped, '8s')!.outlook!
    const spend = evOf(shaped, '5s')!.outlook!
    expect(keep.exact).toBe(true)
    expect(keep.soloWin).toBe(spend.soloWin)
    expect(keep.score).toBeGreaterThan(spend.score!)
    expect(rankDiscards(hououReplay(hand), { model: statistical })).toEqual(
      rankDiscards(hououReplay(plain), { model: statistical }),
    )
  })

  it('keeps the red when the discard can spend a plain five of the same kind', () => {
    const tenhou = '123m234p056s1122z5s'
    const view = viewOf(tenhou, [], { concealed: parseTenhou(tenhou) })
    const opts = { model: houou, exhaustive: true }
    const after = evOf(rankDiscards(view, opts), '5s')!.outlook!
    const viewWithOnlyRed = viewOf('123m234p056s1122z', [], {
      concealed: parseTenhou('123m234p056s1122z'),
      seen: view.seen,
    })
    const held = rankCalls(viewWithOnlyRed, HONOR, false, opts).find((row) => row.call === null)
    expect(after.exact).toBe(true)
    expect(after.score).toBeGreaterThan(0)
    expect(held?.outlook).toEqual(after)
  })

  it('discounts only the spent red in the collapsed fallback, not the honba or sticks', () => {
    const view = hououReplay(hand)
    view.match.riichiSticks = 2
    const plainView = hououReplay(plain)
    plainView.match.riichiSticks = 2
    const opts = { model: houou, exhaustive: true, maxShanten: -1 }
    const rows = rankDiscards(view, opts)
    const noAka = rankDiscards(plainView, opts)
    const keep = evOf(rows, '8s')!
    const spend = evOf(rows, '5s')!
    const sameCutNoAka = evOf(noAka, '5s')!
    const win = (row: DiscardEv) => row.terms.find((term) => term.kind === 'win')!.value
    expect(spend.outlook?.exact).toBe(false)
    expect(win(keep)).toBe(win(sameCutNoAka))
    const guaranteedIfWon = 3 * 300 + 2 * 1000
    expect(win(spend) - guaranteedIfWon).toBeCloseTo((win(keep) - guaranteedIfWon) * 0.75)
  })

  it('still prices the red when a hypothetical chi transfers it to a meld', () => {
    const hand = '406m234p789s1155z'
    const plain = '456m234p789s1155z'
    const opts = { model: houou, exhaustive: true }
    const chi = (tiles: string) =>
      rankCalls(viewOf(tiles, [], { concealed: parseTenhou(tiles) }), MAN + 2, true, opts).find(
        (row) => row.call?.kind === 'chi' && row.call.from.includes(MAN + 4),
      )!
    expect(chi(hand).outlook?.score).toBeGreaterThan(chi(plain).outlook!.score!)
  })
})

describe('Houou call search at the exact/fallback boundary', () => {
  const opts = { model: houou, objective: 'placement' as const }

  function replayClaim(wall: string, log: string, match: ReturnType<typeof createMatch>) {
    const round = { wall: parseTenhou(wall), log: decodeLog(log), match }
    const rules = { aka: true, sanma: false, kiriageMangan: false }
    const at = round.log.length - 2
    const before = replayTo(round, rules, at)
    const after = replayTo(round, rules, at + 1)
    const offered = before.round.discards.at(-1)!
    return {
      before: seatView(before.round, before.options, 0),
      after: seatView(after.round, after.options, 0),
      tile: offered.tile,
      fromKamicha: offered.seat === 3,
    }
  }

  it('passes v29 South 3 honba 2 instead of relying on a collapsed post-chi cut', () => {
    const { before, after, tile, fromKamicha } = replayClaim(
      '2s6z6s2z3p37s3m0s75z2s0p8m7p6m8p7m36p0371m3s1m21p8s8m71p84s2p23m35z95m9s4m4z1m8s42m3s19p43s4213z8m6p5m68s4z1p6z5p6m4p1s67z5s5749m38p1s55p6m2p4m9s4p4z2p92m4p7z989p5z3p2s8p3z8m1z4s5z6s61z76s6p5s91m1s21z7s97p1s7m4s7p5s23z3m7s4p7z6p99s26m2s',
      'D21mD31pD02mD11zTD29pD34zD06zD13zD23zD30pD04zTD15zD24zD35pTD06sD11mD25zD36zTD08sD17sD26zD31mD07zD14pD27zD34sC03H2s3sD02p',
      createMatch(false, {
        prevalentWind: HONOR + 1,
        dealer: 2,
        round: 3,
        honba: 2,
        dealerRepeat: 2,
        points: [22600, 11500, 29300, 36600],
      }),
    )
    expect(before.preCallShanten).toBeUndefined()
    expect(after.preCallShanten).toBe(2)
    const ranked = rankCalls(before, tile, fromKamicha, opts)
    expect(ranked).toHaveLength(2)
    expect(ranked[0].call).toBeNull()
    expect(ranked[1].call?.kind).toBe('chi')
    expect(ranked[1].outlook?.exact).toBe(true)

    const push = rankDiscards(after, opts)
    expect(push[0].tile).toBe(MAN + 3) // 4m keeps the post-call hand at 2-shanten.
    expect(push[0].ev).toBeCloseTo(ranked[1].ev)
    expect(push.every((row) => row.outlook?.exact)).toBe(true)

    // The old phantom winner, 2p, is still legal and inspectable; it breaks to 3-shanten.
    const exhaustive = evOf(rankDiscards(after, { ...opts, exhaustive: true }), '2p')!
    expect(exhaustive.outlook?.exact).toBe(false)
    expect(exhaustive.ev).toBeGreaterThan(ranked[0].ev)
    expect(foldRanking(after, opts).some((row) => row.tile === PIN + 1)).toBe(true)
  })

  it('does not favor a collapsed pass over its comparable v13 South 1 pon', () => {
    const { before, after, tile, fromKamicha } = replayClaim(
      '2z1s7m61p3s1z0p2m2674p2z6p6m8s8p72s5p3m8p3z9p1162s6m1p67z6p8m8s4z3p2s4p1z4s8p6m9s5p1z9m4z8m2p4s3m8s2m9p0m1p84m7z497s59m75z9p2m2p9s5z7p4m97p42s6z6m6z5m5z7m3p11m1p4z2p63s3p3z9m1z9s4m36s527m1s7p4z8m73z1m5p05s33m7s4m75s8p2z6s4p62z7m8s4p3z3p3s9m5z1m5s',
      'D02zD11zD26mD31zD04zD14zD28mTD32zD03mD13zD26pC02P6p6pD01s',
      createMatch(false, { prevalentWind: HONOR + 1, points: [53900, 20100, 5900, 20100] }),
    )
    expect(after.preCallShanten).toBe(3)
    const ranked = rankCalls(before, tile, fromKamicha, opts)
    expect(ranked[0].call?.kind).toBe('pon')
    expect(ranked[0].outlook?.exact).toBe(false)
    expect(ranked[1].call).toBeNull()
    expect(ranked[1].outlook?.exact).toBe(false)
    const push = rankDiscards(after, opts)
    expect(push[0].tile).toBe(SOU)
    expect(push[0].ev).toBeCloseTo(ranked[0].ev)
    expect(push.some((row) => row.outlook?.exact)).toBe(true)
  })

  it('retains the fallback when every offensive cut in v47 is beyond the exact search', () => {
    const view = viewOf('79m7p1449s113556z', [], {
      turn: 2,
      wallLeft: 62,
      prevalentWind: HONOR + 1,
      seatWind: HONOR,
      dealer: true,
      noKuikae: true,
      doraIndicators: parseTenhou('6m'),
      match: createMatch(false, {
        prevalentWind: HONOR + 1,
        points: [35600, 15100, 30900, 18400],
      }),
      seen: Uint8Array.from([
        0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 2, 0, 0, 1, 0, 0, 2, 0, 0, 0, 0, 1, 3, 1, 1, 3,
        3, 1, 0,
      ]),
    })
    const rows = rankCalls(view, HONOR + 4, true, opts)
    expect(rows[0].call?.kind).toBe('pon')
    expect(rows.every((row) => row.outlook?.exact === false)).toBe(true)
  })

  it('keeps v13’s worthwhile exact red-dragon pon', () => {
    const hand = '340578p12056s77z'
    const view = viewOf(hand, [], {
      concealed: parseTenhou(hand),
      turn: 6,
      wallLeft: 46,
      seatWind: HONOR,
      dealer: true,
      noKuikae: true,
      doraIndicators: parseTenhou('7p'),
      match: createMatch(false, { honba: 1, points: [43000, 19000, 19000, 19000] }),
      seen: Uint8Array.from([
        1, 1, 1, 0, 0, 0, 2, 3, 2, 0, 1, 1, 1, 3, 0, 2, 1, 1, 1, 1, 0, 0, 2, 2, 0, 1, 1, 1, 3, 0, 0,
        3, 0, 3,
      ]),
    })
    const rows = rankCalls(view, HONOR + 6, true, opts)
    expect(rows[0].call?.kind).toBe('pon')
    expect(rows[0].outlook?.exact).toBe(true)
    expect(rows[0].ev).toBeGreaterThan(rows.find((row) => row.call === null)!.ev + 1)
  })
})
