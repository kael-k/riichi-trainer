// @vitest-environment node
/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { akaBit } from './aka'
import type { SeatView } from './algorithm'
import { inferHououThreats } from './hououThreat'
import { seatView } from './round'
import { replayTo, type RecordedRound } from './table'
import { doraFromIndicator, NUM_TILE_TYPES, type ParsedTile } from './tiles'
import { TILES_PER_KIND } from './wall'

const RULES = { aka: true, sanma: false, kiriageMangan: false }
type PublicTiles = Pick<SeatView, 'seen' | 'concealed' | 'doraIndicators' | 'players'>

function inventory(view: PublicTiles, aka: boolean) {
  const shownRed = new Set(
    [
      ...view.concealed,
      ...view.doraIndicators,
      ...view.players.flatMap(({ river, melds }) => [...river, ...melds.flatMap((m) => m.tiles)]),
    ]
      .filter((tile) => tile.red)
      .map((tile) => tile.id),
  )
  const weights = Array<number>(NUM_TILE_TYPES).fill(0)
  for (const indicator of view.doraIndicators) weights[doraFromIndicator(indicator.id)]++
  let pool = 0
  let markedCopies = 0
  let redCopies = 0
  let doraHan = 0
  for (let id = 0; id < NUM_TILE_TYPES; id++) {
    const copies = TILES_PER_KIND - view.seen[id]
    const red = Number(aka && akaBit(id) !== 0 && !shownRed.has(id))
    if (copies < red) throw new Error('public tile counts contradict the aka setup')
    pool += copies
    markedCopies += weights[id] ? copies : red
    redCopies += red
    doraHan += copies * weights[id]
  }
  return { pool, markedCopies, redCopies, doraHan, weights, shownRed: shownRed.size }
}

function exchangeable(pool: ReturnType<typeof inventory>, slots: number) {
  if (slots < 0 || slots > pool.pool) throw new Error('invalid concealed slot count')
  let noBonus = 1
  for (let i = 0; i < slots; i++) {
    noBonus *= Math.max(0, pool.pool - pool.markedCopies - i) / (pool.pool - i)
  }
  const fraction = slots === 0 ? 0 : slots / pool.pool
  return {
    any: 1 - noBonus,
    red: fraction * pool.redCopies,
    dora: fraction * pool.doraHan,
    han: fraction * (pool.doraHan + pool.redCopies),
  }
}

it('counts a red dora once for occupancy and twice for bonus han, without peeking at locations', () => {
  const seen = new Uint8Array(NUM_TILE_TYPES).fill(4)
  seen[4] = 3 // the missing physical 5m is red
  seen[0] = 1 // three 1m are irrelevant to indicated dora
  const tile = (id: number, red = false): ParsedTile => ({ id, red })
  const visible = {
    seen,
    concealed: [tile(13, true)],
    doraIndicators: [tile(3)],
    players: [{ river: [tile(22, true)], melds: [], riichi: false, nuki: 0 }],
  }
  const pool = inventory(visible, true)
  expect(pool).toMatchObject({ pool: 4, markedCopies: 1, redCopies: 1, doraHan: 1 })
  expect(exchangeable(pool, 2)).toEqual({ any: 0.5, red: 0.5, dora: 0.5, han: 1 })
  expect(exchangeable(pool, 0)).toEqual({ any: 0, red: 0, dora: 0, han: 0 })
  expect(exchangeable(pool, 4).any).toBe(1)
  const doubled = inventory({ ...visible, doraIndicators: [tile(3), tile(3)] }, true)
  expect(exchangeable(doubled, 2)).toEqual({ any: 0.5, red: 0.5, dora: 1, han: 1.5 })
})

type Frozen = { seed: string; profile: string; round: RecordedRound }
type Cohort = 'reference' | 'holdout'

function observed(hand: readonly ParsedTile[], weights: readonly number[]) {
  const red = hand.reduce((n, t) => n + Number(t.red), 0)
  const dora = hand.reduce((n, t) => n + weights[t.id], 0)
  return { red, dora, han: red + dora, any: Number(red + dora > 0) }
}

function snapshot(round: RecordedRound, discards: number[], atMost: number) {
  // Live-wall count is nonincreasing through both natural draws and replacements.
  let lo = 0
  let hi = discards.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const state = replayTo(round, RULES, discards[mid]).round
    if (state.liveWall.length <= atMost) hi = mid
    else lo = mid + 1
  }
  if (lo === discards.length) return null
  const at = discards[lo]
  const core = replayTo(round, RULES, at)
  const event = round.log[at]
  if (
    event.kind !== 'discard' ||
    core.round.ended ||
    core.round.claim ||
    core.round.log.length !== at ||
    core.round.seat !== event.seat
  )
    throw new Error('native pre-discard snapshot did not reconstruct')
  return { core, at, actor: event.seat }
}

function audit(boards: Frozen[], cohort: Cohort) {
  const rows = []
  for (const { seed, profile, round } of boards) {
    const indices = round.log.flatMap((e, index) => (e.kind === 'discard' ? [index] : []))
    for (const [upper, lower] of [
      [24, 12],
      [12, -1],
    ]) {
      const point = snapshot(round, indices, upper)
      if (!point || point.core.round.liveWall.length <= lower) continue
      const { core, at, actor } = point
      const view = seatView(core.round, core.options, actor)
      const pool = inventory(view, RULES.aka)
      const open = new Set(inferHououThreats(view).map((threat) => threat.view.seat))
      for (const [seat, opponent] of view.players.entries()) {
        if (seat === actor) continue
        const slots = 13 - 3 * opponent.melds.length
        const estimate = exchangeable(pool, slots)
        // Hidden tiles enter only here, as evaluation labels, never as features.
        const hand = core.round.players[seat].concealed
        if (hand.length !== slots) throw new Error('public hand size does not match native replay')
        const actual = observed(hand, pool.weights)
        const group = opponent.riichi ? 'riichi' : open.has(seat) ? 'inferred-open' : 'other'
        rows.push({
          cohort,
          seed,
          profile,
          at,
          actor,
          seat,
          slots,
          group,
          phase: upper,
          wall: view.wallLeft,
          pool: pool.pool,
          remainingRed: pool.redCopies,
          remainingDoraHan: pool.doraHan,
          allRedHidden: pool.shownRed === 0,
          estimate,
          actual,
        })
      }
    }
  }
  return rows
}

type Row = ReturnType<typeof audit>[number]
function summarize(rows: Row[], referenceMean?: { han: number; any: number }) {
  const mean = (f: (row: Row) => number) =>
    rows.length ? rows.reduce((n, r) => n + f(r), 0) / rows.length : null
  return {
    rows: rows.length,
    hands: new Set(rows.map((r) => r.seed)).size,
    observedHan: mean((r) => r.actual.han),
    predictedHan: mean((r) => r.estimate.han),
    observedRed: mean((r) => r.actual.red),
    predictedRed: mean((r) => r.estimate.red),
    observedAny: mean((r) => r.actual.any),
    predictedAny: mean((r) => r.estimate.any),
    exchangeableHanMSE: mean((r) => (r.estimate.han - r.actual.han) ** 2),
    exchangeableAnyBrier: mean((r) => (r.estimate.any - r.actual.any) ** 2),
    ...(referenceMean && {
      flatHanMSE: mean((r) => (referenceMean.han - r.actual.han) ** 2),
      flatAnyBrier: mean((r) => (referenceMean.any - r.actual.any) ** 2),
    }),
  }
}

/** Percentile interval over frozen hands, keeping the correlated seat/phase rows together. */
function handBootstrap(rows: Row[], measure: (row: Row) => number) {
  const byHand = new Map<string, { sum: number; count: number }>()
  for (const row of rows) {
    const set = byHand.get(row.seed) ?? { sum: 0, count: 0 }
    set.sum += measure(row)
    set.count++
    byHand.set(row.seed, set)
  }
  const blocks = [...byHand.values()]
  if (blocks.length < 2) return null
  let state = 0x72696963
  const distribution = Array.from({ length: 4000 }, () => {
    let sum = 0
    let count = 0
    for (let i = 0; i < blocks.length; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0
      const sample = blocks[Math.floor((state / 2 ** 32) * blocks.length)]
      sum += sample.sum
      count += sample.count
    }
    return sum / count
  }).sort((a, b) => a - b)
  return {
    mean: blocks.reduce((n, b) => n + b.sum, 0) / rows.length,
    low: distribution[99],
    high: distribution[3899],
  }
}

const refFile = process.env.DORA_REPLAY_REFERENCE
const holdoutFile = process.env.DORA_REPLAY_HOLDOUT
const output = process.env.DORA_REPLAY_OUTPUT
it.skipIf(!refFile || !holdoutFile || !output)(
  'checks public unseen dora inventories on two frozen replay cohorts',
  () => {
    const read = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as Frozen[]
    const ref = audit(read(refFile!), 'reference')
    const holdout = audit(read(holdoutFile!), 'holdout')
    if (!ref.length || !holdout.length) throw new Error('no sampled snapshots')
    const groups = ['riichi', 'inferred-open', 'other'] as const
    const phaseKeys = [24, 12]
    const bucket = (rows: Row[], phase: number, group: string) =>
      rows.filter((r) => r.phase === phase && r.group === group)
    const table = phaseKeys.flatMap((phase) =>
      groups.map((group) => {
        const reference = summarize(bucket(ref, phase, group))
        const flat =
          reference.observedHan === null || reference.observedAny === null
            ? undefined
            : { han: reference.observedHan, any: reference.observedAny }
        return { phase, group, reference, holdout: summarize(bucket(holdout, phase, group), flat) }
      }),
    )
    const base = (r: Row) =>
      table.find((entry) => entry.phase === r.phase && entry.group === r.group)!.reference
    const tableTotals = {
      reference: summarize(ref),
      holdout: summarize(holdout),
      lateAllRedHidden: summarize(holdout.filter((r) => r.phase === 12 && r.allRedHidden)),
      heldoutRedUnderestimate: handBootstrap(holdout, (r) => r.actual.red - r.estimate.red),
      heldoutNonRedDoraUnderestimate: handBootstrap(
        holdout,
        (r) => r.actual.dora - r.estimate.dora,
      ),
      brierVsFlat: handBootstrap(
        holdout,
        (r) => (r.estimate.any - r.actual.any) ** 2 - (base(r).observedAny! - r.actual.any) ** 2,
      ),
      hanMseVsFlat: handBootstrap(
        holdout,
        (r) => (r.estimate.han - r.actual.han) ** 2 - (base(r).observedHan! - r.actual.han) ** 2,
      ),
    }
    writeFileSync(output!, JSON.stringify({ tableTotals, table, reference: ref, holdout }) + '\n')
  },
  1_200_000,
)
