// Paired native *single-round* smoke test; not a match-placement calibration.
// node scripts/benchmark-heuristic-late-open.cjs ../baseline [rounds=64] [workers=2]
const { createJiti } = require('jiti')
const { resolve } = require('node:path')
const { Worker, isMainThread, workerData, parentPort } = require('node:worker_threads')
const { createHash } = require('node:crypto')
const assert = require('node:assert/strict')
const namespace = 'late-open-policy-control-v1'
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

function play(root, i) {
  const jiti = createJiti(__filename, { fsCache: false })
  const load = (name) => jiti(resolve(root, 'src/core', name + '.ts'))
  const { createMatch, settleRound } = load('match')
  const { playRound, roundResult } = load('round')
  const hero = i % 4
  const dealer = Math.floor(i / 4) % 4
  const match = createMatch(false, { dealer, honba: Math.floor(i / 16) % 2 })
  const algorithms = Array.from({ length: 4 }, (_, seat) =>
    seat === hero
      ? 'ev'
      : Math.floor(i / 32) % 2 && seat === (hero + 2) % 4
        ? 'defense'
        : 'efficiency',
  )
  const { state } = playRound(namespace + '-' + i, 4, {
    ...rules,
    match,
    algorithms,
    ev: Array.from({ length: 4 }, () => ({ model: 'houou', objective: 'placement' })),
  })
  const result = roundResult(state)
  assert(result)
  const settled = settleRound(state.match, result, rules)
  return {
    points: settled.match.points[hero] - match.points[hero],
    wins: Number(result.win?.seat === hero),
    dealIns: Number(result.win?.from === hero),
    digest: createHash('sha256').update(JSON.stringify(state.log)).digest('hex'),
  }
}

if (!isMainThread) {
  parentPort.on('message', (i) =>
    parentPort.postMessage({
      i,
      old: play(workerData.baseline, i),
      next: play(workerData.candidate, i),
    }),
  )
} else {
  const baseline = resolve(process.argv[2] ?? '')
  const candidate = resolve(__dirname, '..')
  const rounds = Number(process.argv[3] ?? 64)
  const workers = Math.min(rounds, Number(process.argv[4] ?? 2))
  assert(process.argv[2] && Number.isInteger(rounds) && rounds > 0)
  assert(Number.isInteger(workers) && workers > 0)
  const pairs = []
  let next = 0
  for (let w = 0; w < workers; w++) {
    const worker = new Worker(__filename, { workerData: { baseline, candidate } })
    worker.on('message', (pair) => {
      pairs.push(pair)
      if (next < rounds) worker.postMessage(next++)
      else worker.terminate()
      if (pairs.length === rounds) {
        const total = (side) =>
          Object.fromEntries(
            ['points', 'wins', 'dealIns'].map((key) => [
              key,
              pairs.reduce((sum, row) => sum + row[side][key], 0),
            ]),
          )
        const diffs = pairs.map(({ old, next }) => next.points - old.points)
        const mean = diffs.reduce((a, b) => a + b, 0) / rounds
        const se = Math.sqrt(
          diffs.reduce((sum, x) => sum + (x - mean) ** 2, 0) / Math.max(1, rounds - 1) / rounds,
        )
        console.log(
          JSON.stringify(
            {
              namespace,
              rounds,
              old: total('old'),
              next: total('next'),
              changed: pairs.filter(({ old, next }) => old.digest !== next.digest).length,
              meanPairedPointDelta: mean,
              descriptiveNormal95: [mean - 1.96 * se, mean + 1.96 * se],
            },
            null,
            2,
          ),
        )
      }
    })
    worker.postMessage(next++)
  }
}
