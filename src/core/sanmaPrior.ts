import type { ShapePrior } from './dealIn'
import { ronValue, type ScoringRules } from './score'

/**
 * Provisional sanma-only assumptions, not frequencies extracted from match records.
 *
 * Directional cross-check: the editor of the empirical 2019 sanma strategy book,
 * https://note.com/fukuchimakoto/n/ne7bcadc8c07c, describes substantial residual
 * danger even on one-chance tiles. Its public summary is not a complete distribution
 * (the underlying tables are not reused here). Do not fit the numbers below to it.
 * The two active numbered suits, honor/terminal density, pon-only calls, and known
 * kita bonuses justify a separate hypothesis/price model rather than reusing yonma.
 *
 * Each class's stated mass is divided by its *sanma* hypothesis count; invalid
 * manzu shapes are eliminated by dealInRisk's public inventory. Tanki includes
 * the final pair of seven pairs, not just four-meld-one-pair hands. Complex
 * multiwaits and single-wait kokushi are still not represented.
 */
const flat = (mass: number, count: number) => Array.from({ length: 10 }, () => mass / count)

function prior(open: boolean): ShapePrior {
  const pairWeight = flat(open ? 3 : 3.5, (27 * 26) / 2)
  return {
    name: open ? 'sanma-open-provisional' : 'sanma-riichi-provisional',
    kind: 'uniform',
    weights: {
      ryanmen: flat(open ? 3 : 4, 12),
      sanmenchan: flat(open ? 0.3 : 0.5, 6),
      kanchan: flat(1, 14),
      penchan: flat(0.5, 4),
      tanki: flat(open ? 1 : 2, 27),
    },
    shanpon: pairWeight.map(() => pairWeight),
    kokushiShare: open ? 0 : 0.003,
  }
}

export const SANMA_RIICHI_PRIOR = prior(false)
export const SANMA_OPEN_PRIOR = prior(true)

/** Stated readiness anchors, not observations. Kita alone never proves open tenpai. */
export const SANMA_OPEN_READINESS = [
  { early: 0, late: 0 },
  { early: 0, late: 0 },
  { early: 0.2, late: 0.6 },
  { early: 0.5, late: 0.85 },
  { early: 1, late: 1 },
] as const

/** Relative ron opportunity per other seat; no empirical sanma release model. */
export const SANMA_RON_PER_OPPONENT = 0.75

/** Noten pot is 2,000 in the native sanma engine. With tenpai count unknown,
 *  1,500 is a midpoint scenario between the two possible losing shares. */
export const SANMA_NOTEN_PENALTY = 1500

/** A stated payout scenario distribution conditional on a legal win. Hidden han
 * represent yaku/bonuses we have not priced explicitly. Evaluate each score
 * before averaging; a score evaluated at mean han understates nonlinear limits. */
export function sanmaRonScenario(
  knownHan: number,
  dealer: boolean,
  rules: ScoringRules,
  uncertainHan = 0,
  closed = true,
): number {
  const whole = Math.floor(Math.max(0, uncertainHan))
  const fraction = Math.max(0, uncertainHan) - whole
  const extras = closed
    ? [
        [0, 0.25],
        [1, 0.5],
        [2, 0.25],
      ]
    : [
        [0, 0.5],
        [1, 0.4],
        [2, 0.1],
      ]
  let mean = 0
  for (const [extra, weight] of extras) {
    const han = Math.max(1, knownHan + whole + extra)
    mean +=
      weight *
      ((1 - fraction) * ronValue(han, 30, dealer, rules) +
        fraction * ronValue(han + 1, 30, dealer, rules))
  }
  return mean
}
