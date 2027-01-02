import type { SeatView } from './algorithm'
import { createHand } from './hand'
import { shanten } from './shanten'
import {
  doraFromIndicator,
  HONOR,
  isDragon,
  isTerminal,
  NUM_TILE_TYPES,
  type ParsedTile,
} from './tiles'
import { totalRemaining, ukeire } from './ukeire'

/**
 * The same pre-discard observation for replay extraction and local inference.
 * Seats are absolute. Tiles are 0..33, with 34/35/36 for red m/p/s fives.
 * Rivers retain called tiles for furiten. Only seen counts physical copies,
 * including own concealed tiles, all four tiles of a kan and each call once.
 */
export interface LearnedPosition {
  seat: number
  dealer: number
  round: number // East 1 = 0
  honba: number
  sticks: number
  scores: number[]
  wallLeft: number
  hand: number[]
  indicators: number[]
  rivers: number[][]
  melds: number[][][]
  declared: boolean[]
  legal: number[]
  seen: number[]
}

const variant = ({ id, red }: ParsedTile) => (red ? 34 + Math.floor(id / 9) : id)
const kind = (tile: number) => (tile < 34 ? tile : 4 + 9 * (tile - 34))
const opponents = [1, 2, 3]

/** The pilot only covers free four-player hanchan discard decisions. */
export function learnedPosition(view: SeatView): LearnedPosition | null {
  const { match, seat, players, discardHistory } = view
  if (
    view.sanma ||
    players.length !== 4 ||
    match.points.length !== 4 ||
    match.prevalentWind < HONOR ||
    match.prevalentWind > HONOR + 1 ||
    match.round < 1 ||
    match.round > 4 ||
    !players[seat] ||
    view.riichi ||
    players[seat].riichi ||
    view.format !== 'hanchan' ||
    view.kiriageMangan ||
    !view.aka ||
    !view.riichiEnabled ||
    !view.calledKan ||
    !view.noKuikae ||
    view.declarationDiscard !== undefined ||
    !discardHistory ||
    view.concealed.length + 3 * players[seat].melds.length !== 14 ||
    view.seen.length !== NUM_TILE_TYPES
  )
    return null

  const hand = view.concealed.map(variant)
  const legal = [...new Set(hand.filter((t) => !view.forbiddenDiscards?.includes(kind(t))))].sort(
    (a, b) => a - b,
  )
  if (!legal.length) return null
  const rivers: number[][] = [[], [], [], []]
  for (const { seat: who, tile } of discardHistory) rivers[who].push(variant(tile))
  return {
    seat,
    dealer: match.dealer,
    round: 4 * (match.prevalentWind - HONOR) + match.round - 1,
    honba: match.honba,
    sticks: match.riichiSticks,
    scores: match.points.slice(),
    wallLeft: view.wallLeft,
    hand,
    indicators: view.doraIndicators.map(variant),
    rivers,
    melds: players.map((p) => p.melds.map((m) => m.tiles.map(variant))),
    declared: players.map((p) => p.riichi),
    legal,
    seen: Array.from(view.seen),
  }
}

// Keep columns in this order across training and inference. Intercepts belong
// to the trainer. Seat suffixes are clockwise offsets relative to the actor.
export const FEATURE_NAMES = [
  'dealer',
  'round',
  'finalRound',
  'honba',
  'sticks',
  'progress',
  'indicators',
  'score',
  'rank',
  'gapToFirst',
  'gapToLast',
  'lateRank',
  'melds',
  'shanten',
  'tenpai',
  'oneAway',
  'ukeire',
  'improvingKinds',
  'tenpaiOuts',
  'oneAwayOuts',
  'lateTenpai',
  'furitenWait',
  'noLiveOuts',
  'bonusKept',
  'triplets',
  'pairs',
  'valueTriplets',
  'valuePairs',
  'simpleFraction',
  'singleSuitFraction',
  'allSimples',
  'red',
  'dora',
  'honor',
  'terminal',
  'centrality',
  'seen',
  'heldAfter',
  'neighboringDora',
  'blockedSides',
  'unsafeRiichi',
  'lateLeaderUnsafe',
  'lateTrailingTenpai',
  ...opponents.flatMap((offset) =>
    [
      'dealer',
      'gap',
      'declared',
      'discards',
      'melds',
      'meldBonus',
      'sameSuitMelds',
      'valueHonor',
      'genbutsu',
      'suji',
      'riichiSuji',
      'lateMelds',
    ].map((name) => name + offset),
  ),
]

const scale = (n: number, unit: number) => Math.max(-1, Math.min(1, n / unit))

function valueHonor(id: number, seat: number, p: LearnedPosition) {
  return (
    isDragon(id) ||
    id === HONOR + Math.floor(p.round / 4) ||
    id === HONOR + ((seat - p.dealer + 4) % 4)
  )
}

/** Fraction of on-suit directions with the opposite end in this player's river. */
function suji(id: number, river: Uint8Array) {
  if (id >= HONOR) return 0
  const rank = id % 9
  if (rank < 3) return river[id + 3]
  if (rank > 5) return river[id - 3]
  return (river[id - 3] + river[id + 3]) / 2
}

/** Input is the validated projection above or its replay equivalent. No future events. */
export function learnedFeatures(p: LearnedPosition) {
  const actor = p.seat
  const seen = Uint8Array.from(p.seen)
  const dora = new Uint8Array(NUM_TILE_TYPES)
  for (const t of p.indicators) dora[doraFromIndicator(kind(t))]++
  const bonus = (t: number) => dora[kind(t)] + Number(t >= 34)
  const rivers = p.rivers.map((tiles) => {
    const marks = new Uint8Array(NUM_TILE_TYPES)
    for (const t of tiles) marks[kind(t)] = 1
    return marks
  })

  const score = p.scores[actor]
  const rank = p.scores.filter((v, s) => v > score || (v === score && s < actor)).length
  const late = Number(p.round >= 6)
  const progress = 1 - p.wallLeft / 70
  const common = [
    Number(actor === p.dealer),
    scale(p.round, 7),
    Number(p.round >= 7),
    scale(p.honba, 5),
    scale(p.sticks, 4),
    progress,
    p.indicators.length / 5,
    scale(score - 25000, 30000),
    rank / 3,
    scale(Math.max(...p.scores) - score, 30000),
    scale(score - Math.min(...p.scores), 30000),
    (late * rank) / 3,
    p.melds[actor].length / 4,
  ]
  const others = opponents.map((offset) => {
    const seat = (actor + offset) % 4
    const melds = p.melds[seat]
    const declared = Number(p.declared[seat])
    const suitCounts = [0, 0, 0, 0]
    let shownBonus = 0
    for (const meld of melds) {
      suitCounts[Math.floor(kind(meld[0]) / 9)]++
      for (const t of meld) shownBonus += bonus(t)
    }
    const facts = [
      Number(seat === p.dealer),
      scale(p.scores[seat] - score, 30000),
      declared,
      scale(p.rivers[seat].length, 20),
      melds.length / 4,
      scale(shownBonus, 5),
    ]
    return { seat, declared, facts, suitCounts, lateMelds: (progress * melds.length) / 4 }
  })

  const hand = createHand()
  hand.melds = p.melds[actor].length
  for (const tile of p.hand) hand.counts[kind(tile)]++
  const all = p.hand.concat(...p.melds[actor])
  const counts = hand.counts
  let fixedTriplets = 0,
    fixedValueTriplets = 0
  for (const meld of p.melds[actor]) {
    const id = kind(meld[0])
    if (kind(meld[1]) === id) {
      fixedTriplets++
      if (valueHonor(id, actor, p)) fixedValueTriplets++
    }
  }
  const suits = [0, 0, 0]
  let simples = 0,
    heldBonus = 0
  for (const tile of all) {
    const id = kind(tile)
    heldBonus += bonus(tile)
    if (id < HONOR) {
      suits[Math.floor(id / 9)]++
      if (!isTerminal(id)) simples++
    }
  }

  // Both fives have identical shape and visibility, but keeping the red changes value.
  function shapeAfter(id: number) {
    hand.counts[id]--
    const distance = shanten(hand)
    const improving = ukeire(hand, seen)
    hand.counts[id]++
    const outs = totalRemaining(improving)
    const furiten = distance === 0 && improving.some((t) => t.tile === id || rivers[actor][t.tile])
    return { distance, outs, furiten, kinds: improving.length }
  }
  const shapes: ReturnType<typeof shapeAfter>[] = []
  return p.legal.map((tile) => {
    const id = kind(tile)
    const { distance, outs, furiten, kinds } = (shapes[id] ??= shapeAfter(id))
    const tenpai = Number(distance === 0)
    const oneAway = Number(distance === 1)
    const suit = Math.floor(id / 9)
    const honor = id >= HONOR
    const terminal = isTerminal(id)
    const rankIndex = id % 9
    const left = !honor && rankIndex > 0
    const right = !honor && rankIndex < 8
    const simpleAfter = simples - Number(!honor && !terminal)
    let pairs = 0,
      triplets = fixedTriplets,
      valuePairs = 0,
      valueTriplets = fixedValueTriplets
    counts[id]--
    for (let k = 0; k < NUM_TILE_TYPES; k++) {
      if (counts[k] === 2) {
        pairs++
        if (valueHonor(k, actor, p)) valuePairs++
      } else if (counts[k] >= 3) {
        triplets++
        if (valueHonor(k, actor, p)) valueTriplets++
      }
    }
    counts[id]++
    if (!honor) suits[suit]--
    const suitMax = Math.max(...suits)
    if (!honor) suits[suit]++

    const safe = others.map((o) => !!rivers[o.seat][id])
    const exposed = others.reduce((n, o, i) => n + (safe[i] ? 0 : o.declared), 0) / 3
    const x = [
      ...common,
      distance / 8,
      tenpai,
      oneAway,
      scale(outs, 80),
      kinds / NUM_TILE_TYPES,
      tenpai * scale(outs, 12),
      oneAway * scale(outs, 40),
      progress * tenpai,
      Number(furiten),
      Number(!outs),
      scale(heldBonus - bonus(tile), 8),
      scale(triplets, 4),
      scale(pairs, 6),
      scale(valueTriplets, 4),
      scale(valuePairs, 4),
      simpleAfter / (all.length - 1),
      suitMax / (all.length - 1),
      Number(simpleAfter === all.length - 1),
      Number(tile >= 34),
      dora[id] / 5,
      Number(honor),
      Number(terminal),
      honor ? 0 : 1 - Math.abs(4 - rankIndex) / 4,
      seen[id] / 4,
      (hand.counts[id] - 1) / 3,
      Number((left && dora[id - 1] > 0) || (right && dora[id + 1] > 0)),
      (Number(left && seen[id - 1] === 4) + Number(right && seen[id + 1] === 4)) / 2,
      exposed,
      late * Number(rank === 0) * exposed,
      late * Number(rank === 3) * tenpai,
    ]
    for (const o of others) {
      const guarded = suji(id, rivers[o.seat])
      x.push(
        ...o.facts,
        honor ? 0 : o.suitCounts[suit] / 4,
        Number(valueHonor(id, o.seat, p)),
        rivers[o.seat][id],
        guarded,
        o.declared * guarded,
        o.lateMelds,
      )
    }
    return { tile, shanten: distance, ukeire: outs, safe, x }
  })
}
