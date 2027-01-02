import { isLearnedModel, modelAlgorithm, type ModelSelection } from '../../core/modelSelection'
import { createMatch } from '../../core/match'
import { mulberry32 } from '../../core/rng'
import { playWall, type RoundOptions, type RoundState, type WinRecord } from '../../core/round'
import { HONOR, serializeTenhouOrdered, type ParsedTile } from '../../core/tiles'
import { completeWall } from '../../core/wall'
import type { YakuName } from '../../core/yaku'
import type { Settings } from '../settings/settingsStore'

type Rules = { sanma: boolean; aka: boolean; kiriageMangan: boolean; model?: ModelSelection }

export function effectiveScoringModel(rules: Rules): ModelSelection {
  const model = rules.model ?? 'classic'
  return isLearnedModel(model) && (rules.sanma || !rules.aka || rules.kiriageMangan)
    ? 'classic'
    : model
}
type Options = Rules &
  Pick<Settings['scoring'], 'testHan' | 'testFu' | 'testPoints' | 'ignoreFuOnLimit'>

export interface ScoringDeal {
  wall: ParsedTile[]
  round: RoundState
  win: WinRecord
}

/** Pinned and freshly generated walls must replay identically. Only the choice of a NEW wall
 * changes; a shared wall never goes through the lesson selector. */
export function scoringRoundOptions(wall: ParsedTile[], rules: Rules): RoundOptions {
  const rng = mulberry32(`${serializeTenhouOrdered(wall)}:round`)
  const model = effectiveScoringModel(rules)
  const classic = model === 'classic'
  return {
    sanma: rules.sanma,
    aka: rules.aka,
    kiriageMangan: rules.kiriageMangan,
    match: createMatch(rules.sanma, {
      prevalentWind: HONOR + Math.floor(rng() * (classic ? 4 : 2)),
    }),
    calls: true,
    riichi: true,
    wins: true,
    // Preserve the original wall-only replay exactly for Classic. The learned policies
    // need an unlocked red-five yonma hanchan with no kuikae and called kans enabled.
    ...(!classic && {
      format: 'hanchan' as const,
      calledKan: true,
      noKuikae: true,
      algorithms: Array.from({ length: rules.sanma ? 3 : 4 }, () => modelAlgorithm(model)),
    }),
  }
}

export function replayScoringWall(wall: ParsedTile[], rules: Rules): ScoringDeal | null {
  const round = playWall(wall, rules.sanma ? 3 : 4, scoringRoundOptions(wall, rules)).state
  return round.win ? { wall, round, win: round.win } : null
}

type Lesson = 'natural' | 'shape' | 'detail'

const SHAPE = new Set<YakuName>([
  'sanshokuDoujun',
  'ittsuu',
  'chanta',
  'junchan',
  'honitsu',
  'chinitsu',
  'toitoi',
  'sanankou',
  'sankantsu',
  'sanshokuDoukou',
  'honroutou',
  'shousangen',
  'ryanpeikou',
])
const EVENT = new Set<YakuName>(['doubleRiichi', 'rinshan', 'chankan', 'haitei', 'houtei'])

function lessonFor(turn: number, options: Options): Lesson {
  if (turn < 0.4) return 'natural'
  if (!options.testHan && !options.testPoints) return 'detail'
  return turn < 0.6 ? 'detail' : 'shape'
}

/** Two is a hit, one a useful alternative, zero keeps the first natural win. No hand or yaku
 * is worth more here just because it scores more points. Seven pairs and iipeikou already occur
 * relatively often; keep one as a backup rather than letting them crowd out other shapes. */
function priority({ score, melds }: WinRecord, lesson: Lesson, options: Options): number {
  if (score.yakuman.length || lesson === 'natural') return 0
  if (lesson === 'shape') {
    if (score.yaku.some(({ name }) => SHAPE.has(name))) return 2
    return Number(score.yaku.some(({ name }) => name === 'iipeikou' || name === 'chiitoitsu'))
  }
  if ((options.testHan || options.testPoints) && score.yaku.some(({ name }) => EVENT.has(name))) {
    return 2
  }
  // Don't seek fu that is neither graded nor needed to work out the payment.
  const fuMatters =
    (options.testFu && !(options.ignoreFuOnLimit && score.han >= 5)) ||
    (options.testPoints && !score.limit)
  if (!fuMatters) return 0
  if (score.fu >= 50 || melds.some(({ kind }) => kind === 'ankan' || kind === 'minkan')) return 2
  return Number(score.fu === 25)
}

const MAX_WALLS = 40 // original no-win budget; never increased for variety
const EXTRA_WALLS = 5 // after the first win, including walls without a winner

export async function findScoringDeal(
  options: Options,
  {
    signal,
    roll = Math.random,
    dealWall = () => completeWall([], options.sanma, options.aka),
    yieldTurn = () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  }: {
    signal?: AbortSignal
    roll?: () => number
    dealWall?: () => ParsedTile[]
    yieldTurn?: () => Promise<void>
  } = {},
): Promise<ScoringDeal | null> {
  const lesson = lessonFor(roll(), options)
  let best: ScoringDeal | null = null
  let bestPriority = -1
  let limit = MAX_WALLS
  for (let i = 0; i < limit; i++) {
    if (signal?.aborted) return null
    const deal = replayScoringWall(dealWall(), options)
    if (deal) {
      if (!best) {
        // A naturally drawn yakuman is never replaced; later ones aren't sought out.
        if (lesson === 'natural' || deal.win.score.yakuman.length) return deal
        limit = Math.min(limit, i + 1 + EXTRA_WALLS)
      }
      const rank = priority(deal.win, lesson, options)
      if (rank === 2) return deal
      if (rank > bestPriority) {
        best = deal
        bestPriority = rank
      }
    }
    if (i + 1 < limit) await yieldTurn()
  }
  return best
}
