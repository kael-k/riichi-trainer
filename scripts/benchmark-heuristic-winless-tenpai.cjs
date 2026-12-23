// Compare *the same* public seed keys and seat rotations in two checkouts. The
// script is kept outside src/: it is not imported by live play or replay.
const { resolve, join } = require('node:path')
const jiti = require('jiti').createJiti(__filename)
const [revision, l, b, s] = process.argv.slice(2)
const [layout, block, focus] = [l, b, s].map(Number)
if (
  !revision ||
  ![0, 1].includes(layout) ||
  !Number.isInteger(block) ||
  block < 0 ||
  !Number.isInteger(focus) ||
  focus < 0 ||
  focus > 3
)
  throw new Error(
    'Usage: node scripts/benchmark-heuristic-winless-tenpai.cjs CHECKOUT LAYOUT BLOCK FOCAL_SEAT',
  )
const source = resolve(revision, 'src/core')
const { createMatch, settleRound } = jiti(join(source, 'match.ts'))
const { playRound, roundResult } = jiti(join(source, 'round.ts'))
const { ranks } = jiti(join(source, 'placement.ts'))
const rules = { sanma: false, aka: true, kiriageMangan: false, format: 'hanchan' }
const algorithms = Array.from({ length: 4 }, (_, n) =>
  n === focus || (layout === 0 && n === (focus + 2) % 4) ? 'ev' : 'efficiency',
)
const ev = algorithms.map((_, n) => ({
  model: n === focus ? 'houou' : 'statistical',
  objective: 'placement',
}))
let match = createMatch(false, { pao: true })
let wins = 0
let dealIns = 0
for (let hand = 1; hand <= 128; hand++) {
  const seed = [
    'winless-horizon-final-v1',
    layout,
    block,
    match.prevalentWind,
    match.round,
    match.dealerRepeat,
  ].join('-')
  const round = playRound(seed, 4, {
    ...rules,
    match,
    calls: true,
    riichi: true,
    wins: true,
    calledKan: true,
    noKuikae: true,
    algorithms,
    ev,
  }).state
  const result = roundResult(round)
  if (!result) throw new Error('Unfinished round')
  wins += Number(result.win?.seat === focus)
  dealIns += Number(result.win?.from === focus)
  const settled = settleRound(round.match, result, rules)
  match = settled.match
  if (settled.over) {
    console.log(
      JSON.stringify({
        layout,
        block,
        focus,
        hands: hand,
        rank: ranks(match.points)[focus],
        points: match.points[focus],
        wins,
        dealIns,
      }),
    )
    break
  }
  if (hand === 128) throw new Error('Unfinished match')
}
