// @vitest-environment node
/// <reference types="node" />
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { decodeLog } from './actionLog'
import { evTurnDecision, type SeatView } from './algorithm'
import { placementProjector } from './ev'
import { HOUOU } from './evModel'
import { shadowFinalOrbit, SHADOW_RELEASE } from './heuristicShadow'
import { createMatch, settleRound } from './match'
import { ranks, resultPoints } from './placement'
import { playRound, roundResult, seatView, type RoundOptions } from './round'
import { shanten } from './shanten'
import { replayTo, type RecordedRound } from './table'
import { tenhouMatchLog, type TenhouRoundInput } from './tenhouLog'
import c419 from './testdata/heuristic-shadow-c419.json'
import { HONOR, parseTenhou, tileCode, type ParsedTile } from './tiles'

const SCENARIOS = Object.keys(SHADOW_RELEASE) as (keyof typeof SHADOW_RELEASE)[]
const RULES = { aka: true, sanma: false, kiriageMangan: false, format: 'hanchan' } as const
const EPS = 1e-9

interface Interval {
  low: number
  high: number
}
type Scenarios = Record<(typeof SCENARIOS)[number], Interval | null>
interface Candidate {
  code: string
  intervals: Scenarios
}

function dominates(a: Candidate, b: Candidate, scenarios = SCENARIOS): boolean {
  return scenarios.every((name) => {
    const left = a.intervals[name]
    const right = b.intervals[name]
    return left !== null && right !== null && left.low > right.high + EPS
  })
}

function strictWinner(candidates: Candidate[], scenarios = SCENARIOS): string | null {
  if (candidates.length < 2) return null
  return (
    candidates.find((a) => candidates.every((b) => a === b || dominates(a, b, scenarios)))?.code ??
    null
  )
}

function exhaustiveResidual(view: SeatView, tile: ParsedTile) {
  const counts = view.hand.counts.slice()
  counts[tile.id]--
  const ownTenpai = shanten({ ...view.hand, counts }) === 0
  // Freeze the actor's post-discard hand. Other legal riichi seats cannot be noten
  // under the no-further-calls / no-new-actions assumptions of this branch.
  const fixed = view.players.flatMap((p, s) =>
    (s === view.seat ? ownTenpai : p.riichi) ? [s] : [],
  )
  const unknown = view.players.flatMap((p, s) => (s !== view.seat && !p.riichi ? [s] : []))
  const project = placementProjector(view, HOUOU)
  const before = project(view.match.points)
  const values = Array.from({ length: 1 << unknown.length }, (_, mask) => {
    const tenpai = [...fixed, ...unknown.filter((_, bit) => (mask & (1 << bit)) !== 0)]
    const next = settleRound(view.match, { ended: 'exhaustive', tenpai }, RULES)
    const points = next.match.points
    return (
      (next.over
        ? resultPoints(points[view.seat], ranks(points)[view.seat], false)
        : project(points)) - before
    )
  })
  return { ownTenpai, low: Math.min(...values), high: Math.max(...values) }
}

function price(view: SeatView, tile: ParsedTile) {
  const ledger = shadowFinalOrbit(view, tile, RULES)
  if (!ledger.supported) throw new Error(ledger.reason)
  const bounds = view.wallLeft === 4 ? null : exhaustiveResidual(view, tile)
  const outcomes = SCENARIOS.map((name) => {
    const events = ledger.scenarios[name]
    const mass = events.reduce((sum, e) => sum + e.probability, 0)
    if (!Number.isFinite(mass) || Math.abs(mass - 1) > EPS) throw new Error('invalid shadow mass')
    const known = events.reduce(
      (sum, e) => sum + ('placementDelta' in e ? e.probability * e.placementDelta : 0),
      0,
    )
    const residual = events.reduce((sum, e) => sum + ('placementDelta' in e ? 0 : e.probability), 0)
    const ron = events.reduce((sum, e) => sum + (e.kind === 'own-ron' ? e.probability : 0), 0)
    const risk = events.reduce(
      (sum, e) => sum + (e.kind === 'immediate-deal-in' ? e.probability : 0),
      0,
    )
    // At four tiles another own discard can be owed; draw-only bounds are invalid.
    const interval = bounds
      ? { low: known + residual * bounds.low, high: known + residual * bounds.high }
      : null
    return { name, known, residual, ron, risk, interval }
  })
  return {
    code: tileCode(tile.id, tile.red),
    bounds,
    outcomes,
    intervals: Object.fromEntries(outcomes.map((o) => [o.name, o.interval])) as Scenarios,
  }
}

it('abstains for overlapping or unavailable intervals and for scenario disagreements', () => {
  const span = (low: number, high: number) => ({ low, high })
  const one = (i: Interval | null) =>
    Object.fromEntries(SCENARIOS.map((key) => [key, i])) as Scenarios
  const a = { code: 'a', intervals: one(span(5, 6)) }
  const b = { code: 'b', intervals: one(span(1, 4)) }
  expect(strictWinner([a, b])).toBe('a')
  expect(strictWinner([a])).toBeNull()
  expect(strictWinner([a, { ...b, intervals: one(span(3, 5)) }])).toBeNull()
  expect(strictWinner([a, { ...b, intervals: one(null) }])).toBeNull()
  b.intervals['full-tsumogiri'] = span(7, 8)
  expect(strictWinner([a, b], ['no-release'])).toBe('a')
  expect(strictWinner([a, b], ['full-tsumogiri'])).toBe('b')
  expect(strictWinner([a, b])).toBeNull()
})

it('bounds the remaining exhaustive path without pricing another owed discard', () => {
  const round = { match: c419.match, wall: parseTenhou(c419.wall), log: decodeLog(c419.log) }
  const core = replayTo(round, RULES, c419.at)
  const view = seatView(core.round, core.options, 3)
  const candidate = price(view, parseTenhou('1s')[0])
  expect(candidate.bounds?.ownTenpai).toBe(true)
  const quietScenario = candidate.outcomes.find((o) => o.name === 'no-release')!
  const fullScenario = candidate.outcomes.find((o) => o.name === 'full-tsumogiri')!
  // No release means no own ron; the newly modeled late open opponents
  // may still win on this owed discard. Bounds cover the surviving mass.
  expect(quietScenario.risk).toBeGreaterThan(0)
  expect(quietScenario.residual).toBeCloseTo(1 - quietScenario.risk, 12)
  expect(quietScenario.known).toBeLessThan(0)
  expect(quietScenario.interval?.low).toBeCloseTo(
    quietScenario.known + quietScenario.residual * candidate.bounds!.low,
    12,
  )
  expect(quietScenario.interval?.high).toBeCloseTo(
    quietScenario.known + quietScenario.residual * candidate.bounds!.high,
    12,
  )
  expect(fullScenario.ron).toBeGreaterThan(0)
  expect(fullScenario.residual).toBeLessThan(1)
  expect(
    price({ ...view, wallLeft: 4 }, parseTenhou('1s')[0]).intervals['full-tsumogiri'],
  ).toBeNull()
  const allLast = {
    ...view,
    players: view.players.map((p, seat) => ({ ...p, riichi: seat !== view.seat })),
    match: {
      ...view.match,
      prevalentWind: HONOR + 1,
      round: 4,
      dealer: view.seat,
      points: [24000, 24500, 23000, 25500],
      riichiSticks: 3,
    },
  }
  const noten = view.concealed.find((tile) => !exhaustiveResidual(allLast, tile).ownTenpai)!
  expect(noten).toBeDefined()
  const bound = exhaustiveResidual(allLast, noten)
  expect(bound.low).toBe(bound.high)
  // Dealer is noten at South 4: the match ends, the leader takes the remaining sticks,
  // and the actor's 22,500 and fourth place settle to -27.5 result points.
  expect(bound.low + placementProjector(allLast, HOUOU)(allLast.match.points)).toBeCloseTo(-27.5)
})

const seedInput = process.env.HEURISTIC_REPLAY_SEEDS
const directory = process.env.HEURISTIC_REPLAY_DIR
it.skipIf(!seedInput || !directory)(
  'generates deterministic native four-player replays',
  () => {
    const seeds = seedInput!.split(',')
    if (
      seeds.some((seed) => !/^(self|mixed)-\d+$/.test(seed)) ||
      new Set(seeds).size !== seeds.length
    ) {
      throw new Error('use distinct self-N or mixed-N seeds')
    }
    mkdirSync(directory!, { recursive: true })
    for (const seed of seeds) {
      const self = seed.startsWith('self-')
      let match = createMatch(false)
      let over = false
      const rounds: TenhouRoundInput[] = []
      for (let hand = 0; hand < 42; hand++) {
        const options: RoundOptions = {
          ...RULES,
          match,
          calls: true,
          riichi: true,
          wins: true,
          calledKan: true,
          noKuikae: true,
          algorithms: self
            ? ['ev', 'ev', 'ev', 'ev']
            : ['ev', 'efficiency', 'efficiency', 'efficiency'],
          ev: Array.from({ length: 4 }, () => ({ model: 'houou', objective: 'placement' })),
        }
        const wallSeed = `shadow-benchmark-frozen-v1-${seed}-${match.prevalentWind}-${match.round}-${match.honba}`
        const played = playRound(wallSeed, 4, options)
        const result = roundResult(played.state)
        if (!result) throw new Error(`${wallSeed} did not end`)
        const settled = settleRound(played.state.match, result, RULES)
        rounds.push({
          match,
          wall: played.state.wall,
          log: played.state.log,
          deltas: settled.deltas,
        })
        match = settled.match
        if (settled.over) {
          over = true
          break
        }
      }
      if (!over) throw new Error(`${seed} exceeded the hand cap`)
      const names = self
        ? ['Heuristic A', 'Heuristic B', 'Heuristic C', 'Heuristic D']
        : ['Heuristic', 'Ukeire A', 'Ukeire B', 'Ukeire C']
      writeFileSync(
        join(directory!, seed + '.tenhou.json'),
        JSON.stringify(tenhouMatchLog(rounds, match.points, RULES, names)),
      )
      writeFileSync(
        join(directory!, seed + '.boards.json'),
        JSON.stringify({ rounds, self, final: match.points }),
      )
    }
  },
  1_200_000,
)

it.skipIf(!directory)(
  'benchmarks frozen native four-player replays without changing the policy',
  () => {
    const files = readdirSync(directory!)
      .filter((name) => name.endsWith('.boards.json'))
      .sort()
    if (!files.length) throw new Error('no .boards.json files')
    const rows = []
    const coverage: Record<
      string,
      {
        matches: number
        hands: number
        discards: number
        inHorizon: number
        excludedRiichi: number
        excludedUnsupported: number
        excludedNonDiscard: number
      }
    > = {}
    for (const name of files) {
      const seed = name.replace(/\.boards\.json$/, '')
      const { rounds, self } = JSON.parse(readFileSync(join(directory!, name), 'utf8')) as {
        rounds: RecordedRound[]
        self: boolean
      }
      const cohort = self ? 'heuristic-self-play' : 'heuristic-vs-efficiency'
      const count = (coverage[cohort] ??= {
        matches: 0,
        hands: 0,
        discards: 0,
        inHorizon: 0,
        excludedRiichi: 0,
        excludedUnsupported: 0,
        excludedNonDiscard: 0,
      })
      count.matches++
      for (const [hand, round] of rounds.entries()) {
        count.hands++
        let ordinal = 0
        for (const [at, entry] of round.log.entries()) {
          if (entry.kind !== 'discard') continue
          count.discards++
          ordinal++
          const core = replayTo(round, RULES, at)
          if (core.round.liveWall.length > 4) continue
          count.inHorizon++
          const view = seatView(core.round, core.options, entry.seat)
          if (entry.riichi || view.riichi) {
            count.excludedRiichi++
            continue
          }
          if (
            core.round.ended ||
            core.round.claim ||
            core.round.seat !== entry.seat ||
            core.round.log.length !== at
          ) {
            count.excludedUnsupported++
            continue
          }
          const decision = evTurnDecision(view, { model: HOUOU, objective: 'placement' })
          if (decision.action.kind !== 'discard') {
            count.excludedNonDiscard++
            continue
          }
          const id = decision.action.tile
          const legal = view.concealed.filter((t) => !view.forbiddenDiscards?.includes(t.id))
          const copy = legal.find((t) => t.id === id && !t.red) ?? legal.find((t) => t.id === id)
          if (!copy) throw new Error('baseline recommended illegal discard')
          // Compare exactly the moves the engine's kind-based policy can take:
          // canonical non-red copy where present, not a second red-five option.
          const byKind = new Map(legal.filter((t) => t.red).map((t) => [t.id, t]))
          for (const t of legal) if (!t.red) byKind.set(t.id, t)
          const start = performance.now()
          const candidates = [...byKind.values()].map((tile) => price(view, tile))
          const elapsedMs = performance.now() - start
          const baseline = tileCode(copy.id, copy.red)
          const played = tileCode(entry.tile.id, entry.tile.red)
          if ((self || entry.seat === 0) && played !== baseline) {
            throw new Error(`replay mismatch: ${seed}/${hand}/${at} (${played}, ${baseline})`)
          }
          const winner = strictWinner(candidates)
          const baselinePrice = candidates.find((c) => c.code === baseline)!
          const beatsBaseline = candidates
            .filter((c) => dominates(c, baselinePrice))
            .map((c) => c.code)
          const scenarioWinners = Object.fromEntries(
            SCENARIOS.map((n) => [n, strictWinner(candidates, [n])]),
          )
          rows.push({
            seed,
            cohort,
            hand,
            at,
            seat: entry.seat,
            ordinal,
            wall: view.wallLeft,
            played,
            baseline,
            branch: decision.comparison?.branch,
            winner,
            scenarioWinners,
            beatsBaseline,
            elapsedMs,
            candidates,
          })
        }
      }
    }
    const summary = {
      eligible: rows.length,
      coveredByBounds: rows.filter((r) => r.wall < 4).length,
      strictWinners: rows.filter((r) => r.winner !== null).length,
      changesFromBaseline: rows.filter((r) => r.winner !== null && r.winner !== r.baseline).length,
      someCandidateBeatsBaseline: rows.filter((r) => r.beatsBaseline.length > 0).length,
      notRobustAcrossScenarios: rows.filter(
        (r) => r.winner === null && Object.values(r.scenarioWinners).some(Boolean),
      ).length,
      noOwnDrawWithRon: rows.filter(
        (r) => r.wall < 4 && r.candidates.some((c) => c.outcomes.some((o) => o.ron > 0)),
      ).length,
    }
    writeFileSync(
      join(directory!, 'benchmark-rows.json'),
      JSON.stringify({ coverage, summary, rows }) + '\n',
    )
  },
  1_200_000,
)
