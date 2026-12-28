import type { SeatView } from './algorithm'
import { akaLostOnDiscard, akaBit, knownAka, unseenFiveMask } from './aka'
import { competingClosedRoutes, ordinaryProjection } from './closedRoutes'
import { assessDiscards, type ThreatDanger, type ThreatView } from './danger'
import type { DealInTerm } from './dealIn'
import {
  conditionalDiscardLoss,
  priorityRonShares,
  type ConditionalLossScenario,
} from './discardLoss'
import { heuristicDefenseEvidence, rankDiscards } from './ev'
import { EV_MODELS } from './evModel'
import { tileCount, type Hand } from './hand'
import type { HououOpenContext } from './hououThreat'
import {
  initialDiscardScenario,
  readyDrawDistribution,
  type InitialDiscardScenario,
} from './offenseScenario'
import {
  DEFAULT_EXACT_MAX_SHANTEN,
  discardOutlooks,
  handOutlook,
  type Outlook,
  type OutlookOptions,
} from './probability'
import { tenpaiSpeed } from './tenpaiSpeed'
import { shanten, standardShanten } from './shanten'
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
  /** Conditional-model treatment of the immediate competing event; not a
   * calibrated round-winning probability or joint forecast. */
  initialDiscardScenario: InitialDiscardScenario
  /** Independent ordinary-hand-only continuation. Its probabilities are not
   * added to the minimum-shanten estimate; no winning leaf is priced. */
  ordinaryAlternative?: {
    shanten: number
    /** All cuts use the same goal, one ordinary step below the pre-discard hand. */
    targetShanten: number
    twoDrawProgress: EvidenceNumber
    /** Also used to recheck specific tied pushes. Raw per-cut scores remain advance-only. */
    withExchanges: { tenpaiByHorizon: EvidenceNumber; selfDrawWinByHorizon: EvidenceNumber }
    tenpaiByHorizon: EvidenceNumber
    selfDrawWinByHorizon: EvidenceNumber
  }
}

export interface OpponentDefenseEvidence {
  seat: number
  readiness: EvidenceNumber
  /** Whether public information establishes a non-bonus yaku, not whether
   * every hidden completion is legal (furiten, context and claim still matter). */
  yakuEvidence: 'riichi' | 'visible-guaranteed' | 'unconfirmed' | 'unknown'
  riskBasis: 'yonma-empirical-shape-prior' | 'sanma-provisional-shape-prior' | 'unpriced'
  payoutBasis:
    | 'yonma-empirical-threat-average'
    | 'sanma-provisional-threat-average'
    | 'candidate-conditioned-completions'
    | 'unpriced'
  /** Model wait mass conditional on tenpai, not an empirical legal-ron frequency. */
  ronRiskIfTenpai: EvidenceNumber
  geometry: ThreatDanger
  visibleCandidateCopies: number
  openRead?: HououOpenContext
  /** Unconditional on readiness, before single-winner attribution. Model sees wait shapes
   * rather than complete hidden hands and cannot guarantee legal yaku or actual claim behavior. */
  rawRonRisk: EvidenceNumber
  /** Shape prior adjusted by legal-yaku eligibility in the completion scenario.
   * Still uncalibrated, not an observed claim frequency. */
  modeledLegalRonRisk: EvidenceNumber
  legalRiskBasis: 'public-zero' | 'completion-scenario' | 'wait-prior-fallback' | 'unpriced'
  /** With missing opponents, attribution conditions on the priced subset. */
  attributionScope: 'all-opponents-modeled' | 'priced-opponents-only' | 'unpriced'
  attributedRonRisk: EvidenceNumber
  /** Candidate-specific, conditional on legal priced completions; explicitly
   * falls back to the old threat price only when there is insufficient support. */
  conditionalPointsLost: EvidenceNumber
  immediateExpectedLoss: EvidenceNumber
  /** Independent reference, not added to the candidate-specific score. */
  threatAveragePointsLost: EvidenceNumber
  completionScenario: ConditionalLossScenario | null
  waitHypotheses: readonly DealInTerm[] | null
}

export interface AggregateDefenseEvidence {
  /** Estimates cover only modeled opponents + rule-known zeros. */
  scope: 'all-opponents' | 'partial' | 'unavailable'
  evaluatedSeats: number[]
  unpricedSeats: number[]
  settlement:
    | 'independent-union-proportional-single-winner' // historical Stage 3
    | 'independent-seat-order-first-ron'
  payoutScope:
    | 'threat-average-not-tile-specific'
    | 'candidate-conditioned-completions'
    | 'mixed-candidate-and-threat-average'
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
   * exposed indicators (including kan dora) and aka. Included by the scorer in
   * the candidate scenario; never add it to an already-priced payout. */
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
  /** Optional Match inspector order. Exhaustive points push, not gross solo gain or live placement. */
  matchPushScores?: { tile: ParsedTile; ev: number }[]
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

function offense(
  outlook: Outlook | undefined,
  draws: number,
  scenario: InitialDiscardScenario,
): OffensiveEvidence {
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
    initialDiscardScenario: scenario,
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
  const ordinaryByKind = new Map<TileId, NonNullable<OffensiveEvidence['ordinaryAlternative']>>()
  const routeCompetition =
    !view.riichi && competingClosedRoutes(hand, view.sanma, draws, DEFAULT_EXACT_MAX_SHANTEN)
  const targetShanten = routeCompetition ? standardShanten(hand) - 1 : undefined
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
    if (targetShanten !== undefined && !ordinaryByKind.has(tile.id)) {
      const {
        baseline: ordinary,
        outlook: withExchanges,
        twoDrawProgress,
      } = ordinaryProjection(hand, seen, draws, targetShanten)
      ordinaryByKind.set(tile.id, {
        shanten: standardShanten(hand),
        targetShanten,
        twoDrawProgress: twoDrawProgress === null ? unknown() : derived(twoDrawProgress),
        withExchanges: {
          tenpaiByHorizon: derived(withExchanges.soloTenpai),
          selfDrawWinByHorizon: derived(withExchanges.soloWin),
        },
        tenpaiByHorizon: derived(ordinary.soloTenpai),
        selfDrawWinByHorizon: derived(ordinary.soloWin),
      })
    }
    hand.counts[tile.id]++
    const priced = defense.get(tile.id) ?? []
    const opponents = threats.map((threat, i): OpponentDefenseEvidence => {
      const estimate = priced.find((row) => row.seat === threat.seat)
      const safety = geometry.get(tile.id)![i]
      const safe = safety.tier === 'genbutsu'
      const player = view.players[threat.seat]
      const ready = player.riichi
      const raw = safe
        ? rule(0)
        : estimate?.modelAvailable
          ? provisional(estimate.risk.probability)
          : unknown()
      const reference =
        estimate &&
        estimate.risk.probability > 0 &&
        estimate.conditionalPoints !== undefined &&
        estimate.conditionalPoints > 0
          ? provisional(estimate.conditionalPoints)
          : unknown()
      const scenario =
        !safe &&
        (player.melds.length === 4 || (estimate?.modelAvailable && estimate.risk.probability > 0))
          ? conditionalDiscardLoss(
              view,
              threat.seat,
              tile,
              estimate?.risk.terms ?? [],
              estimate?.inferredOpen,
            )
          : null
      const scenarioShare = scenario?.legalShare
      const legalRisk =
        scenario?.method === 'exact-four-fixed-melds' && scenarioShare === 0
          ? rule(0)
          : raw.value === null || raw.value === 0
            ? raw
            : scenarioShare !== null && scenarioShare !== undefined
              ? provisional(raw.value * scenarioShare)
              : ready ||
                  estimate?.inferredOpen?.legalYaku === 'guaranteed' ||
                  (estimate?.inferredOpen?.yakuhaiHan ?? 0) > 0
                ? raw
                : unknown()
      const candidatePayout =
        scenario?.meanPoints !== null && scenario?.meanPoints !== undefined
          ? provisional(scenario.meanPoints)
          : null
      // A legal outcome with unresolved liability cannot safely use a full-payer
      // threat average. Otherwise sparse evidence may explicitly retain the
      // existing point reference instead of inventing a candidate premium.
      const payout =
        candidatePayout ?? (scenario && scenario.legal > scenario.priced ? unknown() : reference)
      const attributed = unknown()
      const expected = unknown()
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
          payout.value === null || legalRisk.value === 0
            ? 'unpriced'
            : candidatePayout
              ? 'candidate-conditioned-completions'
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
        modeledLegalRonRisk: legalRisk,
        legalRiskBasis:
          legalRisk.value === null
            ? 'unpriced'
            : legalRisk.origin === 'rule'
              ? 'public-zero'
              : scenarioShare !== null && scenarioShare !== undefined
                ? 'completion-scenario'
                : 'wait-prior-fallback',
        attributionScope: 'unpriced',
        attributedRonRisk: attributed,
        conditionalPointsLost: legalRisk.value === 0 ? unknown() : payout,
        immediateExpectedLoss: expected,
        threatAveragePointsLost: reference,
        completionScenario: scenario,
        waitHypotheses: estimate ? structuredClone(estimate.risk.terms) : null,
      }
    })
    // The native engine settles the first accepted ron in seat order. We
    // assume eligible wins are claimed and seats independent; neither is learned.
    const shares = priorityRonShares(
      view.seat,
      view.players.length,
      opponents.map((row) => ({ seat: row.seat, risk: row.modeledLegalRonRisk.value })),
    )
    const allPriced = opponents.every((row) => row.modeledLegalRonRisk.value !== null)
    for (const row of opponents) {
      const share = shares.get(row.seat)
      if (share === undefined) continue
      row.attributionScope = allPriced ? 'all-opponents-modeled' : 'priced-opponents-only'
      row.attributedRonRisk =
        row.modeledLegalRonRisk.origin === 'rule' ? rule(share) : provisional(share)
      row.immediateExpectedLoss =
        row.attributedRonRisk.value === 0
          ? row.attributedRonRisk.origin === 'rule'
            ? rule(0)
            : provisional(0)
          : row.conditionalPointsLost.value === null
            ? unknown()
            : provisional(share * row.conditionalPointsLost.value)
    }
    const evaluated = opponents.filter((row) => row.attributedRonRisk.value !== null)
    const unpriced = opponents.filter((row) => row.attributedRonRisk.value === null)
    const scope = !unpriced.length ? 'all-opponents' : evaluated.length ? 'partial' : 'unavailable'
    const union = !opponents.length
      ? rule(0)
      : evaluated.length
        ? evaluated.every((row) => row.modeledLegalRonRisk.origin === 'rule')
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
      offense: {
        ...offense(
          outlook,
          draws,
          initialDiscardScenario({
            scope:
              scope === 'all-opponents'
                ? 'all-opponents-modeled'
                : scope === 'partial'
                  ? 'priced-opponents-only'
                  : 'unavailable',
            draws,
            dealIn: union.value,
            soloWin: outlook?.soloWin ?? null,
            soloGain: outlook?.score ?? null,
            soloExact: outlook?.exact ?? false,
            ready: distance === 0 ? readyDrawDistribution(view, tile, improving, draws) : null,
          }),
        ),
        ...(ordinaryByKind.has(tile.id)
          ? { ordinaryAlternative: ordinaryByKind.get(tile.id)! }
          : {}),
      },
      opponents,
      defense: {
        scope,
        evaluatedSeats: evaluated.map((row) => row.seat),
        unpricedSeats: unpriced.map((row) => row.seat),
        settlement: 'independent-seat-order-first-ron',
        payoutScope: opponents.some(
          (row) => row.payoutBasis === 'candidate-conditioned-completions',
        )
          ? opponents.some((row) => row.payoutBasis.endsWith('threat-average'))
            ? 'mixed-candidate-and-threat-average'
            : 'candidate-conditioned-completions'
          : 'threat-average-not-tile-specific',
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
        doubleRiichi: p.doubleRiichi,
        ippatsu: p.ippatsu,
        paoLiability: p.paoLiability ? { ...p.paoLiability } : p.paoLiability,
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

export function analyzeDiscardSnapshot(
  snapshot: DiscardAnalysisSnapshot,
  includeMatchPush = false,
): DiscardAnalysis {
  if (snapshot.version !== 1) throw new Error('Unsupported discard analysis snapshot')
  const { view } = snapshot
  const analysis = analyzeDiscards(view)
  if (
    includeMatchPush &&
    analysis.candidates.length &&
    EV_MODELS.houou.unsupported(view.sanma) === null
  ) {
    const aka = knownAka(view.concealed)
    // Same exhaustive points what-if as Match review, only when the inspector asks. Work entirely
    // from the frozen public snapshot. The kind-level policy spends a plain copy before red.
    analysis.matchPushScores = rankDiscards(view, {
      model: EV_MODELS.houou,
      objective: 'points',
      exhaustive: true,
    }).map(({ tile, ev }) => ({
      tile: { id: tile, red: akaLostOnDiscard(view.hand, aka, tile) },
      ev,
    }))
  }
  return analysis
}
