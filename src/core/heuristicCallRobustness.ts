import { SHADOW_RELEASE, type HeuristicShadow } from './heuristicShadow'
import type { YakulessClaimReport } from './heuristicYakulessCall'

type Interval = { low: number; high: number }
type Shadow = Extract<HeuristicShadow, { supported: true }>
type Event = Shadow['scenarios'][keyof typeof SHADOW_RELEASE][number]
type Supported = Extract<YakulessClaimReport, { supported: true }>
type Causes = 'opponent-tsumo' | 'unpriced-ron' | 'either'

/** Stress assumptions, not inferred probabilities or global payout bounds. The fraction is
 * a cap on mass that can be reassigned, conditional on reaching an eligible phase. A
 * replacement finish may take any caller utility in placement units in this interval. */
export interface TerminalStress {
  cause: Causes
  fraction: number
  payoff: Interval
}

export interface BoundedPath {
  probability: number
  payoff: Interval
  eligible: boolean
}

/** Tight envelope for this deliberately adversarial replacement problem. Remove mass from
 * the worst donor first; preserving all other priced outcomes avoids appending a second
 * terminal payoff to the same path. Correlation with the donor is not assumed away. */
export function boundReplacedMass(paths: readonly BoundedPath[], stress: TerminalStress) {
  if (
    !Number.isFinite(stress.fraction) ||
    stress.fraction < 0 ||
    stress.fraction > 1 ||
    !Number.isFinite(stress.payoff.low) ||
    !Number.isFinite(stress.payoff.high) ||
    stress.payoff.low > stress.payoff.high
  ) {
    throw new RangeError('invalid terminal stress assumptions')
  }
  const eligible = paths.filter((path) => path.eligible)
  const exposedMass = eligible.reduce((sum, path) => sum + path.probability, 0)
  const budget = exposedMass * stress.fraction
  const shift = (change: (path: BoundedPath) => number): number => {
    let left = budget
    let total = 0
    const donors = eligible
      .map((path) => ({ gain: change(path), probability: path.probability }))
      .sort((a, b) => b.gain - a.gain)
    for (const { gain, probability } of donors) {
      if (gain <= 0 || left <= 0) break
      const reassigned = Math.min(left, probability)
      total += gain * reassigned
      left -= reassigned
    }
    return total
  }
  const base = paths.reduce(
    ({ low, high }, { probability, payoff }) => ({
      low: low + probability * payoff.low,
      high: high + probability * payoff.high,
    }),
    { low: 0, high: 0 },
  )
  return {
    exposedMass,
    budget,
    low: base.low - shift(({ payoff }) => payoff.low - stress.payoff.low),
    high: base.high + shift(({ payoff }) => stress.payoff.high - payoff.high),
  }
}

function eligibleAfter(shadow: Shadow, actor: number, cause: Causes, event: Event): boolean {
  const firstOpponentDraw = shadow.clock.find(
    ({ phase, seat }) => phase === 'draw' && seat !== actor,
  )
  const otherTsumo = firstOpponentDraw !== undefined && event.step >= firstOpponentDraw.step

  // No extra ron on the original offer is considered: both lines already condition on
  // surviving that contest. The post-call cut is a new offer at step zero. A missed final
  // self-draw owes a throw, but a legal own tsumo ends before any ron on that same step.
  const firstCut = shadow.clock.find(({ phase }) => phase === 'owed-discard')
  const firstNewDiscard = Math.min(firstCut?.step ?? Infinity, firstOpponentDraw?.step ?? Infinity)
  const otherRon =
    firstNewDiscard < event.step || (firstNewDiscard === event.step && event.kind !== 'own-tsumo')
  return cause === 'opponent-tsumo'
    ? otherTsumo
    : cause === 'unpriced-ron'
      ? otherRon
      : otherTsumo || otherRon
}

function stressedBranch(
  branch: Supported['pass'],
  actor: number,
  exhaustive: Supported['exhaustivePlacement'],
  stress: TerminalStress,
) {
  const releases = Object.keys(SHADOW_RELEASE) as (keyof typeof SHADOW_RELEASE)[]
  return branch.outcomes.flatMap(({ shadow, bounds }) =>
    releases.map((release) => ({
      release,
      policy: shadow.finalDiscardPolicy ?? null,
      original: bounds[release],
      stressed: boundReplacedMass(
        shadow.scenarios[release].map((event) => ({
          probability: event.probability,
          eligible: eligibleAfter(shadow, actor, stress.cause, event),
          payoff:
            'placementDelta' in event
              ? { low: event.placementDelta, high: event.placementDelta }
              : exhaustive[event.ownTenpai ? 'tenpai' : 'noten'],
        })),
        stress,
      ),
    })),
  )
}

/** Research only. The original gap is the smallest net relative error that can erase
 * a strict separation across the matched scenarios. Newly stressed ranges must still
 * separate under every scenario or abstain. None of this estimates the omitted policy. */
export function auditYakulessCallRobustness(report: Supported, stress: TerminalStress) {
  const pass = stressedBranch(report.pass, report.seat, report.exhaustivePlacement, stress)
  return {
    stress,
    pass,
    cuts: report.cuts.map((cut) => {
      const call = stressedBranch(cut, report.seat, report.exhaustivePlacement, stress)
      const margin = (field: 'original' | 'stressed', first: typeof call, second: typeof pass) =>
        Math.min(...first.map((scenario, i) => scenario[field].low - second[i][field].high))
      const callRemaining = margin('stressed', call, pass)
      const passRemaining = margin('stressed', pass, call)
      return {
        call: cut.call,
        discard: cut.discard,
        baselineAdverseError:
          cut.comparison === 'abstain'
            ? 0
            : Math.max(
                0,
                margin(
                  'original',
                  ...(cut.comparison === 'call-over-pass'
                    ? ([call, pass] as const)
                    : ([pass, call] as const)),
                ),
              ),
        comparison:
          callRemaining > 1e-9
            ? ('call-over-pass' as const)
            : passRemaining > 1e-9
              ? ('pass-over-call' as const)
              : ('abstain' as const),
        scenarios: call,
      }
    }),
  }
}
