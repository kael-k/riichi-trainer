// Run from the candidate checkout, with the pre-change source checkout as the first argument.
// Cases are generated from native public seeds, not downloaded replays.
const { resolve } = require('node:path')
const jiti = require('jiti').createJiti(__filename)
const load = (root, name) => jiti(resolve(root, 'src/core', name + '.ts'))
const base = process.argv[2]
if (!base) throw Error('Usage: node scripts/audit-heuristic-riichi-ura.cjs BASE_CHECKOUT [SEEDS]')
const n = Number(process.argv[3] || 64)
const { createMatch } = load('.', 'match')
const { playRound, seatView } = load('.', 'round')
const { replayTo } = load('.', 'table')
const { waits } = load('.', 'policy')
const { inTileSet, tileCode } = load('.', 'tiles')
const { scoreHand } = load('.', 'score')
const { unseenFiveMask, akaBit } = load('.', 'aka')
const arms = [base, '.'].map((root) => ({
  edge: load(root, 'hououRiichi').hououDeclarationEdge,
  choose: load(root, 'ev').riichiWorthIt,
  model: load(root, 'evModel').HOUOU,
}))
for (const sanma of [false, true]) {
  const players = sanma ? 3 : 4
  const report = {
    sanma,
    seeds: n,
    cases: 0,
    audited: 0,
    matched: [0, 0],
    absError: [0, 0],
    naturalDeclarations: [0, 0],
    flipped: 0,
    examples: [],
    times: [[], []],
  }
  for (let i = 0; i < n; i++) {
    const seed = 'ura-edge-holdout-v1-' + players + '-' + i
    const match = createMatch(sanma, { pao: true })
    const rules = { sanma, aka: true, kiriageMangan: false, format: 'hanchan' }
    const { state } = playRound(seed, players, {
      ...rules,
      match,
      calls: true,
      riichi: true,
      wins: true,
      calledKan: true,
      noKuikae: true,
      algorithms: Array(players).fill('efficiency'),
    })
    const at = state.log.findIndex((e) => e.kind === 'discard' && e.riichi)
    if (at < 0) continue
    const e = state.log[at]
    const core = replayTo({ match, wall: state.wall, log: state.log }, rules, at)
    const p = core.round.players[e.seat]
    const idx = p.concealed.findIndex((x) => x.id === e.tile.id && x.red === e.tile.red)
    if (idx < 0) throw Error('replay did not reconstruct the declaration')
    p.concealed.splice(idx, 1)
    p.hand.counts[e.tile.id]--
    p.drawn = undefined
    const v = seatView(core.round, core.options, e.seat, e.tile)
    report.cases++
    const decisions = []
    for (const j of i % 2 ? [0, 1] : [1, 0]) {
      const start = performance.now()
      decisions[j] = arms[j].choose(v, { model: arms[j].model, objective: 'placement' })
      report.times[j].push(performance.now() - start)
      report.naturalDeclarations[j] += Number(decisions[j])
    }
    if (decisions[0] !== decisions[1]) {
      report.flipped++
      if (report.examples.length < 3)
        report.examples.push({
          seed,
          at,
          seat: e.seat,
          cut: tileCode(e.tile.id, e.tile.red),
          old: decisions[0],
          next: decisions[1],
        })
    }
    // A controlled one-own-draw, furiten, no-other-ending branch isolates payment EV.
    // Independently enumerate each possible winning copy and each physical indicator copy.
    // Stay on single-indicator positions; separate literal subset tests cover 2–5 slots.
    if (v.doraIndicators.length !== 1) continue
    const unseen = Uint8Array.from(v.seen, (n, id) => (inTileSet(id, sanma) ? 4 - n : 0))
    const pool = unseen.reduce((a, b) => a + b, 0)
    const board = {
      dealer: v.dealer,
      turn: 4,
      drawsLeft: 1,
      rules: { ...rules, honba: match.honba },
      unseen,
      dora: [],
      tsumoChance: 0,
    }
    const test = { ...v, wallLeft: players, turn: 4, furiten: true }
    let exact = -1000
    const reds = unseenFiveMask(v)
    for (const tile of waits(v.hand, sanma)) {
      if (!unseen[tile]) continue
      const redSlots = Number(Boolean(akaBit(tile) & reds))
      for (const [red, count] of [
        [false, unseen[tile] - redSlots],
        [true, redSlots],
      ]) {
        if (!count) continue
        const input = {
          concealed: [...v.concealed, { id: tile, red }],
          melds: [...v.melds],
          kita: v.nuki,
          ctx: {
            round: v.prevalentWind,
            seat: v.seatWind,
            winTile: tile,
            tsumo: true,
            riichi: false,
            doubleRiichi: false,
            ippatsu: false,
            haitei: false,
            houtei: false,
            rinshan: false,
            chankan: false,
          },
          doraIndicators: v.doraIndicators.map((x) => x.id),
          uraIndicators: [],
          rules: board.rules,
        }
        const dama = scoreHand(input).payments.total
        for (let id = 0; id < 34; id++) {
          const copies = unseen[id] - Number(id === tile)
          if (copies <= 0) continue
          const declared = scoreHand({
            ...input,
            ctx: { ...input.ctx, riichi: true },
            uraIndicators: [id],
          }).payments.total
          exact += (count / pool) * (copies / (pool - 1)) * (declared - dama + 1000)
        }
      }
    }
    report.audited++
    for (const j of [0, 1]) {
      const actual = arms[j].edge(test, board, [], 0, null, (x) => x)
      const err = Math.abs(actual - exact)
      report.matched[j] += Number(err < 1e-8)
      report.absError[j] += err
    }
  }
  const timing = report.times.map((xs) => {
    xs.sort((a, b) => a - b)
    return { p50: xs[Math.floor(xs.length * 0.5)], p95: xs[Math.floor(xs.length * 0.95)] }
  })
  console.log(
    JSON.stringify({
      ...report,
      times: timing,
      meanAbsolutePointError: report.absError.map((x) => x / report.audited),
    }),
  )
}

// A different seed namespace tests payments against real reveals in the simulator,
// not merely the formula against itself. At the winning seam, freeze everything
// except unrevealed ura for both estimates. This is conditional payment accuracy,
// not a test of when to declare or a human-game calibration.
const { uraOutcomes } = load('.', 'riichiUra')
for (const sanma of [false, true]) {
  const players = sanma ? 3 : 4
  const sum = {
    wins: 0,
    multipleIndicators: 0,
    actual: 0,
    estimated: [0, 0],
    squared: [0, 0],
    absolute: [0, 0],
  }
  for (let i = 0; i < 4 * n; i++) {
    const rules = { sanma, aka: true, kiriageMangan: false, honba: 0 }
    const options = {
      ...rules,
      match: createMatch(sanma),
      calls: true,
      riichi: true,
      wins: true,
      calledKan: true,
      noKuikae: true,
      algorithms: Array(players).fill('efficiency'),
    }
    const { state } = playRound('ura-realized-v1-' + players + '-' + i, players, options)
    const w = state.win
    if (!w || (!w.ctx.riichi && !w.ctx.doubleRiichi)) continue
    const v = seatView(state, options, w.seat),
      tile = w.ctx.winTile
    const counts = new Uint8Array(34)
    for (const t of w.concealed) counts[t.id]++
    counts[tile]--
    // At the completed win, own draw or opposing discard is already accounted for.
    // Book it back in the pre-win bag so uraOutcomes can reserve exactly that copy.
    const unseen = Uint8Array.from(v.seen, (count, id) => (inTileSet(id, sanma) ? 4 - count : 0))
    unseen[tile]++
    const view = { ...v, hand: { counts, melds: w.melds.length } }
    const input = {
      ctx: w.ctx,
      concealed: w.concealed,
      melds: w.melds,
      doraIndicators: w.doraIndicators,
      kita: w.kita,
      rules,
    }
    const estimated = [scoreHand({ ...input, uraIndicators: [] }).payments.total, 0]
    for (const scenario of uraOutcomes(view, unseen, tile)) {
      estimated[1] +=
        scenario.probability *
        scoreHand({ ...input, uraIndicators: scenario.indicators }).payments.total
    }
    // Only after both forecasts: use the settled payout as label.
    const actual = w.score.payments.total
    sum.wins++
    sum.multipleIndicators += Number(v.doraIndicators.length > 1)
    sum.actual += actual
    for (const j of [0, 1]) {
      sum.estimated[j] += estimated[j]
      sum.squared[j] += (actual - estimated[j]) ** 2
      sum.absolute[j] += Math.abs(actual - estimated[j])
    }
  }
  console.log(
    JSON.stringify({
      realized: true,
      sanma,
      seeds: 4 * n,
      wins: sum.wins,
      multipleIndicators: sum.multipleIndicators,
      meanActual: sum.actual / sum.wins,
      meanEstimated: sum.estimated.map((s) => s / sum.wins),
      rmse: sum.squared.map((s) => Math.sqrt(s / sum.wins)),
      mae: sum.absolute.map((s) => s / sum.wins),
    }),
  )
}
