import type { SeatView } from './algorithm'
import { akaBit, knownAka, unseenFiveMask } from './aka'
import { assessDiscards, type ThreatDanger, type ThreatView } from './danger'
import type { DealInTerm } from './dealIn'
import { heuristicDefenseEvidence } from './ev'
import { tileCount, type Hand } from './hand'
import type { HououOpenContext } from './hououThreat'
import { discardOutlooks, handOutlook, type Outlook, type OutlookOptions } from './probability'
import { tenpaiSpeed } from './tenpaiSpeed'
import { shanten } from './shanten'
import { doraFromIndicator, inTileSet, type ParsedTile, type TileId } from './tiles'
import { totalRemaining, ukeire, type UkeireTile } from './ukeire'

export type EvidenceOrigin =
  'rule' | 'derived-under-assumptions' | 'heuristic-uncalibrated' | 'unknown'

export interface EvidenceNumber {
  /** Null means unavailable, not zero or necessarily safe. */
  value: number | null
  origin: EvidenceOrigin
}

export interface OffensiveEvidence {
  /** Before any opponent win, draws from publicly unaccounted copies; no calls, ron or future riichi. */
  scope: 'solo-self-draw'
  horizonOwnDraws: number
  policy: 'max-score-along-advancing-draws' | 'collapsed-approximation' | 'unavailable'
  /** The search is exact only in its smaller game, not a calibrated match forecast. */
  method: 'advance-only-tree' | 'collapsed-chain' | 'unavailable-after-riichi'
  tenpaiByHorizon: EvidenceNumber
  selfDrawWinByHorizon: EvidenceNumber
  pointsIfWin: EvidenceNumber
  /** Gross modeled payment including honba, excluding existing riichi sticks. */
  expectedGain: EvidenceNumber
}

export interface OpponentDefenseEvidence {
  seat: number
  readiness: EvidenceNumber
  /** Whether public information establishes a non-bonus yaku, not whether
   * every hidden completion is legal (furiten, context and claim still matter). */
  yakuEvidence: 'riichi' | 'visible-guaranteed' | 'unconfirmed' | 'unknown'
  riskBasis: 'yonma-empirical-shape-prior' | 'sanma-provisional-shape-prior' | 'unpriced'
  payoutBasis: 'yonma-empirical-threat-average' | 'sanma-provisional-threat-average' | 'unpriced'
  /** Model wait mass conditional on tenpai, not an empirical legal-ron frequency. */
  ronRiskIfTenpai: EvidenceNumber
  geometry: ThreatDanger
  visibleCandidateCopies: number
  openRead?: HououOpenContext
  /** Unconditional on readiness, before single-winner attribution. Model sees wait shapes
   * rather than complete hidden hands and cannot guarantee legal yaku or actual claim behavior. */
  rawRonRisk: EvidenceNumber
  attributedRonRisk: EvidenceNumber
  /** Existing heuristic severity prices a threat, not the particular discarded physical copy.
   * The estimator doesn't price a premium for the candidate being red or dora. */
  conditionalPointsLost: EvidenceNumber
  immediateExpectedLoss: EvidenceNumber
  waitHypotheses: readonly DealInTerm[] | null
}

export interface AggregateDefenseEvidence {
  /** Estimates cover only modeled opponents + rule-known zeros. */
  scope: 'all-opponents' | 'partial' | 'unavailable'
  evaluatedSeats: number[]
  unpricedSeats: number[]
  settlement: 'independent-union-proportional-single-winner'
  payoutScope: 'threat-average-not-tile-specific'
  modeledUnionRisk: EvidenceNumber
  modeledExpectedLoss: EvidenceNumber
  /** Full-table estimates unavailable if an opponent with nonzero possible risk is unpriced. */
  anyRonRisk: EvidenceNumber
  immediateExpectedLoss: EvidenceNumber
}

export interface DiscardEvidence {
  tile: ParsedTile
  /** Equivalent copies group together; a red five remains a separate candidate. */
  equivalentCopies: number
  /** Exact bonus han this physical tile contributes if used to win now: currently
   * exposed indicators (including kan dora) and aka. Not an additive premium in
   * the threat-average payout model, which already includes bonus distributions. */
  winningTileBonusHan: number
  shanten: number
  ukeire: UkeireTile[]
  ukeireCount: number
  /** Speed-first advance-only projection, independent of score-oriented offense. */
  speed: { ownDraws: number; tenpai: number }
  offense: OffensiveEvidence
  opponents: OpponentDefenseEvidence[]
  defense: AggregateDefenseEvidence
}

export interface DiscardAnalysis {
  version: 1
  ruleset: 'yonma' | 'sanma'
  model: 'heuristic'
  calibration: 'uncalibrated'
  candidates: DiscardEvidence[]
}

const unknown = (): EvidenceNumber => ({ value: null, origin: 'unknown' })
const rule = (value: number): EvidenceNumber => ({ value, origin: 'rule' })
const provisional = (value: number): EvidenceNumber => ({ value, origin: 'heuristic-uncalibrated' })
const derived = (value: number): EvidenceNumber => ({ value, origin: 'derived-under-assumptions' })

function legalVariants(view: SeatView): { tile: ParsedTile; equivalentCopies: number }[] {
  if (view.riichi) return view.drawn ? [{ tile: { ...view.drawn }, equivalentCopies: 1 }] : []
  const grouped = new Map<string, { tile: ParsedTile; equivalentCopies: number }>()
  for (const tile of view.concealed) {
    if (!inTileSet(tile.id, view.sanma) || view.forbiddenDiscards?.includes(tile.id)) continue
    const key = `${tile.id}:${Number(tile.red)}`
    const earlier = grouped.get(key)
    if (earlier) earlier.equivalentCopies++
    else grouped.set(key, { tile: { ...tile }, equivalentCopies: 1 })
  }
  return [...grouped.values()].sort(
    (a, b) => a.tile.id - b.tile.id || Number(a.tile.red) - Number(b.tile.red),
  )
}

function offense(outlook: Outlook | undefined, draws: number): OffensiveEvidence {
  return {
    scope: 'solo-self-draw',
    horizonOwnDraws: draws,
    policy: !outlook
      ? 'unavailable'
      : outlook.exact
        ? 'max-score-along-advancing-draws'
        : 'collapsed-approximation',
    method: !outlook
      ? 'unavailable-after-riichi'
      : outlook.exact
        ? 'advance-only-tree'
        : 'collapsed-chain',
    tenpaiByHorizon: outlook ? derived(outlook.soloTenpai) : unknown(),
    selfDrawWinByHorizon: outlook ? derived(outlook.soloWin) : unknown(),
    pointsIfWin:
      outlook?.score !== undefined && outlook.soloWin > 0
        ? derived(outlook.score / outlook.soloWin)
        : unknown(),
    expectedGain: outlook?.score !== undefined ? derived(outlook.score) : unknown(),
  }
}

/**
 * Analyze every legal distinct discard of one decision snapshot, with own hand and public
 * evidence only. No ranking or grading policy is applied. Synchronous pure core entry point;
 * callers should schedule expensive work off the UI thread. Never mutates the live hand or
 * returns references into it.
 */
export function analyzeDiscards(view: SeatView): DiscardAnalysis {
  const result: DiscardAnalysis = {
    version: 1,
    ruleset: view.sanma ? 'sanma' : 'yonma',
    model: 'heuristic',
    calibration: 'uncalibrated',
    candidates: [],
  }
  if (tileCount(view.hand) % 3 !== 2) return result
  const variants = legalVariants(view)
  if (!variants.length) return result
  const ids = [...new Set(variants.map(({ tile }) => tile.id))]
  const hand: Hand = { counts: view.hand.counts.slice(), melds: view.hand.melds }
  const seen = view.seen.slice()
  const draws = Math.floor(view.wallLeft / view.players.length)
  const displayedDora = view.doraIndicators.map((indicator) =>
    doraFromIndicator(indicator.id, view.sanma),
  )
  const aka = knownAka(view.concealed)
  const opts: OutlookOptions = {
    objective: 'score',
    scoring: {
      round: view.prevalentWind,
      seat: view.seatWind,
      doraIndicators: view.doraIndicators.map((tile) => tile.id),
      rules: { sanma: view.sanma, kiriageMangan: view.kiriageMangan, honba: view.match.honba },
      melds: structuredClone([...view.melds]),
      kita: view.nuki,
      knownAka: aka,
      ...(view.aka && view.melds.every((meld) => meld.kind === 'ankan')
        ? { readyUnseenAka: () => unseenFiveMask(view) }
        : {}),
    },
    candidates: ids,
  }
  // Reuse the hand caches for the ordinary plain-first path; only a red alternate
  // needs a separate root calculation. A locked riichi's real score is not the
  // solver's non-riichi leaf score, so leave the offensive outlook unavailable there.
  const outlooks = view.riichi
    ? new Map<TileId, Outlook>()
    : discardOutlooks(hand, seen, view.sanma, draws, opts)
  const defense = heuristicDefenseEvidence(view, ids)
  const threats: ThreatView[] = view.players.flatMap((player, seat) => {
    if (seat === view.seat) return []
    const declared = view.threats.find((threat) => threat.seat === seat)
    const discards = view.discardHistory
      ? view.discardHistory.filter((entry) => entry.seat === seat).map((entry) => entry.tile.id)
      : player.river.map((tile) => tile.id)
    return [{ seat, discards: declared?.discards ?? discards, passed: declared?.passed ?? [] }]
  })
  const geometry = new Map(
    assessDiscards(hand, threats, seen, view.sanma).map((entry) => [entry.tile, entry.against]),
  )
  const speedDraws = Math.min(2, draws)
  const pool = seen.reduce(
    (n, count, id) => n + (inTileSet(id, view.sanma) ? Math.max(0, 4 - count) : 0),
    0,
  )
  const speedByKind = new Map<TileId, number>()
  for (const { tile, equivalentCopies } of variants) {
    hand.counts[tile.id]--
    const improving = ukeire(hand, seen, view.sanma)
    const distance = shanten(hand)
    const width = totalRemaining(improving)
    const speed =
      speedByKind.get(tile.id) ??
      tenpaiSpeed(hand, seen, view.sanma, speedDraws, distance, width, pool)
    speedByKind.set(tile.id, speed)
    let outlook = outlooks.get(tile.id)
    if (!view.riichi && tile.red && hand.counts[tile.id] > 0) {
      outlook = handOutlook(hand, seen, view.sanma, draws, {
        ...opts,
        scoring: { ...opts.scoring!, knownAka: aka & ~akaBit(tile.id) },
      })
    }
    hand.counts[tile.id]++
    const priced = defense.get(tile.id) ?? []
    const opponents = threats.map((threat, i): OpponentDefenseEvidence => {
      const estimate = priced.find((row) => row.seat === threat.seat)
      const safety = geometry.get(tile.id)![i]
      const safe = safety.tier === 'genbutsu'
      const ready = view.players[threat.seat].riichi
      const raw = safe
        ? rule(0)
        : estimate?.modelAvailable
          ? provisional(estimate.risk.probability)
          : unknown()
      const attributed = safe
        ? rule(0)
        : estimate?.modelAvailable
          ? provisional(estimate.attributedProbability)
          : unknown()
      const payout =
        estimate &&
        estimate.risk.probability > 0 &&
        estimate.conditionalPoints !== undefined &&
        estimate.conditionalPoints > 0
          ? provisional(estimate.conditionalPoints)
          : unknown()
      const expected =
        attributed.value === 0
          ? safe
            ? rule(0)
            : provisional(0)
          : attributed.value !== null && payout.value !== null
            ? provisional(attributed.value * payout.value)
            : unknown()
      return {
        seat: threat.seat,
        readiness: ready ? rule(1) : estimate ? provisional(estimate.readiness) : unknown(),
        yakuEvidence: ready
          ? 'riichi'
          : estimate?.inferredOpen?.legalYaku === 'guaranteed' ||
              (estimate?.inferredOpen?.yakuhaiHan ?? 0) > 0
            ? 'visible-guaranteed'
            : estimate
              ? 'unconfirmed'
              : 'unknown',
        riskBasis: !estimate?.modelAvailable
          ? 'unpriced'
          : view.sanma
            ? 'sanma-provisional-shape-prior'
            : 'yonma-empirical-shape-prior',
        payoutBasis:
          payout.value === null
            ? 'unpriced'
            : view.sanma
              ? 'sanma-provisional-threat-average'
              : 'yonma-empirical-threat-average',
        ronRiskIfTenpai: safe
          ? rule(0)
          : estimate?.modelAvailable && estimate.readiness > 0
            ? provisional(Math.min(1, estimate.risk.probability / estimate.readiness))
            : unknown(),
        geometry: safety,
        visibleCandidateCopies: seen[tile.id],
        ...(estimate?.inferredOpen ? { openRead: structuredClone(estimate.inferredOpen) } : {}),
        rawRonRisk: raw,
        attributedRonRisk: attributed,
        conditionalPointsLost: payout,
        immediateExpectedLoss: expected,
        waitHypotheses: estimate ? structuredClone(estimate.risk.terms) : null,
      }
    })
    const evaluated = opponents.filter((row) => row.attributedRonRisk.value !== null)
    const unpriced = opponents.filter((row) => row.attributedRonRisk.value === null)
    const scope = !unpriced.length ? 'all-opponents' : evaluated.length ? 'partial' : 'unavailable'
    const union = !opponents.length
      ? rule(0)
      : evaluated.length
        ? evaluated.every((row) => row.rawRonRisk.origin === 'rule')
          ? rule(0)
          : provisional(evaluated.reduce((sum, row) => sum + row.attributedRonRisk.value!, 0))
        : unknown()
    const loss = !opponents.length
      ? rule(0)
      : evaluated.length && evaluated.every((row) => row.immediateExpectedLoss.value !== null)
        ? union.origin === 'rule'
          ? rule(0)
          : provisional(evaluated.reduce((sum, row) => sum + row.immediateExpectedLoss.value!, 0))
        : unknown()
    result.candidates.push({
      speed: { ownDraws: speedDraws, tenpai: speed },
      tile,
      equivalentCopies,
      winningTileBonusHan: Number(tile.red) + displayedDora.filter((id) => id === tile.id).length,
      shanten: distance,
      ukeire: improving,
      ukeireCount: totalRemaining(improving),
      offense: offense(outlook, draws),
      opponents,
      defense: {
        scope,
        evaluatedSeats: evaluated.map((row) => row.seat),
        unpricedSeats: unpriced.map((row) => row.seat),
        settlement: 'independent-union-proportional-single-winner',
        payoutScope: 'threat-average-not-tile-specific',
        modeledUnionRisk: union,
        modeledExpectedLoss: loss,
        anyRonRisk: scope === 'all-opponents' ? union : unknown(),
        immediateExpectedLoss: scope === 'all-opponents' ? loss : unknown(),
      },
    })
  }
  return result
}

/** Owned, structured-clone-safe public snapshot. Create once at the decision boundary,
 * never reuse a mutable live SeatView for asynchronous work. */
export interface DiscardAnalysisSnapshot {
  readonly version: 1
  readonly view: SeatView
}

/**
 * Explicitly project the allowed fields; do not spread a RoundState, player states
 * or an extended view into a worker message. Getters on SeatView are evaluated here,
 * while the decision is current. Every array/object is independently owned.
 */
export function captureDiscardAnalysis(view: SeatView): DiscardAnalysisSnapshot {
  const tile = ({ id, red }: ParsedTile): ParsedTile => ({ id, red })
  const riverTile = ({ id, red, tsumogiri, riichi, win }: import('./tiles').RiverTile) => ({
    id,
    red,
    tsumogiri,
    riichi,
    win,
  })
  const meld = ({ kind, tiles }: import('./agari').Meld) => ({ kind, tiles: tiles.map(tile) })
  const match = view.match
  return {
    version: 1,
    view: {
      seat: view.seat,
      hand: { counts: view.hand.counts.slice(), melds: view.hand.melds },
      concealed: view.concealed.map(tile),
      drawn: view.drawn ? tile(view.drawn) : undefined,
      melds: view.melds.map(meld),
      river: view.river.map(riverTile),
      riichi: view.riichi,
      riichiEnabled: view.riichiEnabled,
      declarationDiscard: view.declarationDiscard,
      pendingRedFive: view.pendingRedFive,
      fourWindsDiscard: view.fourWindsDiscard,
      nuki: view.nuki,
      players: view.players.map((p) => ({
        river: p.river.map(riverTile),
        melds: p.melds.map(meld),
        riichi: p.riichi,
        nuki: p.nuki,
      })),
      discardHistory: view.discardHistory?.map(({ seat, tile }) => ({
        seat,
        tile: riverTile(tile),
      })),
      preCallShanten: view.preCallShanten,
      prevalentWind: view.prevalentWind,
      seatWind: view.seatWind,
      dealer: view.dealer,
      turn: view.turn,
      wallLeft: view.wallLeft,
      doraIndicators: view.doraIndicators.map(tile),
      sanma: view.sanma,
      kiriageMangan: view.kiriageMangan,
      aka: view.aka,
      calledKan: view.calledKan,
      noKuikae: view.noKuikae,
      forbiddenDiscards: view.forbiddenDiscards?.slice(),
      match: {
        prevalentWind: match.prevalentWind,
        round: match.round,
        honba: match.honba,
        dealerRepeat: match.dealerRepeat,
        dealer: match.dealer,
        riichiSticks: match.riichiSticks,
        points: match.points.slice(),
        ...(match.pao && { pao: true }),
      },
      format: view.format,
      ev: { model: 'houou', objective: 'points' },
      seen: view.seen.slice(),
      threats: view.threats.map(({ seat, discards, passed, riichiTurn }) => ({
        seat,
        discards: discards.slice(),
        passed: passed.slice(),
        riichiTurn,
      })),
      furiten: view.furiten,
    },
  }
}

export function analyzeDiscardSnapshot(snapshot: DiscardAnalysisSnapshot): DiscardAnalysis {
  if (snapshot.version !== 1) throw new Error('Unsupported discard analysis snapshot')
  return analyzeDiscards(snapshot.view)
}
