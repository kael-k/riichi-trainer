// node scripts/audit-heuristic-ready-cuts.cjs ../baseline 1024
// node scripts/audit-heuristic-ready-cuts.cjs ../baseline stress
// Collect from a fixed third policy. Keep at most one qualifying decision per wall,
// selected before running either Heuristic. Only the public seat view enters the audit.
const { resolve } = require('node:path')
const jiti = require('jiti').createJiti(__filename)
const [baseline, n = '1024'] = process.argv.slice(2)
if (!baseline || (n !== 'stress' && (!Number.isInteger(Number(n)) || Number(n) <= 0)))
  throw Error('Expected baseline checkout path and a positive hand count or stress')
const core = (name, root = baseline) => jiti(resolve(root, 'src/core', name + '.ts'))
const { ALGORITHMS } = core('algorithm')
const { bestDiscards } = core('efficiency')
const { inferHououThreats } = core('hououThreat')
const { createMatch } = core('match')
const { kanOptions } = core('policy')
const { playRound, createRound, seatView } = core('round')
const { mulberry32, shuffle } = core('rng')
const { shanten } = core('shanten')
const { scoreHand } = core('score')
const { HONOR, inTileSet, tileCode, serializeTenhou } = core('tiles')
const { redFiveIds } = core('wall')
const policies = [baseline, '.'].map((root) => {
  const { evTurnDecision } = core('algorithm', root)
  const { HOUOU } = core('evModel', root)
  return (view, objective) => evTurnDecision(view, { model: HOUOU, objective }).action
})

function sample(players) {
  const sanma = players === 3
  const controls = []
  let turns = 0,
    ready = 0,
    seed
  const original = ALGORITHMS.efficiency
  ALGORITHMS.efficiency = {
    ...original,
    turn(view) {
      const action = original.turn(view)
      if (!view.drawn || view.riichi) return action
      turns++
      const best = bestDiscards(view.hand)
      if (best.shanten !== 0) return action
      ready++
      if (
        best.discards.length > 3 &&
        controls.at(-1)?.seed !== seed &&
        view.wallLeft > players &&
        !(sanma && view.hand.counts[HONOR + 3]) &&
        !kanOptions(view.hand, view.melds, view.calledKan).length
      )
        controls.push({ seed, view: structuredClone(view) })
      return action
    },
  }
  try {
    for (let i = 0; i < Number(n); i++) {
      seed = 'ready-cut-validation-v1-' + players + '-' + i
      playRound(seed, players, {
        sanma,
        aka: true,
        calls: true,
        wins: true,
        riichi: true,
        calledKan: true,
        noKuikae: true,
        match: createMatch(sanma),
        algorithms: Array(players).fill('efficiency'),
      })
    }
  } finally {
    ALGORITHMS.efficiency = original
  }
  return { controls, turns, ready }
}

// Stress the pruning boundary independently of either policy. Make four sets
// plus a pair, replace one concealed tile and keep unfinished hands with at
// least four ready cuts. Half open. No red fives, real dora, 16 extra visible copies.
function stress(players) {
  const sanma = players === 3
  const random = mulberry32('ready-shapes-v1-' + players)
  const pick = (max) => Math.floor(random() * max)
  const base = () => (sanma ? 9 + 9 * pick(2) : 9 * pick(3))
  const number = () => base() + pick(9)
  function group(pon) {
    if (pon) return Array(3).fill(number())
    const low = base() + pick(7)
    return [low, low + 1, low + 2]
  }
  const options = {
    sanma,
    aka: false,
    wins: true,
    calls: true,
    riichi: false,
    match: createMatch(sanma),
  }
  const controls = []
  for (let seed = 0; controls.length < 256; seed++) {
    if (seed > 100000) throw Error('Insufficient stress sample')
    const opened = controls.length % 2
    const pon = sanma || random() < 0.5
    const fixed = opened ? group(pon) : []
    const hand = Array.from({ length: 4 - opened }, () => group(random() < 0.2)).flat()
    hand.push(...Array(2).fill(number()))
    const ids = shuffle(hand, random)
    ids[ids.length - 1] = number()
    const counts = new Uint8Array(34)
    for (const id of ids) counts[id]++
    const shape = { counts, melds: opened }
    if (
      counts.some((c) => c >= 4) ||
      shanten(shape) !== 0 ||
      bestDiscards(shape).discards.length < 4
    )
      continue
    const seen = counts.slice()
    for (const id of fixed) seen[id]++
    if (seen.some((c) => c > 4) || (pon && fixed.length && counts[fixed[0]])) continue

    const key = 'ready-inventory-v1-' + players + '-' + seed
    const state = createRound([], players, options, key)
    const seat = pick(players)
    const actor = state.players[seat]
    const tile = (id) => ({ id, red: false })
    actor.hand = shape
    actor.concealed = ids.map(tile)
    actor.drawn = actor.concealed.at(-1)
    if (opened) actor.melds = [{ kind: pon ? 'pon' : 'chi', tiles: fixed.map(tile) }]
    // Sample actual remaining copies uniformly, independent of the shape stream.
    const remaining = Array.from(seen, (count, id) =>
      inTileSet(id, sanma) ? Array(4 - count).fill(id) : [],
    ).flat()
    const rest = shuffle(remaining, mulberry32(key)).slice(0, 17).map(tile)
    state.doraIndicators = rest.slice(0, 1)
    state.visible.fill(0)
    for (const t of [...fixed.map(tile), ...rest]) state.visible[t.id]++
    state.liveWall.length = players + 1
    controls.push({ seed: key, view: structuredClone(seatView(state, options, seat)) })
  }
  return { controls }
}

function latency(controls) {
  const ms = [[], []]
  // Warm both arms before alternating the order within every repeated pair.
  for (let i = -1; i < 4; i++) {
    for (const { view } of controls) {
      for (const arm of i % 2 ? [0, 1] : [1, 0]) {
        const start = performance.now()
        policies[arm](view, 'placement')
        if (i >= 0) ms[arm].push(performance.now() - start)
      }
    }
  }
  return ms.map((times) => {
    times.sort((a, b) => a - b)
    return {
      n: times.length,
      median: times[times.length / 2],
      p95: times[Math.floor(0.95 * times.length)],
    }
  })
}

// Independent one-draw comparison. Try every unaccounted physical copy, including
// red fives even for open hands. No shortlist, shanten, DP, risk model or EV terms.
function scoreCut(v, cut) {
  const spend =
    v.concealed.find((t) => t.id === cut && !t.red) ?? v.concealed.find((t) => t.id === cut)
  if (!spend) throw Error('Invalid discard')
  const held = v.concealed.filter((t) => t !== spend)
  const visible = [
    ...v.concealed,
    ...v.doraIndicators,
    ...v.players.flatMap((p) => [...p.river, ...p.melds.flatMap((m) => m.tiles)]),
  ]
  let copies = 0,
    wins = 0,
    points = 0
  for (let id = 0; id < 34; id++) {
    if (!inTileSet(id, v.sanma)) continue
    const red =
      v.aka && redFiveIds(v.sanma).includes(id) && !visible.some((t) => t.id === id && t.red)
    for (let i = v.seen[id]; i < 4; i++) {
      copies++
      const result = scoreHand({
        concealed: [...held, { id, red: red && i === 3 }],
        melds: v.melds,
        kita: v.nuki,
        doraIndicators: v.doraIndicators.map((t) => t.id),
        uraIndicators: [],
        rules: { sanma: v.sanma, honba: v.match.honba, kiriageMangan: v.kiriageMangan },
        ctx: {
          round: v.prevalentWind,
          seat: v.seatWind,
          winTile: id,
          tsumo: true,
          riichi: false,
          doubleRiichi: false,
          ippatsu: false,
          haitei: false,
          houtei: false,
          rinshan: false,
          chankan: false,
        },
      })
      if (result) {
        points += result.payments.total
        wins++
      }
    }
  }
  return { gross: points / copies, win: wins / copies }
}

function compare(view, objective) {
  const choices = policies.map((policy) => policy(view, objective))
  if (choices.some((a) => a.kind !== 'discard')) throw Error('Unexpected non-discard')
  return choices.map((a) => a.tile)
}

function grossInterval(results) {
  const random = mulberry32(49710)
  const groups = [true, false].map((open) => results.filter((r) => r.open === open))
  const deltas = []
  for (let i = 0; i < 20000; i++) {
    let total = 0
    for (const group of groups) {
      for (let j = 0; j < group.length; j++) {
        const r = group[Math.floor(random() * group.length)]
        total += r.next.gross - r.old.gross
      }
    }
    deltas.push(total / results.length)
  }
  deltas.sort((a, b) => a - b)
  return [deltas[500], deltas.at(-501)]
}

for (const players of [4, 3]) {
  const { controls, turns, ready } = n === 'stress' ? stress(players) : sample(players)
  const results = []
  let liveChanges = 0
  for (const { seed, view } of controls) {
    const [a, b] = compare(view, 'placement')
    liveChanges += Number(a !== b)
    if (view.threats.length || inferHououThreats(view).length) continue
    const one = { ...view, wallLeft: players + 1, riichiEnabled: false }
    const [before, after] = compare(one, 'points')
    const options = new Map(
      [...new Set(view.concealed.map((t) => t.id))].map((id) => [id, scoreCut(view, id)]),
    )
    const best = Math.max(...[...options.values()].map((x) => x.gross))
    const old = options.get(before),
      next = options.get(after)
    results.push({
      old,
      next,
      best,
      changed: before !== after,
      open: view.melds.some((m) => m.kind !== 'ankan'),
    })
    if (before !== after)
      console.log(
        JSON.stringify({
          seed,
          seat: view.seat,
          hand: serializeTenhou(view.concealed),
          melds: view.melds.map((m) => serializeTenhou(m.tiles)),
          before: tileCode(before),
          after: tileCode(after),
          old,
          next,
          best,
        }),
      )
  }
  const mean = (f) => results.reduce((sum, r) => sum + f(r), 0) / results.length
  const count = (f) => results.filter(f).length
  console.log(
    JSON.stringify({
      players,
      hands: n === 'stress' ? undefined : Number(n),
      turns,
      ready,
      eligible: controls.length,
      liveChanges,
      quiet: results.length,
      open: count((r) => r.open),
      changed: count((r) => r.changed),
      better: count((r) => r.next.gross > r.old.gross),
      worse: count((r) => r.next.gross < r.old.gross),
      openBetter: count((r) => r.open && r.next.gross > r.old.gross),
      openWorse: count((r) => r.open && r.next.gross < r.old.gross),
      grossDelta95: n === 'stress' ? grossInterval(results) : undefined,
      latencyMs: n === 'stress' ? latency(controls) : undefined,
      oneDraw: ['old', 'next'].map((arm) => ({
        meanGross: mean((r) => r[arm].gross),
        meanWin: mean((r) => r[arm].win),
        bestGross: count((r) => r[arm].gross === r.best),
        missedWin: count((r) => r[arm].win === 0 && r.best > 0),
      })),
    }),
  )
}
