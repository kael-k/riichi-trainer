// Compare fresh questions, not just every wall: draws consume attempts but aren't questions.
// node scripts/audit-scoring-diversity.cjs [questions/variant] [seed] [default|alternate] [both|heuristic]
// Alternate means aka off / kiriage on. Heuristic is an opt-in, much slower same-wall pilot.
const jiti = require('jiti').createJiti(__filename)
const { findScoringDeal, scoringRoundOptions } = jiti('../src/features/scoring/scoringDeal.ts')
const { completeWall } = jiti('../src/core/wall.ts')
const { playWall } = jiti('../src/core/round.ts')
const { isMenzen } = jiti('../src/core/yaku.ts')
const { mulberry32 } = jiti('../src/core/rng.ts')
const [size = '512', seed = 'scoring-heldout-20261227', ruleset = 'default', run = 'both'] =
  process.argv.slice(2)
const ordinary = new Set(
  'riichi ippatsu menzenTsumo tanyao pinfu yakuhaiHaku yakuhaiHatsu yakuhaiChun yakuhaiSeatWind yakuhaiRoundWind'.split(
    ' ',
  ),
)
const alternatives = run === 'heuristic' ? ['first', 'heuristic'] : ['first', 'lessons']
const inc = (data, k) => (data[k] = (data[k] ?? 0) + 1)
const pct = (x, q) =>
  Number(
    x
      .slice()
      .sort((a, b) => a - b)
      [Math.floor((x.length - 1) * q)].toFixed(1),
  )

async function audit(sanma) {
  const rules = {
    sanma,
    aka: ruleset === 'default',
    kiriageMangan: ruleset === 'alternate',
    testHan: true,
    testFu: true,
    testPoints: true,
    ignoreFuOnLimit: true,
  }
  const result = Object.fromEntries(
    alternatives.map((mode) => [
      mode,
      {
        questions: 0,
        noWin: 0,
        walls: 0,
        nonbasic: 0,
        ordinaryOpen: 0,
        ordinaryClosed: 0,
        outcomes: {},
        yaku: {},
        yakuman: {},
        han: {},
        fu: {},
        times: [],
        attempts: [],
        signatures: {},
      },
    ]),
  )
  const pairs = { bothOrdinary: 0, bothNonbasic: 0, gains: 0, losses: 0 }
  for (let i = 0; i < Number(size); i++) {
    const records = []
    for (const mode of alternatives) {
      const s = result[mode]
      let n = 0
      const key = `${seed}:${sanma}:${i}`
      const dealWall = () => completeWall([], sanma, rules.aka, `${key}:wall:${n++}`)
      const start = performance.now()
      let win
      if (mode === 'heuristic') {
        const players = sanma ? 3 : 4
        for (let j = 0; j < 40 && !win; j++) {
          const wall = dealWall()
          win = playWall(wall, players, {
            ...scoringRoundOptions(wall, rules),
            algorithms: Array(players).fill('ev'),
          }).state.win
        }
      } else {
        const deal = await findScoringDeal(rules, {
          roll: mode === 'first' ? () => 0 : mulberry32(key + ':lesson'),
          dealWall,
        })
        win = deal?.win
      }
      s.times.push(performance.now() - start)
      s.walls += n
      s.attempts.push(n)
      if (!win) {
        s.noWin++
        records.push(null)
        continue
      }
      s.questions++
      const { score, ctx, melds } = win
      const closed = isMenzen(melds)
      const names = score.yaku.map((y) => y.name)
      const basic = !score.yakuman.length && names.every((x) => ordinary.has(x))
      records.push(!basic)
      if (!basic) s.nonbasic++
      else if (closed) s.ordinaryClosed++
      else s.ordinaryOpen++
      inc(s.outcomes, (closed ? 'closed' : 'open') + (ctx.tsumo ? 'Tsumo' : 'Ron'))
      names.forEach((x) => inc(s.yaku, x))
      score.yakuman.forEach((x) => inc(s.yakuman, x))
      inc(s.han, score.han)
      inc(s.fu, score.fu)
      inc(s.signatures, [...names, ...score.yakuman].sort().join(','))
    }
    if (records.includes(null)) continue
    const [a, b] = records
    pairs[a ? (b ? 'bothNonbasic' : 'losses') : b ? 'gains' : 'bothOrdinary']++
  }
  for (const s of Object.values(result)) {
    s.msP50P95 = [pct(s.times, 0.5), pct(s.times, 0.95)]
    s.wallsP50P95 = [pct(s.attempts, 0.5), pct(s.attempts, 0.95)]
    s.distinctYakuSignatures = Object.keys(s.signatures).length
    delete s.times
    delete s.attempts
    delete s.signatures
  }
  console.log(
    JSON.stringify({ size: Number(size), seed, ruleset, sanma, alternatives, result, pairs }),
  )
}
;(async () => {
  await audit(false)
  await audit(true)
})().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
