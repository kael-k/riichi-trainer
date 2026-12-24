import { akaBit, unseenFiveMask } from './aka'
import { decompose } from './agari'
import type { SeatView } from './algorithm'
import type { DealInTerm } from './dealIn'
import type { HououOpenContext } from './hououThreat'
import { settleRound } from './match'
import { scoreHand } from './score'
import { HONOR, inTileSet, NUM_TILE_TYPES, suitOf, type ParsedTile, type TileId } from './tiles'

/** A deliberately uncalibrated *conditional* completion model. The existing wait prior
 * chooses the incomplete shape; feasible groups are then filled with stated physical-copy
 * weights, not a model of human hand-building. Legal yaku and payments are evaluated by
 * the actual scorer. This distribution is neither random 13-tile hands nor human observations. */
export interface ConditionalLossScenario {
  method: 'weighted-public-completions' | 'exact-four-fixed-melds'
  attempted: number
  feasible: number
  legal: number
  /** A subset of legal outcomes for which the payer's liability is known. */
  priced: number
  /** Null when samples could not support the estimate. This is a scenario fraction,
   * not an empirical probability or a statistically calibrated confidence interval. */
  legalShare: number | null
  meanPoints: number | null
  /** Observed scenario sample extrema, NOT bounds on actual payouts. */
  minPoints: number | null
  maxPoints: number | null
  /** Sampling-error indicators for this constructed distribution only;
   * neither includes model uncertainty or estimates human calibration. */
  legalShareSimulationSE: number | null
  meanPointsSimulationSE: number | null
}

const TARGET = 64
const ATTEMPTS = 192
/** Avoid presenting a single lucky sampled completion as a conditional estimate. */
const MIN_FEASIBLE = 16
const MIN_PRICED = 8

function rng(seed: number): () => number {
  let x = seed | 0
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 0x100000000
  }
}

function sampleWeighted<T>(
  items: readonly T[],
  weight: (item: T) => number,
  random: () => number,
): T | undefined {
  let total = 0
  let selected: T | undefined
  // One-pass weighted reservoir (no floating CDF rounding / allocation).
  for (const item of items) {
    const w = weight(item)
    if (w <= 0) continue
    total += w
    if (random() * total < w) selected = item
  }
  return selected
}

const KINDS = Array.from({ length: NUM_TILE_TYPES }, (_, id) => id)
const GROUPS: readonly TileId[][] = KINDS.flatMap((id) => [
  [id, id, id],
  ...(id < HONOR && id % 9 < 7 ? [[id, id + 1, id + 2]] : []),
])

function remove(pool: Uint8Array, ids: readonly TileId[]): boolean {
  for (let i = 0; i < ids.length; i++) {
    if (!pool[ids[i]]) {
      for (let j = 0; j < i; j++) pool[ids[j]]++
      return false
    }
    pool[ids[i]]--
  }
  return true
}

function combinations(n: number, k: 2 | 3): number {
  return k === 2 ? (n * (n - 1)) / 2 : (n * (n - 1) * (n - 2)) / 6
}

function groupsWeight(pool: Uint8Array, group: readonly TileId[]) {
  return group[0] === group[1]
    ? combinations(pool[group[0]], 3)
    : pool[group[0]] * pool[group[1]] * pool[group[2]]
}

/** The shape prior represents sanmenchan by four side supports. The actual five-tile
 * sequence also needs the central copy. Reconstruct it before testing physical feasibility,
 * without changing the historical/live prior's hypotheses. */
function completeShape(term: DealInTerm, fixed: number) {
  const holds =
    term.shape === 'sanmenchan' && term.holds.length === 4
      ? [...term.holds, term.waits[1]]
      : [...term.holds]
  if (term.shape === 'kokushi') return fixed === 0 ? { holds, sets: 0, pair: false } : null
  if (term.shape === 'tanki') return { holds, sets: 4 - fixed, pair: false }
  return {
    holds,
    sets: (term.shape === 'sanmenchan' ? 2 : 3) - fixed,
    pair: term.shape !== 'shanpon',
  }
}

function makeCounts(tiles: readonly TileId[]) {
  const counts = new Uint8Array(NUM_TILE_TYPES)
  for (const id of tiles) counts[id]++
  return counts
}

function furiten(
  held: readonly TileId[],
  melds: SeatView['players'][number]['melds'],
  safe: readonly TileId[],
): boolean {
  const counts = makeCounts(held)
  const fixed = makeCounts(melds.flatMap((m) => m.tiles.map((tile) => tile.id)))
  for (const id of safe) {
    if (counts[id] + fixed[id] >= 4) continue
    counts[id]++
    const wins = decompose(counts, [...melds]).length > 0
    counts[id]--
    if (wins) return true
  }
  return false
}

/** Select unknown reds conditionally on the number of copies of each kind used by this
 * hypothetical hand. The candidate's redness is known separately, already out of the pool. */
function physicalHand(
  held: readonly TileId[],
  originalPool: Uint8Array,
  redMask: number,
  random: () => number,
): ParsedTile[] {
  const result = held.map((id) => ({ id, red: false }))
  for (const id of [4, 13, 22]) {
    if (!(redMask & akaBit(id)) || originalPool[id] === 0) continue
    const copies = result.filter((tile) => tile.id === id)
    if (copies.length > 0 && random() < copies.length / originalPool[id]) copies[0].red = true
  }
  return result
}

function sampleUra(pool: Uint8Array, length: number, random: () => number): TileId[] | null {
  const remaining = pool.slice()
  const indicators: TileId[] = []
  for (let i = 0; i < length; i++) {
    const id = sampleWeighted(KINDS, (id) => remaining[id], random)
    if (id === undefined) return null
    remaining[id]--
    indicators.push(id)
  }
  return indicators
}

/** Actual native settlement for a sampled legal completion. Pao chronology is public,
 * but legacy/synthetic views may omit it; don't silently charge the wrong payer then. */
function sampleRon(
  view: SeatView,
  seat: number,
  held: ParsedTile[],
  candidate: ParsedTile,
  ura: TileId[],
): { legal: boolean; points: number | null } {
  const player = view.players[seat]
  const scored = scoreHand({
    concealed: [...held, candidate],
    melds: [...player.melds],
    doraIndicators: view.doraIndicators.map((tile) => tile.id),
    uraIndicators: ura,
    kita: player.nuki,
    rules: { sanma: view.sanma, kiriageMangan: view.kiriageMangan, honba: view.match.honba },
    ctx: {
      round: view.prevalentWind,
      seat: HONOR + ((seat - view.match.dealer + view.players.length) % view.players.length),
      winTile: candidate.id,
      tsumo: false,
      riichi: player.riichi && !player.doubleRiichi,
      doubleRiichi: player.riichi && player.doubleRiichi === true,
      ippatsu: player.riichi && player.ippatsu === true,
      haitei: false,
      houtei: view.wallLeft === 0,
      rinshan: false,
      chankan: false,
    },
  })
  if (!scored) return { legal: false, points: null }
  // A liability can exist only if the qualifying sets were called. If chronology
  // wasn't captured, an actual liable hand might split the payer's loss: abstain.
  const maybePao =
    view.match.pao &&
    !view.sanma &&
    ((scored.yakuman.includes('daisangen') &&
      player.melds.filter((m) => m.kind !== 'ankan' && m.tiles[0].id >= HONOR + 4).length >= 3) ||
      (scored.yakuman.includes('daisuushii') &&
        player.melds.filter(
          (m) => m.kind !== 'ankan' && m.tiles[0].id >= HONOR && m.tiles[0].id < HONOR + 4,
        ).length >= 4))
  if (maybePao && player.paoLiability === undefined) return { legal: true, points: null }
  const pao = player.paoLiability
  const settlement = settleRound(
    view.match,
    {
      ended: 'win',
      win: {
        seat,
        from: view.seat,
        payments: scored.payments,
        ...(pao && scored.yakuman.includes(pao.yaku) ? { pao } : {}),
      },
    },
    { sanma: view.sanma, format: view.format ?? 'hanchan' },
  )
  return { legal: true, points: -settlement.deltas[view.seat] }
}

function empty(method: ConditionalLossScenario['method']): ConditionalLossScenario {
  return {
    method,
    attempted: 0,
    feasible: 0,
    legal: 0,
    priced: 0,
    legalShare: null,
    meanPoints: null,
    minPoints: null,
    maxPoints: null,
    legalShareSimulationSE: null,
    meanPointsSimulationSE: null,
  }
}

/** Given the prior's possible waits on this discard, build physical hypothetical
 * concealed completions and score only legal rons. No actual concealed tiles, future
 * wall or ura are used. Same deterministic draws for red/plain candidates of a kind. */
export function conditionalDiscardLoss(
  view: SeatView,
  seat: number,
  candidate: ParsedTile,
  terms: readonly DealInTerm[],
  openRead?: HououOpenContext,
): ConditionalLossScenario {
  const player = view.players[seat]
  const fixed = player.melds.length
  const exact = fixed === 4 && !player.riichi
  const result = empty(exact ? 'exact-four-fixed-melds' : 'weighted-public-completions')
  const pool = Uint8Array.from(KINDS, (id) =>
    inTileSet(id, view.sanma) ? Math.max(0, 4 - view.seen[id]) : 0,
  )
  const redMask = view.aka ? unseenFiveMask(view) : 0
  const declared = view.threats.find((threat) => threat.seat === seat)
  const discarded =
    view.discardHistory?.filter((entry) => entry.seat === seat).map((entry) => entry.tile.id) ??
    player.river.map((tile) => tile.id)
  const safe = [...new Set([...(declared?.discards ?? discarded), ...(declared?.passed ?? [])])]
  const random = rng((seat + 1) * 100003 + (candidate.id + 1) * 2711)
  const shapes = terms.filter((term) => term.probability > 0 && term.waits.includes(candidate.id))

  // Four fixed sets leave one and only one concealed tile. Exact physical-copy
  // weights for both possible red/plain versions (if legal); no sampled shape.
  if (exact) {
    const id = candidate.id
    const copies = pool[id]
    if (!copies || safe.includes(id)) {
      result.legalShare = 0
      result.legalShareSimulationSE = 0
      return result
    }
    const redCopies = Math.min(copies, Number(Boolean(redMask & akaBit(id))))
    const values: number[] = []
    for (const [red, count] of [
      [false, copies - redCopies],
      [true, redCopies],
    ] as const) {
      if (count <= 0) continue
      const score = sampleRon(view, seat, [{ id, red }], candidate, [])
      result.attempted += count
      result.feasible += count
      if (!score.legal) continue
      result.legal += count
      if (score.points !== null) {
        result.priced += count
        for (let i = 0; i < count; i++) values.push(score.points)
      }
    }
    result.legalShare = result.legal / result.feasible
    result.legalShareSimulationSE = 0 // exact conditional physical-copy enumeration
    if (result.priced > 0 && result.priced === result.legal) {
      summarize(result, values)
      result.meanPointsSimulationSE = 0
    }
    return result
  }

  if (!shapes.length) return result
  const values: number[] = []
  while (result.attempted < ATTEMPTS && result.feasible < TARGET) {
    result.attempted++
    const term = sampleWeighted(shapes, (term) => term.probability, random)!
    const shape = completeShape(term, fixed)
    if (!shape || shape.sets < 0) continue
    const remaining = pool.slice()
    const held = shape.holds
    if (!remove(remaining, held)) continue
    // The visible flush read already affects the marginal wait prior. Given
    // that a compatible wait was selected, use its confidence as a stated
    // *conditional* proposal for the remaining groups (not a measured rate).
    // Existing Heuristic route mixture favors pure over half flush 2:1 when
    // revealed/required honors do not force the latter.
    const flush = openRead?.flush
    const fitsFlush =
      flush && [candidate.id, ...held].every((id) => id >= HONOR || suitOf(id) === flush.suit)
    const flushMode = fitsFlush && random() < flush.confidence
    const allowHonors =
      flushMode &&
      (flush.honoursMelded || [candidate.id, ...held].some((id) => id >= HONOR) || random() < 1 / 3)
    const allowed = (id: TileId) =>
      !flushMode || suitOf(id) === flush.suit || (allowHonors && id >= HONOR)
    // Tanki also includes chiitoitsu. Use two equally weighted construction
    // modes when possible; their relative frequency is a stated proposal, not
    // a measured tanki split. Reject infeasible allocations in either mode.
    const sevenPairs = term.shape === 'tanki' && fixed === 0 && random() < 0.5
    if (sevenPairs) {
      const used = new Set(held)
      while (held.length < 13) {
        const pair = sampleWeighted(
          KINDS,
          (id) => (used.has(id) || !allowed(id) ? 0 : combinations(remaining[id], 2)),
          random,
        )
        if (pair === undefined) break
        used.add(pair)
        remove(remaining, [pair, pair])
        held.push(pair, pair)
      }
      if (held.length !== 13) continue
    }
    if (shape.pair) {
      const pair = sampleWeighted(
        KINDS,
        (id) => (allowed(id) ? combinations(remaining[id], 2) : 0),
        random,
      )
      if (pair === undefined) continue
      remove(remaining, [pair, pair])
      held.push(pair, pair)
    }
    let failed = false
    for (let i = 0; i < (sevenPairs ? 0 : shape.sets); i++) {
      const group = sampleWeighted(
        GROUPS,
        (group) => (group.every(allowed) ? groupsWeight(remaining, group) : 0),
        random,
      )
      if (!group) {
        failed = true
        break
      }
      remove(remaining, group)
      held.push(...group)
    }
    if (failed || held.length !== 13 - 3 * fixed) continue
    const ura = player.riichi ? sampleUra(remaining, view.doraIndicators.length, random) : []
    if (ura === null) continue
    // The shape prior excludes its *listed* furiten waits; a complete hidden
    // arrangement can have extra waits. Count additional public furiten as a
    // feasible but ineligible scenario, not as a missing sample.
    result.feasible++
    if (furiten(held, player.melds, safe)) continue
    const hand = physicalHand(held, pool, redMask, random)
    const score = sampleRon(view, seat, hand, candidate, ura)
    if (!score.legal) continue
    result.legal++
    if (score.points !== null) {
      values.push(score.points)
      result.priced++
    }
  }
  // A sample of zero legal completions is not proof of safety.
  if (result.feasible >= MIN_FEASIBLE && result.legal >= MIN_PRICED) {
    result.legalShare = result.legal / result.feasible
    // Do not present all-success samples as having no uncertainty. Jeffreys
    // smoothing is only an approximate simulation-error diagnostic, not a
    // confidence interval nor a correction to the reported sample fraction.
    const q = (result.legal + 0.5) / (result.feasible + 1)
    result.legalShareSimulationSE = Math.sqrt((q * (1 - q)) / result.feasible)
    if (result.priced >= MIN_PRICED && result.priced === result.legal) {
      summarize(result, values)
      const variance =
        values.reduce((sum, value) => sum + (value - result.meanPoints!) ** 2, 0) /
        (values.length - 1)
      result.meanPointsSimulationSE = Math.sqrt(variance / values.length)
    }
  }
  return result
}

function summarize(result: ConditionalLossScenario, values: number[]) {
  result.meanPoints = values.reduce((total, value) => total + value, 0) / values.length
  result.minPoints = Math.min(...values)
  result.maxPoints = Math.max(...values)
}

/** Actual native ron priority (head bump) under stated independent seat claim
 * probabilities. Inputs may be partial: missing seats are omitted, not assumed safe. */
export function priorityRonShares(
  discarder: number,
  seats: number,
  raw: readonly { seat: number; risk: number | null }[],
): Map<number, number> {
  const shares = new Map<number, number>()
  let survives = 1
  for (let distance = 1; distance < seats; distance++) {
    const seat = (discarder + distance) % seats
    const risk = raw.find((row) => row.seat === seat)?.risk
    if (risk === undefined || risk === null) continue
    const probability = Math.max(0, Math.min(1, risk))
    shares.set(seat, survives * probability)
    survives *= 1 - probability
  }
  return shares
}
