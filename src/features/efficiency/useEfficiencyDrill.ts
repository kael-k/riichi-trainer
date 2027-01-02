import { isLearnedModel, type ModelSelection } from '../../core/modelSelection'
import { efficiencyReference } from './learnedReference'
import type { DiscardComparison } from '../analysis/comparison'
import {
  bestEvKinds,
  captureManualDiscard,
  comparisonSnapshot,
  legalKindVariants,
  legacyScores,
  selectedDiscard,
  type TrainerDiscard,
} from '../analysis/trainerComparison'
import { isBestDiscard } from '../../core/efficiency'
import { useObjectiveDiscard } from '../analysis/useObjectiveDiscard'
import type { ObjectiveResult, EfficiencyObjective } from '../analysis/trainerObjectives'
import { useEffect, useRef, useState } from 'react'
import type { DiscardEv } from '../../core/ev'
import { EV_MODELS, type EvModelName } from '../../core/evModel'
import { NORTH, type RoundOptions } from '../../core/round'
import { shanten } from '../../core/shanten'
import { pushRankingOf, splitDrawn } from '../../core/table'
import { tileCode, type ParsedTile } from '../../core/tiles'
import { useSessionStats } from '../../lib/useSessionStats'
import { useLog } from '../../store/log'
import { useRound, type RoundCommand, type RoundEventContext } from '../table/useRound'
import { encodeSituation, type Situation } from '../situation/urlCodec'
import type { EvBands } from '../table/evGrade'
import {
  actionStats,
  applyEvGrade,
  efficiencyLogRows,
  gradeAction,
  handFromSnapshot,
  lostVs,
  type TurnResult,
} from './grade'

/**
 * The grading/session core shared by both efficiency routes (table and solitaire) — everything
 * that does not depend on how many seats are dealt or who else is at the table. Each app's own
 * hook builds its own `RoundOptions` (calls/riichi/claims/algorithms differ) and adds the
 * board-only fields its page needs on top of what this returns.
 */

export interface EfficiencyDrillInput {
  situation: Situation
  players: number
  /** The graded seat, decided by the caller (the link alone for the table app; always 0 for
   *  solo) and never by this hook. */
  seatIndex: number
  options: RoundOptions
  /** "The reader can see everyone's tiles" — solo has no board to reveal, so it never passes
   *  this. */
  showReads?: boolean
  /** `useRound`'s pacing beat, in milliseconds. Solo never passes it: one seat, no opponents,
   *  nothing to wait for. */
  pace?: number
  /** New plain-discard objectives. Omitted for the original grading mode. */
  model?: ModelSelection
  objective?: EfficiencyObjective
  /** Historical table-only push EV with the learner's saved point bands. */
  ev?: { model: EvModelName; bands: EvBands } | null
}

/** Drives one efficiency round on top of `useRound`: dealing, replay and the go-round loop all
 *  live there — this hook only grades, logs and carries session state
 *  (`cumulativeLost`/`cumulativeTotal`/`lastResult`/the clock) the match layer has no opinion
 *  about. */
export function useEfficiencyDrill(input: EfficiencyDrillInput) {
  const { situation, players, seatIndex, options, showReads } = input
  const sanma = options.sanma

  const log = useLog((s) => s.log)
  const stats = useSessionStats()

  const emptyCounts = () => ({ speed: { correct: 0, total: 0 }, offense: { correct: 0, total: 0 } })
  const [objectiveCounts, setObjectiveCounts] = useState(emptyCounts)
  const [policyScore, setPolicyScore] = useState({ correct: 0, total: 0 })
  const [cumulativeLost, setCumulativeLost] = useState(0)
  const [cumulativeTotal, setCumulativeTotal] = useState(0)
  const [lastResult, setLastResult] = useState<TurnResult | null>(null)

  // the session clock's reading at the last graded choice, so each choice's time is a delta of
  // the same pause-aware clock rather than a second, unpaused one
  const lastChoiceElapsed = useRef(0)
  // a kita/kan's grading happens in onEvent's discard/kita/ankan branch, before its replacement
  // (rinshan) draw is known — stashed here until the onEvent draw that immediately follows
  // resolves it with that draw. A plain discard already knows its "drawn" tile, so it never
  // touches this.
  const pending = useRef<
    { result: TurnResult; tile: ParsedTile; situationBefore: string } | undefined
  >(undefined)
  // the round whose deal (and replayed river) is already on the log; see `logReplay`
  const loggedReplay = useRef<{ situation: Situation; restartCount: number }>(undefined)
  // the board `drillOver` last latched for, and whether it has latched true on it — see `drillOver`
  // itself. Reset in render rather than in an effect, which would run one render too late and let
  // the card flash back up for the hand that just replaced this one.
  const drillOverKey = useRef<{ situation: Situation; restartCount: number } | undefined>(undefined)
  const drillOverLatched = useRef(false)
  // counts each replayed *decision* (every event `situation.log` actually records — never `draw`,
  // which is not a `LogEntry` kind) as it is dispatched, so a replayed own discard that reaches
  // tenpai can be told apart from `table.replayed()`'s own final entry: only the latter is what a
  // live turn would truly have stopped on (#3) — an interior one just passes through tenpai on its
  // way to a later seat's turn already queued behind it (`twoFuritenBoard`'s own first move, a
  // kokushi tsumogiri back into its dealt wait, immediately followed by seat 1's own logged
  // discard).
  const replayEntriesSeen = useRef(0)
  // graded choices made in *this* round, for the round-complete panel's own average — distinct
  // from `stats.averageTime`, which keeps running across every round until the log is cleared
  const roundActionCount = useRef(0)
  // set just before `table.discard` is called, mid-turn while the hand is still fourteen tiles —
  // `pushRankingOf` refuses anything else — and read (then cleared) by `onEvent` once the same
  // discard is reported. `null` whenever `input.ev` is unset (solo, or the table setting off) or
  // the discard belongs to a seat this drill never asked (a replay, or a seat the reader isn't
  // playing through this hook's own `discard`)
  const selectedObjective = useRef<{ grade: ObjectiveResult; elapsed: number } | undefined>(
    undefined,
  )
  const selectedComparison = useRef<TrainerDiscard | undefined>(undefined)
  const analysisMs = useRef(0)
  const evRanking = useRef<DiscardEv[] | null>(null)

  function recordChoice(result: TurnResult, selectedAt?: number) {
    const now = stats.elapsedNow()
    if (selectedAt !== undefined) analysisMs.current += Math.max(0, now - selectedAt)
    const elapsed = now - analysisMs.current
    if (result.objective?.status === 'ungraded') {
      lastChoiceElapsed.current = elapsed
      return
    }
    stats.record(
      result.referenceMode && result.reference
        ? result.reference.matches
        : result.grade !== 'error',
      elapsed - lastChoiceElapsed.current,
      result.ev?.quality,
    )
    lastChoiceElapsed.current = elapsed
    roundActionCount.current++
  }

  function writeRows(
    result: TurnResult,
    drawn: ParsedTile | undefined,
    tile: ParsedTile,
    situationBefore: string,
    comparison?: DiscardComparison,
  ) {
    for (const [index, row] of efficiencyLogRows(result, drawn, tile).entries()) {
      log({
        ...row,
        situation: situationBefore,
        ...(index === 0 && comparison ? { comparison } : {}),
      })
    }
  }

  function settle(
    result: TurnResult,
    drawn: ParsedTile | undefined,
    tile: ParsedTile,
    situationBefore: string,
    comparison?: DiscardComparison,
  ) {
    writeRows(result, drawn, tile, situationBefore, comparison)
    setCumulativeLost((n) => n + lostVs(result.yours, result.best))
    setCumulativeTotal((n) => n + result.best.ukeireCount)
    setLastResult(result)
    if (result.referenceMode && result.reference) {
      setPolicyScore((s) => ({
        correct: s.correct + Number(result.reference!.matches),
        total: s.total + 1,
      }))
    }
    const g = result.objective
    if (g && (g.mode === 'offense' || g.mode === 'speed') && g.status !== 'ungraded') {
      const mode = g.mode
      setObjectiveCounts((n) => ({
        ...n,
        [mode]: {
          correct: n[mode].correct + Number(g.status === 'best'),
          total: n[mode].total + 1,
        },
      }))
    }
    recordChoice(result, result.objective ? selectedObjective.current?.elapsed : undefined)
  }

  /** Grades this trainer's own seat and nothing else. Another manual seat's turns still reach
   *  here — it is played, and its events are reported like any seat's — but they are not this
   *  drill's decision, so they are neither scored nor logged. For solo, `seatIndex` is the only
   *  seat there is, so this filter is always true. */
  function onEvent({
    event,
    core,
    replaying,
    analysis,
    logLength,
  }: RoundEventContext): RoundCommand {
    // see `replayEntriesSeen` — only the discard landing on `table.replayed()`'s own last entry
    // stands in for a stop the replay itself couldn't honour
    if (replaying && event.kind !== 'draw') {
      replayEntriesSeen.current++
      if (
        replayEntriesSeen.current === table.replayed().length &&
        event.kind === 'discard' &&
        event.seat === seatIndex &&
        shanten(core.round.players[seatIndex].hand) <= 0
      ) {
        drillOverLatched.current = true
      }
    }

    // a kita/kan is graded when it happens but logged only once its replacement draw is known
    if (event.kind === 'draw') {
      if (replaying || event.seat !== seatIndex || !pending.current) return
      const { result, tile, situationBefore } = pending.current
      pending.current = undefined
      settle(result, event.tile, tile, situationBefore)
      return
    }
    if (replaying || !analysis) return
    if (event.kind !== 'discard' && event.kind !== 'kita' && event.kind !== 'ankan') return
    if (event.seat !== seatIndex) return
    // A bot taking over the graded seat did not make a learner's objective choice.
    // Respect the ordinary tenpai stop, but never substitute a classic grade for its action.
    if (input.objective && event.kind === 'discard' && !selectedObjective.current) {
      if (shanten(core.round.players[seatIndex].hand) <= 0) {
        drillOverLatched.current = true
        return { stop: true }
      }
      return
    }

    const kind = event.kind === 'discard' ? 'discard' : event.kind === 'kita' ? 'kita' : 'kan'
    const tile: ParsedTile =
      event.kind === 'discard'
        ? event.tile
        : event.kind === 'kita'
          ? { id: NORTH, red: false }
          : { id: event.tile, red: false }
    // the log as it stood before this decision, so the row's rewind link reproduces the turn
    // rather than the board that already followed it
    const situationBefore = encodeSituation(
      table.situation(seatIndex, core.round.log.slice(0, logLength)),
    )
    let result = gradeAction(
      actionStats(analysis, kind, tile.id, sanma),
      core.round.turn,
      sanma,
      input.ev || input.objective ? 'ev' : 'ukeire',
    )

    if (kind !== 'discard') {
      pending.current = { result, tile, situationBefore }
      return
    }
    // set by `discard()` just before this tile left the fourteen — never for kita/kan, which are
    // themselves the call being evaluated rather than a discard among candidates (a stated
    // ceiling, `grade.ts#applyEvGrade`'s own doc comment)
    const ranking = evRanking.current
    evRanking.current = null
    if (ranking && input.ev) result = applyEvGrade(result, ranking, input.ev.model, input.ev.bands)

    const selected = selectedObjective.current
    if (selected)
      result = {
        ...result,
        objective: selected.grade,
        grade:
          selected.grade.status === 'best'
            ? 'ok'
            : selected.grade.status === 'better'
              ? 'error'
              : 'warning',
        missed: undefined,
        shape: undefined,
      }
    const publicSnapshot = comparisonSnapshot(selectedComparison.current, core, logLength, tile)
    selectedComparison.current = undefined
    if (input.model && isLearnedModel(input.model) && publicSnapshot) {
      const reference = efficiencyReference(publicSnapshot.view, input.model, tile)
      if (reference) {
        const referenceMode = !input.ev && !input.objective
        result = {
          ...result,
          reference,
          referenceMode,
          ...(referenceMode
            ? { grade: reference.matches ? 'ok' : 'warning', shape: undefined, missed: undefined }
            : {}),
        }
      } else result = { ...result, referenceUnavailable: true }
    }
    const comparison: DiscardComparison | undefined = publicSnapshot
      ? {
          snapshot: publicSnapshot,
          tile: { id: tile.id, red: tile.red },
          mode:
            selected?.grade.mode ?? (ranking && input.ev ? 'legacyOffense' : 'classicEfficiency'),
          solo: players === 1,
          learnedReference: result.reference?.review,
          learnedReferenceGrading: result.referenceMode,
          ...(ranking && input.ev ? { legacyScores: legacyScores(publicSnapshot, ranking) } : {}),
          bestTiles:
            selected?.grade.bestTiles ??
            legalKindVariants(
              publicSnapshot,
              ranking && input.ev
                ? bestEvKinds(ranking)
                : analysis.ranked
                    .filter((o) => isBestDiscard(o, result.best))
                    .map((o) => o.discard),
            ),
        }
      : undefined
    settle(result, analysis.drawn, tile, situationBefore, comparison)
    selectedObjective.current = undefined

    // a per-turn drill ends at the discard that reaches tenpai, leaving 13 tiles so it reads as
    // finished. Only this seat's own tenpai: an AI seat reaching tenpai plays on
    if (shanten(core.round.players[seatIndex].hand) <= 0) {
      drillOverLatched.current = true
      return { stop: true }
    }
  }

  const table = useRound({
    wall: situation.wall,
    players,
    options,
    replay: situation.log,
    showReads,
    pace: input.pace,
    onEvent,
  })

  const objective = useObjectiveDiscard(
    table.core,
    input.objective,
    situation,
    table.restartCount,
    table.isCurrentCore,
  )
  const snapshot = table.snapshot
  const acting = snapshot?.seat ?? seatIndex
  const seatMelds = snapshot?.melds[seatIndex] ?? []
  // the hand on screen belongs to whichever seat is acting — `seatIndex` in the ordinary
  // single-manual-seat setup, some other manual seat once the reader plays more than one
  const { tiles: hand, drawn } = splitDrawn(
    snapshot?.hands[acting] ?? [],
    snapshot?.drawn?.seat === acting ? snapshot.drawn.tile : undefined,
  )
  const actingMelds = snapshot?.melds[acting] ?? []
  /** Whether the tiles on screen (the *acting* seat's hand) are a full, decidable 14 — what the
   *  page's `canAct` reads instead of `!finished`. Distinct from `finished`, which stays anchored
   *  to `seatIndex` (the graded seat) and is what freezes that seat's own hand between its own
   *  turns; the two differ only when a second seat is manual, which is exactly the freeze
   *  `NOTE-efficiency-multi-manual-freeze.md` found: `finished` stays true for the
   *  whole window between the graded seat's discard and its next draw, which is almost the entire
   *  time a second manual seat is playing its own turn. */
  const actingPlayable = hand.length + (drawn ? 1 : 0) + actingMelds.length * 3 === 14

  /** Writes one log row per *your own* discard the round was fast-forwarded through, so a shared
   *  link (or a rewind) arrives with the turns behind it on the record instead of a blank log —
   *  `table.replayed` is every seat's replayed decision now, filtered down to this
   *  seat's own discards for the row itself, but each row's rewind link is the *full* log
   *  truncated to that discard's actual position, not just "your discards so far": a mid-hand
   *  rewind has to reproduce the opponents' own melds and discards exactly as they were, not
   *  re-simulate them. Keyed on the same pair the effect below is: this runs twice per mount
   *  (initial state, then mount) and four times under StrictMode, all for one round, so the guard
   *  has to absorb that — but a restart is a *new* board under a link that never moved, and keying
   *  on the situation alone left every board after the first with no row to rewind or share it
   *  from. Not the `TableCore` itself, tempting as it looks: `useRound` rebuilds in its own
   *  effect, so the one this render captured is still the outgoing board by the time this runs. */
  function logReplay() {
    if (
      loggedReplay.current?.situation === situation &&
      loggedReplay.current?.restartCount === table.restartCount
    ) {
      return
    }
    loggedReplay.current = { situation, restartCount: table.restartCount }
    const base = table.situation(seatIndex, [])
    // the deal itself, as its own row: its rewind link is the board as dealt, and its share
    // button is the one surface left for sending a fresh board — the page's own share pill is
    // gone (T3), so every deal has to leave a row behind it or the board is unshareable
    log({ key: 'log.dealt', situation: encodeSituation(base) })
    table.replayed().forEach((entry, i) => {
      if (entry.kind !== 'discard' || entry.seat !== seatIndex) return
      log({
        key: 'log.replay',
        params: { tile: tileCode(entry.tile.id, entry.tile.red) },
        situation: encodeSituation({ ...base, log: table.replayed().slice(0, i) }),
      })
    })
  }

  useEffect(() => {
    setObjectiveCounts(emptyCounts())
    setPolicyScore({ correct: 0, total: 0 })
    setCumulativeLost(0)
    setCumulativeTotal(0)
    setLastResult(null)
    stats.startClock()
    selectedObjective.current = undefined
    selectedComparison.current = undefined
    analysisMs.current = 0
    lastChoiceElapsed.current = 0
    roundActionCount.current = 0
    pending.current = undefined
    logReplay()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [situation, table.restartCount])

  // a fixed meld (ankan) counts as 3 tiles toward the 14 even though it isn't in `hand`/`drawn`
  const ownHand = splitDrawn(
    snapshot?.hands[seatIndex] ?? [],
    snapshot?.drawn?.seat === seatIndex ? snapshot.drawn.tile : undefined,
  )
  const finished = ownHand.tiles.length + (ownHand.drawn ? 1 : 0) + seatMelds.length * 3 < 14
  const tenpai =
    finished && shanten(handFromSnapshot(ownHand.tiles, ownHand.drawn, seatMelds.length)) <= 0
  /** The drill is *over* — the tenpai stop fired, or the round genuinely ended. Distinct from
   *  `finished`, which is a tile count: it is true for the whole window between the seat's own
   *  discard and its next draw, and a pending claim holds that window open — the end card would
   *  show over a board still waiting on an answer.
   *
   *  Latched on the stop event itself (`onEvent`, both the live `{ stop: true }` return and
   *  `replayEntriesSeen`'s last-entry check), never on `tenpai` read fresh off the snapshot — a
   *  hand can be tenpai-shaped for reasons that are not this seat's own discard just having stopped
   *  the drill (dealt tenpai from the very first render, most of all), and deriving straight from it
   *  latched those too. Reset only when the board itself changes (`situation`/`table.restartCount`),
   *  and reset in render rather than an effect, which runs one render too late and lets the card
   *  flash back up for the hand that replaced it. */
  if (
    drillOverKey.current?.situation !== situation ||
    drillOverKey.current?.restartCount !== table.restartCount
  ) {
    drillOverKey.current = { situation, restartCount: table.restartCount }
    drillOverLatched.current = false
    replayEntriesSeen.current = 0
  }
  if (snapshot?.ended !== undefined) drillOverLatched.current = true
  const drillOver = drillOverLatched.current

  return {
    table,
    judging: objective.busy,
    policyScore:
      input.model &&
      isLearnedModel(input.model) &&
      players === 4 &&
      !sanma &&
      options.aka &&
      !input.ev &&
      !input.objective
        ? policyScore
        : undefined,
    objectiveScore: input.objective ? objectiveCounts[input.objective] : undefined,
    snapshot,
    seatIndex,
    callBanner: table.callBanner,
    tedashi: table.tedashi,
    /** Whose hand is on screen — `seatIndex` unless a second seat was set to manual. Always
     *  `seatIndex` in solo, since there is no other seat. */
    acting,
    hand,
    drawn,
    actingPlayable,
    kans: actingMelds.filter((m) => m.kind === 'ankan').map((m) => m.tiles),
    turn: snapshot?.turn ?? 1,
    doraIndicators: snapshot?.doraIndicators ?? [],
    rivers: snapshot?.rivers ?? [],
    riichi: snapshot?.riichi ?? [],
    liveWall: snapshot?.liveWall ?? [],
    deadWall: snapshot?.deadWall ?? [],
    liveWallSnapshot: snapshot?.liveWallSnapshot ?? [],
    liveWallDrawn: snapshot?.liveWallDrawn ?? 0,
    deadWallSnapshot: snapshot?.deadWallSnapshot ?? [],
    dealtTiles: snapshot?.dealtTiles ?? [],
    replacements: snapshot?.replacements ?? 0,
    finished,
    tenpai,
    drillOver,
    lastResult,
    cumulativeLost,
    cumulativeTotal,
    elapsedNow: stats.elapsedNow,
    /** Whether the clock is ticking: the hand is still in play and unpaused. */
    running: !finished && !stats.paused,
    paused: stats.paused,
    averageTime: stats.averageTime,
    /** Mean time per graded choice in *this* round alone, ms — what the round-complete panel
     *  shows, as opposed to `averageTime`'s running session mean. */
    roundAverageTime:
      roundActionCount.current > 0 ? lastChoiceElapsed.current / roundActionCount.current : 0,
    /** Discards by index into the on-screen `hand`, or `hand.length` for the drawn tile. */
    discard: (index: number, declareRiichi?: boolean) => {
      const fromDrawn = index === hand.length
      const tile = fromDrawn ? drawn : hand[index]
      if (!tile) return
      // priced while the hand is still fourteen tiles — `pushRankingOf` refuses anything else —
      // and only for this drill's own graded seat: `onEvent`'s `event.seat === seatIndex` gate is
      // what actually decides whether this turn is graded, so pricing any other acting seat here
      // would be wasted work nothing reads
      if (input.objective && acting === seatIndex && table.core) {
        const elapsed = stats.elapsedNow()
        objective.choose(acting, tile, (grade, publicSnapshot) => {
          selectedComparison.current = selectedDiscard(table.core!, tile, publicSnapshot)
          selectedObjective.current = { grade, elapsed }
          table.discard(tile, fromDrawn, declareRiichi)
        })
        return
      }
      if (acting === seatIndex && table.core) {
        const publicSnapshot = captureManualDiscard(table.core, acting, tile)
        selectedComparison.current = publicSnapshot
          ? selectedDiscard(table.core, tile, publicSnapshot)
          : undefined
      }
      if (input.ev && acting === seatIndex && table.core) {
        evRanking.current = pushRankingOf(table.core, seatIndex, {
          model: EV_MODELS[input.ev.model],
        })
      }
      table.discard(tile, fromDrawn, declareRiichi)
    },
    situationQuery: () => encodeSituation(table.situation(seatIndex)),
    togglePause: stats.togglePause,
    setLogPaused: stats.setLogPaused,
    restart: table.restart,
  }
}
