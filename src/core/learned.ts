import type { SeatView } from './algorithm'
import {
  FEATURE_NAMES,
  learnedFeatures,
  learnedPosition,
  type LearnedPosition,
} from './learnedFeatures'

const utilities = {
  balanced: [-1, -2, -3, -4],
  'avoid-last': [1, 1, 1, 0],
  'play-for-first': [1, 0, 0, 0],
}

type Objective = keyof typeof utilities
interface Artifact {
  format: string
  objective: Objective
  credit: string
  features: string[]
  utility: number[]
  heads: {
    policy: number[]
    eligible: number[][]
    transition: number[][]
    loss: number[]
    speed: number[][]
    method: number[][]
    gain: number[]
    survivalNet: number[]
    placement: number[][]
  }
}

function valid(input: unknown): input is Artifact {
  const m = input as Artifact
  const d = FEATURE_NAMES.length + 1
  const vector = (v: number[], n: number) =>
    Array.isArray(v) && v.length === n && v.every((x) => Number.isFinite(x) && Math.abs(x) < 1e7)
  const matrix = (v: number[][], n: number, width = d) =>
    Array.isArray(v) && v.length === n && v.every((row) => vector(row, width))
  if (
    m?.format !== 'riichilab-discard-v1' ||
    typeof m.credit !== 'string' ||
    !Object.hasOwn(utilities, m.objective) ||
    !vector(m.utility, 4) ||
    !m.utility.every((u, i) => u === utilities[m.objective][i]) ||
    !Array.isArray(m.features) ||
    m.features.length !== d - 1 ||
    !m.features.every((name, i) => name === FEATURE_NAMES[i])
  )
    return false
  const h = m.heads
  return (
    !!h &&
    vector(h.policy, d - 1) &&
    matrix(h.eligible, 8) &&
    matrix(h.transition, 8, 8) &&
    h.transition.every(
      (row, mask) =>
        Math.abs(1 - row.reduce((a, b) => a + b, 0)) < 1e-7 &&
        row.every((p, paid) => p >= 0 && (!p || (paid !== 7 && !(paid & ~mask)))),
    ) &&
    vector(h.loss, d + 3) &&
    matrix(h.speed, 2) &&
    matrix(h.method, 3) &&
    vector(h.gain, d) &&
    vector(h.survivalNet, d) &&
    matrix(h.placement, 4)
  )
}

function dot(x: number[], weights: number[]) {
  return x.reduce((v, n, i) => v + n * weights[i], 0)
}

function softmax(values: number[]) {
  const max = Math.max(...values)
  const exp = values.map((v) => Math.exp(v - max))
  const sum = exp.reduce((a, b) => a + b)
  return exp.map((v) => v / sum)
}

const marginal = (prob: number[], bit: number) =>
  prob.reduce((sum, p, mask) => sum + (mask & (1 << bit) ? p : 0), 0)

/** Explicitly public schema shared by the replay bridge and the native adapter.
 * Scores are associations under source play. No hidden-state labels enter this path.
 */
export function predictDiscards(p: LearnedPosition, artifact: unknown) {
  if (!valid(artifact) || !p.legal.length) return null
  const { heads: h, utility, credit, objective } = artifact
  const candidates = learnedFeatures(p)
  const policy = softmax(candidates.map(({ x }) => dot(x, h.policy)))
  const actions = candidates.map(({ tile, shanten, ukeire, x, safe }, index) => {
    const z = [1, ...x]
    const classify = (rows: number[][]) => softmax(rows.map((row) => dot(z, row)))
    const forbidden = safe.reduce((mask, flag, i) => mask | (Number(flag) << i), 0)
    const eligibility = softmax(
      h.eligible.map((row, mask) => (mask & forbidden ? -Infinity : dot(z, row))),
    )
    const paid = eligibility.map((_, k) =>
      eligibility.reduce((s, prob, m) => s + prob * h.transition[m][k], 0),
    )
    const dealIn = paid.slice(1).reduce((a, b) => a + b)
    const survive = 1 - dealIn
    const opponents = safe.map((genbutsu, i) => {
      const probability = marginal(paid, i)
      return {
        seat: (p.seat + i + 1) % 4,
        genbutsu,
        ready: null,
        eligible: marginal(eligibility, i),
        dealIn: probability,
        loss: probability > 0 ? Math.max(100, dot(z, h.loss) + h.loss[z.length + i]) : null,
      }
    })
    const immediateLoss = opponents.reduce((s, o) => s + o.dealIn * (o.loss ?? 0), 0)
    const future = p.wallLeft > 0 ? survive : 0
    const [, tsumo, ron] = classify(h.method)
    const win = future * (tsumo + ron)
    const winGain = win > 0 ? Math.max(100, dot(z, h.gain)) : null
    const placement = classify(h.placement)
    return {
      tile,
      shanten,
      ukeire,
      policy: policy[index],
      paidMasks: paid,
      speed: shanten === 0 ? 1 : future * classify(h.speed)[1],
      win,
      tsumo: future * tsumo,
      ron: future * ron,
      winGain,
      grossWinPoints: win * (winGain ?? 0),
      eligible: 1 - eligibility[0],
      dealIn,
      loss: dealIn > 0 ? immediateLoss / dealIn : null,
      immediateLoss,
      opponents,
      net: survive * dot(z, h.survivalNet) - immediateLoss,
      placement,
      utility: dot(placement, utility),
      interval: null,
    }
  })
  return { credit, objective, calibration: 'experimental' as const, actions }
}

export function inspectBalanced(view: SeatView, artifact: unknown) {
  const p = learnedPosition(view)
  const result = p && predictDiscards(p, artifact)
  return result?.objective === 'balanced' ? result : null
}
