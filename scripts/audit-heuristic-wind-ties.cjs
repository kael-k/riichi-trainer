// node scripts/audit-heuristic-wind-ties.cjs BASE CHECKOUT
// Construct paired public decisions and score every remaining physical ura
// indicator. The oracle uses neither a preferred wind order nor the tie formula.
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const engines = process.argv.slice(2).map((path) => {
  const load = (name) => jiti(resolve(path, 'src/core', name + '.ts'))
  const { evTurnDecision } = load('algorithm'),
    { HOUOU } = load('evModel')
  return { load, turn: (view, objective) => evTurnDecision(view, { model: HOUOU, objective }) }
})
assert.equal(engines.length, 2)
const { load } = engines[0]
const { mulberry32, shuffle } = load('rng')
const { scoreHand } = load('score')
const { createRound, seatView } = load('round')
const { createMatch } = load('match')
const { HONOR, inTileSet, serializeTenhou } = load('tiles')
const { handFromTenhou } = load('hand')

// Round, seat and guest pair in 1z–4z notation. Sanma North is never a candidate.
const four = ['1123', '1124', '1234', '1324', '1423', '2213', '2314', '2413']
const three = ['1123', '2213']
function deal(i, sanma) {
  const seed = 'guest-wind-tanki-v1/' + sanma + '/' + i
  const rng = mulberry32(seed)
  const layouts = sanma ? three : four
  const [round, hero, a, b] = Array.from(layouts[i % layouts.length], (n) => HONOR + Number(n) - 1)
  const seat = hero - HONOR,
    n = sanma ? 3 : 4
  const kinds = Array.from({ length: HONOR }, (_, k) => k).filter((k) => inTileSet(k, sanma))
  const starts = kinds.filter((k) => k % 9 < 7 && (!sanma || k >= 9))
  const pick = (xs) => xs[Math.floor(rng() * xs.length)]
  const tile = (id) => ({ id, red: false })
  let ids
  do {
    ids = [a, b]
    if ((i + Math.floor(i / 8)) % 3 === 0)
      for (const id of shuffle(kinds.slice(), rng).slice(0, 6)) ids.push(id, id)
    else
      for (let j = 0; j < 4; j++) {
        const t = pick(starts)
        if (rng() < 0.2) ids.push(t, t, t)
        else ids.push(t, t + 1, t + 2)
      }
  } while (ids.some((id) => ids.filter((t) => t === id).length > 3))
  const options = {
    match: createMatch(sanma, { prevalentWind: round }),
    format: 'hanchan',
    aka: false,
    sanma,
    kiriageMangan: rng() < 0.5,
    wins: true,
    calls: true,
    riichi: true,
  }
  const state = createRound([], n, options, seed),
    p = state.players[seat]
  p.concealed = shuffle(ids, rng).map(tile)
  p.hand = handFromTenhou(serializeTenhou(p.concealed))
  p.drawn = p.concealed.at(-1)
  // Expose 0, 1 or 2 of each guest and vary a third wind separately.
  const exposed = Array.from({ length: Math.floor(i / 16) }, () => [a, b]).flat()
  if (Math.floor(i / 8) % 2)
    exposed.push(...Array(3).fill(pick([27, 28, 29, 30].filter((t) => t !== a && t !== b))))
  const pool = shuffle(
    kinds.flatMap((t) => Array(4 - p.hand.counts[t]).fill(t)),
    rng,
  )
  state.seat = seat
  state.turn = 5 + Math.floor(rng() * 4)
  state.visible.fill(0)
  const indicator = pool.pop()
  state.doraIndicators = [tile(indicator)]
  state.visible[indicator]++
  const discards = (state.turn - 1) * n + seat
  for (let j = 0; j < discards; j++) {
    const owner = j % n
    const id = owner !== seat && exposed.length ? exposed.pop() : pool.pop()
    const discard = tile(id)
    state.players[owner].river.push(discard)
    state.discards.push({ seat: owner, tile: discard })
    state.visible[id]++
  }
  assert.equal(exposed.length, 0)
  state.liveWall.length -= discards + 1
  return seatView(state, options, seat)
}
function oracle(view, cut, tsumo) {
  const concealed = view.concealed.filter((t) => t.id !== cut)
  const wait = concealed.find((t) => t.id >= HONOR).id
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
        round: view.prevalentWind,
        seat: view.seatWind,
        winTile: wait,
        tsumo,
        riichi: true,
        doubleRiichi: false,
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
  assert.equal(count, (view.sanma ? 108 : 136) - 16 - view.discardHistory.length)
  return points / count
}
for (const sanma of [false, true]) {
  const views = Array.from({ length: 48 }, (_, i) => deal(i, sanma))
  for (const objective of ['points', 'placement']) {
    const ms = [[], []],
      delta = []
    let reviewed = 0
    for (const e of engines) e.turn(views[0], objective)
    for (const [i, v] of views.entries()) {
      const decisions = []
      for (const arm of i % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now()
        decisions[arm] = engines[arm].turn(v, objective)
        ms[arm].push(performance.now() - start)
      }
      const [before, after] = decisions
      assert.equal(after.comparison.push, before.comparison.push)
      assert.equal(after.comparison.fold, before.comparison.fold)
      const tie = after.comparison.honorTie
      const changed = before.action.tile !== after.action.tile
      if (changed) assert(tie)
      if (!tie) continue
      reviewed++
      if (changed) assert.equal(tie.kept, before.action.tile)
      // After a pon the caller discards without drawing. Walk the actual
      // wind order until the next draw by this seat, skipping North in sanma.
      const intervening = (wind) => {
        let draws = 0
        const last = HONOR + v.players.length - 1
        for (;;) {
          wind = wind === last ? HONOR : wind + 1
          if (wind === v.seatWind) return draws
          draws++
        }
      }
      if (4 - v.seen[tie.kept] >= 2) assert(intervening(after.action.tile) < intervening(tie.kept))
      const diff = [false, true].map(
        (tsumo) => oracle(v, after.action.tile, tsumo) - oracle(v, tie.kept, tsumo),
      )
      assert(diff.every((x) => x >= 0) && diff.some((x) => x > 0))
      if (changed) delta.push(diff)
    }
    assert(delta.length > 0)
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
