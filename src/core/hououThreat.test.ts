import { describe, expect, it } from 'vitest'
import { ALGORITHMS, type SeatView } from './algorithm'
import type { Meld, MeldKind } from './agari'
import { foldEv, rankCalls, rankDiscards } from './ev'
import { HOUOU, STATISTICAL } from './evModel'
import { handFromTenhou } from './hand'
import { hououOpenRisk, inferHououThreats } from './hououThreat'
import { createMatch } from './match'
import { parseTenhou, type RiverTile } from './tiles'

const houou = { model: HOUOU, objective: 'placement' } as const
const id = (tile: string) => parseTenhou(tile)[0].id
const meld = (tiles: string, kind: MeldKind): Meld => ({ kind, tiles: parseTenhou(tiles) })

function fixture(
  melds = [meld('123p', 'chi'), meld('456p', 'chi'), meld('777p', 'pon')],
  river = '19m19s1234z2m6s',
  turn = 10,
  own = '23479m559p236s',
): SeatView {
  const opponents = [
    { melds, river: parseTenhou(river), riichi: false, nuki: 0 },
    { melds: [meld('555z', 'pon')], river: [], riichi: false, nuki: 0 },
    { melds: [], river: [], riichi: false, nuki: 0 },
    { melds: [], river: [], riichi: false, nuki: 0 },
  ]
  const concealed = parseTenhou(own)
  const hand = handFromTenhou(own, 1)
  const doraIndicators = parseTenhou('3z')
  const seen = Uint8Array.from(hand.counts)
  for (const tile of [
    ...doraIndicators,
    ...opponents.flatMap((p) => [...p.river, ...p.melds.flatMap((m) => m.tiles)]),
  ]) {
    expect(++seen[tile.id]).toBeLessThanOrEqual(4)
  }
  return {
    seat: 1,
    hand,
    concealed,
    drawn: concealed.at(-1),
    melds: opponents[1].melds,
    river: [],
    riichi: false,
    nuki: 0,
    players: opponents,
    prevalentWind: id('1z'),
    seatWind: id('2z'),
    dealer: false,
    turn,
    wallLeft: 26,
    doraIndicators,
    sanma: false,
    kiriageMangan: false,
    calledKan: true,
    match: createMatch(false),
    seen,
    threats: [],
    furiten: false,
    ev: { model: 'houou', objective: 'placement' },
  }
}

describe('Houou open threats', () => {
  it('recognises a dealer flush signal and keeps the equivalent genbutsu cut over 9p', () => {
    const view = fixture()
    const ranking = rankDiscards(view, { ...houou, exhaustive: true })
    const pin = ranking.find((row) => row.tile === id('9p'))!
    const sou = ranking.find((row) => row.tile === id('6s'))!
    expect(pin.outlook).toEqual(sou.outlook)
    expect(pin.dealIn).toBeGreaterThan(0)
    expect(sou.dealIn).toBe(0)
    expect(sou.ev).toBeGreaterThan(pin.ev)
    expect(pin.terms.find((term) => term.kind === 'dealIn')).toMatchObject({
      seat: 0,
      inferredOpen: { openMelds: 3, flush: { suit: 'p', honoursMelded: false } },
    })
    // Follow the same shortlist, hazard and fold branch the player itself reads.
    expect(ALGORITHMS.ev.turn(view)).toMatchObject({ kind: 'discard', tile: id('2m') })
    // 2m is genbutsu and not one of the three fastest cuts: inference must add it to the real
    // shortlist, not just to the exhaustive ranking used on the review screen.
    expect(rankDiscards(view, houou)).toContainEqual(
      expect.objectContaining({ tile: id('2m'), dealIn: 0 }),
    )
  })

  it('does not read ordinary early calls, a one-call hand without third-row history, or closed kans as an open threat', () => {
    expect(inferHououThreats(fixture([meld('123p', 'chi')], '19m19s1234z', 13))).toEqual([])
    expect(
      inferHououThreats(fixture([meld('123p', 'chi'), meld('456p', 'chi')], '19m', 4)),
    ).toEqual([])
    expect(
      inferHououThreats(fixture([meld('7777p', 'ankan'), meld('4444s', 'ankan')], '19m', 12)),
    ).toEqual([])
  })

  it('supplements yonma with one open set at 13 chronological discards and keeps weak flush evidence', () => {
    const base = fixture([meld('123p', 'chi')], '19m19s1234z2m6s3m8s', 13)
    const history = [...base.players[0].river.map((tile) => ({ seat: 0, tile }))]
    expect(history).toHaveLength(12)
    const before = { ...base, discardHistory: history }
    expect(inferHououThreats(before)).toEqual([])
    // The 13th historical discard was called away. The river is still twelve.
    const calledAway = parseTenhou('9p')[0]
    const late = { ...before, discardHistory: [...history, { seat: 0, tile: calledAway }] }
    const [read] = inferHououThreats(late)
    expect(read.open).toMatchObject({ openMelds: 1, tenpai: 0.35, flush: { confidence: 0.25 } })
    const risks = hououOpenRisk(read, late.seen)
    expect(risks[calledAway.id].probability).toBe(0)
    expect(risks[id('5p')].probability).toBeGreaterThan(0)
    expect(risks.every((risk) => risk.probability <= read.open.tenpai + 1e-12)).toBe(true)
    const extra = parseTenhou('22456z').map((tile) => ({ seat: 0, tile }))
    expect(
      inferHououThreats({ ...late, discardHistory: [...late.discardHistory, ...extra] })[0].open
        .tenpai,
    ).toBeCloseTo(0.4)
    expect(inferHououThreats({ ...late, discardHistory: undefined })).toEqual([])
    expect(inferHououThreats({ ...late, sanma: true })).toEqual([])
    expect(
      inferHououThreats({
        ...late,
        players: late.players.map((p, i) => (i === 0 ? { ...p, riichi: true } : p)),
      }),
    ).toEqual([])
    // An ankan alone is no call; an upgraded pon is still one open set.
    const withKind = (kind: MeldKind) => ({
      ...late,
      players: late.players.map((p, i) => (i === 0 ? { ...p, melds: [meld('7777p', kind)] } : p)),
    })
    expect(inferHououThreats(withKind('ankan'))).toEqual([])
    expect(inferHououThreats(withKind('minkan'))[0].open.openMelds).toBe(1)
  })

  it('uses sanma readiness, three-seat wind arithmetic, and exposed kita bonuses', () => {
    const base = fixture([meld('222z', 'pon'), meld('555p', 'pon')], '19m19s', 10, '19m449p236s')
    const view: SeatView = {
      ...base,
      sanma: true,
      seat: 1,
      match: createMatch(true, { dealer: 2 }),
      players: [{ ...base.players[0], nuki: 1 }, base.players[1], base.players[2]],
      doraIndicators: parseTenhou('3z'),
    }
    const inferred = inferHououThreats(view)[0]
    expect(inferred.sanma).toBe(true)
    expect(inferred.open.legalYaku).toBe('guaranteed')
    expect(inferred.open.yakuhaiHan).toBe(1) // seat 0 is South relative to dealer seat 2
    expect(inferred.open.visibleDora).toBe(2) // nuki plus indicator on North
    const risks = hououOpenRisk(inferred, view.seen)
    expect(risks[id('2m')].probability).toBe(0)
    expect(risks[id('1p')].probability).toBeGreaterThan(0)
    expect(
      inferHououThreats({
        ...view,
        players: [{ ...view.players[0], melds: [] }, view.players[1], view.players[2]],
      }),
    ).toEqual([])
  })

  it('sanma four fixed pons guarantee structural tenpai and toitoi, but three pons need an assumed yaku', () => {
    const base = fixture(
      [meld('111m', 'pon'), meld('333p', 'pon'), meld('777s', 'pon')],
      '4p',
      10,
      '99m449p236s',
    )
    const view: SeatView = {
      ...base,
      sanma: true,
      match: createMatch(true),
      players: base.players.slice(0, 3),
    }
    const three = inferHououThreats(view)[0]
    expect(three.open.legalYaku).toBe('unconfirmed')
    expect(three.open.tenpai).toBeLessThan(1)
    expect(
      hououOpenRisk(three, view.seen)
        .flatMap((r) => r.terms)
        .filter((t) => t.shape === 'sanmenchan')
        .every((t) => t.probability === 0),
    ).toBe(true)
    const four = inferHououThreats({
      ...view,
      players: [
        { ...view.players[0], melds: [...view.players[0].melds, meld('888p', 'pon')] },
        view.players[1],
        view.players[2],
      ],
    })[0]
    expect(four.open.legalYaku).toBe('guaranteed')
    expect(four.open.tenpai).toBe(1)
    expect(
      hououOpenRisk(four, view.seen)
        .flatMap((r) => r.terms)
        .filter((t) => t.probability > 0)
        .every((t) => t.shape === 'tanki'),
    ).toBe(true)
  })

  it('drops the flush read when public melds conflict or the river sheds that same suit', () => {
    const mixed = fixture([meld('123p', 'chi'), meld('456s', 'chi'), meld('777p', 'pon')])
    expect(inferHououThreats(mixed)[0].open.flush).toBeUndefined()
    const contradicted = fixture(undefined, '123345678p19m2s')
    expect(inferHououThreats(contradicted)[0].open.flush).toBeUndefined()
  })

  it('distinguishes an honour meld and retains a lower non-flush risk on the other suit', () => {
    const view = fixture([meld('123p', 'chi'), meld('456p', 'chi'), meld('666z', 'pon')])
    const [threat] = inferHououThreats(view)
    expect(threat.open.flush).toMatchObject({ suit: 'p', honoursMelded: true })
    const risk = hououOpenRisk(threat, view.seen)
    expect(risk[id('9p')].probability).toBeGreaterThan(risk[id('9m')].probability)
    expect(risk[id('9m')].probability).toBe(0) // the dealer has already cut it
    expect(risk[id('5m')].probability).toBeGreaterThan(0)
    expect(risk.every((tile) => tile.probability <= threat.open.tenpai + 1e-12)).toBe(true)
  })

  it('keeps called-away genbutsu but not discards by other players against an open hand', () => {
    const base = fixture()
    const discarded: RiverTile = { id: id('9p'), red: false }
    function withDiscard(seat: number) {
      return {
        ...base,
        discardHistory: [
          ...base.players[0].river.map((tile) => ({ seat: 0, tile })),
          { seat, tile: discarded },
        ],
      }
    }
    const their = withDiscard(0)
    const ours = withDiscard(1)
    expect(hououOpenRisk(inferHououThreats(their)[0], base.seen)[id('9p')].probability).toBe(0)
    expect(
      hououOpenRisk(inferHououThreats(ours)[0], base.seen)[id('9p')].probability,
    ).toBeGreaterThan(0)
  })

  it('prices the discard a chi would force, without assuming the call must be declined', () => {
    const view = fixture(undefined, '19m19s1234z2m6s4s', 10, '23479m559p23s')
    const opts = { ...houou, objective: 'points', exhaustive: true } as const
    const ranked = rankCalls(view, id('4s'), true, opts)
    const call = ranked.find((row) => row.call?.kind === 'chi')!
    const quiet = rankCalls({ ...view, players: [] }, id('4s'), true, opts)
    // The called branch now has reason to pick a genbutsu discard. Its future danger remains.
    expect(call.terms).toContainEqual(
      expect.objectContaining({ kind: 'danger', probability: expect.any(Number) }),
    )
    const postChi = {
      ...view,
      hand: handFromTenhou('23479m559p', 2),
      concealed: parseTenhou('23479m559p'),
      drawn: undefined,
      melds: [...view.melds, meld('234s', 'chi')],
    }
    const discards = rankDiscards(postChi, opts)
    const risky = discards.find((row) => row.tile === id('9p'))!
    const safe = discards.find((row) => row.tile === id('2m'))!
    expect(safe.dealIn).toBe(0)
    expect(risky.dealIn).toBeGreaterThan(0)
    expect(risky.terms).toContainEqual(
      expect.objectContaining({
        kind: 'dealIn',
        seat: 0,
        inferredOpen: expect.objectContaining({ openMelds: 3 }),
      }),
    )
    expect(call.ev).toBeLessThan(quiet.find((row) => row.call?.kind === 'chi')!.ev)
    expect(ALGORITHMS.ev.call(view, parseTenhou('4s')[0], true)?.kind).toBe('chi')
  })

  it('does not change the statistical ranking or fold result on the same visible board', () => {
    const view = fixture()
    const blind = { ...view, players: [] }
    const opts = { ...houou, model: STATISTICAL }
    expect(rankDiscards(view, opts)).toEqual(rankDiscards(blind, opts))
    expect(foldEv(view, opts)).toEqual(foldEv(blind, opts))
    expect(rankDiscards(view, opts).every((row) => row.dealIn === 0)).toBe(true)
  })
})
