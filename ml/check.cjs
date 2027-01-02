// Native synthetic position for the cross-language prediction test and CLI.
const jiti = require('jiti').createJiti(__filename, { fsCache: false })
const { createMatch } = jiti('../src/core/match.ts')
const { beginTurn, playRound, seatView } = jiti('../src/core/round.ts')
const { inspectPilot } = jiti('./specialist.ts')
const { learnedFeatures, learnedPosition } = jiti('../src/core/learnedFeatures.ts')
const model = require('./pilot/model.json')
const options = {
  sanma: false,
  aka: true,
  calls: true,
  wins: true,
  riichi: true,
  calledKan: true,
  noKuikae: true,
  format: 'hanchan',
  match: createMatch(false),
}
const state = playRound('bamboo-26', 4, options, (_, s) => s.discards.length >= 24).state
if (!state.players[state.seat].drawn) beginTurn(state, options)
const view = seatView(state, options, state.seat)
const pos = learnedPosition(view)
const objective =
  process.argv.find((arg) => ['avoid-last', 'play-for-first'].includes(arg)) ?? 'balanced'
const specialists = require('./pilot/specialists/specialists.json')
const result = inspectPilot(view, model, specialists, objective)
if (!pos || !result) throw new Error('unsupported native position')
const detail = process.argv.includes('--parity')
  ? { features: learnedFeatures(pos), last: !pos.wallLeft }
  : {}
console.log(JSON.stringify({ ...result, ...detail }, null, 2))
