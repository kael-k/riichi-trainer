// Run: node scripts/audit-heuristic-redraws.cjs BASE CHECKOUT [--latency|--controls]
// See docs/model/heuristic-redraws.md for the isolated playing-policy counterfactual.
// Public solo shape experiment including unchanged choices. Both forecasts face the
// same explicit continuation on each cut. No opponents, calls, ron or scores in outcomes.
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const paths = process.argv.slice(2, 4)
assert.equal(paths.length, 2, 'Expected baseline and candidate checkout paths')
const engines = paths.map((path) => {
  const load = (name) => jiti(resolve(path, 'src/core', name + '.ts'))
  return { load, ...load('algorithm'), ...load('closedRoutes'), model: load('evModel').HOUOU }
})
const { load, competingClosedRoutes } = engines[0]
const { shanten, standardShanten, chiitoiShanten, kokushiShanten } = load('shanten')
const { mulberry32, shuffle } = load('rng')
const { createMatch } = load('match')
const { handFromTenhou } = load('hand')
const { serializeTenhou, tileCode, HONOR } = load('tiles')
const seed = 'closed-redraws-public-v1'
const boards = 64,
  reps = 192,
  draws = 17
const objectives = ['points', 'placement']

// Synthetic #84 exclusion controls, kept outside the holdout.
for (const { competingClosedRoutes: eligible } of engines) {
  for (const code of ['19m19p19s11234567z', '123456m123p234s11z', '123456m1257p8s3z5z5z'])
    assert(!eligible(handFromTenhou(code), false, draws, 2))
}

// An empty table isolates the shape decision. Uniformly sample physical red/plain copies
// before drawing the hand and indicator. No hidden opponent or wall state enters the view.
function deal(index) {
  const physical = Array.from({ length: 136 }, (_, i) => ({
    id: Math.floor(i / 4),
    red: i % 36 === 16 && i < 108,
  }))
  const tiles = shuffle(physical, mulberry32(seed + '/deal/' + index))
  const concealed = tiles.slice(0, 14)
  const hand = handFromTenhou(serializeTenhou(concealed))
  if (hand.counts.includes(4) || !competingClosedRoutes(hand, false, draws, 2)) return
  const seen = hand.counts.slice()
  seen[tiles[14].id]++
  return {
    hand,
    seen,
    concealed,
    drawn: concealed[13],
    doraIndicators: [tiles[14]],
    melds: [],
    river: [],
    nuki: 0,
    riichi: false,
    riichiEnabled: true,
    seat: 1,
    dealer: false,
    seatWind: HONOR + 1,
    prevalentWind: HONOR,
    match: createMatch(false),
    players: Array.from({ length: 4 }, () => ({ river: [], melds: [], riichi: false, nuki: 0 })),
    threats: [],
    discardHistory: [],
    furiten: false,
    turn: 1,
    wallLeft: 68,
    format: 'hanchan',
    aka: true,
    sanma: false,
    kiriageMangan: false,
    noKuikae: true,
    calledKan: true,
  }
}

// No eligibility filter. Compare the full public inspector and placement action
// after removing only the new fields. Run against the shipped policy.
if (process.argv[4] === '--controls') {
  const { createRound, beginTurn, seatView } = load('round')
  for (const sanma of [false, true]) {
    let rows = 0,
      alternatives = 0
    for (let i = 0; i < 16; i++) {
      const options = {
        aka: !!(i & 1),
        kiriageMangan: !!(i & 2),
        sanma,
        calls: true,
        wins: true,
        riichi: true,
        match: createMatch(sanma),
        format: 'hanchan',
      }
      const state = createRound([], sanma ? 3 : 4, options, seed + '/control/' + sanma + '/' + i)
      beginTurn(state, options)
      const view = seatView(state, options, state.seat)
      const results = engines.map(({ load, evTurnDecision, model }) => {
        const { analyzeDiscardSnapshot, captureDiscardAnalysis } = load('discardAnalysis')
        const data = analyzeDiscardSnapshot(captureDiscardAnalysis(view), true)
        return { data, action: evTurnDecision(view, { model, objective: 'placement' }).action }
      })
      for (const row of results[1].data.candidates) {
        rows++
        const alt = row.offense.ordinaryAlternative
        if (!alt) continue
        alternatives++
        assert(!sanma && alt.withExchanges && alt.twoDrawProgress.value !== null)
        // Compare the full contract when both checkouts support exchanges.
        if (!engines[0].ordinaryProjection) {
          delete alt.withExchanges
          delete alt.targetShanten
          delete alt.twoDrawProgress
        }
      }
      assert.deepEqual(results[1], results[0])
    }
    console.log({ sanma, boards: 16, rows, alternatives })
  }
  process.exit(0)
}

// Same first 32 eligible roots, paired and alternating execution order after warm-up.
// Excludes module load, view construction, worker startup, transport and rendering.
if (process.argv[4] === '--latency') {
  const views = []
  for (let i = 0; views.length < 32; i++) {
    const view = deal(i)
    if (view) views.push(view)
  }
  for (const task of ['turn', 'comparison']) {
    const runs = engines.map(({ load, evTurnDecision, model }) => {
      const { analyzeDiscardSnapshot, captureDiscardAnalysis } = load('discardAnalysis')
      return task === 'turn'
        ? (v) => evTurnDecision(v, { model, objective: 'placement' })
        : (v) => analyzeDiscardSnapshot(captureDiscardAnalysis(v), true)
    })
    const ms = [[], []]
    runs.forEach((run) => run(views[0]))
    views.forEach((v, index) => {
      for (const arm of index % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now()
        runs[arm](v)
        ms[arm].push(performance.now() - start)
      }
    })
    console.log(
      task,
      ms.map((times) => {
        times.sort((a, b) => a - b)
        return { p50: times[15], p95: times[30], max: times[31] }
      }),
    )
  }
  process.exit(0)
}

// Integrate the second draw *before* maximizing over the intervening cut. Each objective
// may choose its own cut, and both targets are relative to the original 14-tile root.
function exact(view, hand) {
  const pool = Uint8Array.from(view.seen, (n) => 4 - n)
  const total = pool.reduce((a, b) => a + b)
  const ordinary = standardShanten(view.hand),
    mixed = shanten(view.hand)
  let ordinaryWays = 0,
    mixedWays = 0
  for (let a = 0; a < 34; a++) {
    if (!pool[a]) continue
    const copies = pool[a]--
    hand.counts[a]++
    let bestOrdinary = 0,
      bestMixed = 0
    for (let cut = 0; cut < 34; cut++) {
      if (!hand.counts[cut]) continue
      hand.counts[cut]--
      let o = 0,
        m = 0
      for (let b = 0; b < 34; b++) {
        if (!pool[b]) continue
        hand.counts[b]++
        const distance = standardShanten(hand)
        if (distance < ordinary) o += pool[b]
        if (Math.min(distance, chiitoiShanten(hand), kokushiShanten(hand)) < mixed) m += pool[b]
        hand.counts[b]--
      }
      bestOrdinary = Math.max(bestOrdinary, o)
      bestMixed = Math.max(bestMixed, m)
      hand.counts[cut]++
    }
    ordinaryWays += copies * bestOrdinary
    mixedWays += copies * bestMixed
    hand.counts[a]--
    pool[a]++
  }
  const pairs = total * (total - 1)
  return { ordinary: ordinaryWays / pairs, mixed: mixedWays / pairs }
}

// Cache only improving kinds. The number of live copies reflects every draw, even misses.
const improving = new Map()
function width(hand, seen, distance) {
  const key = hand.counts.join('')
  let kinds = improving.get(key)
  if (!kinds) {
    kinds = []
    for (let id = 0; id < 34; id++) {
      if (hand.counts[id] === 4) continue
      hand.counts[id]++
      if (standardShanten(hand) < distance) kinds.push(id)
      hand.counts[id]--
    }
    improving.set(key, kinds)
  }
  return kinds.reduce((sum, id) => sum + 4 - seen[id], 0)
}

function rollout(root, known, stream) {
  const hand = { counts: root.counts.slice(), melds: 0 }
  const seen = known.slice()
  let distance = standardShanten(hand)
  for (const draw of stream) {
    seen[draw]++
    hand.counts[draw]++
    const next = standardShanten(hand)
    if (next === -1) return -1
    // Tsumogiri first, so replacing a tile without progress requires a strict width gain.
    let best = -1,
      widest = -1
    for (let i = -1; i < 34; i++) {
      if (i === draw) continue
      const cut = i < 0 ? draw : i
      if (!hand.counts[cut]) continue
      hand.counts[cut]--
      if (standardShanten(hand) === next) {
        const w = width(hand, seen, next)
        if (w > widest) {
          widest = w
          best = cut
        }
      }
      hand.counts[cut]++
    }
    assert(best >= 0)
    hand.counts[best]--
    distance = next
  }
  return distance
}

function evaluate(view, cut, streams) {
  const hand = { counts: view.hand.counts.slice(), melds: 0 }
  hand.counts[cut]--
  const forecast = [
    engines[0].ordinaryRouteOutlook(hand, view.seen, draws),
    engines[1].ordinaryProjection(hand, view.seen, draws).outlook,
  ].map((row) => ({ win: row.soloWin, tenpai: row.soloTenpai }))
  const outcomes = streams.map((stream) => rollout(hand, view.seen, stream))
  const win = outcomes.filter((n) => n === -1).length
  const tenpai = outcomes.filter((n) => n <= 0).length
  return { ...exact(view, hand), win, tenpai, forecast }
}

const rows = []
let examined = 0
let checkedCuts = 0
while (rows.length < boards) {
  const index = examined++
  const view = deal(index)
  if (!view) continue
  // Check all held kinds, even those excluded from both live shortlists.
  {
    const target = standardShanten(view.hand) - 1
    const held = [...new Set(view.concealed.map((t) => t.id))]
    const ranks = engines.map((e) => e.ordinaryCandidates(view.hand, view.seen, held, held.length))
    assert.deepEqual(ranks[1], ranks[0], 'Ordinary shortlist order on deal ' + index)
    for (const cut of held) {
      const hand = { counts: view.hand.counts.slice(), melds: 0 }
      hand.counts[cut]--
      const expected = exact(view, hand).ordinary
      const { twoDrawProgress, baseline } = engines[1].ordinaryProjection(
        hand,
        view.seen,
        draws,
        target,
      )
      assert.deepEqual(baseline, engines[0].ordinaryRouteOutlook(hand, view.seen, draws))
      assert.equal(
        twoDrawProgress,
        expected,
        'Two-draw progress on deal ' + index + ', cut ' + tileCode(cut),
      )
      checkedCuts++
    }
  }
  improving.clear()
  const pool = Array.from(view.seen).flatMap((n, id) => Array(4 - n).fill(id))
  const random = mulberry32(seed + '/draws/' + index)
  const streams = Array.from({ length: reps }, () => shuffle(pool.slice(), random).slice(0, draws))
  const results = {}
  const choices = {}
  for (const objective of objectives) {
    choices[objective] = engines.map(({ evTurnDecision, model }) => {
      const { action } = evTurnDecision(view, { objective, model })
      assert.equal(action.kind, 'discard')
      const tile = tileCode(action.tile)
      results[tile] ??= evaluate(view, action.tile, streams)
      return tile
    })
  }
  const row = {
    index,
    hand: serializeTenhou(view.concealed),
    indicator: serializeTenhou(view.doraIndicators),
    choices,
    results,
  }
  rows.push(row)
  console.log(JSON.stringify(row))
}

const sum = (values) => values.reduce((a, b) => a + b, 0)
const mean = (values) => sum(values) / values.length
// Percentile intervals for candidate minus baseline, resampling whole paired boards.
// These describe sampling variation under the solo experiment, not model uncertainty.
function delta95(deltas) {
  const random = mulberry32(33912191)
  const samples = Array.from({ length: 20000 }, () => {
    let value = 0
    for (let i = 0; i < boards; i++) value += deltas[Math.floor(random() * boards)]
    return value / boards
  }).sort((a, b) => a - b)
  return [samples[500], samples[19500]]
}

function summary(objective) {
  const selected = rows.map((r) => r.choices[objective].map((tile) => r.results[tile]))
  const changes = selected.filter(([a, b]) => a !== b)
  function outcomes(pairs) {
    const result = { boards: pairs.length, streams: pairs.length * reps }
    if (!pairs.length) return result
    for (const metric of ['ordinary', 'mixed', 'win', 'tenpai']) {
      const aggregate = ['win', 'tenpai'].includes(metric) ? sum : mean
      result[metric] = {
        values: [0, 1].map((i) => aggregate(pairs.map((p) => p[i][metric]))),
        better: pairs.filter(([a, b]) => a[metric] < b[metric]).length,
        worse: pairs.filter(([a, b]) => a[metric] > b[metric]).length,
      }
      if (pairs === selected) {
        const scale = aggregate === sum ? reps : 1
        result[metric].rateDelta95 = delta95(pairs.map(([a, b]) => (b[metric] - a[metric]) / scale))
      }
    }
    return result
  }
  // Compare forecasts on identical cuts as well as on each arm's own selections.
  // Bias is prediction minus observed frequency. One vote per board, including ties.
  function calibration(which) {
    return [0, 1].map((arm) => {
      const scores = {}
      for (const metric of ['win', 'tenpai']) {
        const errors = selected.map((p) => {
          const cut = p[which ?? arm]
          return cut.forecast[arm][metric] - cut[metric] / reps
        })
        scores[metric] = { bias: mean(errors), mae: mean(errors.map(Math.abs)) }
      }
      return scores
    })
  }
  const oldCutDelta95 = {}
  for (const metric of ['win', 'tenpai']) {
    const errors = selected.map(([old]) => old.forecast.map((p) => p[metric] - old[metric] / reps))
    oldCutDelta95[metric] = {
      bias: delta95(errors.map(([a, b]) => b - a)),
      mae: delta95(errors.map(([a, b]) => Math.abs(b) - Math.abs(a))),
    }
  }
  return {
    all: outcomes(selected),
    changed: outcomes(changes),
    oldCuts: calibration(0),
    oldCutDelta95,
    newCuts: calibration(1),
    ownCuts: calibration(),
  }
}
console.log(
  JSON.stringify({
    seed,
    examined,
    checkedCuts,
    boards,
    reps,
    draws,
    points: summary('points'),
    placement: summary('placement'),
  }),
)
