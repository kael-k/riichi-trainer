import { evTurnDecision, type EvTurnDecision } from './algorithm'
import { daisangenFeeds, type DaisangenFeed } from './reviewDaisangen'
import { openRowEvidence, type OpenRowEvidence } from './reviewOpenRow'
import { callShape, discardShape, type CallShape, type DiscardShape } from './reviewShape'
import { inferHououThreats, type HououOpenContext } from './hououThreat'
import { yakumanClues, type YakumanClue } from './reviewYakuman'
import type { Meld } from './agari'
import { assessDiscards, type SafetyTier, type TileDanger } from './danger'
import { evaluateDiscards, type DiscardOption } from './efficiency'
import { learnedPosition } from './learnedFeatures'
import { captureDiscardAnalysis, type DiscardAnalysisSnapshot } from './discardAnalysis'
import {
  choosePricedCall,
  DEFAULT_EV_SEAT,
  foldEv,
  foldRanking,
  rankCalls,
  rankDiscards,
  type DiscardEv,
  type EvObjective,
  type EvOptions,
} from './ev'
import { EV_MODELS, type EvModelName } from './evModel'
import { tileCount, type Hand } from './hand'
import {
  beginTurn,
  canChi,
  claimOptions,
  concealedTiles,
  createRound,
  forbiddenDiscards,
  isManual,
  replayLog,
  seatView,
  seatWaits,
  seenBy as seenByMatch,
  stepRound,
  threatViews,
  wallDrawnCount,
  type LogEntry,
  type RoundOptions,
  type RoundState,
  type PendingClaim,
  type WinRecord,
} from './round'
import type { MatchState } from './match'
import { isFuriten, type Call, type SeatAlgorithm } from './policy'
import type { ParsedTile, RiverTile, TileId } from './tiles'
import { INITIAL_HAND_SIZE, TILES_PER_KIND } from './wall'

/**
 * Pure, React-free primitives for stepping a match, reading what a seat can see, and replaying its
 * own discards. Every trainer (`useEfficiencyRound`, `useFoldingRound`, and this phase's later
 * additions) composes these instead of reimplementing them — three separate implementations of
 * "what this seat can see" and two of "run every seat back round to me" was the duplication a
 * pre-Phase-1 audit found. Grading, session state and everything React-specific stay with each
 * consumer; this module holds only the mechanics every consumer shares.
 */

/** The two fields every consumer needs to step or read a match: the state itself and the rules it
 *  is running under. There is deliberately no "your seat" here — which seat a trainer grades and
 *  which seat a page draws the board from are both that consumer's own business, and a layer-1
 *  function that had an opinion about it is what made grading and perspective the same field for
 *  as long as they were. */
export interface TableCore {
  round: RoundState
  options: RoundOptions
}

/** Whose turn it is right now: `round.seat`, except that a pending claim outranks the turn order
 *  — the seat being asked is the one holding the decision, and nothing draws or discards until it
 *  answers. One expression, but the override is easy to re-derive wrongly, and every reader of
 *  "the current seat" has to agree about it. */
export function actingSeat(core: TableCore): number {
  return core.round.claim?.seat ?? core.round.seat
}

/** What `seat` can see: every face-up tile plus its own hand. Thin wrapper over `round.ts`'s
 *  exported `seenBy` — the canonical computation lives there (not here) because this module
 *  imports the stepper from `round.ts`, and `round.ts` must not import back. */
export function seenBy(core: TableCore, seat: number): Uint8Array {
  return seenByMatch(core.round, core.round.players[seat])
}

/** Plays every seat the engine decides for, stopping at the next manual seat — or when the hand
 *  ends, or when a discard leaves a manual seat a claim to answer. A no-op when it is already a
 *  manual seat's turn, e.g. a one-seat solo match. It carries no opponents-on/off branch and no
 *  next-draw of its own: each consumer layers its own stop condition and its own `beginTurn` on
 *  top (efficiency stops at tenpai, folding stops when the hand ends).
 *
 *  "The seat that stops it" is each player's own `algorithm`, never a designated seat: with
 *  several manual seats every one of them has to get its turn, and which seat a board is *drawn*
 *  from is a page's own business the engine never sees.
 *
 *  With no manual seat at all this now plays the hand out rather than stopping after one circuit.
 *  That is the point rather than an oversight — it is what lets a reader put every seat on an
 *  algorithm and watch a hand play itself — and `stepRound`'s own 400-turn backstop is
 *  what catches a rule bug that would otherwise spin forever. Events are dropped here because a
 *  caller that wants them consumes `stepRound` directly. */
export function goRound(core: TableCore): void {
  for (const _event of stepRound(core.round, core.options, (s) => !isManual(s, s.seat)));
}

/** A render-ready mirror of the match. Every array is a fresh copy — mutating the match after a
 *  snapshot was taken never mutates that snapshot — except `liveWallSnapshot`/`deadWallSnapshot`/
 *  `wall`, passed through by reference since `createRound` never mutates them once the deal is
 *  done. Carries no trainer-specific field — no score, no clock, no grading result and no
 *  `finished` flag: each consumer derives its own end condition (efficiency: hand below 14 tiles;
 *  folding: `match.ended`/wall-out).
 *
 *  Uniformly per-seat: there is no `hand`/`drawn` pair naming one privileged seat any more. A page
 *  showing a hand picks the seat it wants and splits its 14th tile itself with `splitDrawn`, which
 *  is what lets perspective move without the snapshot having an opinion about it. */
export interface TableSnapshot {
  turn: number
  doraIndicators: ParsedTile[]
  rivers: RiverTile[][]
  hands: ParsedTile[][]
  melds: Meld[][]
  nuki: ParsedTile[][]
  forbiddenDiscards?: TileId[]
  riichi: boolean[]
  /** What each seat is actually being played by right now, read off the live `PlayerState` — the
   *  seat panel shows it, and folding's reveal gate keys "a seat somebody plays" off it. */
  algorithms: SeatAlgorithm[]
  liveWall: ParsedTile[]
  deadWall: ParsedTile[]
  liveWallSnapshot: ParsedTile[]
  liveWallDrawn: number
  deadWallSnapshot: ParsedTile[]
  replacements: number
  ended: RoundState['ended']
  win: WinRecord | undefined
  wall: ParsedTile[]
  /** Every seat's starting 13 tiles, in dealing order — the front slice of `wall` the wall-reveal
   *  display draws greyed-out ahead of the live pool, so it can show the whole wall as built rather
   *  than just what is left to draw. */
  dealtTiles: ParsedTile[]
  /** Whose turn it is right now (`actingSeat`) — the seat a discard would come from, or the seat
   *  a pending claim is waiting on. Not "your seat": nothing here knows which seat a trainer
   *  grades or which one a page draws at the bottom. */
  seat: number
  /** The claim the board is waiting on, if any: while it is set nothing draws and nothing
   *  discards until it is answered. */
  claim: PendingClaim | undefined
  /** The 14th tile currently in somebody's hand, and whose it is — `undefined` whenever nothing is
   *  drawn (mid-claim, or between hands). `hands[seat]` always has it mixed in (`concealedTiles`,
   *  sorted), so a page that wants it shown apart passes this through `splitDrawn` for the seat it
   *  is drawing. */
  drawn: { seat: number; tile: ParsedTile } | undefined
  /** Each seat's own tenpai/waits/furiten (`seatRead`). Present whenever the reader can already
   *  see that seat's tiles — a seat they play, any seat once the hand is over, and every seat
   *  while the board's own reveal switch is on (`showReads`, which callers pass as
   *  `showSeatWaits || showOpponentHands`) — since a furiten read is nothing the tiles do not
   *  already say. `undefined` otherwise: `waits` runs `improvingTiles` (~34 shanten probes) per
   *  seat, and nobody asked to pay that for a hand they cannot see. Whether the *wait tiles* are
   *  then drawn is `showSeatWaits`' own business, one layer up in `SeatStrip`. */
  seatReads: (SeatRead | undefined)[]
  /** The match this round sits inside — points, honba, dealer, riichi sticks, which round.
   *  One field, not flattened, since it is one thing a table reads together (`core/match.ts`). */
  match: MatchState
}

/** Separates a drawn tile out of a hand for display — the 14th tile shown apart from the rest,
 *  which is how tedashi/tsumogiri reads on a felt. `drawn` is returned exactly as given (even when
 *  it isn't found in `tiles`, which should not normally happen): only whether `tiles` itself gets
 *  spliced depends on the lookup. Every page that shows a hand goes through this, keyed off
 *  `TableSnapshot.drawn` — the snapshot itself no longer splits one privileged seat out. */
export function splitDrawn(
  tiles: ParsedTile[],
  drawn: ParsedTile | undefined,
): { tiles: ParsedTile[]; drawn: ParsedTile | undefined } {
  if (!drawn) return { tiles, drawn: undefined }
  const i = tiles.findIndex((t) => t.id === drawn.id && t.red === drawn.red)
  return { tiles: i >= 0 ? [...tiles.slice(0, i), ...tiles.slice(i + 1)] : tiles, drawn }
}

/** Builds a `TableSnapshot` for `core` as the match stands right now. `showReads` is "the reader
 *  can see everyone's tiles" — `showSeatWaits || showOpponentHands` at every call site — and only
 *  widens which seats get a `SeatRead`. */
export function snapshotTable(core: TableCore, showReads = false): TableSnapshot {
  const { round, options } = core
  const drawnTile = round.players[round.seat].drawn
  return {
    turn: round.turn,
    forbiddenDiscards: forbiddenDiscards(round, options, round.seat),
    doraIndicators: [...round.doraIndicators],
    rivers: round.players.map((p) => [...p.river]),
    hands: round.players.map((p) => concealedTiles(p)),
    melds: round.players.map((p) => [...p.melds]),
    nuki: round.players.map((p) => [...p.nuki]),
    riichi: round.players.map((p) => p.riichiAt !== undefined),
    algorithms: round.players.map((p) => p.algorithm),
    liveWall: [...round.liveWall],
    deadWall: [...round.deadWall],
    liveWallSnapshot: round.liveWallSnapshot,
    liveWallDrawn: wallDrawnCount(round),
    deadWallSnapshot: round.deadWallSnapshot,
    replacements: round.replacements,
    ended: round.ended,
    win: round.win,
    wall: round.wall,
    dealtTiles: round.wall.slice(0, round.players.length * INITIAL_HAND_SIZE),
    seat: actingSeat(core),
    claim: round.claim,
    drawn: drawnTile ? { seat: round.seat, tile: drawnTile } : undefined,
    // `round.ended` is in here rather than left to the caller because it is snapshot-time truth:
    // every trainer turns the hands face-up once the hand is over, and a furiten mark on a hand
    // you are already looking at is not a reveal
    seatReads: round.players.map((_, seat) =>
      showReads || round.ended || isManual(round, seat)
        ? seatRead(round, seat, options.sanma)
        : undefined,
    ),
    // a fresh copy, not a reference: `points` mutates in place on a riichi declaration
    // (`round.ts`), and a snapshot must not move under whoever holds it
    match: { ...round.match, points: [...round.match.points] },
  }
}

/** Per-turn analysis for one seat, computed lazily and cached per object: the
 *  solitaire trainer never reads `danger`, the folding trainer never reads `ranked`, and
 *  `evaluateDiscards` costs roughly 476 shanten probes per turn — nobody should pay for analysis
 *  they never read. An analysis object is a snapshot of one moment in the strong sense: it holds
 *  its own copy of the hand, so its numbers describe the board as it stood when it was built no
 *  matter how much later a getter is first read. That is what lets a discard be graded against the
 *  14-tile hand that made it even though the engine reports the discard once the tile has already
 *  gone. */
export interface TableAnalysis {
  /** The seat's own hand at the moment this was built — a copy, so it still reads as 14 tiles
   *  after the discard it is grading has left the live one. */
  readonly hand: Hand
  /** The 14th tile, captured alongside `hand` rather than on it — `Hand` itself tracks no
   *  redness or draw identity any more (T1), so this is where that moment's answer lives. */
  readonly drawn?: ParsedTile
  readonly seen: Uint8Array
  readonly ranked: DiscardOption[]
  readonly danger: TileDanger[]
}

/** What a seat's own tenpai/waits/furiten reads as, from that seat's point of view — the seat
 *  panel's `showSeatWaits` badge, and its more expensive cousin: `waits` runs `improvingTiles`,
 *  ~34 shanten probes, so a caller gates this on the setting being on and computes it inside its
 *  own snapshot builder, never per render and never when the setting is off. */
export interface SeatRead {
  tenpai: boolean
  /** Wait tiles with copies still unseen from *this* seat's own point of view. */
  waits: { tile: TileId; remaining: number }[]
  /** Discard-based (a wait among the seat's past discards) or temporary (`missedWin`) — either way,
   *  a furiten seat cannot ron (`tryWin`, guarded by a regression test in `round.test.ts`). */
  furiten: boolean
}

/** Builds `seat`'s own `SeatRead` from `state` as it stands right now. */
export function seatRead(state: RoundState, seat: number, sanma: boolean): SeatRead {
  const player = state.players[seat]
  // `seatWaits`, not `waits`: this runs on the live hand, which holds fourteen for the whole time
  // the acting seat is deciding, and `waits` on fourteen answers the union of every discard's
  // wait rather than this hand's own — see its doc comment for what that did to the furiten mark
  const waitTiles = seatWaits(player, sanma)
  const seen = seenByMatch(state, player)
  return {
    tenpai: waitTiles.length > 0,
    waits: waitTiles.map((tile) => ({ tile, remaining: TILES_PER_KIND - seen[tile] })),
    furiten: isFuriten(waitTiles, seat, state.discards) || player.missedWin,
  }
}

/** Builds a `TableAnalysis` pinned to `seat`'s hand as it stands right now.
 *
 *  The hand is **copied**, not referenced: `evaluateDiscards`/`assessDiscards` run whenever a
 *  getter is first read, which for a discard is after `finishTurn` has already taken the tile out
 *  of the live hand — ranking that would score 13 tiles and silently mis-grade every throw. A
 *  34-byte `Uint8Array` copy per turn is nothing next to the ~476 shanten probes it protects, and
 *  it turns "read these getters synchronously or else" from a rule every consumer had to remember
 *  into one that cannot be broken. `seen` is likewise read at build time.
 *
 *  Still per-moment: build a new one after the board moves rather than reusing an old one. */
/** One seat's whole push/fold arithmetic, priced under that seat's own EV model and objective —
 *  the priced decision as data — both branches, every candidate, every term
 *  (`docs/model/push-fold.md#the-terms-are-the-output`). */
export interface SeatEv {
  seat: number
  model: EvModelName
  objective: EvObjective
  /** Best first, exactly as the seat itself would rank them. */
  push: DiscardEv[]
  fold: DiscardEv
  /** Which branch the seat would actually take — the same comparison `ALGORITHMS.ev` makes. */
  best: 'push' | 'fold'
  /** Why the model may not speak about this ruleset, when it may not
   *  (`docs/model/limits.md#sanma`). Never
   *  a silent swap: the numbers below it were still produced by the model that was asked. */
  unsupported: string | null
}

/**
 * Prices `seat` through the EV identity, on demand.
 *
 * **On demand, and not from a getter beside `ranked`/`danger`,** because this is not the same
 * order of cost: an exact ranking is hundreds of milliseconds at 2-shanten where the other two are
 * a handful. A board that priced every turn on the chance somebody looked would be a board nobody
 * wants to play on. Whoever renders it asks for it.
 *
 * `null` when the seat is not mid-turn — `rankDiscards` needs the fourteen-tile hand and refuses
 * anything else, for the same reason the two models may not borrow from each other.
 */
export function evOf(core: TableCore, seat: number): SeatEv | null {
  const player = core.round.players[seat]
  if (tileCount(player.hand) % 3 !== 2) return null
  const view = seatView(core.round, core.options, seat)
  const { model, objective } = player.ev
  const opts = { model: EV_MODELS[model], objective }
  const push = rankDiscards(view, opts)
  const fold = foldEv(view, opts)
  return {
    seat,
    model,
    objective,
    push,
    fold,
    best: push[0] !== undefined && push[0].ev >= fold.ev ? 'push' : 'fold',
    unsupported: EV_MODELS[model].unsupported(core.options.sanma),
  }
}

/**
 * Every held tile's fold price for `seat`, on demand — the folding trainer's own reading of
 * `core/ev.ts`, never a formula the feature writes itself, so a model change moves what it grades.
 *
 * Unlike `evOf`, `opts.model` is not read off `player.ev`: the graded seat is a person, not an
 * `'ev'` seat, so the trainer's own setting picks the model and passes it in here. `null` under the
 * same rule `evOf` follows — `foldRanking` needs the fourteen-tile hand mid-turn.
 */
export function foldRankingOf(core: TableCore, seat: number, opts?: EvOptions): DiscardEv[] | null {
  const player = core.round.players[seat]
  if (tileCount(player.hand) % 3 !== 2) return null
  const view = seatView(core.round, core.options, seat)
  return foldRanking(view, { model: EV_MODELS.houou, ...opts })
}

/**
 * Capture an owned public-only analysis job at an actual discard decision. This does no expensive
 * search itself. Consumers may retain it after the board advances and send it to the analysis
 * worker; never send the live TableCore or the full wall. A claim/ending is not a discard choice.
 */
export function discardAnalysisSnapshotOf(
  core: TableCore,
  seat: number,
): DiscardAnalysisSnapshot | null {
  const { round, options } = core
  if (round.ended || round.claim || round.seat !== seat) return null
  const player = round.players[seat]
  if (
    !player ||
    tileCount(player.hand) % 3 !== 2 ||
    (player.riichiAt !== undefined && !player.drawn)
  )
    return null
  return captureDiscardAnalysis(seatView(round, options, seat))
}

/**
 * Every held tile's push price for `seat`, on demand — the efficiency trainer's own reading of
 * `core/ev.ts`, on the same terms `foldRankingOf` reads the fold branch on: the trainer's own
 * setting picks the model, never `player.ev`, and `null` under the same mid-turn rule.
 *
 * **Always `exhaustive: true`**, whatever `opts` asks: efficiency's own request is "rate every
 * possible discard", and `rankDiscards`' default candidate union exists to make an `'ev'` seat's
 * own turn cheap, not to answer that question. The cost is real — the DP runs once per held tile
 * rather than once per ~5 candidates — and efficiency's own turns are usually low shanten, where
 * that DP is cheapest.
 */
export function pushRankingOf(core: TableCore, seat: number, opts?: EvOptions): DiscardEv[] | null {
  const player = core.round.players[seat]
  if (tileCount(player.hand) % 3 !== 2) return null
  const view = seatView(core.round, core.options, seat)
  return rankDiscards(view, { model: EV_MODELS.houou, ...opts, exhaustive: true })
}

export function analysisOf(core: TableCore, seat: number): TableAnalysis {
  const player = core.round.players[seat]
  const hand: Hand = {
    counts: new Uint8Array(player.hand.counts),
    melds: player.hand.melds,
  }
  const threats = threatViews(core.round)
  const seen = seenBy(core, seat)
  let rankedCache: DiscardOption[] | undefined
  let dangerCache: TileDanger[] | undefined

  return {
    hand,
    drawn: player.drawn,
    seen,
    get ranked() {
      return (rankedCache ??= evaluateDiscards(hand, seen, core.options.sanma))
    },
    get danger() {
      return (dangerCache ??= assessDiscards(hand, threats, seen, core.options.sanma))
    },
  }
}

/** The rules a recorded round was played under — `TenhouRules` without the match format, which
 *  nothing inside one round reads. */
export interface ReplayRules {
  sanma: boolean
  aka: boolean
  kiriageMangan: boolean
}

/** One recorded round, as `replayTo` reads it — `ImportedRound`'s and `TenhouRoundInput`'s own
 *  three fields. `match` is the round's **starting** match, never one a riichi already moved. */
export interface RecordedRound {
  match: MatchState
  wall: ParsedTile[]
  log: readonly LogEntry[]
}

/**
 * The board just before `log[at]` was decided — **the one way to rebuild a recorded position**,
 * for the replay viewer and the stats worker alike. `at === log.length` is the round's end.
 *
 * Every seat is `'manual'`, so nothing is decided for anybody past the log. What "just before"
 * means depends on whose decision `log[at]` is:
 *
 * - **A reaction to a discard** (a call, a pass, a ron) runs with `claims` on, so `replayLog`
 *   stops with that discard's claim still open — the caller holds thirteen and nobody has drawn.
 *   The seat it is open *for* may be an earlier one in claim order that replay asks and live
 *   never did; the discard and the hands are the same either way.
 * - **Anything else** is the acting seat's own, and it decides holding fourteen: `claims` off,
 *   so replay passes every claim the log leaves unanswered, then the turn is begun with the same
 *   `drawn` guard `stepRound` uses and the tsumo declined, exactly as replay declines one the log
 *   does not take. After a pon the caller already holds fourteen and `beginTurn` draws nothing.
 * - **The log's end** (`at >= log.length`) decides nothing at all. A round that ended did so inside
 *   the log; one the importer cut short before an ending the engine does not model (an
 *   `ImportNotice`: a double ron, an abortive draw, …) stops where it was cut, with `claims` on so
 *   its last discard's claim stays open and no turn begun. Passing that claim would mark the
 *   record's real winners furiten, and the next seat's draw is one the record never had.
 *
 * Accepted edges: a ron on the last discard (houtei) is not suspended — replay never stops on a
 * dry wall — so the step before one shows as the exhaustive draw; a manual seat's own offer
 * (kyuushu, a rinshan tsumo) is still open at the discard that declined it, since `beginTurn`
 * asks whatever `claims` says; and a round cut before an action the engine refused ends without
 * the acting seat's next draw, even where the record has it. Nothing but a prompt reads the
 * first two, and a replay draws none.
 */
export function replayTo(round: RecordedRound, rules: ReplayRules, at: number): TableCore {
  const players = rules.sanma ? 3 : 4
  const next = round.log[at]
  const end = at >= round.log.length
  const options: RoundOptions = {
    sanma: rules.sanma,
    aka: rules.aka,
    kiriageMangan: rules.kiriageMangan,
    match: round.match,
    calls: true,
    riichi: true,
    wins: true,
    calledKan: true,
    noKuikae: true,
    claims:
      end ||
      next?.kind === 'call' ||
      next?.kind === 'pass' ||
      (next?.kind === 'win' && next.from !== undefined),
    algorithms: Array<SeatAlgorithm>(players).fill('manual'),
  }
  const state = createRound(round.wall, players, options)
  replayLog(state, options, round.log.slice(0, at))
  // a no-op on an ended round or an open claim — `beginTurn` guards both itself
  const beforeFourWinds = next?.kind === 'abort' && next.reason === 'four-winds'
  if (!end && !beforeFourWinds && state.players[state.seat].drawn === undefined) {
    beginTurn(state, options, true)
  }
  return { round: state, options }
}

/** A row's stats request: the round as recorded through the action, and which entry it is — the
 *  kind, the seat and the tile are read off `round.log[at]`. Plain data: it crosses a Worker
 *  boundary by structured clone. */
export interface StatsJob {
  round: RecordedRound
  rules: ReplayRules
  at: number
  /** Only for revealed native actors; the worker projects the pre-action public view. */
  learnedFormat?: import('./match').MatchFormat
  /** Captured from a live Houou seat. Imported games and other players have no Houou
   * configuration; the policy is then a counterfactual under the explicitly labelled default. */
  hououObjective?: EvObjective
  /** Only imported playback asks for the public yakuman diagnostic. */
  importedReplay?: true
  /** Research fixtures only. Normal review produces one public Heuristic row. */
  includeLegacyReference?: true
}

/** One discard as a model priced it. `dealIn` is this turn's union across threats; `ev` is
 *  expected points over the rest of the hand. */
export interface PricedDiscard {
  tile: TileId
  ev: number
  dealIn: number
}

interface ModelHead {
  model: EvModelName
  /** Always `'points'` here, and named anyway: points and placement name different discards. */
  objective: EvObjective
}

/** The model may not speak about this ruleset (`EvModel.unsupported`): no
 *  numbers at all, never an unannounced reference-model substitute. */
export interface UnsupportedPrice extends ModelHead {
  unsupported: true
}

export interface DiscardPrice extends ModelHead {
  unsupported: false
  /** The tile thrown, and the model's best — the same entry when they agree. */
  chosen: PricedDiscard
  best: PricedDiscard
}

export interface CallPrice extends ModelHead {
  unsupported: false
  /** The call actually made — `null` when `rankCalls`' screen pruned it (it raises shanten, or
   *  leaves no yaku route): not priced, which is not the same as worth nothing. */
  call: number | null
  pass: number
  /** `call: null` is the pass. */
  best: { call: Call | null; ev: number }
}

export interface ReviewOpenRead {
  seat: number
  /** Position relative to this hand's dealer (0 = East), not the seat in East 1. */
  wind: number
  evidence: HououOpenContext
  /** Present only when the public discard-row threshold also flags. */
  rowWatch?: OpenRowEvidence['row']
  /** Point-priced immediate ron term, not placement EV. Zero where that seat has no share. */
  recorded?: { tile: TileId; risk: number }
  recommended?: { tile: TileId; risk: number }
  lossIfRon?: number
}

interface PolicyHead {
  openReads?: ReviewOpenRead[]
  /** Threshold matches for seats not already priced as inferred open threats. */
  openWatches?: { seat: number; wind: number; row: OpenRowEvidence['row']; melds: number }[]
  objective: EvObjective
  source: 'live' | 'reference'
}

export type HououPolicy = PolicyHead &
  (
    | { kind: 'turn'; decision: EvTurnDecision }
    | { kind: 'reaction'; call: Call | null; bestCallValue: number | null; passValue: number }
  )

/** What one discard or call row says under each model — plain data, structured-clone safe. */
export type ActionStats =
  | {
      kind: 'discard'
      /** Known revealed native actor's public-only snapshot, never imported filler. */
      learnedSnapshot?: DiscardAnalysisSnapshot
      efficiency?: DiscardShape
      yakumanClues?: YakumanClue[]
      models: (DiscardPrice | UnsupportedPrice)[]
      policy?: HououPolicy
      /** The heuristic's tier for the tile thrown and the safest tier held (`core/danger.ts`).
       *  Absent with nobody in riichi: this generic tier does not rate inferred open threats. */
      danger?: { tier: SafetyTier; safest: SafetyTier }
    }
  | {
      kind: 'call'
      models: (CallPrice | UnsupportedPrice)[]
      policy?: HououPolicy
      ronOffered?: true
      efficiency?: CallShape
      /** Every legal meld at this decision; nullable point EV means screened, not zero. */
      alternatives?: { call: Call; ev: number | null; shape: CallShape }[]
    }

const PUBLIC_STATS_MODELS: readonly EvModelName[] = ['houou']
const REFERENCE_STATS_MODELS: readonly EvModelName[] = ['statistical', 'houou']

/**
 * Prices `log[at]` under Heuristic (optionally the historical reference for diagnostics), on demand — `evOf`'s rule, and heavier: an exhaustive
 * ranking per model, so it belongs off the main thread and never in a getter.
 *
 * `null` for anything that is not a decision with a price: a kita, a kan, a win, an abort, a ron offer,
 * and the discard of a seat already in riichi, which is tsumogiri by rule rather than by choice.
 */
export function actionStats(job: StatsJob): ActionStats | null {
  const entry = job.round.log[job.at]
  if (entry?.kind !== 'discard' && entry?.kind !== 'call' && entry?.kind !== 'pass') return null
  const core = replayTo(job.round, job.rules, job.at)
  const seat = entry.seat
  if (entry.kind === 'discard' && core.round.players[seat].riichiAt !== undefined) return null

  const policyHead: PolicyHead = {
    objective: job.hououObjective ?? DEFAULT_EV_SEAT.objective,
    source: job.hououObjective === undefined ? 'reference' : 'live',
  }
  const hououOpts = { model: EV_MODELS.houou, objective: policyHead.objective }
  const supported = EV_MODELS.houou.unsupported(job.rules.sanma) === null
  const view = seatView(core.round, core.options, seat)
  // replayTo intentionally creates manual seats. Supply the hypothetical policy's own
  // configuration without spreading/eagerly evaluating the seat's lazy getters.
  const policyView = Object.create(view, {
    ev: {
      value: {
        model: 'houou',
        objective: policyHead.objective,
      },
    },
  }) as typeof view

  if (supported) {
    const n = view.players.length
    const wind = (opponent: number) => (opponent - view.match.dealer + n) % n
    const reads: ReviewOpenRead[] = inferHououThreats(policyView).map(
      ({ view: opponent, open }) => ({
        seat: opponent.seat,
        wind: wind(opponent.seat),
        evidence: open,
      }),
    )
    if (reads.length) policyHead.openReads = reads
    for (const opponent of view.players.keys()) {
      const watch = openRowEvidence(view, opponent)
      if (!watch?.flagged) continue
      const read = reads.find((r) => r.seat === opponent)
      if (read) read.rowWatch = watch.row
      else
        (policyHead.openWatches ??= []).push({
          seat: opponent,
          wind: wind(opponent),
          row: watch.row,
          melds: watch.melds,
        })
    }
  }

  const price = <T>(rank: (opts: EvOptions) => T) =>
    (job.includeLegacyReference ? REFERENCE_STATS_MODELS : PUBLIC_STATS_MODELS).map(
      (model): (T & ModelHead & { unsupported: false }) | UnsupportedPrice => {
        const head = { model, objective: 'points' as const }
        if (EV_MODELS[model].unsupported(job.rules.sanma) !== null) {
          return { ...head, unsupported: true }
        }
        return {
          ...head,
          unsupported: false,
          ...rank({ model: EV_MODELS[model], objective: 'points' }),
        }
      },
    )

  if (entry.kind === 'discard') {
    // A historical house-rules/legacy kuikae is replayable, but has no legal price today.
    const forbidden = forbiddenDiscards(core.round, core.options, seat)
    if (forbidden?.includes(entry.tile.id)) return null
    const policy: HououPolicy | undefined = supported
      ? { ...policyHead, kind: 'turn', decision: evTurnDecision(policyView) }
      : undefined
    const priced = ({ tile, ev, dealIn }: DiscardEv): PricedDiscard => ({ tile, ev, dealIn })
    const models = price((opts) => {
      // mid-turn by construction: `replayTo` hands a discarding seat its fourteen
      const ranked = pushRankingOf(core, seat, opts)!
      const chosen = ranked.find((d) => d.tile === entry.tile.id)!
      if (opts.model === EV_MODELS.houou && policy?.openReads) {
        const action = policy.decision.action
        const alternate =
          action.kind === 'discard' && action.tile !== entry.tile.id
            ? ranked.find((d) => d.tile === action.tile)
            : undefined
        for (const read of policy.openReads) {
          const term = chosen.terms.find((t) => t.kind === 'dealIn' && t.seat === read.seat)
          const alt = alternate?.terms.find((t) => t.kind === 'dealIn' && t.seat === read.seat)
          read.recorded = { tile: chosen.tile, risk: term?.probability ?? 0 }
          if (alternate) read.recommended = { tile: alternate.tile, risk: alt?.probability ?? 0 }
          const impact = term ?? alt
          if (impact) read.lossIfRon = -impact.value
        }
      }
      return {
        chosen: priced(chosen),
        best: priced(ranked[0]),
      }
    })
    const efficiency = discardShape(view, entry.tile.id)
    const dragonFeeds: DaisangenFeed[] = job.importedReplay
      ? daisangenFeeds(view, entry.tile.id)
      : []
    const clues = job.importedReplay ? yakumanClues(view, entry.tile.id, dragonFeeds) : []
    const learnedView =
      job.learnedFormat && !job.importedReplay ? { ...view, format: job.learnedFormat } : undefined
    const learnedSnapshot =
      learnedView &&
      learnedPosition(learnedView) &&
      learnedView.concealed.some((t) => t.id === entry.tile.id && t.red === entry.tile.red)
        ? captureDiscardAnalysis(learnedView)
        : undefined
    const stats = {
      kind: 'discard' as const,
      ...(learnedSnapshot ? { learnedSnapshot } : {}),
      models,
      policy,
      efficiency,
      ...(clues.length > 0 ? { yakumanClues: clues } : {}),
    }
    if (threatViews(core.round).length === 0) return stats
    const danger = analysisOf(core, seat).danger
    const tier = danger.find((d) => d.tile === entry.tile.id)!.tier
    const safest = danger.find((d) => !forbidden?.includes(d.tile))?.tier ?? tier
    return { ...stats, danger: { tier, safest } }
  }

  const lastDiscard = core.round.discards.at(-1)
  if (!lastDiscard) return null
  const call = entry.kind === 'call' ? entry.call : null
  const from = entry.kind === 'call' ? entry.from : lastDiscard.seat
  // the claim is still open, so the discard it hangs on is the last one made
  const tile = lastDiscard.tile
  const chi = canChi(core.round, core.options, seat, from)
  const offers = claimOptions(core.round, core.options, seat, tile, from)
  // rankCalls compares melds with passing; it has no counterfactual for declining a win.
  if (!offers.length) return null
  if (offers.some((o) => o.kind === 'ron')) return { kind: 'call', models: [], ronOffered: true }
  if (
    call &&
    !offers.some((legal) => legal.kind === call.kind && legal.from.join() === call.from.join())
  )
    return null
  let alternatives: Extract<ActionStats, { kind: 'call' }>['alternatives']
  const models = price((opts) => {
    const ranked = rankCalls(view, tile, chi, opts)
    if (opts.model?.name === 'houou')
      alternatives = offers.flatMap((offer) => {
        if (offer.kind === 'ron') return []
        const candidate: Call = { kind: offer.kind, from: offer.from }
        const scored = ranked.find(
          (r) => r.call?.kind === candidate.kind && r.call.from.join() === candidate.from.join(),
        )
        return [
          { call: candidate, ev: scored?.ev ?? null, shape: callShape(view, tile.id, candidate) },
        ]
      })
    const made = ranked.find(
      (row) => call && row.call?.kind === call.kind && row.call.from.join() === call.from.join(),
    )
    return {
      call: made?.ev ?? null,
      // A real legal meld existed, even when every call branch was screened.
      pass: ranked.find((row) => row.call === null)!.ev,
      best: { call: ranked[0].call, ev: ranked[0].ev },
    }
  })
  let policy: HououPolicy | undefined
  if (supported) {
    const ranked = rankCalls(policyView, tile, chi, hououOpts)
    const pass = ranked.find((row) => row.call === null)
    if (pass)
      policy = {
        ...policyHead,
        kind: 'reaction',
        call: choosePricedCall(ranked),
        bestCallValue: ranked.find((row) => row.call !== null)?.ev ?? null,
        passValue: pass.ev,
      }
  }
  return {
    kind: 'call',
    models,
    policy,
    alternatives,
    efficiency: call ? callShape(view, tile.id, call) : undefined,
  }
}
