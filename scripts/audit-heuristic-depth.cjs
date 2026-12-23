// Local replay audit. Nothing is sent to a service.
const { readFileSync } = require('node:fs')
const jiti = require('jiti').createJiti(__filename)
const { importTenhou } = jiti('../src/core/tenhouImport.ts')
const { heuristicDepthAuditOf } = jiti('../src/core/heuristicDepthAudit.ts')
const { tileCode } = jiti('../src/core/tiles.ts')
const usage =
  'Usage: node scripts/audit-heuristic-depth.cjs TENHOU6.json --seat=0 [--hand=2 [--at=22]]\nSeat, hand (including repeats) and native action-log index are zero-based. A full match can take minutes.'

function parse(args) {
  const [file, ...flags] = args
  const options = {}
  for (const flag of flags) {
    const m = /^--(seat|hand|at)=(\d+)$/.exec(flag)
    if (!m || Object.hasOwn(options, m[1]) || !Number.isSafeInteger(Number(m[2])))
      throw new Error(usage)
    options[m[1]] = Number(m[2])
  }
  if (
    !file ||
    options.seat === undefined ||
    options.seat > 3 ||
    (options.at !== undefined && options.hand === undefined)
  )
    throw new Error(usage)
  return { file, ...options }
}
function audit({ rules, rounds }, { seat, hand, at }) {
  if (rules.sanma) throw new Error('This audit supports four-player games only.')
  if (hand !== undefined && !rounds[hand]) throw new Error('No such hand in the replay.')
  const counts = { inspected: 0, supported: 0, tileChanged: 0, branchChanged: 0, abstentions: {} }
  const decisions = [],
    skippedHands = []
  for (const [h, round] of rounds.entries()) {
    if (hand !== undefined && hand !== h) continue
    if (round.notice) {
      skippedHands.push({ hand: h, reason: round.notice.code })
      continue
    }
    if (at !== undefined && (round.log[at]?.kind !== 'discard' || round.log[at]?.seat !== seat))
      throw new Error('The requested index is not a recorded discard by that seat.')
    for (const [i, entry] of round.log.entries()) {
      if (entry.kind !== 'discard' || entry.seat !== seat || (at !== undefined && at !== i))
        continue
      counts.inspected++
      const report = heuristicDepthAuditOf(
        { round, rules, at: i, hououObjective: 'placement' },
        { format: rules.format },
      )
      if (!report.supported) {
        counts.abstentions[report.reason] = (counts.abstentions[report.reason] ?? 0) + 1
        continue
      }
      counts.supported++
      if (report.baseline.tile !== report.reference.tile) counts.tileChanged++
      if (report.baseline.branch !== report.reference.branch) counts.branchChanged++
      const branch = (row) => ({ ...row, tile: tileCode(row.tile) })
      decisions.push({
        hand: h,
        at: i,
        seat,
        phase: report.phase,
        recorded: tileCode(entry.tile.id, entry.tile.red),
        live: branch(report.baseline),
        depth3: branch(report.reference),
        sharedFold: { tile: tileCode(report.fold.tile), ev: report.fold.ev },
        recordedEv: { live: report.recorded.baselineEv, depth3: report.recorded.referenceEv },
        liveRegretAtDepth3: report.referenceRegret,
        candidates: report.rows.map(({ tile, shanten, baseline, reference }) => ({
          tile: tileCode(tile),
          shanten,
          immediateRonRisk: baseline.dealIn,
          livePushEv: baseline.ev,
          depth3PushEv: reference.ev,
        })),
      })
    }
  }
  return {
    interpretation:
      'Same public state and candidate set; scores are Heuristic placement utility, not points, win rates, or ground truth.',
    rules,
    counts,
    skippedHands,
    decisions,
  }
}
function main(args) {
  const request = parse(args)
  const imported = importTenhou(JSON.parse(readFileSync(request.file, 'utf8')))
  if (!('game' in imported)) throw new Error('Cannot import this Tenhou6 replay: ' + imported.error)
  return audit(imported.game, request)
}
if (require.main === module && process.argv.length === 3 && process.argv[2] === '--help')
  console.log(usage)
else if (require.main === module) {
  try {
    console.log(JSON.stringify(main(process.argv.slice(2)), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
