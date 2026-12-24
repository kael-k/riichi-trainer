// Research-only public-tile audit; not part of the playing model.
// Run from either checkout: node scripts/audit-heuristic-closed-routes.cjs BASE CANDIDATE
const { resolve } = require('node:path')
const jiti = require('jiti').createJiti(__filename)
const [base, candidate] = process.argv.slice(2)
if (!base || !candidate) throw new Error('Expected baseline and candidate checkout paths')
const core = (repo, name) => jiti(resolve(repo, 'src/core', name + '.ts'))
const old = (name) => core(base, name)
const next = (name) => core(candidate, name)
const { createMatch } = old('match')
const { playRound, seatView } = old('round')
const { replayTo } = old('table')
const { rankDiscards: before } = old('ev')
const { rankDiscards: after } = next('ev')
const { HOUOU: OLD } = old('evModel')
const { HOUOU: NEW } = next('evModel')
const { competingClosedRoutes } = next('closedRoutes')
const { shanten, standardShanten } = old('shanten')
const { tileCode, parseTenhou, serializeTenhou } = old('tiles')
const { decodeLog } = old('actionLog')
const rules = { aka: true, sanma: false, kiriageMangan: false, format: 'hanchan' }
const opts = {
  ...rules,
  match: createMatch(false),
  calls: true,
  wins: true,
  riichi: true,
  calledKan: true,
  noKuikae: true,
}
const id = (s) => parseTenhou(s)[0].id

// Exact two-draw optimum, choosing the intervening discard after the first draw.
// Ordinary and overall objectives are reported separately; no later events.
function oracle(v, tile) {
  const h = { ...v.hand, counts: v.hand.counts.slice() }
  h.counts[tile]--
  const pool = Array.from(v.seen, (x) => 4 - x),
    total = pool.reduce((a, b) => a + b, 0)
  const mixedTarget = shanten(v.hand) - 1,
    ordinaryTarget = standardShanten(v.hand) - 1
  let mixed = 0,
    ordinary = 0
  for (let a = 0; a < 34; a++) {
    if (!pool[a]) continue
    h.counts[a]++
    const w = pool[a]--
    let best = 0,
      bestOrd = 0
    for (let cut = 0; cut < 34; cut++) {
      if (!h.counts[cut]) continue
      h.counts[cut]--
      let m = 0,
        o = 0
      for (let b = 0; b < 34; b++) {
        if (!pool[b]) continue
        h.counts[b]++
        m += pool[b] * Number(shanten(h) <= mixedTarget)
        o += pool[b] * Number(standardShanten(h) <= ordinaryTarget)
        h.counts[b]--
      }
      best = Math.max(best, m)
      bestOrd = Math.max(bestOrd, o)
      h.counts[cut]++
    }
    mixed += w * best
    ordinary += w * bestOrd
    pool[a]++
    h.counts[a]--
  }
  return [mixed / (total * (total - 1)), ordinary / (total * (total - 1))]
}
const boards = []
let seen = 0,
  oldTimes = [],
  newTimes = []
for (let seed = 0; seed < 100 && boards.length < 32; seed++) {
  const round = playRound('closed-route-independent-control-v1-' + seed, 4, opts).state
  for (let at = 0; at < round.log.length; at++) {
    const e = round.log[at]
    if (e.kind !== 'discard' || e.seat !== seed % 4 || e.riichi) continue
    seen++
    const c = replayTo({ match: opts.match, wall: round.wall, log: round.log }, rules, at)
    c.options.format = 'hanchan'
    const v = seatView(c.round, c.options, e.seat)
    if (
      !v.drawn ||
      v.riichi ||
      v.threats.length ||
      !competingClosedRoutes(v.hand, false, Math.floor(v.wallLeft / 4), 2)
    )
      continue
    const b = before(v, { objective: 'points', model: OLD })[0],
      a = after(v, { objective: 'points', model: NEW })[0]
    for (let i = 0; i < 3; i++) {
      let t = performance.now()
      before(v, { objective: 'points', model: OLD })
      oldTimes.push(performance.now() - t)
      t = performance.now()
      after(v, { objective: 'points', model: NEW })
      newTimes.push(performance.now() - t)
    }
    const row = {
      seed,
      at,
      hand: serializeTenhou(v.concealed),
      before: tileCode(b.tile),
      after: tileCode(a.tile),
      base: oracle(v, b.tile),
      candidate: oracle(v, a.tile),
      route: a.outlook?.route ?? null,
    }
    console.log(JSON.stringify(row))
    boards.push(row)
    break
  }
}
const timing = (values) => {
  values.sort((a, b) => a - b)
  return [values[Math.floor(values.length * 0.5)], values[Math.floor(values.length * 0.95)]]
}
console.log(
  JSON.stringify({
    type: 'summary',
    seen,
    boards: boards.length,
    changed: boards.filter((r) => r.before !== r.after).length,
    mixedImproved: boards.filter((r) => r.candidate[0] > r.base[0]).length,
    mixedWorse: boards.filter((r) => r.candidate[0] < r.base[0]).length,
    ordinaryImproved: boards.filter((r) => r.candidate[1] > r.base[1]).length,
    ordinaryWorse: boards.filter((r) => r.candidate[1] < r.base[1]).length,
    mixedMeanDelta: boards.reduce((n, r) => n + r.candidate[0] - r.base[0], 0) / boards.length,
    ordinaryMeanDelta: boards.reduce((n, r) => n + r.candidate[1] - r.base[1], 0) / boards.length,
    timingsMs: [timing(oldTimes), timing(newTimes)],
  }),
)

// Paired full-horizon draw streams independent of the representative chain:
// physically remove every sampled copy, including misses. The old continuation
// follows minimum-shanten advances and the first minimal discard; the new
// ordinary continuation follows ordinary advances and chooses its widest next cut.
let random = 347391819
function rand() {
  random = (Math.imul(random, 1664525) + 1013904223) >>> 0
  return random / 4294967296
}
function sample(pool, draws) {
  const a = pool.slice()
  for (let i = 0; i < draws; i++) {
    const j = i + Math.floor(rand() * (a.length - i))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a.slice(0, draws)
}
const widthCache = new Map()
function width(h, seen, ordinary) {
  const k = Number(ordinary) + ':' + h.counts.join('')
  let tiles = widthCache.get(k)
  if (!tiles) {
    tiles = []
    const dist = ordinary ? standardShanten : shanten,
      d = dist(h)
    for (let i = 0; i < 34; i++) {
      if (h.counts[i] >= 4) continue
      h.counts[i]++
      if (dist(h) < d) tiles.push(i)
      h.counts[i]--
    }
    if (widthCache.size > 50000) widthCache.clear()
    widthCache.set(k, tiles)
  }
  return tiles.reduce((n, t) => n + 4 - seen[t], 0)
}
function rollout(v, cut, ordinary, draws) {
  const h = { ...v.hand, counts: v.hand.counts.slice() },
    seen = v.seen.slice(),
    dist = ordinary ? standardShanten : shanten
  h.counts[cut]--
  let d = dist(h)
  for (const t of draws) {
    seen[t]++
    h.counts[t]++
    const next = dist(h)
    if (next === -1) return [1, 1]
    if (next >= d) {
      h.counts[t]--
      continue
    }
    let best = -1,
      bestWidth = -1
    for (let i = 0; i < 34; i++) {
      if (!h.counts[i]) continue
      h.counts[i]--
      if (dist(h) === next) {
        const w = ordinary ? width(h, seen, ordinary) : 0
        if (w > bestWidth) {
          best = i
          bestWidth = w
        }
      }
      h.counts[i]++
    }
    if (best < 0) throw Error('no advance discard')
    h.counts[best]--
    d = next
  }
  return [0, Number(d === 0)]
}
function evaluate(v, choices, reps, label) {
  const pool = Array.from(v.seen).flatMap((n, t) => Array(4 - n).fill(t))
  const n = Math.floor(v.wallLeft / 4),
    stats = choices.map((c) => ({ ...c, win: 0, tenpai: 0 }))
  for (let i = 0; i < reps; i++) {
    const draws = sample(pool, n)
    for (const s of stats) {
      const [w, t] = rollout(v, s.cut, s.ordinary, draws)
      s.win += w
      s.tenpai += t
    }
  }
  return { label, reps, stats }
}
const recorded = {
  match: createMatch(false, {
    round: 4,
    dealer: 3,
    honba: 2,
    dealerRepeat: 1,
    points: [35900, 19700, 18100, 26300],
    pao: true,
  }),
  wall: parseTenhou(
    '6p9m4p2s2791m4z34m3z2p41z6s6p08m3p33z9p9s2m63s2p8m3s7m80s5z3p67s4p4s7m14z1p7z1p5m6z79p32s7p726z2m9p3m5s54m5s4p4s30p41z16m8p5m7s3264931m5s8p2z9m6z85p8m7z7911s7p1z6p3s5z4m2s7z273p2z4p6z8p5z1p8s1m61s5p79s3z6m2s5p1s7m8s2z8m5z6p94s6m8s12p4s9p',
  ),
  log: decodeLog('D31zD02zTD14pD23zC12P3z3zD19mD27zD33sD09p'),
}
const fixture = replayTo(recorded, rules, recorded.log.length - 1)
fixture.options.format = 'hanchan'
console.log(
  JSON.stringify(
    evaluate(
      seatView(fixture.round, fixture.options, 0),
      [
        { name: '9m mixed', cut: id('9m'), ordinary: false },
        { name: '9p mixed', cut: id('9p'), ordinary: false },
        { name: '9m ordinary', cut: id('9m'), ordinary: true },
        { name: '9p ordinary', cut: id('9p'), ordinary: true },
        { name: '5z ordinary', cut: id('5z'), ordinary: true },
      ],
      2048,
      'shared fixture',
    ),
  ),
)
for (const r of boards.filter((r) => r.before !== r.after)) {
  const round = playRound('closed-route-independent-control-v1-' + r.seed, 4, opts).state
  const c = replayTo({ match: opts.match, wall: round.wall, log: round.log }, rules, r.at)
  const v = seatView(c.round, c.options, r.seed % 4)
  console.log(
    JSON.stringify(
      evaluate(
        v,
        [
          { name: 'base', cut: id(r.before), ordinary: false },
          { name: 'candidate', cut: id(r.after), ordinary: r.route === 'ordinary' },
        ],
        512,
        'held-out seed ' + r.seed,
      ),
    ),
  )
}
