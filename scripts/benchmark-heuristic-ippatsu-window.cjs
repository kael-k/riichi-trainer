// Replay the existing #48 offer-seat labels on the same native simulated boards.
// Neither replay's recorded payoff nor a predicted probability is fed into action selection.
const { readFileSync } = require('node:fs')
const jiti = require('jiti').createJiti(__filename)
const { heuristicIppatsuWindowOf } = jiti('../src/core/heuristicIppatsuWindow.ts')

const [boardsFile, offersFile] = process.argv.slice(2)
if (!boardsFile || !offersFile) {
  throw new Error(
    'Usage: node scripts/benchmark-heuristic-ippatsu-window.cjs boards.json ippatsu-audit.json',
  )
}
const boards = new Map(
  JSON.parse(readFileSync(boardsFile, 'utf8')).map(({ seed, round }) => [seed, round]),
)
const { rows } = JSON.parse(readFileSync(offersFile, 'utf8'))
const rules = { sanma: false, aka: true, kiriageMangan: false }
const summary = {
  handInputs: boards.size,
  offerRows: rows.length,
  supported: 0,
  unsupported: {},
  hadAnActiveOpponent: 0,
  hadAnyPricedForcedCut: 0,
  hadNoZeroRiskForcedCut: 0,
  conditionalThreatDraws: {
    earlier: 0,
    later: 0,
    same: 0,
    onlyAfterCall: 0,
    onlyAfterPass: 0,
    neither: 0,
  },
  sameFinishLabels: 0,
  positiveCallerPointLabels: 0,
  zeroCallerPointLabels: 0,
}
const examples = []
for (const { seed, at, seat } of rows) {
  const round = boards.get(seed)
  if (!round) throw new Error(`missing audited board ${seed}`)
  const report = heuristicIppatsuWindowOf({ round, rules, at, seat })
  if (!report.supported) {
    summary.unsupported[report.reason] = (summary.unsupported[report.reason] ?? 0) + 1
    continue
  }
  summary.supported++
  summary.hadAnActiveOpponent += Number(report.activeSeats.length > 0)
  const cuts = report.owedCuts.map(({ immediateRonProbability }) => immediateRonProbability)
  summary.hadAnyPricedForcedCut += Number(cuts.some((risk) => risk > 0))
  summary.hadNoZeroRiskForcedCut += Number(cuts.length > 0 && cuts.every((risk) => risk > 0))
  for (const threat of report.activeSeats) {
    const pass = report.pass.clock.find(({ seat, phase }) => seat === threat && phase === 'draw')
    const call = report.awardedCall.clock.find(
      ({ seat, phase }) => seat === threat && phase === 'draw',
    )
    let kind
    if (pass && call)
      kind = pass.step === call.step ? 'same' : call.step < pass.step ? 'earlier' : 'later'
    else kind = pass ? 'onlyAfterPass' : call ? 'onlyAfterCall' : 'neither'
    summary.conditionalThreatDraws[kind]++
  }
  const margin = report.observedMargin
  if (margin) {
    summary.sameFinishLabels++
    summary.positiveCallerPointLabels += Number(margin.callerPointsAvoided > 0)
    summary.zeroCallerPointLabels += Number(margin.callerPointsAvoided === 0)
    examples.push({
      seed,
      at,
      seat,
      immediateRonRiskRange: [Math.min(...cuts), Math.max(...cuts)],
      margin,
    })
  }
}
console.log(JSON.stringify({ summary, examples }, null, 2))
