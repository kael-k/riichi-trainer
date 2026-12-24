import { akaBit, unseenFiveMask } from './aka'
import type { SeatView } from './algorithm'
import { scoreHand } from './score'
import { inTileSet, NUM_TILE_TYPES, type ParsedTile } from './tiles'
import type { UkeireTile } from './ukeire'

export interface Range {
  min: number
  max: number
}

export interface PayoutMass {
  points: number
  probability: number
}

export interface ReadyDrawDistribution {
  /** Fixed ready-hand, uniform unseen physical copies, no other terminal events or future calls.
   * A nonwinning draw is discarded and the wait does not change. */
  winProbability: number
  expectedGrossPoints: number
  masses: PayoutMass[]
}

export interface InitialDiscardScenario {
  scope: 'all-opponents-modeled' | 'priced-opponents-only' | 'unavailable'
  /** These are marginals in a hypothetical common probability space, NOT a joint
   * model of the real hand. No assertion of independence is needed for the ranges. */
  method: 'unknown-dependence-coupling'
  laterEvents: 'excluded'
  ownDrawHorizon: number
  defenseMarginal: number | null
  selfDrawMarginal: number | null
  /** Uninterrupted continuation's expected payment; the marginal used for the
   * coupling, not a new unconditional round-value estimate. */
  grossPointsMarginal: number | null
  /** Only available for the explicit fixed-ready physical-copy model. Includes
   * the zero-payout miss mass, so the distribution sums to one. */
  fixedReadyPayoutMasses: PayoutMass[] | null
  drawMarginalSource:
    | 'solo-advance-model'
    | 'solo-collapsed-approximation'
    | 'fixed-ready-physical-copy-model'
    | 'unavailable'
  /** P(survives this throw AND wins by self-draw in the continuation model). */
  survivingSelfDrawWin: Range | null
  /** P(self-draw win | survives this throw), in the same hypothetical model. */
  selfDrawWinIfSurvives: Range | null
  /** Gross offensive payment after the immediate event (zero on deal-in). Bounds
   * require a payout distribution, available for fixed ready hands. Not net round EV. */
  grossPointsAfterSurvival: Range | null
  grossPointsIfSurvives: Range | null
  /** Deliberately unavailable: opponents' later wins, ron release, changing waits,
   * calls and hazard conditioning are not jointly modeled. */
  actualRoundWinProbability: null
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** Sharp Fréchet bounds on intersection given only two Bernoulli marginals. */
export function survivalWinBounds(win: number, dealIn: number): Range {
  return { min: clamp(win - dealIn), max: clamp(Math.min(win, 1 - dealIn)) }
}

function expectedMass(masses: readonly PayoutMass[], survival: number, largest: boolean): number {
  // An extremal coupling allocates survival mass to the lowest (or highest)
  // payouts first. Fractional boundary mass is legitimate for a probability law.
  const sorted = [...masses].sort((a, b) => (largest ? b.points - a.points : a.points - b.points))
  let remaining = survival
  let total = 0
  for (const { points, probability } of sorted) {
    const used = Math.min(remaining, probability)
    total += used * points
    remaining -= used
    if (remaining <= 0) break
  }
  return total
}

/** Exact distribution in a deliberately smaller fixed-wait self-draw game.
 * The first winning physical copy in a simple random draw order is uniform
 * among the winning copies, conditional on finding any within the horizon.
 * Missing hidden bonus indicator/ippatsu/replacement/last-tile events are excluded.
 */
export function readyDrawDistribution(
  view: SeatView,
  discard: ParsedTile,
  improving: readonly UkeireTile[],
  draws: number,
): ReadyDrawDistribution | null {
  if (view.riichi) return null // no hidden ura/locked-hand scoring assumptions
  const concealed = view.concealed.map((t) => ({ ...t }))
  const index = concealed.findIndex((t) => t.id === discard.id && t.red === discard.red)
  if (index < 0) return null
  concealed.splice(index, 1)
  const pool = Array.from({ length: NUM_TILE_TYPES }, (_, id) =>
    inTileSet(id, view.sanma) ? Math.max(0, 4 - view.seen[id]) : 0,
  ).reduce((a, b) => a + b, 0)
  const unseenAka = view.aka ? unseenFiveMask(view) : 0
  const scores = new Map<number, number>()
  let winningCopies = 0
  for (const { tile: id, remaining } of improving) {
    const copies = Math.max(0, remaining)
    if (copies === 0) continue
    const redCopies = (unseenAka & akaBit(id)) !== 0 ? 1 : 0
    for (const [red, count] of [
      [false, copies - redCopies],
      [true, redCopies],
    ] as const) {
      if (count <= 0) continue
      const winTile = { id, red }
      const result = scoreHand({
        concealed: [...concealed, winTile],
        melds: [...view.melds],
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
          winTile: id,
        },
        doraIndicators: view.doraIndicators.map((tile) => tile.id),
        uraIndicators: [],
        kita: view.nuki,
        rules: { sanma: view.sanma, honba: view.match.honba, kiriageMangan: view.kiriageMangan },
      })
      if (!result) continue
      winningCopies += count
      const points = result.payments.total
      scores.set(points, (scores.get(points) ?? 0) + count)
    }
  }
  if (winningCopies > pool || draws > pool) return null
  let miss = 1
  for (let i = 0; i < draws; i++) {
    miss *= Math.max(0, pool - winningCopies - i) / (pool - i)
  }
  const winProbability = clamp(1 - miss)
  const masses: PayoutMass[] = [...scores]
    .sort((a, b) => a[0] - b[0])
    .map(([points, count]) => ({
      points,
      probability: (count / winningCopies) * winProbability,
    }))
  masses.unshift({ points: 0, probability: 1 - winProbability })
  return {
    winProbability,
    masses,
    expectedGrossPoints: masses.reduce((sum, row) => sum + row.points * row.probability, 0),
  }
}

/** Couple two separately specified model marginals without pretending to know
 * how the hidden opponent hand is correlated with the unseen wall. If not all
 * opponents are priced, the result explicitly ignores the omitted opponents.
 * These are scenario/sensitivity bounds, never confidence intervals or bounds
 * on real-mahjong win probabilities. */
export function initialDiscardScenario(input: {
  scope: InitialDiscardScenario['scope']
  draws: number
  dealIn: number | null
  soloWin: number | null
  soloGain: number | null
  soloExact: boolean
  ready: ReadyDrawDistribution | null
}): InitialDiscardScenario {
  const selfDraw = input.ready?.winProbability ?? input.soloWin
  const available = input.dealIn !== null && input.scope !== 'unavailable'
  const surviving = available ? clamp(1 - input.dealIn!) : null
  const win =
    surviving === null || selfDraw === null ? null : survivalWinBounds(selfDraw, input.dealIn!)
  let gain: Range | null = null
  if (surviving !== null) {
    if (surviving === 0) gain = { min: 0, max: 0 }
    else if (input.ready)
      gain = {
        min: expectedMass(input.ready.masses, surviving, false),
        max: expectedMass(input.ready.masses, surviving, true),
      }
    else if (surviving === 1 && input.soloGain !== null)
      gain = { min: input.soloGain, max: input.soloGain }
    else if (selfDraw === 0) gain = { min: 0, max: 0 }
  }
  return {
    scope: available ? input.scope : 'unavailable',
    method: 'unknown-dependence-coupling',
    laterEvents: 'excluded',
    ownDrawHorizon: input.draws,
    defenseMarginal: available ? input.dealIn : null,
    selfDrawMarginal: selfDraw,
    grossPointsMarginal: input.ready?.expectedGrossPoints ?? input.soloGain,
    fixedReadyPayoutMasses: input.ready?.masses ?? null,
    drawMarginalSource: input.ready
      ? 'fixed-ready-physical-copy-model'
      : selfDraw !== null
        ? input.soloExact
          ? 'solo-advance-model'
          : 'solo-collapsed-approximation'
        : 'unavailable',
    survivingSelfDrawWin: win,
    selfDrawWinIfSurvives:
      win && surviving
        ? { min: clamp(win.min / surviving), max: clamp(win.max / surviving) }
        : null,
    grossPointsAfterSurvival: gain,
    grossPointsIfSurvives:
      gain && surviving ? { min: gain.min / surviving, max: gain.max / surviving } : null,
    actualRoundWinProbability: null,
  }
}
