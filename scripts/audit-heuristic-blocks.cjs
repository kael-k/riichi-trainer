// node scripts/audit-heuristic-blocks.cjs BASE CHECKOUT [--conflicts]
// Default: sample structural pairs without looking at either policy. Use an
// ordinary-only continuation. --conflicts: require a baseline placement push
// that loses a step with a preserving peer on its shortlist. Allow route switches.
// Both compare actual live policies, including unchanged decisions. The common
// continuation measures shape only. It does not estimate game EV.
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const paths = process.argv.slice(2)
const conflicts = paths.at(-1) === '--conflicts'
if (conflicts) paths.pop()
assert.equal(paths.length, 2, 'Expected baseline and candidate checkout paths')
const engines = paths.map((path) => {
  const load = (name) => jiti(resolve(path, 'src/core', name + '.ts'))
  return { load, ...load('algorithm'), ...load('closedRoutes'), model: load('evModel').HOUOU }
})
const { load, competingClosedRoutes } = engines[0]
const { progressProfile } = engines[1].load('blockAlternatives')
const { shanten, standardShanten, chiitoiShanten, kokushiShanten } = load('shanten')
const { mulberry32, shuffle } = load('rng')
const { createMatch } = load('match')
const { handFromTenhou } = load('hand')
const { serializeTenhou, tileCode, HONOR, doraFromIndicator } = load('tiles')
const { evaluateDiscards } = load('efficiency')
const { EV_FAST_CANDIDATES, rankDiscards } = load('ev')
const seed = conflicts ? 'blocks-public-conflicts-v1' : 'blocks-public-analogues-v1'
const boards = conflicts ? 24 : 64,
  reps = 192,
  draws = 17
const objectives = ['points', 'placement']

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

// Form every eligible pair before looking at either playing policy or any
// future draws. Pick one uniformly per board using a separate random stream.
// Order is always [loses one ordinary step, preserves ordinary distance].
function analogue(view, index) {
  const { hand, seen, concealed, doraIndicators } = view
  const before = standardShanten(hand)
  const dora = doraFromIndicator(doraIndicators[0].id)
  const cuts = []
  const efficiency = evaluateDiscards(hand, seen)
  for (const { discard, shanten: distance, ukeireCount } of efficiency) {
    if (
      hand.counts[discard] !== 1 ||
      discard === dora ||
      concealed.some((t) => t.id === discard && t.red)
    )
      continue
    hand.counts[discard]--
    const ordinary = standardShanten(hand)
    const pairs = chiitoiShanten(hand)
    hand.counts[discard]++
    if (pairs <= ordinary) cuts.push({ discard, distance, ukeireCount, pairs, ordinary })
  }
  let options = []
  for (const a of cuts)
    for (const b of cuts) {
      if (
        a.ordinary === before + 1 &&
        b.ordinary === before &&
        a.distance === b.distance &&
        a.ukeireCount === b.ukeireCount &&
        a.pairs === b.pairs &&
        seen[a.discard] === seen[b.discard]
      )
        options.push([a.discard, b.discard])
    }
  // The conflict panel conditions on main's choice only, never on candidate
  // changes or simulated outcomes. Cheap screen for this quiet, deep root,
  // then require the real shortlist and the baseline's actual placement push.
  if (conflicts && options.length) {
    const held = efficiency.map((entry) => entry.discard)
    const shortlist = new Set([
      ...held.slice(0, EV_FAST_CANDIDATES),
      ...engines[0].ordinaryCandidates(hand, seen, held, EV_FAST_CANDIDATES),
    ])
    if (!options.some(([a, b]) => shortlist.has(a) && shortlist.has(b))) return
    const opts = { objective: 'placement', model: engines[0].model }
    const { action, comparison } = engines[0].evTurnDecision(view, opts)
    if (comparison?.branch !== 'push' || action.kind !== 'discard') return
    options = options.filter(([a]) => a === action.tile)
    if (!options.length) return
    const ranked = rankDiscards(view, opts)
    options = options.filter(([, b]) => ranked.some((entry) => entry.tile === b))
  }
  if (!options.length) return
  return options[Math.floor(mulberry32(seed + '/pair/' + index)() * options.length)]
}

// Integrate the second draw *before* maximizing over the intervening cut. Each objective
// may choose its own cut, and both targets are relative to the original 14-tile root.
function exact(view, hand) {
  const pool = Uint8Array.from(view.seen, (n) => 4 - n)
  const total = pool.reduce((a, b) => a + b)
  const ordinary = standardShanten(view.hand),
    mixed = shanten(view.hand)
  const normal = [],
    mixedProfile = []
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
    for (let i = 0; i < copies; i++) {
      normal.push(bestOrdinary)
      mixedProfile.push(bestMixed)
    }
    ordinaryWays += copies * bestOrdinary
    mixedWays += copies * bestMixed
    hand.counts[a]--
    pool[a]++
  }
  // Check the optimized implementation against literal enumeration, including
  // every quantile used by the decision, before reporting the independent totals.
  const live = progressProfile(hand, view.seen, ordinary - 1, mixed - 1)
  const asc = (a, b) => a - b
  assert.deepEqual(live.normal, normal.sort(asc))
  assert.deepEqual(live.mixed, mixedProfile.sort(asc))
  const pairs = total * (total - 1)
  return { ordinary: ordinaryWays / pairs, mixed: mixedWays / pairs }
}

// Cache only improving kinds. The number of live copies reflects every draw, even misses.
const improving = new Map()
function width(hand, seen, distance, ordinary) {
  const key = hand.counts.join('')
  let kinds = improving.get(key)
  if (!kinds) {
    kinds = { normal: [], mixed: [] }
    for (let id = 0; id < 34; id++) {
      if (hand.counts[id] === 4) continue
      hand.counts[id]++
      const s = standardShanten(hand)
      if (s < ordinary) kinds.normal.push(id)
      if (conflicts && Math.min(s, chiitoiShanten(hand), kokushiShanten(hand)) < distance)
        kinds.mixed.push(id)
      hand.counts[id]--
    }
    improving.set(key, kinds)
  }
  const count = (ids) => ids.reduce((sum, id) => sum + 4 - seen[id], 0)
  // In conflicts allow route switches. Rank by overall width, then lower
  // ordinary shanten, then ordinary width. Each radix exceeds the next range.
  return conflicts
    ? (count(kinds.mixed) * 10 - ordinary) * 140 + count(kinds.normal)
    : count(kinds.normal)
}

function rollout(root, known, stream) {
  const hand = { counts: root.counts.slice(), melds: 0 }
  const seen = known.slice()
  const distanceOf = conflicts ? shanten : standardShanten
  let distance = distanceOf(hand)
  for (const draw of stream) {
    seen[draw]++
    hand.counts[draw]++
    const next = distanceOf(hand)
    if (next === -1) return -1
    // Tsumogiri first, keeping the original hand on a full tie.
    let best = -1,
      widest = -Infinity
    for (let i = -1; i < 34; i++) {
      if (i === draw) continue
      const cut = i < 0 ? draw : i
      if (!hand.counts[cut]) continue
      hand.counts[cut]--
      const ordinary = standardShanten(hand)
      const d = conflicts
        ? Math.min(ordinary, chiitoiShanten(hand), kokushiShanten(hand))
        : ordinary
      if (d === next) {
        const w = width(hand, seen, next, ordinary)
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
  const outcomes = streams.map((stream) => rollout(hand, view.seen, stream))
  return {
    ...exact(view, hand),
    win: outcomes.filter((n) => n === -1).length,
    tenpai: outcomes.filter((n) => n <= 0).length,
  }
}

const rows = []
let examined = 0,
  competing = 0
while (rows.length < boards) {
  const index = examined++
  const view = deal(index)
  if (!view) continue
  competing++
  const pair = analogue(view, index)
  if (!pair) continue
  const cuts = { pair }
  for (const objective of objectives) {
    cuts[objective] = engines.map(({ evTurnDecision, model }) => {
      const { action } = evTurnDecision(view, { objective, model })
      assert.equal(action.kind, 'discard')
      return action.tile
    })
  }
  improving.clear()
  const pool = Array.from(view.seen).flatMap((n, id) => Array(4 - n).fill(id))
  const random = mulberry32(seed + '/draws/' + index)
  const streams = Array.from({ length: reps }, () => shuffle(pool.slice(), random).slice(0, draws))
  const choices = {},
    results = {}
  for (const [key, ids] of Object.entries(cuts)) {
    choices[key] = ids.map((id) => {
      const tile = tileCode(
        id,
        view.hand.counts[id] === 1 && view.concealed.some((t) => t.id === id && t.red),
      )
      results[tile] ??= evaluate(view, id, streams)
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
  const random = mulberry32(seed + '/bootstrap')
  const samples = Array.from({ length: 20000 }, () => {
    let value = 0
    for (let i = 0; i < boards; i++) value += deltas[Math.floor(random() * boards)]
    return value / boards
  }).sort((a, b) => a - b)
  return [samples[500], samples[19499]]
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
  return objective === 'pair'
    ? outcomes(selected)
    : { all: outcomes(selected), changed: outcomes(changes) }
}

console.log(
  JSON.stringify({
    seed,
    examined,
    competing,
    boards,
    reps,
    draws,
    pair: summary('pair'),
    points: summary('points'),
    placement: summary('placement'),
  }),
)
