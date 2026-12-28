// node scripts/audit-heuristic-block-replay.cjs strict|block|honors|last [4096] [conflicts.jsonl]
// South's public hand after the pass and draw in the linked Match regression.
// No wall, hidden hands, calls, riichi, ron, interruption model or placement utility.
// Compare completed solo self-draw payments with misses at zero, without tuning EV.
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const load = (name) => jiti(resolve(__dirname, '../src/core', name + '.ts'))
const { scoreHand } = load('score')
const { standardShanten, chiitoiShanten, kokushiShanten } = load('shanten')
const { parseTenhou, doraFromIndicator, HONOR } = load('tiles')
const { shuffle, mulberry32 } = load('rng')
const mode = process.argv[2] ?? 'strict'
const n = Number(process.argv[3] ?? 4096)
const choices = {
  strict: ['4m', '3z'],
  block: ['4m', '3z'],
  honors: ['3z', '4z', '2z', '6z'],
  last: ['3z', '4m', '6m', '0s'],
}
assert(Object.hasOwn(choices, mode) && Number.isInteger(n) && n > 1)
const id = (code) => parseTenhou(code)[0].id
// An optional conflict-panel file supplies public hands, indicators and
// observed cut pairs. Its simulated outcomes are never used here.
function simulate(row) {
  const seed = row ? 'blocks-scored-controls-v1/' + row.index : 'south-public-mixed-v1'
  const own = parseTenhou(row?.hand ?? '14688m2233p0s2346z')
  const visible = parseTenhou(row?.indicator ?? '2m4p')
  const indicator = visible[0].id
  const dora = doraFromIndicator(indicator)
  const known = new Uint8Array(34)
  const redKnown = new Set()
  for (const tile of [...own, ...visible]) {
    known[tile.id]++
    if (tile.red) redKnown.add(tile.id)
  }
  const pool = Array.from(known).flatMap((count, id) =>
    Array.from({ length: 4 - count }, (_, i) => ({
      id,
      red: i === 0 && id < HONOR && id % 9 === 4 && !redKnown.has(id),
    })),
  )
  assert.equal(pool.length, row ? 121 : 120)
  const draws = 17

  // Cache improving kinds only. Availability changes even on a discarded draw.
  const shapes = new Map()
  function mixed(hand, standard = standardShanten(hand)) {
    return Math.min(standard, chiitoiShanten(hand), kokushiShanten(hand))
  }
  function widths(hand, seen, current, standard) {
    const key = hand.counts.join('')
    let kinds = shapes.get(key)
    if (!kinds) {
      const all = [],
        ordinary = []
      for (let tile = 0; tile < 34; tile++) {
        if (hand.counts[tile] === 4) continue
        hand.counts[tile]++
        const next = standardShanten(hand)
        if (next < standard) ordinary.push(tile)
        if (mixed(hand, next) < current) all.push(tile)
        hand.counts[tile]--
      }
      kinds = [all, ordinary]
      if (shapes.size > 300000) shapes.clear()
      shapes.set(key, kinds)
    }
    return kinds.map((ids) => ids.reduce((sum, tile) => sum + 4 - seen[tile], 0))
  }

  function play(cut, stream, ties) {
    const held = own.slice(),
      seen = known.slice()
    const counts = new Uint8Array(34)
    const hand = { counts, melds: 0 }
    for (const t of held) counts[t.id]++
    function remove(tile) {
      counts[tile]--
      let i = held.findIndex((t) => t.id === tile && !t.red)
      if (i < 0) i = held.findIndex((t) => t.id === tile)
      assert(i >= 0)
      held.splice(i, 1)
    }
    const target = mixed(hand) - 1
    remove(cut)
    let after2
    for (let step = 0; step < draws; step++) {
      const draw = stream[step]
      seen[draw.id]++
      counts[draw.id]++
      held.push(draw)
      const distance = mixed(hand)
      if (step === 1) after2 = Number(distance <= target)
      if (distance < 0) {
        const sc = scoreHand({
          concealed: held,
          melds: [],
          ctx: {
            round: HONOR,
            seat: HONOR + 1,
            tsumo: true,
            riichi: false,
            doubleRiichi: false,
            ippatsu: false,
            houtei: false,
            rinshan: false,
            chankan: false,
            winTile: draw.id,
            // Only this sensitivity run scores the last uninterrupted wall draw.
            haitei: mode === 'last' && step === draws - 1,
          },
          doraIndicators: [indicator],
          uraIndicators: [],
          kita: 0,
          rules: { sanma: false, honba: row ? 0 : 1, kiriageMangan: false },
        })
        assert(sc)
        return {
          win: 1,
          tenpai: 1,
          after2,
          pts: sc.payments.total,
          redSou: Number(held.some((t) => t.id === id('0s') && t.red)),
          dora: sc.dora.dora,
          chi: Number(sc.yaku.some((t) => t.name === 'chiitoitsu')),
          yaku: sc.yaku.map((t) => t.name),
        }
      }

      // Minimize overall shanten, maximize unseen improving copies. The block
      // variant then prefers a closer, wider ordinary route. Both preserve bonus,
      // then prefer discarding the incoming kind. Randomize remaining exact ties.
      let best = -Infinity,
        pick = -1
      for (let tile = 0; tile < 34; tile++) {
        if (!counts[tile]) continue
        counts[tile]--
        const s = standardShanten(hand)
        if (mixed(hand, s) === distance) {
          const [w, u] = widths(hand, seen, distance, s)
          const redLoss = counts[tile] === 0 && held.some((t) => t.id === tile && t.red)
          // Radices exceed the possible lower-order values. No fitted coefficients.
          let rank = mode === 'strict' ? w : (w * 10 - s) * 140 + u
          rank = rank * 2 - Number(redLoss || tile === dora)
          rank = rank * 2 + Number(tile === draw.id) + ties[step][tile]
          if (rank > best) {
            best = rank
            pick = tile
          }
        }
        counts[tile]++
      }
      assert(pick >= 0)
      remove(pick)
    }
    return {
      win: 0,
      tenpai: Number(mixed(hand) === 0),
      after2,
      pts: 0,
      redSou: 0,
      dora: 0,
      chi: 0,
      yaku: [],
    }
  }

  const cuts = row?.choices.placement ?? choices[mode]
  const arms = cuts.map(() => [])
  const random = mulberry32(seed)
  for (let i = 1; i <= n; i++) {
    const stream = shuffle(pool.slice(), random).slice(0, draws)
    const tr = mulberry32(seed + '/ties/' + i)
    const ties = Array.from({ length: draws }, () => Array.from({ length: 34 }, () => tr()))
    for (const [k, code] of cuts.entries()) {
      const tile = id(code)
      if (mode !== 'honors' || k === 0) {
        arms[k].push(play(tile, stream, ties))
        continue
      }
      // Equal public inventories permit a label swap. Couple future draws and
      // tie priorities too, isolating the scoring consequences of the wind/dragon.
      const west = id('3z')
      assert.equal(known[west], known[tile])
      const swap = (t) => (t === west ? tile : t === tile ? west : t)
      const paired = play(
        tile,
        stream.map((t) => ({ ...t, id: swap(t.id) })),
        ties.map((row) => row.map((_, j) => row[swap(j)])),
      )
      for (const field of ['win', 'tenpai', 'after2'])
        assert.equal(paired[field], arms[0].at(-1)[field])
      if (code === '4z') assert.equal(paired.pts, arms[0].at(-1).pts)
      arms[k].push(paired)
    }
  }

  // Intervals describe paired Monte Carlo error on this single hand.
  const output = { n, seed, mode, counts: {}, relativeTo: cuts[0], paired: {} }
  for (const [i, a] of arms.entries()) {
    const c = (output.counts[cuts[i]] = {})
    for (const field of ['win', 'tenpai', 'after2', 'pts', 'redSou', 'dora', 'chi'])
      c[field] = a.reduce((sum, p) => sum + p[field], 0)
    c.avgPts = c.pts / n
    c.yaku = {}
    for (const p of a) for (const y of p.yaku) c.yaku[y] = (c.yaku[y] || 0) + 1
    if (!i) continue
    const diffs = (output.paired[cuts[i]] = {})
    for (const field of ['win', 'tenpai', 'after2', 'pts']) {
      const dx = a.map((p, k) => p[field] - arms[0][k][field])
      const d = dx.reduce((a, b) => a + b) / n
      const se = Math.sqrt(dx.reduce((sum, x) => sum + (x - d) ** 2, 0) / (n * (n - 1)))
      diffs[field] = {
        change: d,
        interval95: [d - 1.96 * se, d + 1.96 * se],
        better: dx.filter((x) => x > 0).length,
        worse: dx.filter((x) => x < 0).length,
      }
    }
  }
  return output
}

if (!process.argv[4]) console.log(JSON.stringify(simulate()))
else {
  assert(['strict', 'block'].includes(mode))
  const rows = require('node:fs')
    .readFileSync(process.argv[4], 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse)
  const summary = rows.pop()
  assert(summary.seed === 'blocks-public-conflicts-v1' && summary.boards === rows.length)
  const changes = []
  for (const row of rows) {
    const [a, b] = row.choices.placement
    if (a === b) continue // Identical streams and strategy give exactly zero paired change.
    const result = simulate(row)
    changes.push(result.paired[b].pts.change)
    console.log(JSON.stringify(result))
  }
  const delta = changes.reduce((a, b) => a + b, 0)
  console.log(
    JSON.stringify({
      boards: rows.length,
      changed: changes.length,
      changes,
      all: delta / rows.length,
      changedOnly: changes.length ? delta / changes.length : null,
    }),
  )
}
