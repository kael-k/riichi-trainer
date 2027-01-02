// Dev-only policies. Forecasts stay factual associations under source play, not estimates
// of what these new policies would achieve if followed for the remainder of the match.
import type { SeatView } from '../src/core/algorithm'
import { predictDiscards } from '../src/core/learned'
import { FEATURE_NAMES, learnedFeatures, learnedPosition } from '../src/core/learnedFeatures'

export type Goal = 'balanced' | 'avoid-last' | 'play-for-first'
type Candidates = ReturnType<typeof learnedFeatures>
export interface Specialists {
  format: string
  basis: string[]
  credit: string
  control: number[]
  heads: { 'avoid-last': number[]; 'play-for-first': number[] }
  support: { absolute: number; relative: number; maxLogTilt: number }
}
const dot = (x: number[], w: number[]) => x.reduce((v, n, i) => v + n * w[i], 0)
const softmax = (logits: number[]) => {
  const peak = Math.max(...logits)
  const raw = logits.map((v) => Math.exp(v - peak))
  const sum = raw.reduce((a, b) => a + b)
  return raw.map((v) => v / sum)
}
const col = (name: string) => FEATURE_NAMES.indexOf(name)
const idxRound = col('round')
const idxGapLast = col('gapToLast')
const idxGapFirst = col('gapToFirst')

export function policyScores(
  candidates: Candidates,
  balancedCoef: number[],
  s: Specialists,
  goal: Goal | 'unweighted',
): number[] {
  if (goal === 'balanced') return softmax(candidates.map(({ x }) => dot(x, balancedCoef)))
  const ref = softmax(candidates.map(({ x }) => dot(x, s.control)))
  if (goal === 'unweighted') return ref
  const cols = s.basis.map(col)
  // Score public action features and two late-match interactions. No observed/future
  // finish, game identity, rank forecast or information from another concealed hand.
  const beta = s.heads[goal]
  const f = candidates.map(({ x }) => {
    const late = Number(x[idxRound] >= 6 / 7 - 1e-6)
    const close = late * (1 - x[goal === 'avoid-last' ? idxGapLast : idxGapFirst])
    const base = cols.map((i) => x[i])
    return dot([...base, ...base.map((v) => late * v), ...base.map((v) => close * v)], beta)
  })
  const threshold = Math.max(s.support.absolute, Math.max(...ref) * s.support.relative)
  const supported = ref.map((p) => p >= threshold)
  const mass = ref.reduce((sum, p, i) => sum + (supported[i] ? p : 0), 0)
  const center = ref.reduce((sum, p, i) => sum + (supported[i] ? (p * f[i]) / mass : 0), 0)
  const moved = ref.map((p, i) =>
    supported[i]
      ? p * Math.exp(Math.max(-s.support.maxLogTilt, Math.min(s.support.maxLogTilt, f[i] - center)))
      : 0,
  )
  const sum = moved.reduce((a, b) => a + b)
  return ref.map((p, i) => (supported[i] ? (moved[i] * mass) / sum : p))
}

export const meanRank = (p: number[]) => p.reduce((v, q, k) => v + q * (k + 1), 0)

export function inspectPilot(
  view: SeatView,
  balanced: { heads: { policy: number[] } },
  s: Specialists,
  goal: Goal,
) {
  const p = learnedPosition(view)
  if (!p) return null
  const result = predictDiscards(p, balanced)
  if (!result || goal === 'balanced') return result
  const prob = policyScores(learnedFeatures(p), balanced.heads.policy, s, goal)
  return {
    ...result,
    credit: s.credit,
    objective: goal,
    actions: result.actions.map((a, i) => ({
      ...a,
      policy: prob[i],
      utility: goal === 'avoid-last' ? 1 - a.placement[3] : a.placement[0],
    })),
  }
}
