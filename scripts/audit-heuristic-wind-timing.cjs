// node scripts/audit-heuristic-wind-timing.cjs
// North in South round, holding East and West. One North is out.
// Isolate owner pon timing and one ura slot. No ron, other calls, opponent
// wins, ippatsu, extra indicators, red fives or defensive inference.
const assert = require('node:assert/strict')
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const { scoreHand } = jiti('../src/core/score.ts')
const { parseTenhou, isWind } = jiti('../src/core/tiles.ts')
const { completeWall } = jiti('../src/core/wall.ts')
const [east, south, west, north] = parseTenhou('1234z').map((t) => t.id)

function choose(n, k) {
  if (k < 0 || k > n) return 0
  let ways = 1
  for (let i = 1; i <= k; i++) ways = (ways * (n + 1 - i)) / i
  return ways
}

// Reserve the extra draw as our first hit. Of the other winning tiles,
// j sit in the caller's hand. The owner must have at least two copies
// of the discarded wind among their other 13-j tiles.
function extraHit(pool, draws, wins, offered) {
  let p = 0
  for (let j = 0; j < wins; j++) {
    const first = (choose(13, j) * choose(pool - 13 - draws - 1, wins - 1 - j)) / choose(pool, wins)
    for (let k = 2; k <= offered; k++) {
      const pon =
        (choose(13 - j, k) * choose(pool - wins - 13 + j, offered - k)) /
        choose(pool - wins, offered)
      p += first * pon
    }
  }
  return p
}

function compare(live) {
  const hand = parseTenhou('123456p234789s13z')
  const known = [...hand, ...parseTenhou('8p4z')]
  const remaining = completeWall(known, false, false, 'wind-timing-v1').slice(known.length)
  // Pad the rest of the public discards with non-winds.
  let discard = 69 - live - 1
  const unseen = remaining.filter((t) => isWind(t.id) || discard-- <= 0)
  assert.equal(unseen.length, live + 3 * 13 + 13)
  const draws = Math.floor(live / 4)
  assert.equal(Math.floor((live + 1) / 4), draws) // East pon
  assert.equal(Math.floor((live + 3) / 4), draws + 1) // West pon
  function outcome(wait, cut) {
    const concealed = hand.filter((t) => t.id !== cut).concat({ id: wait, red: false })
    let baseline = 0,
      extra = 0
    for (const { id } of unseen) {
      // Reserve the actual ura copy before distributing hands and draws.
      const pool = unseen.length - 1,
        wins = 3 - Number(id === wait),
        offered = 3 - Number(id === cut)
      const gain =
        scoreHand({
          concealed,
          melds: [],
          doraIndicators: parseTenhou('8p').map((t) => t.id),
          uraIndicators: [id],
          kita: 0,
          rules: { sanma: false, honba: 0, kiriageMangan: false },
          ctx: {
            round: south,
            seat: north,
            winTile: wait,
            tsumo: true,
            riichi: true,
            doubleRiichi: false,
            ippatsu: false,
            haitei: false,
            houtei: false,
            rinshan: false,
            chankan: false,
          },
        }).payments.total / unseen.length
      baseline += gain * (1 - choose(pool - draws, wins) / choose(pool, wins))
      if (cut === west) extra += gain * extraHit(pool, draws, wins, offered)
    }
    return { baseline, extra }
  }
  const a = outcome(west, east),
    b = outcome(east, west)
  const ura = a.baseline - b.baseline
  console.log({ live, ura, extraDraw: b.extra, cutEastMinusCutWest: ura - b.extra })
  return ura - b.extra
}
assert(compare(50) > 0)
assert(compare(6) < 0)
