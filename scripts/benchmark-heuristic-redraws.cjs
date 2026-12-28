// Pair checkouts by lineup, block and seat. See docs/model/heuristic-redraws.md
// for the separate scratch checkout used to reproduce the rejected experiment.
// node scripts/benchmark-heuristic-redraws.cjs play ../base > base.jsonl
// node scripts/benchmark-heuristic-redraws.cjs play . > candidate.jsonl
// node scripts/benchmark-heuristic-redraws.cjs compare base.jsonl candidate.jsonl > pairs.csv
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const execute = promisify(execFile)
// Set the same BENCHMARK_NAMESPACE for both play runs and compare to use a fresh panel.
const namespace = process.env.BENCHMARK_NAMESPACE || 'redraws-holdout-v1'
const keys = []
const layouts = [0, 1]
const blocks = [0, 1, 2, 3]
for (const block of blocks) {
  for (let seat = 0; seat < 4; seat++) {
    for (const layout of layouts) keys.push([layout, block, seat])
  }
}
const [mode, file, other] = process.argv.slice(2)

async function play() {
  const runner = join(__dirname, 'benchmark-heuristic-winless-tenpai.cjs')
  const jobs = keys.slice()
  const worker = async () => {
    while (jobs.length) {
      const key = jobs.shift()
      const args = [runner, file, ...key.map(String), namespace]
      const { stdout } = await execute(process.execPath, args)
      console.log(JSON.stringify({ namespace, ...JSON.parse(stdout) }))
    }
  }
  await Promise.all([worker(), worker(), worker()])
}

if (mode === 'play' && file) play()
else if (mode === 'compare' && file && other) compare()
else throw new Error('Expected play CHECKOUT or compare BASE.jsonl CANDIDATE.jsonl')

function read(path) {
  const rows = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const index = new Map(rows.map((r) => [[r.layout, r.block, r.focus].join(), r]))
  if (
    rows.length !== keys.length ||
    keys.some((key) => index.get(key.join())?.namespace !== namespace)
  )
    throw new Error('Wrong seed namespace or incomplete panel in ' + path)
  return index
}

function metrics(pairs, arm) {
  const sum = (field) => pairs.reduce((total, pair) => total + pair[arm][field], 0)
  const hands = sum('hands')
  const wins = sum('wins')
  const dealIns = sum('dealIns')
  return {
    hands,
    wins,
    dealIns,
    rank: sum('rank') / pairs.length,
    points: sum('points') / pairs.length,
    winRate: wins / hands,
    dealInRate: dealIns / hands,
  }
}

function compare() {
  const arms = [read(file), read(other)]
  const pairs = keys.map((key) => arms.map((arm) => arm.get(key.join())))
  const base = metrics(pairs, 0)
  const candidate = metrics(pairs, 1)
  const changed = pairs.filter(([a, b]) => a.digest !== b.digest).length
  // Resample complete paired seat rotations within each fixed lineup.
  const { mulberry32 } = require('jiti').createJiti(__filename)('../src/core/rng.ts')
  const random = mulberry32(14671)
  const strata = layouts.map((layout) =>
    blocks.map((block) => pairs.filter(([a]) => a.layout === layout && a.block === block)),
  )
  const samples = { rank: [], points: [], winRate: [], dealInRate: [] }
  for (let i = 0; i < 20000; i++) {
    const draw = strata.flatMap((group) =>
      group.flatMap(() => group[Math.floor(random() * group.length)]),
    )
    const a = metrics(draw, 0)
    const b = metrics(draw, 1)
    for (const field of Object.keys(samples)) samples[field].push(b[field] - a[field])
  }
  const delta = {}
  for (const [field, values] of Object.entries(samples)) {
    values.sort((a, b) => a - b)
    const tail = values.length * 0.025
    delta[field] = {
      estimate: candidate[field] - base[field],
      interval95: [values[tail], values.at(-tail - 1)],
    }
  }
  console.error(JSON.stringify({ namespace, changed, base, candidate, delta }))
  const fields = 'layout,block,focus,rank,points,hands,wins,dealIns,digest'.split(',')
  console.log(['arm', ...fields].join())
  for (const pair of pairs)
    pair.forEach((row, i) =>
      console.log([i ? 'candidate' : 'base', ...fields.map((f) => row[f])].join()),
    )
}
