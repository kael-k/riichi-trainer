import type { TFunction } from 'i18next'
import { Check, Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BoardStage } from '../../components/tiles/BoardStage'
import {
  BackButton,
  CHROME_BUTTON,
  ChromeLabel,
  ResetButton,
} from '../../components/TrainerControls'
import { Table, type SeatView } from '../../components/tiles/Table'
import { HandDisplay, Tile, WallDetails } from '../../components/tiles/Tile'
import { ranks } from '../../core/placement'
import { DetailLine } from '../../components/LogList'
import { finalResultPoints, type MatchFormat, type MatchState } from '../../core/match'
import type { WinRecord } from '../../core/round'
import { importTenhou, type ImportedGame, type ImportError } from '../../core/tenhouImport'
import { tenhouMatchLog, type TenhouRules } from '../../core/tenhouLog'
import { scoreDetail } from '../scoring/useScoringRound'
import { mulberry32, shuffle } from '../../core/rng'
import { HONOR } from '../../core/tiles'
import { copyText } from '../../lib/clipboard'
import { downloadText } from '../../lib/download'
import { useLogBack } from '../../lib/useLogBack'
import { useLog } from '../../store/log'
import { splitConcealedDrawn } from '../folding/useFoldingRound'
import { formatMatchResult, type MatchResultParams } from '../i18n/formatLogEntry'
import { TRAINER_WIKI } from '../i18n/trainerLinks'
import { useBotDelay, useSettings } from '../settings/settingsStore'
import { RulesetSettings, SegmentedButton } from '../settings/SettingsDialog'
import { isLearnedModel } from '../../core/modelSelection'
import { choiceValue, SEAT_CHOICES, SELECT_CLASS } from '../settings/SeatPanel'
import {
  matchDefaultModes,
  resolveSeatConfig,
  useTableSettings,
  withSeatEv,
  withSeatMode,
  type SeatConfig,
} from '../settings/tableSettings'
import { useAdvancedSettings } from '../settings/useAdvancedSettings'
import { MatchLogSettings } from './MatchLogSettings'
import { decodeSituation, emptySituation, WINDS, type Wind } from '../situation/urlCodec'
import { useUrlData } from '../situation/useUrlData'
import { KitaKanControls, kitaKanVisible } from '../table/KitaKanControls'
import { ManualControls, manualControlsVisible } from '../table/ManualControls'
import { SeatStrip } from '../table/SeatStrip'
import { ReplayBoard } from './ReplayBoard'
import { linkedSeats, useMatchRound, type RoundSettlement } from './useMatchRound'

/** Stable identity, so the "ignore the link this board mounted with" swap below never itself looks
 *  like a navigation. */
const EMPTY_SITUATION = emptySituation()

/** One name per seat for the tenhou export — "You" for the seat the reader plays, otherwise the
 *  same algorithm label `SeatStrip`'s own badge shows (`seats.mode.*`/`seats.modeBadge.ev`), so the
 *  exported log says who actually played each seat rather than a generic placeholder. */
function exportNames(t: TFunction, seatConfig: SeatConfig | null, players: number): string[] {
  const resolved = resolveSeatConfig(seatConfig, players, 0, matchDefaultModes(players), false)
  return resolved.modes.map((mode, seat) =>
    mode === 'manual'
      ? t('match.export.you')
      : mode === 'ev'
        ? t('seats.modeBadge.ev', { model: t(`seats.evModel.${resolved.ev[seat].model}`) })
        : isLearnedModel(mode)
          ? t('models.' + mode)
          : t(`seats.mode.${mode}`),
  )
}

/** `riichi-match-20260831-1420.json` — sortable, and unambiguous about which export is which once
 *  a reader has downloaded a few. */
function exportFilename(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  const time = `${pad(now.getHours())}${pad(now.getMinutes())}`
  return `riichi-match-${date}-${time}.json`
}

/** What Start hands to the board: the ruleset, captured once rather than read live — a match that
 *  changed player count or red-fives mid-game would corrupt its own carried-over `MatchState`. */
export interface MatchConfig {
  format: MatchFormat
  sanma: boolean
  aka: boolean
  kiriageMangan: boolean
  /** Only the *initial* per-seat algorithms — `MatchBoard` seeds its own live `useState` from
   *  this once and never reads it again, exactly like every other trainer's seat panel. */
  seats: SeatConfig | null
  /** This match *is* the link in the URL, rather than one started from the setup screen with a
   *  stale link still in the bar. Same idea as `useLinkedHand`'s own `fromLink`: a link names one
   *  hand, not every hand from here on, so pressing Start after quitting a linked match must deal
   *  a fresh wall rather than re-pose the one the URL still names. */
  fromLink?: boolean
}

/** Step 1: format, ruleset, who plays which seat — the setup screen a match opens on.
 *  No board exists yet, so this reuses the same shared `RulesetSettings` every trainer's settings
 *  dialog already draws, and the same seat-choice dropdown `SeatPanel.tsx`'s per-seat dialog
 *  offers, laid flat instead of behind a corner button since there is no felt to hang one off yet.
 *  A full-bot cast is legal here (`requireManual: false`) — the reader may move every seat off
 *  manual and just watch. */
function MatchSetup({
  onStart,
  onLoad,
}: {
  onStart: (config: MatchConfig) => void
  onLoad: (game: ImportedGame) => void
}) {
  const { t } = useTranslation()
  const [loadError, setLoadError] = useState<ImportError | null>(null)
  const sanma = useSettings((s) => s.sanma)
  const kiriageMangan = useSettings((s) => s.kiriageMangan)
  const { aka } = useAdvancedSettings()
  const players = sanma ? 3 : 4
  const [format, setFormat] = useState<MatchFormat>('hanchan')
  const [seatConfig, setSeatConfig] = useState<SeatConfig | null>(null)
  // off by default: a real match draws seats rather than asking, so the rows carry no wind until
  // the reader opts into choosing. `resolved` still resolves seat-by-seat position 0..n-1 either
  // way — only the row's label, and whether Start shuffles the result, differ.
  const [chooseSeats, setChooseSeats] = useState(false)
  const resolved = resolveSeatConfig(seatConfig, players, 0, matchDefaultModes(players), false)

  function start() {
    let seats = resolved
    if (!chooseSeats) {
      const order = shuffle(
        Array.from({ length: players }, (_, i) => i),
        mulberry32(String(Date.now())),
      )
      seats = { modes: order.map((i) => resolved.modes[i]), ev: order.map((i) => resolved.ev[i]) }
    }
    onStart({ format, sanma, aka, kiriageMangan, seats })
  }

  /** A file the reader picked is untrusted input: anything that fails to parse or import is the
   *  one "not a tenhou.net/6 log" answer rather than a crash. */
  async function load(file: File) {
    let result: { game: ImportedGame } | ImportError
    try {
      result = importTenhou(JSON.parse(await file.text()))
    } catch {
      result = { error: 'notTenhou' }
    }
    if ('game' in result) onLoad(result.game)
    else setLoadError(result)
  }

  return (
    <div className="flex w-full max-w-md flex-col gap-6">
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-neutral-500">{t('match.setup.format')}</span>
        <div className="flex gap-1">
          <SegmentedButton active={format === 'tonpuu'} onClick={() => setFormat('tonpuu')}>
            {t('match.format.tonpuu')}
          </SegmentedButton>
          <SegmentedButton active={format === 'hanchan'} onClick={() => setFormat('hanchan')}>
            {t('match.format.hanchan')}
          </SegmentedButton>
        </div>
      </div>

      <RulesetSettings />

      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-neutral-500">{t('match.setup.seats')}</span>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={chooseSeats}
              onChange={(e) => setChooseSeats(e.target.checked)}
              className="size-5"
            />
            {t('match.setup.chooseSeats')}
          </label>
        </div>
        {resolved.modes.some(isLearnedModel) && (
          <p className="text-sm text-neutral-500">
            {t('models.seatHelp')}
            {(sanma || !aka || kiriageMangan || format !== 'hanchan') &&
              ' ' + t('models.seatFallback')}
          </p>
        )}
        {sanma && resolved.modes.includes('ev') && (
          <p className="text-sm text-amber-700 dark:text-amber-400">
            {t('seats.evSanmaProvisional')}
          </p>
        )}
        {Array.from({ length: players }, (_, seat) => {
          const label = chooseSeats
            ? t(`wind.${WINDS[seat]}`)
            : t('match.setup.seat', { number: seat + 1 })
          return (
            <div key={seat} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium">{label}</span>
              <select
                aria-label={label}
                value={choiceValue({
                  mode: resolved.modes[seat],
                  model: resolved.ev?.[seat]?.model,
                })}
                onChange={(e) => {
                  const choice = SEAT_CHOICES.find((c) => choiceValue(c) === e.target.value)
                  if (!choice) {
                    return
                  }
                  setSeatConfig({
                    modes: withSeatMode(seatConfig?.modes ?? [], seat, choice.mode),
                    ev: choice.model
                      ? withSeatEv(seatConfig?.ev, seat, { model: choice.model })
                      : seatConfig?.ev,
                  })
                }}
                className={SELECT_CLASS}
              >
                {SEAT_CHOICES.map((choice) => {
                  return (
                    <option key={choiceValue(choice)} value={choiceValue(choice)}>
                      {choice.model
                        ? `${t(`seats.evChoice.${choice.model}`)} (${t('common.alpha')})`
                        : isLearnedModel(choice.mode)
                          ? t('models.' + choice.mode)
                          : t(`seats.mode.${choice.mode}`)}
                    </option>
                  )
                })}
              </select>
            </div>
          )
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={start}
          className="min-h-11 w-fit rounded-lg bg-neutral-900 px-6 font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
        >
          {t('match.start')}
        </button>
        {/* the input itself is visually hidden behind its label, which is the button a reader
            sees and taps — the native picker, with the focus ring carried over */}
        <label className="flex min-h-11 w-fit cursor-pointer items-center rounded-lg bg-neutral-200 px-6 font-medium text-neutral-900 focus-within:ring-2 focus-within:ring-neutral-500 dark:bg-neutral-800 dark:text-neutral-100">
          {t('match.replay.load')}
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              // cleared, so picking the same file again after fixing it still fires
              e.target.value = ''
              setLoadError(null)
              if (file) void load(file)
            }}
          />
        </label>
      </div>
      {loadError && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {t(`match.replay.error.${loadError.error}`)}
          {loadError.kyoku !== undefined &&
            ` ${t('match.replay.error.kyoku', { number: loadError.kyoku + 1 })}`}
        </p>
      )}
    </div>
  )
}

/** What the winning hand was worth, drawn the way the scoring trainer draws it — the hand itself,
 *  the indicators that priced it, and `scoreDetail`'s own lines through the log's `DetailLine`, so
 *  the card and that round's log row are the same breakdown rather than two accounts of it.
 *
 *  Nothing to draw on an exhaustive draw or an abort, hence the null: `RoundState.win` is set only
 *  for a win, and it is the ended round's own record until `nextRound` deals over it. */
function WinReport({ win }: { win: WinRecord | undefined }) {
  const { t } = useTranslation()
  if (!win) return null
  const { score } = win
  const value = score.limit
    ? t('match.handValueLimit', { han: score.han, limit: t(`scoring.limit.${score.limit}`) })
    : t('match.handValue', { han: score.han, fu: score.fu })
  return (
    <div className="flex flex-col gap-2">
      {/* the winning tile is already inside `concealed`; the ring the scoring trainer puts round
          it needs a fourteenth slot this hand does not have, so the value line names it instead */}
      {/* an inline-size container of its own, so the hand fits *this card* rather than the board
          area behind it — `HandDisplay` measures its own row against the nearest one */}
      <div className="flex justify-center [--tile-w-base:calc(var(--tile-w-raw)*0.55)] [container-type:inline-size]">
        <HandDisplay tiles={win.concealed} melds={win.melds} />
      </div>
      <p className="flex flex-wrap items-baseline justify-center gap-2 text-sm">
        <span className="font-semibold">{value}</span>
        <span className="text-neutral-500">
          {t('match.payout', { points: score.payments.total.toLocaleString() })}
        </span>
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-neutral-500">
        <span>{t('match.indicators')}</span>
        <span className="flex [--tile-w-base:calc(var(--tile-w-raw)*0.45)]">
          {win.doraIndicators.map((id, i) => (
            <Tile key={`d${i}`} id={id} />
          ))}
          {win.uraIndicators.map((id, i) => (
            <Tile key={`u${i}`} id={id} />
          ))}
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        {scoreDetail(score).map((line, i) => (
          <DetailLine key={i} detail={line} />
        ))}
      </div>
    </div>
  )
}

/** One settled round's card: what happened, what the winning hand was worth, each seat's point
 *  change, and the button on to the next round — `formatMatchResult` is the exact sentence the
 *  log's own row renders, so the two never disagree about what a round decided. */
function RoundCard({
  settlement,
  win,
  onNext,
}: {
  settlement: RoundSettlement
  win: WinRecord | undefined
  onNext: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-neutral-100 p-4 dark:bg-neutral-900">
      <p className="font-semibold">{formatMatchResult(t, settlement.result)}</p>
      <WinReport win={win} />
      <div className="flex flex-col gap-0.5 text-sm text-neutral-600 dark:text-neutral-400">
        {settlement.deltas.map(
          (delta, seat) =>
            delta !== 0 && (
              <p key={seat}>
                {t(`wind.${settlement.winds[seat]}`)}: {delta >= 0 ? '+' : ''}
                {delta.toLocaleString()}
              </p>
            ),
        )}
      </div>
      <button
        type="button"
        onClick={onNext}
        className="mt-2 min-h-11 w-fit rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
      >
        {t('common.newRound')}
      </button>
    </div>
  )
}

/** Download / copy a tenhou.net/6 export — `buildLog` is called lazily, only on click, since
 *  building it replays every settled round through the real engine (`tenhouMatchLog`) and there is
 *  no reason to pay that on every render of a board that changes turn to turn. */
function ExportButtons({ buildLog }: { buildLog: () => string | null }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        onClick={() => {
          const text = buildLog()
          if (text) downloadText(exportFilename(), text)
        }}
        className="min-h-11 rounded-lg bg-neutral-200 px-4 text-sm font-medium text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >
        {t('match.export.download')}
      </button>
      <button
        type="button"
        onClick={async () => {
          const text = buildLog()
          if (text && (await copyText(text))) {
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          }
        }}
        className="flex min-h-11 items-center gap-1.5 rounded-lg bg-neutral-200 px-4 text-sm font-medium text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100"
      >
        {copied && <Check className="size-4" />}
        {copied ? t('common.copied') : t('match.export.copy')}
      </button>
    </div>
  )
}

/** The match is over: show standings, raw scores, and final points including uma and oka. */
function FinalCard({
  match,
  winds,
  win,
  result,
  sanma,
  onNewMatch,
  buildLog,
}: {
  /** The **settled** match — `settleRound`'s own output, not the ended round's carry-in, or the
   *  standings would be missing the very payments that ended the match. */
  match: MatchState
  /** Each seat's wind in the last round played; the only seating this card can honestly name. */
  winds: Wind[]
  /** The hand that ended the match, if one did — this card stands in for the round card that
   *  would otherwise have shown it, so the last hand's breakdown is not the one hand of the match
   *  the reader never gets to see. */
  win: WinRecord | undefined
  result: MatchResultParams
  sanma: boolean
  onNewMatch: () => void
  buildLog: () => string | null
}) {
  const { t } = useTranslation()
  const rank = ranks(match.points)
  const order = match.points
    .map((points, seat) => ({ seat, points, rank: rank[seat] }))
    .sort((a, b) => a.rank - b.rank)
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-neutral-100 p-4 dark:bg-neutral-900">
      <p className="font-semibold">{t('match.over')}</p>
      {result.responsible && <p>{formatMatchResult(t, result)}</p>}
      <WinReport win={win} />
      <div className="flex flex-col gap-1 text-sm">
        {order.map(({ seat, points, rank: r }) => {
          const result = finalResultPoints(points, r, sanma)
          return (
            <p key={seat} className="flex items-baseline justify-between gap-3 tabular-nums">
              <span>
                #{r} {t(`wind.${winds[seat]}`)}
              </span>
              <span className="text-neutral-500">{points.toLocaleString()}</span>
              <span className={result >= 0 ? 'text-green-700 dark:text-green-400' : ''}>
                {result >= 0 ? '+' : ''}
                {result.toFixed(1)}
              </span>
            </p>
          )
        })}
      </div>
      <ExportButtons buildLog={buildLog} />
      <button
        type="button"
        onClick={onNewMatch}
        className="mt-2 min-h-11 w-fit rounded-lg bg-neutral-900 px-4 text-sm font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
      >
        {t('match.newMatch')}
      </button>
    </div>
  )
}

/** Step 2: the match itself, played out on the shared table layer exactly like every other board
 *  trainer, sequenced by `useMatchRound`. */
function MatchBoard({ config, onExit }: { config: MatchConfig; onExit: () => void }) {
  const { t } = useTranslation()
  const { showOpponentHands, showSeatWaits, seatsEnabled } = useTableSettings('match')
  const pace = useBotDelay()
  const log = useLog((s) => s.log)

  // seats are match state, not per-hand page state: they must NOT reset between rounds the way
  // every graded trainer resets its seat panel on a new hand, since a match's cast doesn't change
  // mid-game. Seeded once from the setup screen's own choice.
  const [seatConfig, setSeatConfig] = useState<SeatConfig | null>(config.seats)
  const [viewSeat, setViewSeat] = useState<number | null>(null)

  // the log's own rewind and the undo button both work by pushing a situation into the URL —
  // `useMatchRound` resyncs the round in progress from it when its identity changes (a real
  // navigation), and leaves ordinary play (`nextRound`'s own local wall/match advance) alone
  const urlSituation = useUrlData(decodeSituation)
  // a match started from the setup screen ignores whatever link was in the bar when it mounted —
  // quitting deliberately leaves the URL alone, so without this Start would re-pose the hand the
  // reader just quit instead of dealing a fresh one. Only the *mount-time* one is ignored: a
  // rewind or the undo button pushes a new situation, and that is a real navigation to honour.
  const [staleLink] = useState(config.fromLink ? null : urlSituation)
  const situation = urlSituation === staleLink ? EMPTY_SITUATION : urlSituation
  const format = situation.format ?? config.format
  const kiriageMangan = situation.kiriageMangan ?? config.kiriageMangan
  const { canBack, back } = useLogBack()

  const round = useMatchRound(
    {
      format,
      sanma: config.sanma,
      aka: config.aka,
      kiriageMangan,
      seats: seatConfig,
      showOpponentHands,
      showSeatWaits,
      pace,
    },
    situation,
  )

  const perspective = viewSeat ?? round.seatIndex

  const seats: SeatView[] = round.rivers.map((river, seat) => {
    // the seat mid-turn holds fourteen: its draw sits apart from the thirteen, the same small gap
    // the bottom hand already keeps, so a reader can see *which* tile a seat just took
    const { tiles: hand, drawn } = splitConcealedDrawn(
      round.boardHands[seat] ?? [],
      seat === round.drawnSeat ? round.drawn : undefined,
    )
    return {
      river,
      melds: seat !== perspective ? round.melds[seat] : undefined,
      nuki: seat !== perspective ? round.nuki[seat] : undefined,
      riichi: round.riichi[seat],
      hand: seat !== perspective ? hand : undefined,
      drawn: seat !== perspective ? drawn : undefined,
      tedashi: round.tedashi?.seat === seat ? round.tedashi.tile : undefined,
      concealed: !(round.finished || showOpponentHands || round.manualSeats.includes(seat)),
      points: round.match.points[seat],
      claiming: round.claim?.kind === 'discard' && round.claim.from === seat,
    }
  })

  const viewingManual = round.manualSeats.includes(perspective)
  const { tiles: bottomHand, drawn: bottomDrawn } = splitConcealedDrawn(
    round.boardHands[perspective] ?? [],
    perspective === round.drawnSeat ? round.drawn : undefined,
  )
  const bottomConcealed = !(round.finished || showOpponentHands || viewingManual)
  // `!round.claim` as well: a pending claim suspends `finishTurn`, so a live-looking tile that
  // silently does nothing is worse than an inert one — and the seat being asked is the acting
  // seat, so without this a reader offered a pon (or their own tsumo) still
  // has a clickable hand that the engine refuses
  const canAct = perspective === round.acting && !round.finished && !round.claim

  const riichiTiles = round.riichiTiles()
  const kitaKanProps = {
    sanma: config.sanma,
    hand: round.hand,
    drawn: round.drawn,
    melds: round.melds[perspective],
    canAct: canAct && viewingManual && !round.forbiddenDiscards?.length,
    riichiLocked: round.riichi[round.acting],
    wallLeft: round.liveWall.length,
    onKita: round.kita,
    onKan: round.kan,
    onKakan: round.kakan,
  }
  const showKitaKan = kitaKanVisible(kitaKanProps)
  const showControls =
    showKitaKan ||
    manualControlsVisible({
      acting: round.acting,
      claim: round.claim,
      riichiTiles,
      viewSeat: perspective,
      ended: round.finished,
    })

  const myRank = ranks(round.match.points)[round.seatIndex]

  // lazy: `tenhouMatchLog` replays every settled round through the real engine, so this only runs
  // when the reader actually asks for the file rather than on every turn's re-render. `null` on
  // failure — a mismatch between a round's own log and what `replayLog` reconstructs from it
  // (`round.ts`'s own bug class) is a wrong export file, worse than a failed one, so `buildKyoku`
  // throws rather than emit a half-played round mislabelled as its own ending.
  function buildLog(): string | null {
    const rules: TenhouRules = {
      sanma: config.sanma,
      aka: config.aka,
      kiriageMangan,
      format,
    }
    const names = exportNames(t, seatConfig, round.rivers.length)
    // the settled match's own points once the match is over (`FinalCard`'s own source), the live
    // in-progress ones otherwise — `round.match` never steps past its own round's carry-in
    const finalPoints = round.settlement?.settlement.match.points ?? round.match.points
    try {
      return JSON.stringify(tenhouMatchLog(round.tenhouRounds, finalPoints, rules, names))
    } catch {
      log({ key: 'log.match.exportFailed', severity: 'error' })
      return null
    }
  }

  return (
    <BoardStage
      title={t('trainer.match.title')}
      app="match"
      onTsumogiri={
        canAct &&
        viewingManual &&
        bottomDrawn &&
        !round.riichiArmed &&
        !round.forbiddenDiscards?.includes(bottomDrawn.id)
          ? () => round.discard(bottomHand.length)
          : undefined
      }
      settings={<MatchLogSettings />}
      // the log follows the eye: whoever the board is drawn from is whose actions it shows first
      logHero={perspective}
      // alpha: not every match rule is modelled yet — said once here
      // rather than baked into four locales' worth of `trainer.match.intro` strings
      intro={{
        text: `${t('trainer.match.intro')}\n\n${t('common.alphaNote')}`,
        wikiUrl: TRAINER_WIKI.match,
      }}
      chrome={
        <>
          <BackButton canBack={canBack} onBack={back} backLabel={t('common.undoAction')} />
          <ResetButton onReset={onExit} resetLabel={t('match.quit')} />
          {/* disabled, not hidden, while no round has settled yet — same rule `BackButton` follows
              for "nothing to act on yet" rather than shifting the row's layout as rounds finish */}
          <button
            type="button"
            onClick={() => {
              const text = buildLog()
              if (text) downloadText(exportFilename(), text)
            }}
            disabled={round.tenhouRounds.length === 0}
            aria-label={t('match.export.download')}
            className={`${CHROME_BUTTON} disabled:opacity-30`}
          >
            <Download className="size-5" />
            <ChromeLabel>{t('match.export.download')}</ChromeLabel>
          </button>
        </>
      }
      status={
        <span className="tabular-nums">
          {t('match.status', { rank: myRank, players: round.rivers.length })} ·{' '}
          {round.match.points[round.seatIndex].toLocaleString()}
        </span>
      }
      wall={
        <WallDetails
          dealt={round.dealtTiles}
          liveWall={round.liveWallSnapshot}
          liveWallDrawn={round.liveWallDrawn}
          deadWall={round.deadWallSnapshot}
          replacements={round.replacements}
          players={round.rivers.length}
          seat={perspective}
        />
      }
      board={
        <Table
          seatInfo={(seat, wind) =>
            seatsEnabled && (
              <SeatStrip
                seat={seat}
                players={round.rivers.length}
                defaultOrientation={round.seatIndex}
                dealer={round.match.dealer}
                config={seatConfig}
                onChange={setSeatConfig}
                viewSeat={perspective}
                onWatch={setViewSeat}
                read={round.seatReads[seat]}
                showWaits={showSeatWaits}
                wind={wind}
                // a full-bot cast is a real choice on `/match`, not an empty table — see
                // `matchDefaultModes`'s own doc comment
                requireManual={false}
              />
            )
          }
          seats={seats}
          seatIndex={perspective}
          round={WINDS[round.match.prevalentWind - HONOR] ?? 'E'}
          roundNumber={round.match.round}
          dealerRepeat={round.match.dealerRepeat}
          dealer={round.match.dealer}
          doraIndicators={round.doraIndicators}
          wallCount={round.liveWall.length}
          honba={round.match.honba}
          activeSeat={round.finished ? undefined : round.acting}
          call={round.callBanner}
        />
      }
      keepSeatControlsClear={round.claim?.kind === 'win'}
      controls={
        showControls && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <ManualControls
              acting={round.acting}
              claim={round.claim}
              riichiTiles={riichiTiles}
              riichiArmed={round.riichiArmed}
              onArmRiichi={round.armRiichi}
              onAnswer={round.answer}
              viewSeat={perspective}
              ended={round.finished}
              dealer={round.match.dealer}
              players={round.rivers.length}
            />
            {showKitaKan && <KitaKanControls {...kitaKanProps} />}
          </div>
        )
      }
      hand={
        <div className="flex justify-center">
          <HandDisplay
            tiles={bottomHand}
            drawn={bottomDrawn}
            tedashi={round.tedashi?.seat === perspective ? round.tedashi.tile : undefined}
            concealed={bottomConcealed}
            melds={round.melds[perspective]}
            nuki={round.nuki[perspective]}
            onTileClick={canAct ? (i) => round.discard(i) : undefined}
            lockedToDrawn={round.riichi[round.acting]}
            forbiddenDiscards={round.forbiddenDiscards}
          />
        </div>
      }
      end={
        round.settlement &&
        (round.over ? (
          <FinalCard
            match={round.settlement.settlement.match}
            winds={round.settlement.winds}
            win={round.win}
            result={round.settlement.result}
            sanma={config.sanma}
            onNewMatch={onExit}
            buildLog={buildLog}
          />
        ) : (
          <RoundCard settlement={round.settlement} win={round.win} onNext={round.nextRound} />
        ))
      }
    />
  )
}

/** `/match`: a whole east-only or hanchan match against the bots, nothing graded — the points
 *  are the score. Two steps, one component each: `MatchSetup` until Start is pressed,
 *  `MatchBoard` for the length of the match — different component types in the same slot, so a
 *  fresh match after "New match" starts from a clean board rather than one that has to notice its
 *  config changed. A tenhou.net/6 game loaded from the setup screen takes the slot instead
 *  (`ReplayBoard`).
 *
 *  The swap goes through one blank render (`settled`) rather than straight from one to the other.
 *  `BoardStage` clears the shared log store inline during its own first render, not from a mount
 *  effect (its own doc comment: effects run children-first, so a page that logs as it mounts would
 *  have those rows wiped a moment later). A direct `config ? <MatchBoard/> : <MatchSetup/>` swap
 *  lets React render the *new* `BoardStage`'s clear() while the *old* one's `LogList` is still
 *  mounted and subscribed to that store — "cannot update a component while rendering a different
 *  component". Rendering neither for one tick lets the old tree fully unmount before the new one
 *  mounts, so the two `BoardStage`s never coexist in the same pass. */
export function MatchPage() {
  const { t } = useTranslation()
  const situation = useUrlData(decodeSituation)
  const sanma = useSettings((s) => s.sanma)
  const kiriageMangan = useSettings((s) => s.kiriageMangan)
  const { aka } = useAdvancedSettings()
  // A link that names a wall names a round of a match already under way — the log's own rewind and
  // the undo button both work by pushing one into the URL, and a shared link is the same shape.
  // There is no setup left to do for it, and running the setup screen anyway would reshuffle the
  // very seats the link is reproducing (Start draws them) before `MatchBoard` ever mounted to read
  // it. Seeded once, on this component's own first render: quitting back to setup deliberately
  // leaves the URL alone, so re-reading it later would bounce the reader straight back onto the
  // board they just quit.
  // Older links had no rule pins; preserve their hanchan and local kiriage defaults.
  const [config, setConfig] = useState<MatchConfig | null>(() =>
    situation.wall.length === 0
      ? null
      : {
          format: situation.format ?? 'hanchan',
          sanma: situation.sanma ?? sanma,
          aka: situation.aka ?? aka,
          kiriageMangan: situation.kiriageMangan ?? kiriageMangan,
          seats: linkedSeats(situation),
          fromLink: true,
        },
  )
  // a recorded game to step through, loaded from the setup screen — the third thing this page can
  // show, through the same one-blank-render swap as the other two
  const [game, setGame] = useState<ImportedGame | null>(null)
  const [settled, setSettled] = useState(true)

  function transition(next: MatchConfig | null, nextGame: ImportedGame | null = null) {
    setSettled(false)
    setConfig(next)
    setGame(nextGame)
  }
  useEffect(() => {
    if (!settled) setSettled(true)
  }, [settled])

  if (!settled) return null
  if (game) return <ReplayBoard game={game} onExit={() => transition(null)} />
  if (!config) {
    return (
      <BoardStage
        title={t('trainer.match.title')}
        settings={<MatchLogSettings />}
        intro={{ text: `${t('trainer.match.intro')}\n\n${t('common.alphaNote')}` }}
      >
        <MatchSetup onStart={transition} onLoad={(loaded) => transition(null, loaded)} />
      </BoardStage>
    )
  }
  return <MatchBoard config={config} onExit={() => transition(null)} />
}
