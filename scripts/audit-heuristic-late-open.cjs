// Native, decision-weighted public-information audit. No human-log fit.
// node scripts/audit-heuristic-late-open.cjs [rounds=512]
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { createJiti } = require('jiti')
const jiti = createJiti(__filename, { fsCache: false })
const load = (name) => jiti(resolve(__dirname, '../src/core', name + '.ts'))
const { createMatch } = load('match')
const { playRound, seatView, claimOptions } = load('round')
const { replayTo } = load('table')
const { inferHououThreats, hououOpenRisk } = load('hououThreat')
const { conditionalDiscardLoss } = load('discardLoss')
const { openRowEvidence } = load('reviewOpenRow')
const { shanten } = load('shanten')
const { waits, isFuriten } = load('policy')
const { scoreHand } = load('score')
const { tileCode, HONOR, suitOf } = load('tiles')

const rounds = Number(process.argv[2] ?? 512)
assert(Number.isInteger(rounds) && rounds > 0)
const rules = {
  aka: true,
  sanma: false,
  kiriageMangan: false,
  format: 'hanchan',
  calls: true,
  riichi: true,
  wins: true,
  calledKan: true,
  noKuikae: true,
}
const namespace = 'late-open-pr-holdout-v1'
const totals = {
  rounds,
  qualifyingRounds: 0,
  boards: 0,
  observations: 0,
  ready: 0,
  furiten: 0,
  liveLegalReady: 0,
  legalCandidateBoards: 0,
  cuts: 0,
  actualCutRon: 0,
  legalRon: 0,
  legalRonPoints: 0,
  publicZeroRon: 0,
  shapeZeroRon: 0,
  riskSum: 0,
  brierSum: 0,
  fullFlushRiskSum: 0,
  fullFlushBrierSum: 0,
  noFlushRiskSum: 0,
  noFlushBrierSum: 0,
  candidateScenario: {
    positive: 0,
    legalShareKnown: 0,
    legalPointsKnown: 0,
    legalRonWithPoints: 0,
    modelPayoutSum: 0,
    actualPayoutSum: 0,
    absolutePayoutError: 0,
  },
}
for (let i = 0; i < rounds; i++) {
  const match = createMatch(false, { dealer: i % 4, honba: i % 2 })
  const options = {
    ...rules,
    match,
    algorithms: Array.from({ length: 4 }, (_, seat) =>
      i % 2 && seat === i % 4 ? 'defense' : 'efficiency',
    ),
  }
  const seed = namespace + '-' + i
  const { state } = playRound(seed, 4, options)
  const recording = { match, wall: state.wall, log: state.log }
  // A cheap public prefilter: not enough completed discards by the opponent or
  // no open call. The reconstructed SeatView is the final gate.
  const discards = [0, 0, 0, 0],
    calls = [0, 0, 0, 0],
    declared = [false, false, false, false]
  let contributed = false
  for (const [at, event] of recording.log.entries()) {
    if (event.kind === 'call') calls[event.seat]++
    if (event.kind !== 'discard') continue
    const actor = event.seat
    const possible = discards.some(
      (n, s) => s !== actor && n >= 13 && calls[s] === 1 && !declared[s],
    )
    discards[actor]++
    declared[actor] ||= event.riichi
    if (!possible) continue
    const core = replayTo(recording, rules, at)
    assert.equal(core.round.seat, actor)
    assert.equal(core.round.log.length, at)
    assert(!core.round.ended && core.round.claim?.kind !== 'discard')
    const view = seatView(core.round, core.options, actor)
    const candidates = [
      ...new Map(
        view.concealed
          .filter((tile) => !view.forbiddenDiscards?.includes(tile.id))
          .map((tile) => [tileCode(tile.id, tile.red), tile]),
      ).values(),
    ]
    const newReads = inferHououThreats(view).filter((t) => t.open.openMelds === 1)
    if (newReads.length) totals.boards++
    for (const threat of newReads) {
      const seat = threat.view.seat
      assert.equal(openRowEvidence(view, seat).row, 3)
      const raw = hououOpenRisk(threat, view.seen, true)
      // Compare the weaker one-set flush cue with the old multi-set formula
      // and with no cue at all, holding all other inputs fixed.
      const flush = threat.open.flush
      let originalFlush
      if (flush) {
        const p = view.players[seat]
        const suit = flush.suit
        const numbered = threat.view.discards.filter((id) => id < HONOR)
        const same = numbered.filter((id) => suitOf(id) === suit).length
        const other = numbered.length - same
        const groups = p.melds.filter((m) => suitOf(m.tiles[0].id) === suit).length
        originalFlush = {
          ...flush,
          confidence: Math.min(0.9, 0.35 + 0.12 * groups + (0.24 * (other - 2 * same)) / other),
        }
      }
      const full = hououOpenRisk(
        { ...threat, open: { ...threat.open, flush: originalFlush } },
        view.seen,
        true,
      )
      const none = hououOpenRisk(
        { ...threat, open: { ...threat.open, flush: undefined } },
        view.seen,
        true,
      )
      const priced = candidates.map((tile) => {
        const risk = raw[tile.id].probability
        return {
          tile,
          risk,
          full: full[tile.id].probability,
          none: none[tile.id].probability,
          // Use a fixed seed-defined subset, not the eventual result, for the
          // more expensive hypothetical legal-completion diagnostic.
          scenario:
            i % 8 === 3 && risk > 0
              ? conditionalDiscardLoss(view, seat, tile, raw[tile.id].terms, threat.open)
              : null,
        }
      })
      // Only after all public predictions: access the offline ground truth.
      const p = core.round.players[seat]
      const ready = shanten(p.hand) === 0
      const winningKinds = ready ? waits(p.hand, false) : []
      const furiten = ready && (p.missedWin || isFuriten(winningKinds, seat, core.round.discards))
      const canRon = (tile) =>
        claimOptions(
          core.round,
          { ...core.options, claims: true, calls: false },
          seat,
          tile,
          actor,
        ).some((claim) => claim.kind === 'ron')
      const liveReady = winningKinds.some(
        (id) => core.round.visible[id] + p.hand.counts[id] < 4 && canRon({ id, red: false }),
      )
      contributed = true
      totals.observations++
      totals.ready += Number(ready)
      totals.furiten += Number(furiten)
      totals.liveLegalReady += Number(liveReady)
      totals.actualCutRon += Number(canRon(event.tile))
      let legalCandidate = false
      for (const { tile, risk, full, none, scenario } of priced) {
        const legal = canRon(tile)
        legalCandidate ||= legal
        const y = Number(legal)
        totals.cuts++
        totals.legalRon += y
        totals.riskSum += risk
        totals.brierSum += (risk - y) ** 2
        totals.fullFlushRiskSum += full
        totals.fullFlushBrierSum += (full - y) ** 2
        totals.noFlushRiskSum += none
        totals.noFlushBrierSum += (none - y) ** 2
        totals.publicZeroRon += Number(legal && threat.view.discards.includes(tile.id))
        totals.shapeZeroRon += Number(legal && risk === 0)
        let points = 0
        if (legal) {
          const score = scoreHand({
            concealed: [...p.concealed, tile],
            melds: p.melds,
            doraIndicators: core.round.doraIndicators.map((t) => t.id),
            uraIndicators: [],
            kita: p.nuki.length,
            rules: { sanma: false, kiriageMangan: false, honba: core.round.match.honba },
            ctx: {
              round: core.round.match.prevalentWind,
              seat: HONOR + ((seat - core.round.match.dealer + 4) % 4),
              winTile: tile.id,
              tsumo: false,
              riichi: false,
              doubleRiichi: false,
              ippatsu: false,
              houtei: core.round.liveWall.length === 0,
              haitei: false,
              rinshan: false,
              chankan: false,
            },
          })
          assert(score)
          points = score.payments.main
          totals.legalRonPoints += points
        }
        if (scenario) {
          const s = totals.candidateScenario
          s.positive++
          s.legalShareKnown += Number(scenario.legalShare !== null)
          s.legalPointsKnown += Number(scenario.meanPoints !== null)
          if (legal && scenario.meanPoints !== null) {
            s.legalRonWithPoints++
            s.modelPayoutSum += scenario.meanPoints
            s.actualPayoutSum += points
            s.absolutePayoutError += Math.abs(scenario.meanPoints - points)
          }
        }
      }
      totals.legalCandidateBoards += Number(legalCandidate)
    }
  }
  totals.qualifyingRounds += Number(contributed)
}
assert(totals.observations > 0)
assert.equal(totals.publicZeroRon, 0)
console.log(
  JSON.stringify(
    {
      namespace,
      ...totals,
      actualCandidateRonRate: totals.legalRon / totals.cuts,
      rawMeanRisk: totals.riskSum / totals.cuts,
      rawBrier: totals.brierSum / totals.cuts,
      oldFlushRawBrier: totals.fullFlushBrierSum / totals.cuts,
      noFlushRawBrier: totals.noFlushBrierSum / totals.cuts,
      zeroRiskReferenceBrier: totals.legalRon / totals.cuts,
      actualMeanPointsIfRon: totals.legalRonPoints / totals.legalRon,
    },
    null,
    2,
  ),
)
