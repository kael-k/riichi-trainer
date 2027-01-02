// Native rule transfer experiment (not RiichiLab). Fresh seeded walls, no external
// opponent, decisions or teacher. Emits only aggregate-by-seed match results.
const { writeFileSync } = require('node:fs')
const { join } = require('node:path')
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const { createMatch, settleRound } = jiti('../src/core/match.ts')
const { ranks } = jiti('../src/core/placement.ts')
const { createRound, beginTurn, finishTurn, seatView, roundResult } = jiti('../src/core/round.ts')
const { learnedPosition, learnedFeatures } = jiti('../src/core/learnedFeatures.ts')
const { policyScores } = jiti('./specialist.ts')
const balanced = require('./pilot/model.json')
const specialists = require('./pilot/specialists/specialists.json')
const agents = ['balanced', 'unweighted', 'avoid-last', 'play-for-first']
const variant = ({ id, red }) => (red ? 34 + Math.floor(id / 9) : id)

function play(seed, hero, policy) {
  let match = createMatch(false)
  let decisions = 0
  for (let hand = 0; hand < 150; hand++) {
    const options = {
      sanma: false,
      aka: true,
      calls: true,
      wins: true,
      riichi: true,
      calledKan: true,
      noKuikae: true,
      format: 'hanchan',
      match,
      algorithms: Array(4).fill('efficiency'),
    }
    // Match by chronological deal, not by action-dependent PRNG consumption.
    const state = createRound([], 4, options, `specialists-frozen-v1/${seed}/${hand}`)
    for (let turn = 0; !state.ended && turn < 400; turn++) {
      if (!state.players[state.seat].drawn) beginTurn(state, options)
      if (state.ended) break
      if (state.claim) throw Error('automatic control unexpectedly requested a manual claim')
      let choice
      if (state.seat === hero) {
        const view = seatView(state, options, hero)
        const p = learnedPosition(view)
        if (p) {
          const f = learnedFeatures(p)
          const prob = policyScores(f, balanced.heads.policy, specialists, policy)
          const tile = f[prob.indexOf(Math.max(...prob))].tile
          const physical = view.concealed.find((t) => variant(t) === tile)
          if (!physical) throw Error('illegal specialist discard')
          choice = { tile: physical, fromDrawn: !!view.drawn && variant(view.drawn) === tile }
          decisions++
        }
      }
      // With four efficiency seats only free hero discards are overridden.
      // In yonma the efficiency turn action is always discard (no self-kan).
      // All seats retain native claim/win/riichi/abort policies and riichi locks.
      finishTurn(state, options, choice)
    }
    const result = roundResult(state)
    if (!result) throw Error('incomplete round')
    const next = settleRound(state.match, result, options)
    match = next.match
    if (next.over) return { rank: ranks(match.points)[hero], decisions }
  }
  throw Error('incomplete match')
}

const [start, stop] = process.argv.slice(2, 4).map(Number)
const output = process.argv[4]
if (!(
  Number.isInteger(start) &&
  Number.isInteger(stop) &&
  start >= 0 &&
  stop <= 32 &&
  start < stop
))
  throw Error('expected frozen seed range 0 <= start < stop <= 32 and scratch directory')
for (let seed = start; seed < stop; seed++) {
  const row = Object.fromEntries(
    agents.map((agent) => [agent, Array.from({ length: 4 }, (_, seat) => play(seed, seat, agent))]),
  )
  writeFileSync(join(output, 'paired-' + seed + '.json'), JSON.stringify(row))
}
