import { decodeLog, encodeLog } from '../../core/actionLog'
import {
  STARTING_POINTS_SANMA,
  STARTING_POINTS_YONMA,
  type MatchFormat,
  type MatchState,
} from '../../core/match'
import type { LogEntry } from '../../core/round'
import { HONOR, parseTenhou, serializeTenhouOrdered, type ParsedTile } from '../../core/tiles'
import { validateWall, type WallError } from '../../core/wall'

export type Wind = 'E' | 'S' | 'W' | 'N'
export const WINDS: Wind[] = ['E', 'S', 'W', 'N']

/** The wind `seat` is sitting this round — the display half of `round.ts`'s own
 *  `HONOR + ((seat - dealer + players) % players)`, which every scoring path has always used. A
 *  seat index is **not** a wind: it only looks like one while the dealer is seat 0, which is every
 *  trainer but `/match`. `dealer` defaults to 0 for exactly those callers. */
export function seatWind(seat: number, dealer = 0, players = WINDS.length): Wind {
  return WINDS[(seat - dealer + players) % players]
}

export interface Situation {
  /** Seed backing the shanten trainer's continuous hand stream, and a pinned hand for its
   *  one-shot reveal. The shanten trainer is the only one left on this seed+hand format —
   *  every wall-based trainer (efficiency, folding, scoring, match) shares a board via the
   *  explicit `wall` below instead. Optional rather than removed: `useShantenRound.ts` shares
   *  this codec and is out of this phase's scope. */
  seed?: string
  hand?: ParsedTile[]
  /** Explicit wall in draw order for wall-based trainers: seat 0's 13 tiles, seat 1's 13, …,
   *  then the live draws, then the last 14 tiles as the dead wall — five indicator-over-ura stacks
   *  then the four rinshan tiles, so the flipped indicator is the 9th of the 14. A
   *  short wall is a prefix — the remainder is completed at random from the copies it leaves
   *. This is the deal itself, not a "prefix consumed on next draw" the way `wall` used
   *  to mean before this phase. */
  wall: ParsedTile[]
  /** Set when `wall` failed `validateWall` — `wall` is then empty and must never reach
   *  `createRound`. This is the one codec in the repo that rejects rather than silently drops
   *  (contrast `parseTenhou`, which drops a malformed digit): a wall is positionally meaningful,
   *  so repairing it would hand back a different board than the link claimed to share. */
  wallError?: WallError
  /** Every seat's decision from the deal to the situation's decision point — replayed by
   *  `replayLog` (`core/round.ts`), which consults no algorithm at all, so a shared link
   *  reproduces the exact hand that was played regardless of what any seat's algorithm is set to
   *  today. Not extra tiles: everything named here is already accounted for by `wall`. */
  log: LogEntry[]
  round: Wind
  seat: Wind
  /** Per-round overrides of the corresponding settings, pinned so a shared link
   *  reproduces the same round regardless of the receiver's preferences. */
  aka?: boolean
  /** Three-player rules: 108-tile wall (no 2m-8m), 3 seats. */
  sanma?: boolean
  /** Native Match rules. Absent on legacy links: use local kiriage and hanchan on open. */
  kiriageMangan?: boolean
  format?: MatchFormat
  /** The match context a round starts from (`core/match.ts`) — carry-in only, nothing here steps
   *  it. Named apart from `round`/`seat` (the Wind letters above) since `MatchState.round` is a
   *  different thing (which kyoku within the prevalent wind), not a rename of either. Each is
   *  omitted from the query string at its `createMatch` default, same as `round`/`seat` are at
   *  `'E'`, so an unmodified link stays exactly as short as before this field existed. */
  kyoku?: number
  honba?: number
  dealerRepeat?: number
  dealer?: number
  riichiSticks?: number
  points?: number[]
  /** Native called-sets settlement; older links leave it unset. */
  pao?: true
}

const FLAGS = ['aka', 'sanma'] as const

export function emptySituation(): Situation {
  return {
    wall: [],
    log: [],
    round: 'E',
    seat: 'E',
  }
}

export function decodeSituation(params: URLSearchParams): Situation {
  const s = emptySituation()
  const seed = params.get('seed')
  if (seed !== null) s.seed = seed
  const hand = params.get('hand')
  if (hand !== null) s.hand = parseTenhou(hand)
  s.wall = parseTenhou(params.get('wall') ?? '')
  s.log = decodeLog(params.get('log') ?? '')
  const round = params.get('round') as Wind
  const seat = params.get('seat') as Wind
  if (WINDS.includes(round)) s.round = round
  if (WINDS.includes(seat)) s.seat = seat
  for (const flag of FLAGS) {
    const v = params.get(flag.toLowerCase())
    if (v !== null) s[flag] = v !== '0'
  }
  const kiriage = params.get('kiriage')
  if (kiriage === '0' || kiriage === '1') s.kiriageMangan = kiriage === '1'
  const format = params.get('format')
  if (format === 'tonpuu' || format === 'hanchan') s.format = format
  for (const key of ['kyoku', 'honba', 'dealerRepeat', 'dealer', 'riichiSticks'] as const) {
    const v = params.get(key.toLowerCase())
    if (v === null) continue
    const n = Number(v)
    if (Number.isFinite(n)) s[key] = n
  }
  if (params.get('pao') === '1') s.pao = true
  const points = params.get('points')
  if (points !== null) {
    const parsed = points.split(',').map(Number)
    if (parsed.every(Number.isFinite)) s.points = parsed
  }

  // untrusted input: reject a malformed/over-counted wall by name rather than let it reach
  // createRound. No global setting is available at this pure-codec boundary, so a partial wall
  // with no explicit sanma flag validates against yonma — the reader's own trainer resolves the
  // real ruleset (and, for a full wall, length alone already settles it either way)
  const sanma = resolveSanma(s.wall, s.sanma, false)
  const error = validateWall(s.wall, sanma ? 3 : 4, sanma)
  if (error) {
    s.wallError = error
    s.wall = []
  }
  return s
}

/** Query string with defaults/empties omitted, e.g. "hand=123m&seed=x". */
export function encodeSituation(s: Situation): string {
  const params = new URLSearchParams()
  if (s.seed) params.set('seed', s.seed)
  if (s.hand?.length) params.set('hand', serializeTenhouOrdered(s.hand))
  if (s.wall.length) params.set('wall', serializeTenhouOrdered(s.wall))
  if (s.log.length) params.set('log', encodeLog(s.log))
  if (s.round !== 'E') params.set('round', s.round)
  if (s.seat !== 'E') params.set('seat', s.seat)
  for (const flag of FLAGS) {
    if (s[flag] !== undefined) params.set(flag.toLowerCase(), s[flag] ? '1' : '0')
  }
  if (s.kiriageMangan !== undefined) params.set('kiriage', s.kiriageMangan ? '1' : '0')
  if (s.format) params.set('format', s.format)
  if (s.kyoku !== undefined && s.kyoku !== 1) params.set('kyoku', String(s.kyoku))
  if (s.honba) params.set('honba', String(s.honba))
  if (s.dealerRepeat) params.set('dealerrepeat', String(s.dealerRepeat))
  if (s.dealer) params.set('dealer', String(s.dealer))
  if (s.riichiSticks) params.set('riichisticks', String(s.riichiSticks))
  if (s.pao) params.set('pao', '1')
  if (s.points && !pointsAtDefault(s.points, resolveSanma(s.wall, s.sanma, false))) {
    params.set('points', s.points.join(','))
  }
  return params.toString()
}

/** Whether `points` is exactly `createMatch`'s starting array for `sanma` — the comparison
 *  `encodeSituation` uses to omit an unmodified match context, same as `round`/`seat` stay out of
 *  the query string at `'E'`. */
function pointsAtDefault(points: number[], sanma: boolean): boolean {
  const start = sanma ? STARTING_POINTS_SANMA : STARTING_POINTS_YONMA
  return points.every((p) => p === start)
}

/** The `MatchState` overrides a decoded `Situation` carries, for a caller building
 *  `createMatch(sanma, matchOverrides(situation))`. Only the fields the situation actually named —
 *  `createMatch`'s own defaults fill the rest, so a key present here with value `undefined` would
 *  wrongly overwrite one of those (`{ ...overrides }` is a shallow merge), which is why this builds
 *  the object key-by-key instead of a blanket spread. The prevalent wind is one of them, set only
 *  off East: a South-round link (or `/match`'s own rewind into one) otherwise rebuilt in East. */
export function matchOverrides(
  s: Situation,
): Partial<
  Pick<
    MatchState,
    | 'prevalentWind'
    | 'round'
    | 'honba'
    | 'dealerRepeat'
    | 'dealer'
    | 'riichiSticks'
    | 'points'
    | 'pao'
  >
> {
  const out: ReturnType<typeof matchOverrides> = {}
  const wind = WINDS.indexOf(s.round)
  if (wind > 0) out.prevalentWind = HONOR + wind
  if (s.kyoku !== undefined) out.round = s.kyoku
  if (s.honba !== undefined) out.honba = s.honba
  if (s.dealerRepeat !== undefined) out.dealerRepeat = s.dealerRepeat
  if (s.dealer !== undefined) out.dealer = s.dealer
  if (s.riichiSticks !== undefined) out.riichiSticks = s.riichiSticks
  if (s.points !== undefined) out.points = s.points
  if (s.pao) out.pao = true
  return out
}

/** All tiles the situation pins down for a wall-based trainer. */
export function allTiles(s: Situation): ParsedTile[] {
  return s.wall
}

/** Ruleset a wall-based trainer runs under: a full wall's own length settles it (108 = sanma,
 *  136 = yonma) — a loaded wall wins over the reader's own setting. A short/partial wall can't be
 *  inferred from length alone, so it falls back to `flag` (the situation's own `sanma` override,
 *  when a link carries one) and then to `global` (the reader's setting). */
export function resolveSanma(
  wall: ParsedTile[],
  flag: boolean | undefined,
  global: boolean,
): boolean {
  if (wall.length === 108) return true
  if (wall.length === 136) return false
  return flag ?? global
}
