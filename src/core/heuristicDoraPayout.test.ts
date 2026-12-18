// @vitest-environment node
/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { heuristicDiscardRisks } from './ev'
import { seatView } from './round'
import { replayTo, type RecordedRound } from './table'
import { exchangeableBonus, unseenBonusInventory } from './unseenBonus'

const RULES = { aka: true, sanma: false, kiriageMangan: false }
const GROUPS = ['riichi', 'inferred-open'] as const
type Group = (typeof GROUPS)[number]
type Frozen = { seed: string; round: RecordedRound }
type CostRow = {
  seed: string
  group: Group
  feature: number
  baseline: number
  paid: number
  wall?: number
}
interface Overlay {
  low: number
  high: number
  center: number
  slope: number
  rows: number
}
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/** Fix the reference average payout, fit only a nonnegative within-group allocation, and
 * cap the relative effect at ±20%. The ridge penalty is fixed at one mean squared baseline;
 * a small or feature-constant sample therefore cannot manufacture a large slope. */
function fit(rows: CostRow[]): Overlay | null {
  if (rows.length < 30) return null
  const features = rows.map((row) => row.feature)
  const low = Math.min(...features)
  const high = Math.max(...features)
  const exposure = rows.reduce((n, r) => n + r.baseline, 0)
  const center = rows.reduce((n, r) => n + r.baseline * r.feature, 0) / exposure
  const width = Math.max(center - low, high - center)
  let linear = 0
  let square = 0
  const penalty = rows.reduce((n, r) => n + r.baseline ** 2, 0) / rows.length
  for (const { baseline, paid, feature } of rows) {
    const term = baseline * (feature - center)
    linear += term * (paid - baseline)
    square += term * term
  }
  return {
    low,
    high,
    center,
    rows: rows.length,
    slope: width > 0 ? clamp(linear / (square + penalty), 0, 0.2 / width) : 0,
  }
}

function overlay(row: CostRow, model: Overlay | null) {
  if (!model) return row.baseline
  return (
    row.baseline * (1 + model.slope * (clamp(row.feature, model.low, model.high) - model.center))
  )
}

it('reallocates rather than increasing the fitted average, with a bounded effect off sample', () => {
  const inputs = Array.from({ length: 30 }, (_, i): CostRow => ({
    seed: String(i),
    group: 'riichi',
    feature: i / 10,
    baseline: 3000 + i * 100,
    paid: i * 500,
  }))
  const model = fit(inputs)
  expect(model?.slope).toBeGreaterThan(0)
  expect(inputs.reduce((n, r) => n + overlay(r, model) - r.baseline, 0)).toBeCloseTo(0, 7)
  for (const x of [-100, 100]) {
    const r = { ...inputs[0], feature: x }
    expect(overlay(r, model)).toBeGreaterThanOrEqual(0.8 * r.baseline - 1e-9)
    expect(overlay(r, model)).toBeLessThanOrEqual(1.2 * r.baseline + 1e-9)
  }
  expect(fit(inputs.slice(0, 4))).toBeNull()
  expect(fit(inputs.map((r) => ({ ...r, paid: 20000 - r.paid })))?.slope).toBe(0)
})

function recordedRon(boards: Frozen[]) {
  const out = { hands: boards.length, ron: 0, badReplay: 0, unpricedThreat: 0 }
  const rows: CostRow[] = []
  for (const { seed, round } of boards) {
    const ended = round.log.at(-1)
    if (ended?.kind !== 'win' || ended.from === undefined) continue
    out.ron++
    const at = round.log.findLastIndex((e) => e.kind === 'discard')
    const source = round.log[at]
    if (source?.kind !== 'discard' || source.seat !== ended.from) {
      out.badReplay++
      continue
    }
    const core = replayTo(round, RULES, at)
    if (
      core.round.ended ||
      core.round.claim ||
      core.round.log.length !== at ||
      core.round.seat !== source.seat
    ) {
      out.badReplay++
      continue
    }
    const view = seatView(core.round, core.options, source.seat)
    // Force the old payout only in the reference arm; aka never changes wait likelihood.
    const unadjusted = Object.create(view, { aka: { value: false } }) as typeof view
    const predicted = heuristicDiscardRisks(unadjusted, source.tile.id).find(
      (r) => r.seat === ended.seat,
    )
    if (!predicted) {
      out.unpricedThreat++
      continue
    }
    const opponent = view.players[ended.seat]
    const publicBonus = unseenBonusInventory(view, RULES.aka)
    const feature = exchangeableBonus(publicBonus, 13 - 3 * opponent.melds.length).han
    // Only after constructing the public prediction, read the recorded payout. Pao is not
    // present in the frozen inputs; the label is the winner's actual ron amount, less honba.
    const finish = replayTo(round, RULES, round.log.length).round
    const win = finish.win
    if (
      !win ||
      win.from !== source.seat ||
      win.seat !== ended.seat ||
      win.ctx.winTile !== source.tile.id
    ) {
      out.badReplay++
      continue
    }
    const honba = view.match.honba * 300
    rows.push({
      seed,
      group: opponent.riichi ? 'riichi' : 'inferred-open',
      feature,
      baseline: predicted.points - honba,
      paid: win.score.payments.main - honba,
      wall: view.wallLeft,
    })
  }
  return { out, rows }
}

function metrics(rows: CostRow[], model: Overlay | null) {
  const mean = (f: (r: CostRow) => number) =>
    rows.length ? rows.reduce((n, r) => n + f(r), 0) / rows.length : null
  return {
    rows: rows.length,
    meanPaid: mean((r) => r.paid),
    meanBaseline: mean((r) => r.baseline),
    meanOverlay: mean((r) => overlay(r, model)),
    maeBaseline: mean((r) => Math.abs(r.paid - r.baseline)),
    maeOverlay: mean((r) => Math.abs(r.paid - overlay(r, model))),
    mseBaseline: mean((r) => (r.paid - r.baseline) ** 2),
    mseOverlay: mean((r) => (r.paid - overlay(r, model)) ** 2),
  }
}

/** Paired percentile interval resampling the hanchan, not individual ron rows. */
function holdoutDelta(rows: CostRow[], model: Overlay | null) {
  const blocks = new Map<string, { n: number; sum: number }>()
  for (const r of rows) {
    const game = r.seed.split('/')[0]
    const block = blocks.get(game) ?? { n: 0, sum: 0 }
    block.n++
    block.sum += Math.abs(r.paid - overlay(r, model)) - Math.abs(r.paid - r.baseline)
    blocks.set(game, block)
  }
  const games = [...blocks.values()]
  if (games.length < 2) return null
  let state = 0x726f6e
  const values = Array.from({ length: 4000 }, () => {
    let sum = 0
    let n = 0
    for (let i = 0; i < games.length; i++) {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0
      const game = games[Math.floor((state / 2 ** 32) * games.length)]
      n += game.n
      sum += game.sum
    }
    return sum / n
  }).sort((a, b) => a - b)
  return { games: games.length, low: values[99], high: values[3899] }
}

const ref = process.env.PAYOUT_REPLAY_REFERENCE
const control = process.env.PAYOUT_REPLAY_CONTROL
const archive = process.env.PAYOUT_REPLAY_ARCHIVE
const output = process.env.PAYOUT_REPLAY_OUTPUT
it.skipIf(!ref || !control || !output)(
  'tests mean-preserving bonus payout allocation on actual frozen rons',
  () => {
    const read = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as Frozen[]
    const train = recordedRon(read(ref!))
    const test = recordedRon(read(control!))
    const second = archive ? recordedRon(read(archive)) : undefined
    const bucket = (r: CostRow[], group: Group) => r.filter((row) => row.group === group)
    const table = GROUPS.map((group) => {
      const inputs = bucket(train.rows, group)
      const model = fit(inputs)
      const trainMetrics = metrics(inputs, model)
      if (inputs.length) expect(trainMetrics.meanOverlay).toBeCloseTo(trainMetrics.meanBaseline!, 7)
      return {
        group,
        model,
        train: trainMetrics,
        holdout: metrics(bucket(test.rows, group), model),
        holdoutLate: metrics(
          bucket(test.rows, group).filter((r) => (r.wall ?? Infinity) <= 12),
          model,
        ),
        holdoutMaeDelta: holdoutDelta(bucket(test.rows, group), model),
        ...(second && {
          archived: metrics(bucket(second.rows, group), model),
          archivedMaeDelta: holdoutDelta(bucket(second.rows, group), model),
        }),
      }
    })
    expect(train.out.badReplay).toBe(0)
    expect(test.out.badReplay).toBe(0)
    if (second) expect(second.out.badReplay).toBe(0)
    writeFileSync(
      output!,
      JSON.stringify(
        {
          train: train.out,
          holdout: test.out,
          ...(second && { archive: second.out, archivedRows: second.rows }),
          table,
          trainRows: train.rows,
          holdoutRows: test.rows,
        },
        null,
        2,
      ) + '\n',
    )
  },
  120_000,
)
