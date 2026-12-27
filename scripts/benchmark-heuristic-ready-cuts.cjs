// Run from the candidate checkout. Wall labels were frozen before selecting the specific fix.
// node scripts/benchmark-heuristic-ready-cuts.cjs play ../baseline > base.jsonl
// node scripts/benchmark-heuristic-ready-cuts.cjs play . > change.jsonl
// node scripts/benchmark-heuristic-ready-cuts.cjs compare base.jsonl change.jsonl > pairs.csv
const { resolve, join } = require('node:path')
const { readFileSync } = require('node:fs')
const { Worker, isMainThread, workerData, parentPort } = require('node:worker_threads')
const { createHash } = require('node:crypto')
const jiti = require('jiti').createJiti(__filename)
const lineups = ['mixed', 'efficiency']
const namespace = 'fold-inventory-holdout-v1'
const blocks = 5
const standardRules = {
  aka: true,
  kiriageMangan: false,
  format: 'hanchan',
  calls: true,
  riichi: true,
  wins: true,
  calledKan: true,
  noKuikae: true,
}
const measures = ['rank', 'points', 'hands', 'wins', 'dealIns', 'digest']
const games = []
for (let block = 0; block < blocks; block++) {
  for (const players of [4, 3]) {
    for (const lineup of lineups) {
      for (let seat = 0; seat < players; seat++) games.push({ players, lineup, block, seat })
    }
  }
}

function play(root, game) {
  const { players, lineup, block, seat } = game
  const source = resolve(root, 'src/core')
  const { createMatch, settleRound } = jiti(join(source, 'match.ts'))
  const { playRound, roundResult } = jiti(join(source, 'round.ts'))
  const { ranks } = jiti(join(source, 'placement.ts'))
  const sanma = players === 3
  const rules = { ...standardRules, sanma }
  const algorithms = Array.from({ length: players }, (_, i) =>
    i === seat || (lineup === 'mixed' && i === (seat + 2) % players) ? 'ev' : 'efficiency',
  )
  const ev = algorithms.map((_, i) => ({
    model: i === seat ? 'houou' : 'statistical',
    objective: 'placement',
  }))
  let match = createMatch(sanma, sanma ? {} : { pao: true })
  let wins = 0
  let dealIns = 0
  const log = createHash('sha256')
  for (let hands = 1; hands <= 128; hands++) {
    // All rotations share a wall. A dealer repeat gets its own wall, and the
    // paired runs realign on the next round even if repeat counts diverge.
    const index = [match.prevalentWind, match.round, match.dealerRepeat]
    const seed = [namespace, players, lineup, block, ...index].join('-')
    const round = playRound(seed, players, { ...rules, match, algorithms, ev }).state
    const result = roundResult(round)
    if (!result) throw new Error('Unfinished hand')
    log.update(JSON.stringify([seed, round.log]))
    wins += Number(result.win?.seat === seat)
    dealIns += Number(result.win?.from === seat)
    const settled = settleRound(round.match, result, rules)
    match = settled.match
    if (settled.over) {
      return {
        namespace,
        ...game,
        hands,
        wins,
        dealIns,
        rank: ranks(match.points)[seat],
        points: match.points[seat],
        digest: log.digest('hex'),
      }
    }
  }
  throw new Error('Unfinished match')
}

if (!isMainThread) {
  parentPort.on('message', (game) => parentPort.postMessage(play(workerData, game)))
} else {
  const [mode, file, other] = process.argv.slice(2)
  if (mode === 'play' && file) {
    let next = 0
    const rows = []
    const n = Number(other ?? 4)
    if (!Number.isInteger(n) || n < 1 || n > games.length) throw new Error('Invalid worker count')
    for (let i = 0; i < n; i++) {
      const worker = new Worker(__filename, {
        workerData: file,
        resourceLimits: { maxOldGenerationSizeMb: 480 },
      })
      worker.on('message', (row) => {
        rows.push(row)
        if (rows.length === games.length) {
          rows.sort((a, b) => key(a).localeCompare(key(b)))
          for (const item of rows) console.log(JSON.stringify(item))
        }
        if (next < games.length) worker.postMessage(games[next++])
        else worker.terminate()
      })
      worker.postMessage(games[next++])
    }
  } else if (mode === 'compare' && file && other) {
    compare(file, other)
  } else {
    throw new Error('Expected play CHECKOUT [WORKERS] or compare BASE.jsonl CHANGE.jsonl')
  }
}

function key({ players, lineup, block, seat }) {
  return [players, lineup, block, seat].join(',')
}

function load(path) {
  const rows = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  const indexed = new Map(rows.map((r) => [key(r), r]))
  if (
    rows.length !== games.length ||
    games.some((game) => indexed.get(key(game))?.namespace !== namespace)
  )
    throw new Error('Mismatched seeds, missing or duplicate games in ' + path)
  return indexed
}

function metrics(pairs, arm) {
  const sum = (field) => pairs.reduce((n, pair) => n + pair[arm][field], 0)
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

function report(players, pairs) {
  const { mulberry32 } = jiti('../src/core/rng.ts')
  const random = mulberry32(73091)
  const base = metrics(pairs, 0)
  const candidate = metrics(pairs, 1)
  // Resample paired wall blocks within each fixed lineup. Keep every seat
  // rotation together and recompute rates from the respective hand counts.
  const strata = lineups.map((lineup) =>
    Array.from({ length: blocks }, (_, block) =>
      pairs.filter(([a]) => a.lineup === lineup && a.block === block),
    ),
  )
  const samples = { rank: [], points: [], winRate: [], dealInRate: [] }
  for (let i = 0; i < 20000; i++) {
    const draw = strata.flatMap((group) =>
      group.flatMap(() => group[Math.floor(random() * blocks)]),
    )
    const before = metrics(draw, 0)
    const after = metrics(draw, 1)
    for (const field of Object.keys(samples)) samples[field].push(after[field] - before[field])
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
  console.error(
    JSON.stringify({
      namespace,
      players,
      pairs: pairs.length,
      changed: pairs.filter(([a, b]) => a.digest !== b.digest).length,
      base,
      candidate,
      delta,
    }),
  )
}

function compare(before, after) {
  const arms = [load(before), load(after)]
  const pairs = games.map((game) => arms.map((arm) => arm.get(key(game))))
  for (const n of [4, 3])
    report(
      n,
      pairs.filter(([a]) => a.players === n),
    )
  console.log(['arm', 'players', 'lineup', 'block', 'seat', ...measures].join(','))
  for (const pair of pairs) {
    pair.forEach((row, i) => {
      const values = measures.map((field) => row[field])
      console.log([i ? 'candidate' : 'base', key(row), ...values].join(','))
    })
  }
}
