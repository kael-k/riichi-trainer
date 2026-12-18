// Run with one or more JSON files (native simulated .boards.json files or an array of
// { seed, round } records). Restrict to the last 20 log entries per hand for reproducibility;
// the engine still checks the actual remaining wall before any offer counts.
const { readFileSync } = require('node:fs')
const { basename } = require('node:path')
const jiti = require('jiti').createJiti(__filename)
const { availableCalls } = jiti('../src/core/policy.ts')
const { replayTo } = jiti('../src/core/table.ts')
const { auditYakulessCallRobustness } = jiti('../src/core/heuristicCallRobustness.ts')
const { heuristicYakulessCallOf } = jiti('../src/core/heuristicYakulessCall.ts')
const { tileCode } = jiti('../src/core/tiles.ts')
const inputFiles = process.argv.slice(2)
if (!inputFiles.length)
  throw new Error('Usage: node scripts/benchmark-heuristic-yakuless.cjs corpus.json [...]')
const rules = { aka: true, sanma: false, kiriageMangan: false }
// Displayed stress scales only: not fitted probability ranges or global score bounds.
const stresses = ['opponent-tsumo', 'either'].flatMap((cause) =>
  [0.05, 0.1, 0.25].map((fraction) => ({ cause, fraction, payoff: { low: -20, high: 20 } })),
)
const summary = {
  stress: stresses.map((assumptions) => ({
    assumptions,
    'call-over-pass': 0,
    'pass-over-call': 0,
    abstain: 0,
  })),
  rounds: 0,
  inspectedDiscards: 0,
  lateSources: 0,
  legalOfferSeats: 0,
  supportedOfferSeats: 0,
  supportedHands: 0,
  passGetsFinalDraw: 0,
  cases: { 'call-over-pass': 0, 'pass-over-call': 0, abstain: 0 },
  cuts: { chi: 0, pon: 0 },
  callsFiltered: 0,
  houteiCuts: 0,
  unsupported: {},
}
const examples = []
const code = (tile) => tileCode(tile.id, tile.red)
const logTail = 20
for (const file of inputFiles) {
  const raw = JSON.parse(readFileSync(file, 'utf8'))
  const hands = Array.isArray(raw)
    ? raw
    : raw.rounds.map((round, hand) => ({ round, seed: basename(file), hand }))
  for (const { round, seed, hand } of hands) {
    summary.rounds++
    let supportedHand = false
    for (let at = Math.max(0, round.log.length - logTail); at < round.log.length; at++) {
      const source = round.log[at]
      if (source.kind !== 'discard' || source.riichi) continue
      summary.inspectedDiscards++
      const { round: state } = replayTo(round, rules, at)
      const left = state.liveWall.length
      if (left < 1 || left > 3 || state.ended || state.claim || state.log.length !== at) continue
      summary.lateSources++
      for (let seat = 0; seat < 4; seat++) {
        const player = state.players[seat]
        const distance = (seat - source.seat + 4) % 4
        if (!distance || distance < left || player.riichiAt !== undefined) continue
        if (!availableCalls(player.hand, source.tile.id, distance === 1, false, true).length)
          continue
        summary.legalOfferSeats++
        const report = heuristicYakulessCallOf({ round, rules, at, seat })
        if (!report.supported) {
          summary.unsupported[report.reason] = (summary.unsupported[report.reason] ?? 0) + 1
          continue
        }
        supportedHand = true
        summary.supportedOfferSeats++
        summary.passGetsFinalDraw += Number(
          report.pass.clock.some((step) => step.seat === seat && step.phase === 'draw'),
        )
        const audits = stresses.map((assumptions, i) => {
          const audit = auditYakulessCallRobustness(report, assumptions)
          for (const cut of audit.cuts) summary.stress[i][cut.comparison]++
          return audit
        })
        for (const [index, cut] of report.cuts.entries()) {
          summary.cases[cut.comparison]++
          summary.cuts[cut.call.kind]++
          summary.callsFiltered += Number(!cut.currentPolicyAllowsMeld)
          const events = cut.outcomes[0].shadow.scenarios['full-tsumogiri']
          summary.houteiCuts += Number(events.some((event) => event.kind === 'own-ron'))
          examples.push({
            seed,
            hand,
            at,
            seat,
            from: report.from,
            left,
            offered: code(report.offered),
            call: cut.call.kind,
            meld: cut.meld.map(code),
            discard: code(cut.discard),
            comparison: cut.comparison,
            baselineAdverseError: audits[0].cuts[index].baselineAdverseError,
            stressComparisons: audits.map((audit) => audit.cuts[index].comparison),
            currentOffensiveGate: cut.currentPolicyAllowsMeld,
            pass: report.pass.outcomes.map(({ bounds }) => bounds),
            callBounds: cut.outcomes.map(({ bounds }) => bounds),
            passPoints: report.pass.outcomes.map(({ pointBounds }) => pointBounds),
            callPoints: cut.outcomes.map(({ pointBounds }) => pointBounds),
          })
        }
      }
    }
    if (supportedHand) summary.supportedHands++
  }
}
console.log(JSON.stringify({ logTail, summary, examples }, null, 2))
