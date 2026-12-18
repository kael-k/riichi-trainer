// @vitest-environment node
/// <reference types="node" />
import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { evTurnDecision, type SeatView } from './algorithm'
import { placementProjector } from './ev'
import { HOUOU } from './evModel'
import { shadowFinalOrbit, SHADOW_RELEASE } from './heuristicShadow'
import { inferHououThreats } from './hououThreat'
import { createMatch, settleRound } from './match'
import { ranks, resultPoints } from './placement'
import { playRound, roundResult, seatView, type RoundOptions } from './round'
import { replayTo, type RecordedRound } from './table'
import { HONOR, tileCode, type ParsedTile } from './tiles'

const RULES = { aka: true, sanma: false, kiriageMangan: false, format: 'hanchan' } as const
const NAMES = Object.keys(SHADOW_RELEASE) as (keyof typeof SHADOW_RELEASE)[]
const EPS = 1e-9
const POLICIES = ['tsumogiri', 'safest'] as const
const PROFILES = [
  { name: 'east-balanced', wind: HONOR, round: 3, points: [25000, 25000, 25000, 25000] },
  { name: 'south-close', wind: HONOR + 1, round: 4, points: [29300, 26700, 23700, 20300] },
  { name: 'south-spread', wind: HONOR + 1, round: 4, points: [39100, 30300, 23200, 7400] },
]

interface FrozenRound {
  seed: string
  profile: string
  round: RecordedRound
}

function generate(): FrozenRound[] {
  return Array.from({ length: 1536 }, (_, i) => {
    const profile = PROFILES[i % PROFILES.length]
    const rotation = Math.floor(i / PROFILES.length) % 4
    const points = profile.points.map((_, seat) => profile.points[(seat + 4 - rotation) % 4])
    const match = createMatch(false, {
      prevalentWind: profile.wind,
      round: profile.round,
      dealer: (profile.round - 1 + rotation) % 4,
      points,
      honba: i % 2 ? 1 : 0,
    })
    const seed = `shadow-threat-stress-v1-${i}`
    const defensive = Math.floor(i / 12) % 2 === 1
    const options: RoundOptions = {
      ...RULES,
      match,
      algorithms: Array.from({ length: 4 }, (_, seat) =>
        defensive && seat === rotation ? 'defense' : 'efficiency',
      ),
      calls: true,
      riichi: true,
      wins: true,
      calledKan: true,
      noKuikae: true,
    }
    const { state } = playRound(seed, 4, options)
    if (!roundResult(state)) throw new Error(`incomplete simulation: ${seed}`)
    return {
      seed,
      profile: profile.name + (defensive ? '/defense' : '/efficiency'),
      round: { match, wall: state.wall, log: state.log },
    }
  })
}

function exhaustiveBounds(view: SeatView, ownTenpai: boolean) {
  const fixed = view.players.flatMap((p, s) =>
    (s === view.seat ? ownTenpai : p.riichi) ? [s] : [],
  )
  const unknown = view.players.flatMap((p, s) => (s !== view.seat && !p.riichi ? [s] : []))
  const project = placementProjector(view, HOUOU)
  const baseline = project(view.match.points)
  const values = Array.from({ length: 1 << unknown.length }, (_, mask) => {
    const tenpai = [...fixed, ...unknown.filter((_, bit) => mask & (1 << bit))]
    const outcome = settleRound(view.match, { ended: 'exhaustive', tenpai }, RULES)
    const points = outcome.match.points
    return (
      (outcome.over
        ? resultPoints(points[view.seat], ranks(points)[view.seat], false)
        : project(points)) - baseline
    )
  })
  return { low: Math.min(...values), high: Math.max(...values) }
}

const code = (tile: ParsedTile) => tileCode(tile.id, tile.red)
function legalCuts(view: SeatView): ParsedTile[] {
  const byKind = new Map<number, ParsedTile>()
  for (const tile of view.concealed) {
    if (!view.forbiddenDiscards?.includes(tile.id) && (!byKind.has(tile.id) || !tile.red)) {
      byKind.set(tile.id, tile)
    }
  }
  return [...byKind.values()]
}

function price(view: SeatView, tile: ParsedTile, bounds: ReturnType<typeof exhaustiveBounds>[]) {
  const scenarios = POLICIES.flatMap((policy) => {
    const shadow = shadowFinalOrbit(view, tile, { ...RULES, finalDiscardPolicy: policy })
    if (!shadow.supported) throw new Error(shadow.reason)
    return NAMES.map((name) => {
      const totals = {
        mass: 0,
        beforeCut: 0,
        afterCut: 0,
        afterCutValue: 0,
        ron: 0,
        tsumo: 0,
        tenpai: 0,
        noten: 0,
      }
      let low = 0
      let high = 0
      for (const event of shadow.scenarios[name]) {
        const p = event.probability
        if (!Number.isFinite(p) || p < 0 || p > 1 + EPS) throw new Error('invalid event mass')
        totals.mass += p
        if ('placementDelta' in event) {
          if (
            !Number.isFinite(event.placementDelta) ||
            Math.abs(event.deltas.reduce((a, x) => a + x, event.tableDelta)) > EPS
          ) {
            throw new Error('invalid settlement')
          }
          low += p * event.placementDelta
          high += p * event.placementDelta
          if (event.kind === 'own-ron') totals.ron += p
          else if (event.kind === 'own-tsumo') totals.tsumo += p
          else if (event.kind === 'immediate-deal-in' && event.step === 0) totals.beforeCut += p
          else {
            if (
              event.kind !== 'final-discard-deal-in' ||
              event.step !== 4 ||
              event.from !== view.seat ||
              event.winner === view.seat
            ) {
              throw new Error('misordered final discard exposure')
            }
            totals.afterCut += p
            totals.afterCutValue += p * event.placementDelta
          }
        } else if (typeof event.ownTenpai === 'boolean') {
          const range = bounds[event.ownTenpai ? 1 : 0]
          low += p * range.low
          high += p * range.high
          if (event.ownTenpai) totals.tenpai += p
          else totals.noten += p
        } else {
          throw new Error('unknown exhaustive status after the final discard')
        }
      }
      if (Math.abs(totals.mass - 1) > EPS) throw new Error('invalid ledger mass')
      return { name, policy, ...totals, bounds: { low, high } }
    })
  })
  for (let i = 0; i < NAMES.length; i++) {
    const raw = scenarios[i]
    const guarded = scenarios[i + NAMES.length]
    if (
      ['beforeCut', 'ron', 'tsumo'].some(
        (event) =>
          Math.abs(
            raw[event as 'beforeCut' | 'ron' | 'tsumo'] -
              guarded[event as 'beforeCut' | 'ron' | 'tsumo'],
          ) > EPS,
      )
    )
      throw new Error('last discard policy changed an earlier terminal event')
    if (guarded.afterCutValue < raw.afterCutValue - EPS) {
      throw new Error('safety-first increased modeled immediate placement loss')
    }
  }

  return { tile: code(tile), scenarios }
}

type Candidate = ReturnType<typeof price>
function dominates(a: Candidate, b: Candidate): boolean {
  return a.scenarios.every(({ bounds }, i) => {
    const other = b.scenarios[i].bounds
    return bounds.low > other.high + EPS
  })
}

const input = process.env.HEURISTIC_THREAT_REPLAYS
const output = process.env.HEURISTIC_THREAT_OUTPUT
it.skipIf(!output)(
  'audits the last own discard on frozen threatened boards',
  () => {
    const boards = input ? (JSON.parse(readFileSync(input, 'utf8')) as FrozenRound[]) : generate()
    if (!input) writeFileSync(output! + '.boards.json', JSON.stringify(boards) + '\n')
    const totals = {
      rounds: boards.length,
      wallFour: 0,
      riichi: 0,
      unsupported: 0,
      quiet: 0,
      nonDiscard: 0,
    }
    const rows = []
    for (const { seed, profile, round } of boards) {
      for (const [at, record] of round.log.entries()) {
        if (record.kind !== 'discard') continue
        const core = replayTo(round, RULES, at)
        if (core.round.liveWall.length !== 4) continue
        totals.wallFour++
        if (
          core.round.ended ||
          core.round.claim ||
          core.round.seat !== record.seat ||
          core.round.log.length !== at
        ) {
          totals.unsupported++
          continue
        }
        const view = seatView(core.round, core.options, record.seat)
        if (record.riichi || view.riichi) {
          totals.riichi++
          continue
        }
        const riichiSeats = view.players.flatMap((p, s) => (p.riichi && s !== view.seat ? [s] : []))
        const inferred = inferHououThreats(view)
        if (riichiSeats.length + inferred.length === 0) {
          totals.quiet++
          continue
        }
        const baseline = evTurnDecision(view, { model: HOUOU, objective: 'placement' })
        if (baseline.action.kind !== 'discard') {
          totals.nonDiscard++
          continue
        }
        const id = baseline.action.tile
        const cuts = legalCuts(view)
        const old = cuts.find((t) => t.id === id)
        if (!old) throw new Error('illegal baseline choice')
        const bounds = [exhaustiveBounds(view, false), exhaustiveBounds(view, true)]
        const start = performance.now()
        const priced = cuts.map((t) => price(view, t, bounds))
        const elapsedMs = performance.now() - start
        const reference = priced.find((p) => p.tile === code(old))!
        const better = priced.filter((p) => dominates(p, reference)).map((p) => p.tile)
        const winner =
          priced.length > 1
            ? (priced.find((a) => priced.every((b) => a === b || dominates(a, b)))?.tile ?? null)
            : null
        rows.push({
          seed,
          profile,
          seat: view.seat,
          at,
          actual: code(record.tile),
          baseline: code(old),
          branch: baseline.comparison?.branch,
          riichiSeats,
          openSeats: inferred.map((t) => t.view.seat),
          winner,
          better,
          elapsedMs,
          priced,
        })
      }
    }
    expect(rows.length).toBeGreaterThan(0)
    writeFileSync(output!, JSON.stringify({ totals, rows }) + '\n')
  },
  1_200_000,
)
