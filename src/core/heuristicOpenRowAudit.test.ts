// @vitest-environment node
/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import type { MeldKind } from './agari'
import type { SeatView } from './algorithm'
import { tileCount } from './hand'
import { inferHououThreats } from './hououThreat'
import { seatView } from './round'
import { shanten } from './shanten'
import { replayTo, type RecordedRound } from './table'
import { importTenhou } from './tenhouImport'
import example from './testdata/houou-open-read.json'

import { openRowEvidence } from './reviewOpenRow'

type Public = Pick<SeatView, 'seat' | 'players' | 'discardHistory' | 'sanma'>

it('uses opponent discard history, counts open sets once, and abstains outside yonma open hands', () => {
  const tile = { id: 0, red: false }
  const player = (kinds: MeldKind[]) => ({
    river: [],
    melds: kinds.map((kind) => ({
      kind,
      tiles: Array(kind === 'minkan' || kind === 'ankan' ? 4 : 3).fill(tile),
    })),
    riichi: false,
    nuki: 0,
  })
  const view = (kinds: MeldKind[], n: number): Public => ({
    players: [player([]), player(kinds), player([]), player([])],
    seat: 0,
    sanma: false,
    discardHistory: Array.from({ length: n + 15 }, (_, i) => ({ seat: i < n ? 1 : 0, tile })),
  })
  expect(openRowEvidence(view(['pon', 'minkan'], 6), 1)).toMatchObject({ row: 1, flagged: false })
  expect(openRowEvidence(view(['chi', 'pon', 'minkan'], 6), 1)).toMatchObject({
    row: 1,
    flagged: true,
  })
  expect(openRowEvidence(view(['minkan', 'chi'], 7), 1)).toMatchObject({ row: 2, flagged: true })
  expect(openRowEvidence(view(['ankan', 'minkan'], 12), 1)).toMatchObject({
    row: 2,
    melds: 1,
    flagged: false,
  })
  const one = view(['minkan'], 13)
  expect(openRowEvidence(one, 1)).toMatchObject({ row: 3, discards: 13, melds: 1, flagged: true })
  expect(openRowEvidence({ ...one, discardHistory: undefined }, 1)).toBeNull()
  expect(openRowEvidence({ ...one, sanma: true }, 1)).toBeNull()
  expect(openRowEvidence({ ...one, seat: 1 }, 1)).toBeNull()
  expect(openRowEvidence(view(['ankan'], 16), 1)).toBeNull()
  expect(
    openRowEvidence({ ...one, players: one.players.map((p) => ({ ...p, riichi: true })) }, 1),
  ).toBeNull()
})

type Frozen = { seed: string; profile: string; round: RecordedRound }
type Observation = {
  seed: string
  profile: string
  at: number
  actor: number
  seat: number
  row: number
  discards: number
  melds: number
  flagged: boolean
  current: boolean
  priced: boolean
  tenpai: boolean
}

function sample(boards: Frozen[]) {
  const rows: Observation[] = []
  let snapshots = 0,
    riichi = 0,
    closed = 0
  for (const { seed, profile, round } of boards) {
    if (round.match.points.length !== 4) throw new Error('expected frozen yonma hands')
    for (const [at, event] of round.log.entries()) {
      // Evaluate every recorded discard before it is thrown, including the cut after a call.
      if (event.kind !== 'discard') continue
      const core = replayTo(round, { aka: true, sanma: false, kiriageMangan: false }, at)
      const actor = event.seat
      if (
        core.round.ended ||
        // replayTo may leave the actor's declined abort/tsumo offer open, not an opponent claim.
        core.round.claim?.kind === 'discard' ||
        (core.round.claim && core.round.claim.seat !== actor) ||
        tileCount(core.round.players[actor].hand) !== 14 ||
        core.round.log.length !== at ||
        core.round.seat !== actor
      )
        throw new Error(`Invalid native pre-discard snapshot at ${seed}:${at}`)
      const view = seatView(core.round, core.options, actor)
      if (!view.discardHistory) throw new Error('native history required')
      const threats = inferHououThreats(view)
      // Preserve the archived pre-supplement multi-meld baseline; the original
      // audit's counts and frozen inputs still describe the earlier comparison.
      const current = new Set(threats.filter((t) => t.open.openMelds >= 2).map((t) => t.view.seat))
      const priced = new Set(threats.map((t) => t.view.seat))
      snapshots++
      for (const [seat, player] of view.players.entries()) {
        if (seat === actor) continue
        if (player.riichi) {
          riichi++
          continue
        }
        const prediction = openRowEvidence(view, seat)
        if (!prediction) {
          closed++
          continue
        }
        const baseline = current.has(seat)
        // Both detection flags above are predictions made from a SeatView. Only now
        // access the target's hidden tiles to score actual *structural* readiness.
        const hand = core.round.players[seat].hand
        if (tileCount(hand) !== 13) throw new Error('opponent is not between turns')
        rows.push({
          seed,
          profile,
          at,
          actor,
          seat,
          ...prediction,
          current: baseline,
          priced: priced.has(seat),
          tenpai: shanten(hand) === 0,
        })
      }
    }
  }
  if (snapshots * 3 !== rows.length + closed + riichi)
    throw new Error('opponent accounting failure')
  return { inputs: boards.length, snapshots, riichi, closed, rows }
}

it('replays the existing H4 fixture through public detection and scores opponents only after prediction', () => {
  const imported = importTenhou(example)
  if ('error' in imported) throw new Error(imported.error)
  const {
    rounds: [round],
  } = imported.game
  const { rows, snapshots, closed, riichi } = sample([{ seed: 'H4', profile: 'fixture', round }])
  expect(snapshots * 3).toBe(rows.length + closed + riichi)
  expect(
    rows.some((r) => r.row === 3 && r.melds === 1 && !r.current && r.flagged && r.priced),
  ).toBe(true)
  expect(rows.some((r) => r.tenpai)).toBe(true)
})

function counts(rows: Observation[]) {
  const tally = (group: Observation[]) => ({
    n: group.length,
    ready: group.filter((r) => r.tenpai).length,
  })
  return {
    all: tally(rows),
    current: tally(rows.filter((r) => r.current)),
    priced: tally(rows.filter((r) => r.priced)),
    candidate: tally(rows.filter((r) => r.flagged)),
    supplemental: tally(rows.filter((r) => r.flagged || r.current)),
    both: tally(rows.filter((r) => r.flagged && r.current)),
    added: tally(rows.filter((r) => r.flagged && !r.current)),
    removed: tally(rows.filter((r) => !r.flagged && r.current)),
    neither: tally(rows.filter((r) => !r.flagged && !r.current)),
  }
}

const file = process.env.OPEN_ROW_BOARDS,
  output = process.env.OPEN_ROW_OUTPUT
it.skipIf(!file || !output)(
  'compares the two public reads against offline structural tenpai labels',
  () => {
    const boards = JSON.parse(readFileSync(file!, 'utf8')) as Frozen[]
    const { rows, ...meta } = sample(boards)
    expect(new Set(boards.map((b) => b.seed)).size).toBe(boards.length)
    expect(rows.length).toBeGreaterThan(0)
    const byRow = [1, 2, 3].map((row) => counts(rows.filter((r) => r.row === row)))
    const byProfile = Object.fromEntries(
      [...new Set(rows.map((r) => r.profile))].map((p) => [
        p,
        counts(rows.filter((r) => r.profile === p)),
      ]),
    )
    writeFileSync(
      output!,
      JSON.stringify({ ...meta, total: counts(rows), byRow, byProfile, rows }) + '\n',
    )
  },
  1_200_000,
)
