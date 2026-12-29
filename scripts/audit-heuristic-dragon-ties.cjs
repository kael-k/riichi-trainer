// node scripts/audit-heuristic-dragon-ties.cjs BASE CHECKOUT
// Construct symmetric tenpai decisions independently of either policy.
// The oracle scores every possible physical indicator after removing the win.
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const engines = process.argv.slice(2).map((path) => {
  const load = (name) => jiti(resolve(path, 'src/core', name + '.ts'))
  return { load, ...load('algorithm'), ...load('ev'), model: load('evModel').HOUOU }
})
assert.equal(engines.length, 2)
const { load } = engines[0]
const { mulberry32, shuffle } = load('rng')
const { scoreHand } = load('score')
const { createRound, seatView } = load('round')
const { createMatch } = load('match')
const { HONOR, inTileSet, serializeTenhou } = load('tiles')
const { handFromTenhou } = load('hand')
const seed = 'public-dragon-tanki-v1'
function deal(i, sanma) {
  const rng = mulberry32(seed + '/' + sanma + '/' + i)
  const kinds = Array.from({ length: HONOR }, (_, i) => i).filter((id) => inTileSet(id, sanma))
  const pick = (xs) => xs[Math.floor(rng() * xs.length)]
  const starts = kinds.filter((t) => t % 9 < 7 && (!sanma || t >= 9))
  const dragons = shuffle([31, 32, 33], rng).slice(0, 2)
  let ids
  do {
    ids = dragons.slice()
    if (i % 4 === 0) for (const t of shuffle(kinds.slice(), rng).slice(0, 6)) ids.push(t, t)
    else
      for (let j = 0; j < 4; j++) {
        const start = pick(starts),
          triplet = pick(kinds)
        if (rng() < 0.2) ids.push(triplet, triplet, triplet)
        else ids.push(start, start + 1, start + 2)
      }
  } while (ids.some((id) => ids.filter((t) => t === id).length > 3))
  const options = {
    match: createMatch(sanma),
    format: 'hanchan',
    aka: false,
    sanma,
    kiriageMangan: !!(i % 2),
    wins: true,
    calls: true,
    riichi: true,
  }
  const n = sanma ? 3 : 4,
    seat = i % n
  const state = createRound([], n, options, seed + i)
  const p = state.players[seat]
  p.concealed = shuffle(ids, rng).map((id) => ({ id, red: false }))
  p.hand = handFromTenhou(serializeTenhou(p.concealed))
  p.drawn = p.concealed.at(-1)
  const visible = shuffle(
    kinds.flatMap((t) => Array(4 - p.hand.counts[t]).fill(t)),
    rng,
  )
  state.visible.fill(0)
  const turn = 1 + Math.floor(rng() * 7),
    discards = (turn - 1) * n + seat
  for (const tile of visible.slice(0, discards + 1)) state.visible[tile]++
  state.doraIndicators = [{ id: visible[0], red: false }]
  state.liveWall.length = (sanma ? 54 : 69) - discards
  return { ...seatView(state, options, seat), turn }
}
function oracle(view, cut, tsumo) {
  const concealed = view.concealed.filter((t) => t.id !== cut)
  const wait = concealed.find((t) => t.id >= 31).id
  concealed.push({ id: wait, red: false })
  let points = 0,
    count = 0
  for (let id = 0; id < 34; id++) {
    if (!inTileSet(id, view.sanma)) continue
    const copies = 4 - view.seen[id] - Number(id === wait)
    if (!copies) continue
    const score = scoreHand({
      concealed,
      melds: [],
      doraIndicators: [view.doraIndicators[0].id],
      uraIndicators: [id],
      kita: 0,
      rules: { sanma: view.sanma, honba: 0, kiriageMangan: view.kiriageMangan },
      ctx: {
        round: HONOR,
        seat: view.seatWind,
        winTile: wait,
        tsumo,
        riichi: view.turn !== 1,
        doubleRiichi: view.turn === 1,
        ippatsu: false,
        rinshan: false,
        chankan: false,
        haitei: false,
        houtei: false,
      },
    })
    points += copies * score.payments.total
    count += copies
  }
  return points / count
}

for (const sanma of [false, true]) {
  const views = Array.from({ length: 48 }, (_, i) => deal(i, sanma))
  for (const objective of ['points', 'placement']) {
    const ms = [[], []],
      delta = []
    let reviewed = 0
    const turns = engines.map(
      ({ evTurnDecision, model }) =>
        (view) =>
          evTurnDecision(view, { model, objective }),
    )
    turns.forEach((turn) => turn(views[0]))
    for (const [i, v] of views.entries()) {
      const decisions = []
      for (const arm of i % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now()
        decisions[arm] = turns[arm](v)
        ms[arm].push(performance.now() - start)
      }
      const [before, after] = decisions
      assert.equal(after.comparison.push, before.comparison.push)
      assert.equal(after.comparison.fold, before.comparison.fold)
      if (after.comparison.dragonTie) reviewed++
      if (before.action.tile === after.action.tile) continue
      assert(after.comparison.dragonTie)
      const difference = [false, true].map(
        (tsumo) => oracle(v, after.action.tile, tsumo) - oracle(v, before.action.tile, tsumo),
      )
      assert(difference.every((x) => x >= 0) && difference.some((x) => x > 0))
      delta.push(difference)
    }
    console.log({
      sanma,
      objective,
      boards: views.length,
      reviewed,
      changed: delta.length,
      meanChangeRonTsumoOnChanged: [0, 1].map(
        (i) => delta.reduce((s, x) => s + x[i], 0) / delta.length,
      ),
      p50p95: ms.map((times) => {
        times.sort((a, b) => a - b)
        return [times[23], times[45]]
      }),
    })
  }
}
