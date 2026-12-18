// @vitest-environment node
/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { SeatView } from './algorithm'
import { handFromTenhou, tileCount } from './hand'
import { waits } from './policy'
import { seatView, type PlayerState } from './round'
import { scoreHand } from './score'
import { shanten } from './shanten'
import { replayTo, type RecordedRound } from './table'
import { HONOR, parseTenhou, type TileId } from './tiles'

const RULES = { aka: true, sanma: false, kiriageMangan: false }
type Public = Pick<SeatView, 'seat' | 'players' | 'discardHistory' | 'sanma' | 'wallLeft'>

function lateClosedRead(view: Public, seat: number) {
  if (view.sanma || view.wallLeft >= 20 || seat === view.seat || !view.discardHistory) return null
  const target = view.players[seat]
  // Exclude ankan too in this experiment. It preserves menzen, but can change the concealed
  // composition during the streak, so the four discards alone would cease to tell its history.
  if (target.riichi || target.melds.length) return null
  const river = view.discardHistory.filter((d) => d.seat === seat)
  if (river.length < 13) return null
  const [first, ...after] = river.slice(-4)
  return {
    ownDiscards: river.length,
    flagged: first.tile.tsumogiri !== true && after.every((d) => d.tile.tsumogiri === true),
    otherRiichi: view.players.some((p, other) => other !== seat && p.riichi),
  }
}

function outcome(
  player: Pick<PlayerState, 'hand' | 'concealed' | 'melds'>,
  round: TileId,
  wind: TileId,
) {
  if (tileCount(player.hand) !== 13) throw new Error('target is not between turns')
  const structural = shanten(player.hand) === 0
  // Menzen tsumo is itself a yaku. Ask the stricter and more relevant question: does any
  // structural completion have ordinary ron yaku, even without riichi/last-tile/chankan?
  // Neither current furiten nor whether a copy is still available is part of this label.
  const ordinaryRonYaku =
    structural &&
    waits(player.hand, false).some(
      (id) =>
        scoreHand({
          concealed: [...player.concealed, { id, red: false }],
          melds: player.melds,
          ctx: {
            round,
            seat: wind,
            tsumo: false,
            riichi: false,
            doubleRiichi: false,
            ippatsu: false,
            haitei: false,
            houtei: false,
            rinshan: false,
            chankan: false,
            winTile: id,
          },
          doraIndicators: [],
          uraIndicators: [],
          kita: 0,
          rules: { sanma: false, kiriageMangan: false, honba: 0 },
        }) !== null,
    )
  return { structural, ordinaryRonYaku }
}

it('only tests late closed seats and reads their last four discards including called-away tiles', () => {
  const tiles = Array.from({ length: 13 }, (_, i) => ({ id: 0, red: false, tsumogiri: i >= 10 }))
  const player = { river: [], melds: [], riichi: false, nuki: 0 }
  const view: Public = {
    seat: 0,
    wallLeft: 12,
    sanma: false,
    players: [player, player, { ...player, riichi: true }, player],
    discardHistory: tiles.flatMap((tile) => [
      { seat: 1, tile },
      { seat: 3, tile },
    ]),
  }
  expect(lateClosedRead(view, 1)).toEqual({ ownDiscards: 13, flagged: true, otherRiichi: true })
  expect(lateClosedRead(view, 2)).toBeNull()
  expect(lateClosedRead({ ...view, wallLeft: 20 }, 1)).toBeNull()
  expect(lateClosedRead({ ...view, sanma: true }, 1)).toBeNull()
  expect(lateClosedRead({ ...view, discardHistory: view.discardHistory!.slice(2) }, 1)).toBeNull()
  expect(
    lateClosedRead(
      {
        ...view,
        discardHistory: view.discardHistory!.map(({ seat, tile }) => ({
          seat,
          tile: { ...tile, tsumogiri: true },
        })),
      },
      1,
    )?.flagged,
  ).toBe(false)
})

it('keeps structural tenpai, ordinary ron yaku and dora distinct', () => {
  const label = (tiles: string) =>
    outcome({ hand: handFromTenhou(tiles), concealed: parseTenhou(tiles), melds: [] }, HONOR, HONOR)
  expect(label('123406m123p456s5z')).toEqual({ structural: true, ordinaryRonYaku: false })
  expect(label('123456789m1145p')).toEqual({ structural: true, ordinaryRonYaku: true })
  expect(label('147m147p147s1234z')).toEqual({ structural: false, ordinaryRonYaku: false })
})

type Frozen = { seed: string; profile: string; round: RecordedRound }
type Observation = ReturnType<typeof outcome> &
  NonNullable<ReturnType<typeof lateClosedRead>> & {
    seed: string
    profile: string
    at: number
    actor: number
    seat: number
    wallLeft: number
  }
function audit(boards: Frozen[]) {
  const rows: Observation[] = []
  let lateBoards = 0
  for (const { seed, profile, round } of boards) {
    if (round.match.points.length !== 4) throw new Error('expected frozen yonma hands')
    for (const [at, { kind }] of round.log.entries()) {
      if (kind !== 'discard' || at < 13) continue
      const core = replayTo(round, RULES, at)
      if (core.round.liveWall.length >= 20) continue
      const event = round.log[at]
      if (
        event.kind !== 'discard' ||
        core.round.ended ||
        core.round.claim?.kind === 'discard' ||
        core.round.log.length !== at ||
        core.round.seat !== event.seat
      )
        throw new Error(`invalid native snapshot ${seed}:${at}`)
      const actor = event.seat
      const view = seatView(core.round, core.options, actor)
      lateBoards++
      for (const seat of view.players.keys()) {
        const prediction = lateClosedRead(view, seat)
        if (!prediction) continue
        // Outcomes use concealed data only after the public prediction above is frozen.
        const result = outcome(
          core.round.players[seat],
          view.prevalentWind,
          HONOR + ((seat - view.match.dealer + 4) % 4),
        )
        rows.push({
          seed,
          profile,
          at,
          actor,
          seat,
          wallLeft: view.wallLeft,
          ...prediction,
          ...result,
        })
      }
    }
  }
  return { rows, lateBoards }
}

function count(rows: Observation[]) {
  return {
    n: rows.length,
    structural: rows.filter((r) => r.structural).length,
    ordinaryRonYaku: rows.filter((r) => r.ordinaryRonYaku).length,
  }
}

function summarize(rows: Observation[]) {
  const flagged = rows.filter((r) => r.flagged)
  const unflagged = rows.filter((r) => !r.flagged)
  const key = (r: Observation) =>
    [r.profile, r.ownDiscards, Math.floor(r.wallLeft / 5), r.otherRiichi].join('/')
  const stratify = (cohort: Observation[]) => {
    const byKey = new Map<string, Observation[]>()
    for (const r of cohort) {
      if (!byKey.has(key(r))) byKey.set(key(r), [])
      byKey.get(key(r))!.push(r)
    }
    return byKey
  }
  const control = stratify(unflagged)
  const matches = [...stratify(flagged).entries()].flatMap(([k, group]) => {
    const comparator = control.get(k)
    return comparator ? [{ flag: count(group), control: count(comparator) }] : []
  })
  const matched = matches.reduce((sum, m) => sum + m.flag.n, 0)
  const rate = (field: 'structural' | 'ordinaryRonYaku', group: 'flag' | 'control') =>
    matched
      ? matches.reduce((sum, m) => sum + (m.flag.n * m[group][field]) / m[group].n, 0) / matched
      : null
  return {
    all: count(rows),
    flagged: count(flagged),
    unflagged: count(unflagged),
    matched,
    structural: { clue: rate('structural', 'flag'), baseline: rate('structural', 'control') },
    ordinaryRonYaku: {
      clue: rate('ordinaryRonYaku', 'flag'),
      baseline: rate('ordinaryRonYaku', 'control'),
    },
  }
}

const file = process.env.DAMATEN_BOARDS,
  output = process.env.DAMATEN_OUTPUT
it.skipIf(!file || !output)(
  'audits a public late menzen trigger against frozen native replay labels',
  () => {
    const boards = JSON.parse(readFileSync(file!, 'utf8')) as Frozen[]
    const { rows, lateBoards } = audit(boards)
    expect(rows.length).toBeGreaterThan(0)
    const total = summarize(rows)
    const pressure = summarize(rows.filter((r) => r.otherRiichi))
    const quiet = summarize(rows.filter((r) => !r.otherRiichi))
    writeFileSync(
      output!,
      JSON.stringify({ hands: boards.length, lateBoards, total, pressure, quiet, rows }) + '\n',
    )
  },
  1_200_000,
)
