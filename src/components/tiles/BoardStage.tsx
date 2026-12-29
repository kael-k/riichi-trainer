import { ArrowLeft, Info, ScrollText } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { SettingsButton } from '../../features/settings/SettingsDialog'
import {
  BOARD_SCALES,
  DEFAULT_TILE_SCALE,
  TILE_SCALES,
  useSettings,
} from '../../features/settings/settingsStore'
import type { TableApp } from '../../features/settings/tableSettings'
import { hasOpenModal } from '../../lib/modalKeyboard'
import { useMediaQuery } from '../../lib/useMediaQuery'
import { useLog, type LogEntry } from '../../store/log'
import { InfoPopover } from '../InfoPopover'
import { LogList } from '../LogList'
import { ChromeLabel, CHROME_BUTTON } from '../TrainerControls'
import { useMobileFullscreen } from './useMobileFullscreen'

/** Where the session panel stops being a drawer and becomes a column of its own, docked beside the
 *  board and open by default — Tailwind's `lg`. Below it the board needs every pixel of width it
 *  can get, so the same content is a drawer you pull over the top instead. */
export const WIDE_QUERY = '(min-width: 1024px)'

export interface TrainerIntro {
  /** Beginner-facing explanation of what the trainer drills. */
  text: string
  /** riichi.wiki page with the full rules/theory, if one exists for this trainer's topic. */
  wikiUrl?: string
}

interface BoardStageProps {
  /** The `Table` itself, built by the page. Omitted by the boardless trainers (shanten, solo):
   *  their content goes through `children` instead, centred where the felt would be. Each seat's
   *  own info strip lives on the felt itself (`Table`'s `seatInfo`), not here. */
  board?: ReactNode
  /** Your hand, along the bottom edge of the stage the way a real table puts your tiles along
   *  your own edge of the felt. Omitted by shanten: it has no felt, and puts its puzzle (tiles
   *  plus the guess controls) through `board` instead so the stage centres it rather than pinning
   *  it to the hand strip. */
  hand?: ReactNode
  /** Supplied only while the viewing player can legally discard their actual draw. */
  onTsumogiri?: () => void
  /** Transient per-turn controls — the claim prompt, kita/kan, the riichi arm — floated over the
   *  board's own bottom edge rather than laid out in the hand strip below it. The strip is
   *  `shrink-0`, so anything given real layout there comes straight out of the board area's own
   *  height (its square is `100cqh` of what the strip leaves): a claim prompt or a Kan button
   *  appearing mid-hand would resize the felt, and the hand strip growing under it walks the hand
   *  tiles up under the reader's finger. `undefined` renders nothing, so a trainer with nothing
   *  transient to show (shanten, solo) pays for none of this. */
  controls?: ReactNode
  /** Keep the seat settings tappable while a decision can be handed to another controller. */
  keepSeatControlsClear?: boolean
  /** The trainer's own score/accuracy/clock lines. A boxed HUD reserved above the board, top-left,
   *  rather than living in the session panel — a clock behind a drawer tap is a clock nobody reads.
   *  Real flow, not a float: the board is pushed down to make room for it rather than covering
   *  whatever seat's plate would otherwise sit there. Always on screen, panel open or shut. */
  status?: ReactNode
  /** Per-action feedback, one `Verdict` line (icon, colour, short text,
   *  `features/table/Verdict.tsx`) — what floats over the board. The only density there is: the
   *  full breakdown, tile lists and all, is a tap away on the action's own log row. */
  noticeCompact?: ReactNode
  /** Bumped whenever `noticeCompact` is a *new* one — that is what re-shows a faded
   *  floating notice. A notice whose key has not moved stays hidden, so re-renders do not
   *  resurrect it. The panel's own copy never fades and ignores this. */
  noticeKey?: string | number
  /** Shown once the hand is over, as a centred card over the board. */
  end?: ReactNode
  /** The seat the log filters on (`LogList`'s `hero`) — `/match`, which logs every seat, passes
   *  the board's own perspective. Omitted by every graded trainer, whose log keeps All/Mistakes. */
  logHero?: number
  /** Rows for the log to show instead of the store's (`LogList`'s `entries`) — `/match`'s replay
   *  of a recorded game, whose rows are computed, never written. */
  logEntries?: LogEntry[]
  /** The wall reveal (`WallDetails`, which is its own button + dialog), given a place of its own
   *  in the chrome row rather than a row in the panel behind a setting. Omitted only by a trainer
   *  that has no wall to show — shanten deals no wall at all, and the board trainers pass nothing
   *  until they have dealt one. */
  wall?: ReactNode
  /** Board-area content for a trainer that has no felt (shanten's puzzle, solo's river), and the
   *  place a trainer with nothing dealt yet says so (folding's "dealing…", match's setup).
   *  Centred where the board would otherwise be. */
  children?: ReactNode
  /** Read `children` as something that grows down the page rather than one block posed in the
   *  middle of the stage. It is anchored to the top of the board area and given its full width
   *  to size itself off, and from `roomy:` up the area stops reserving the height it isn't using,
   *  so the hand rides up under the content instead of standing at the bottom of an empty screen.
   *  Below that gate — a phone either way up, a tablet — nothing moves: the hand keeps the bottom
   *  edge the way a felt gives it (`Table`), and the content scrolls in what is left. Content that
   *  rides up has to be a fixed height whatever it holds, or the hand walks down the screen as it
   *  fills; that is the page's own job, not this one's. Solo efficiency's river is the one thing shaped like this — the other
   *  boardless slots hold a single line ("Dealing…"), which reads better centred. */
  flow?: boolean
  /** Called with `true` while the session panel is covering the board, so a graded trainer can
   *  stop its clock — reading back over the log is not thinking time. Only fires for the drawer:
   *  a panel docked beside the board hides nothing and must never pause the hand. */
  onLogOpen?: (open: boolean) => void
  /** The page's own command buttons for the chrome row: its start/pause, undo and reset. Back to
   *  home, the info button, the log toggle and the settings dialog are this component's own —
   *  every trainer has those, and their order must not be a per-page decision. */
  chrome?: ReactNode
  /** Form controls rendered inside the settings dialog, in their own section headed `title`; omit
   *  to show the shared sections alone. */
  settings?: ReactNode
  /** The trainer's table-settings id (`tableSettings.ts`), if it draws a `Table` — gates the
   *  dialog's Table section. Omitted by trainers with no board (shanten) or no settings surface
   *  for it yet (efficiency-solo). */
  app?: TableApp
  /** The trainer's own title: names the settings section and the info popover. */
  title: string
  /** Shown behind the info button in the chrome row; omit to hide that button. */
  intro?: TrainerIntro
}

/** How long a floating notice stays up. Long enough to read a discard's feedback, short enough
 *  that it is gone before the next turn's decision — it never blocks the board either way. */
const NOTICE_MS = 6000

/** Info button explaining what the trainer drills, with an optional link to the full
 *  rules/theory on riichi.wiki. Also used by the home page's own trainer cards — which is why the
 *  name beside the icon is opt-in: it belongs to the chrome row, where it tells a line of
 *  unlabelled icons apart. On the home page every card already carries its own title, and six
 *  "About"s down the right-hand edge are six repetitions of nothing. */
export function InfoButton({
  title,
  intro,
  labelled,
}: {
  title: string
  intro: TrainerIntro
  labelled?: boolean
}) {
  const { t } = useTranslation()
  return (
    <InfoPopover
      triggerLabel={t('common.aboutTrainer')}
      trigger={
        <>
          <Info className="size-5" />
          {labelled && <ChromeLabel>{t('common.aboutTrainer')}</ChromeLabel>}
        </>
      }
      triggerClassName={CHROME_BUTTON}
      dialogTitle={t('common.aboutTrainerTitle', { title })}
      text={intro.text}
      wikiUrl={intro.wikiUrl}
    />
  )
}

/** The stats HUD's own card — shared by its placements (a strip above the board everywhere but
 *  held sideways, a float in the right gutter there) so they can't drift out of style with each
 *  other. `strip` lays the lines out across the card's full width instead of stacking them. */
function StatusCard({ children, strip }: { children: ReactNode; strip?: boolean }) {
  return (
    <div
      data-testid="stats-hud"
      className={`flex gap-0.5 rounded-lg border border-neutral-200 bg-white/95 px-3 py-2 text-xs text-neutral-600 shadow-sm dark:border-neutral-800 dark:bg-neutral-900/95 dark:text-neutral-400 ${
        strip ? 'flex-row flex-wrap items-center justify-center gap-x-6 gap-y-1' : 'flex-col'
      }`}
    >
      {children}
    </div>
  )
}

/**
 * Everything that is not the board or the hand: the log menu — which is now the feedback surface
 * too, every turn of it rather than the last one. One renderer for both surfaces it appears on —
 * docked beside the board from `lg` up, pulled over the top in a drawer below that — so the two
 * cannot drift apart.
 */
function SessionPanel({ logHero, logEntries }: Pick<BoardStageProps, 'logHero' | 'logEntries'>) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* `-mx-2` spends the panel's own padding: the log's verdict rail then starts on the
          panel's border rather than 8px short of it, and the rule above it reads as a divider
          across the column instead of a line floating inside it */}
      <LogList
        className="-mx-2 flex-auto border-t border-neutral-200 dark:border-neutral-800"
        hero={logHero}
        entries={logEntries}
      />
    </div>
  )
}

/**
 * The trainer interface. Not one of two shapes any more — the board fills the viewport at every
 * size, the way a real client's table does, and everything a hand needs is on it: the command row
 * along the top (or down the left gutter held sideways), the felt, your own tiles along the bottom
 * edge, and the session panel beside them.
 */
export function BoardStage({
  board,
  hand,
  onTsumogiri,
  controls,
  keepSeatControlsClear = false,
  status,
  noticeCompact,
  noticeKey,
  end,
  logHero,
  logEntries,
  wall,
  children,
  flow,
  onLogOpen,
  chrome,
  settings,
  app,
  title,
  intro,
}: BoardStageProps) {
  const { t } = useTranslation()
  const tileScale = useSettings((s) => s.tileScale) ?? DEFAULT_TILE_SCALE
  // paired by index rather than stored separately, so the one S-XL row keeps its one meaning
  const boardScale = BOARD_SCALES[(TILE_SCALES as readonly number[]).indexOf(tileScale)] ?? 1
  const clearLog = useLog((s) => s.clear)
  const tableAndHand = Boolean(board && hand)
  const wide = useMediaQuery(WIDE_QUERY)
  const [logOpen, setLogOpen] = useState(wide)
  const [noticeShown, setNoticeShown] = useState(false)
  // the stage element itself, so the settings sheet can mount inside it rather than on <body> and
  // inherit the `ultrawide:` cap the way the docked panel and the log drawer already do
  const [stage, setStage] = useState<HTMLElement | null>(null)
  // the same panel in its two shapes: docked beside the board it covers nothing, so it is open by
  // default and the full feedback lives there; as a drawer it is over the top of the board, so it
  // is shut by default and pauses the clock for as long as it is open
  const docked = wide && logOpen
  const drawerOpen = logOpen && !wide
  const rightClick = useSettings((s) => s.rightClickTsumogiri)
  // A trackpad's secondary click is a mouse pointer too. Some browsers synthesize a plain
  // MouseEvent on a long press; do not infer a real right click from contextmenu.button alone.
  const secondaryDown = useRef<EventTarget | null>(null)
  const rememberPointer = (event: PointerEvent<HTMLDivElement>) => {
    secondaryDown.current =
      event.pointerType === 'mouse' && event.button === 2 ? event.currentTarget : null
  }
  const handleContextMenu =
    rightClick && onTsumogiri && !end && !drawerOpen
      ? (event: MouseEvent<HTMLDivElement>) => {
          const target = event.target
          const fromMouse = secondaryDown.current === event.currentTarget
          secondaryDown.current = null
          // A keyboard context-menu key or a touch long-press is not a right mouse click.
          // A portalled dialog still bubbles through React, not through the playing surface.
          if (
            !fromMouse ||
            event.button !== 2 ||
            event.defaultPrevented ||
            hasOpenModal() ||
            !(target instanceof Element) ||
            !event.currentTarget.contains(target) ||
            target.closest(
              'button:not([data-hand-tile]), a, input, select, textarea, [role="button"], [data-no-tsumogiri]',
            )
          )
            return
          event.preventDefault()
          onTsumogiri()
        }
      : undefined

  useMobileFullscreen()

  // The log store is a single global instance; each trainer page starts its own log. Cleared on
  // this component's first render rather than from a mount effect: effects run children-first, so
  // a page whose round writes rows as it mounts (efficiency logs the discards a shared link
  // replays) would have them wiped a moment later by the stage around it.
  const cleared = useRef(false)
  if (!cleared.current) {
    cleared.current = true
    clearLog()
  }

  // re-show on a genuinely new notice, then hide it again on a timer. Keyed rather than watching
  // `notice` itself: the node is rebuilt every render, so its identity says nothing
  useEffect(() => {
    if (noticeKey === undefined) return
    setNoticeShown(true)
    const id = setTimeout(() => setNoticeShown(false), NOTICE_MS)
    return () => clearTimeout(id)
  }, [noticeKey])

  // crossing the breakpoint changes what the panel *is*, so it goes back to that shape's own
  // default: docked and open beside a wide board, shut on anything narrower — a drawer left
  // standing over the board after a resize would be covering tiles nobody asked to hide
  useEffect(() => {
    setLogOpen(wide)
  }, [wide])

  // Report the drawer itself rather than the opening gesture, so Escape, the scrim and resize
  // all release its pause. The caller tracks a manual pause independently.
  useEffect(() => {
    onLogOpen?.(drawerOpen)
  }, [drawerOpen, onLogOpen])

  // the drawer covers the chrome row, so it dismisses the way every other overlay in the app
  // does (`SeatPanel`, `InfoPopover`): Escape, or a press on the scrim outside it
  useEffect(() => {
    if (!drawerOpen) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setLogOpen(false)
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  return (
    // `ultrawide:` only, a wrapper around the stage rather than a class on it: the stage's own
    // `relative` is load-bearing (the log drawer and the `end` card are `absolute inset-0` against
    // it), so the cap has to live one level out. The tint is here rather than on `body` — `body`
    // is shared with the home page, which has no stage and must not be tinted — one step off the
    // stage's own bg-white/dark:bg-neutral-950, so the seam reads without a border in either theme.
    <div className="flex h-svh w-full justify-center ultrawide:bg-neutral-100 ultrawide:dark:bg-black">
      <div
        // the board claims the viewport rather than sharing it with a header, a status bar and a
        // log panel. The strips this layout keeps for itself are not reserved by a
        // `100svh`-minus-chrome estimate any more: the board area below declares itself a size
        // container, so `100cqh` is the room genuinely left over and the square measures itself
        // against that alone
        // Both halves of the size setting are gated by the *variant*, not by JS: the preference is
        // always declared, and only a `sizable:` screen resolves it into the variable the board and
        // the tiles read. Below that the board fills its room and the tiles stay at the default,
        // which on a phone is the only size that fits either way up — the setting says so itself
        // (`SIZABLE_QUERY`, `SettingsDialog`) rather than leaving four dead buttons.
        // `ultrawide:max-w-[var(--stage-max)]` stops the stage — and everything docked to its right
        // edge (the session panel) — before it reaches a 21:9 screen's physical edge. `--stage-max`
        // is the square's own height budget plus the panel plus a HUD gutter, so it can never come
        // out narrower than the board needs; the board, the chrome row and the hand
        // are all already centred inside this box, so capping it moves nothing but the panel.
        // the settings sheet portals in here, not onto <body>: this is the box the `ultrawide:` cap
        // is on, so the sheet lands on the same right edge as the panel and its scrim stops at the
        // stage rather than dimming the surround. The wrapper above is uncapped — not that one.
        ref={setStage}
        className="relative flex h-svh w-full bg-white [--board-scale:1] [--tile-scale:var(--tile-scale-default)] sizable:[--board-scale:var(--board-scale-pref)] sizable:[--tile-scale:var(--tile-scale-pref)] ultrawide:max-w-[var(--stage-max)] dark:bg-neutral-950"
        style={
          {
            '--tile-w-base': 'calc(var(--tile-w-raw) * var(--tile-scale))',
            '--tile-scale-pref': tileScale,
            '--tile-scale-default': DEFAULT_TILE_SCALE,
            '--board-scale-pref': boardScale,
            // re-declared here (not just --tile-w-base) so plain, non-overriding tile usages (the
            // hand itself) actually pick up the scale: --tile-w's var() reference resolves once at
            // whichever element declares it, not freshly per inheriting descendant
            '--tile-w': 'var(--tile-w-base)',
          } as CSSProperties
        }
      >
        {/* On a short table, reserve the chrome rail and both safe edges once, for the
            board and its hand together. A boardless drill keeps its existing full-width hand. */}
        <div
          className={`flex min-w-0 flex-1 flex-col ${tableAndHand ? 'short:pr-[env(safe-area-inset-right)] short:pl-[calc(2.75rem+env(safe-area-inset-left))]' : ''}`}
        >
          {/* a row above the board normally; standing in the left gutter held sideways, where it
            costs the square no height at all. Everything a hand needs mid-drill is here.
            `viewport-fit=cover` (index.html) puts the whole page under Safari's bars, so this —
            the topmost row either way — pads itself clear of them: the status bar/notch above in
            portrait, and whichever physical edge is now "left" (env() tracks the current
            orientation, not a fixed side) once the row itself has moved there for `short:`.
            z-40 and opaque so it sits over the board area; the log drawer below is the one thing
            that outranks it (`z-50`), since a drawer is a dialog and dismisses on its own scrim
            rather than through the button it covers.
            Settings is last, after the page's own controls and the log toggle: it is the one
            button here that is about the app rather than about this hand — and it is pushed to
            the row's right-hand end (`ml-auto`), the corner it keeps on the home page.
            Run the full width of the column, on the same `px-2` as the HUD strip below it and the
            hand strip at the foot — the three rows the stage stacks around the board all start on
            the same edge, and a row centred in its own cap read as inset from a board that isn't.
            The old cap was there to keep the buttons off an ultrawide's far edge; the stage's own
            `ultrawide:max-w-[var(--stage-max)]` does that for every row at once now.
            The air between the buttons goes on the narrowest phones: eight 44px targets plus the
            row's own padding come to 368px, which an iPhone SE's 375px holds — it was the 28px of
            gaps that pushed the settings gear off the end. The buttons themselves never shrink,
            the 44px touch target being the invariant; the space between them is not. */}
          <div className="z-40 flex w-full shrink-0 items-center gap-1 bg-white px-2 pt-[env(safe-area-inset-top)] max-[400px]:gap-0 dark:bg-neutral-950 short:absolute short:inset-y-0 short:left-0 short:w-[calc(2.75rem+env(safe-area-inset-left))] short:flex-col short:justify-center short:px-0 short:pt-[env(safe-area-inset-top)] short:pb-[env(safe-area-inset-bottom)] short:pl-[env(safe-area-inset-left)]">
            <Link to="/" aria-label={t('common.back')} className={CHROME_BUTTON}>
              <ArrowLeft className="size-5" />
              <ChromeLabel>{t('common.back')}</ChromeLabel>
            </Link>
            {intro && <InfoButton title={title} intro={intro} labelled />}
            {chrome}
            {wall}
            <button
              type="button"
              aria-label={t('table.logDrawer')}
              aria-expanded={logOpen}
              onClick={() => setLogOpen(!logOpen)}
              className={CHROME_BUTTON}
            >
              <ScrollText className="size-5" />
              <ChromeLabel>{t('table.logDrawer')}</ChromeLabel>
            </button>
            {/* right-hand end of the row, the corner it keeps on the home page too */}
            <div className="ml-auto short:ml-0">
              <SettingsButton title={title} app={app} labelled container={stage}>
                {settings}
              </SettingsButton>
            </div>
          </div>

          {/* `flow` hands the leftover height back here as well as in the board area below: this
            column is what actually reserves it, so a board area that has stopped growing past its
            content only moves the hand up once this one stops too */}
          <div
            className={`flex min-h-0 flex-1 flex-col ${tableAndHand ? '' : 'short:pl-[calc(2.75rem+env(safe-area-inset-left))]'} ${flow && !board ? 'roomy:flex-initial' : ''}`}
          >
            {status && (
              // A strip of its own, full width, above the board — every shape but held sideways.
              // Upright there is no gutter beside the square to stand in (the board fills the
              // width), and on a desktop a gutter float wraps to four cramped lines the moment the
              // window is laptop-sized. Reserved rather than floating, so it can never sit on
              // toimen's plate. The cost is the square's height on a desktop, where the square is
              // height-limited — the price of a HUD that reads at a glance. Hidden held sideways
              // (`short:`), where the float inside the board area below stands in the right gutter.
              <div className="shrink-0 p-2 pt-3 short:hidden">
                <StatusCard strip>{status}</StatusCard>
              </div>
            )}
            {/* `container-type: size` is what makes the square actually fit: `Table` caps itself at
              `100cqh` of *this* row, which is the height genuinely left over once the chrome row,
              the hand strip and (upright) the HUD row have taken theirs. The margin is `roomy:`,
              not `lg:`: a window with room on both axes can spend 1rem on air around the board,
              while a phone (either way up) and a wide-but-shallow window cannot — there every
              pixel of it is the square's. Padding on the size container itself, so `100cqh` is the
              room inside it and the square shrinks to fit rather than overflowing by that much. */}
            <div
              data-testid="board-area"
              onPointerDownCapture={handleContextMenu ? rememberPointer : undefined}
              onContextMenu={handleContextMenu}
              className={
                flow && !board
                  ? // `flow`: the content is a river that grows, not a board that is posed. Anchored
                    // to the top (`items-start`), and from `sizable:` up `flex-initial` hands back
                    // the height it is not using so the hand strip below rides up under it — the
                    // stage stops reserving a screenful for six discards. It still shrinks when the
                    // content outgrows the room (`flex: 0 1 auto` plus `min-h-0`), which is the
                    // whole-wall case: the area fills, the wrapper scrolls, and `pb-6` is the gap
                    // that keeps the last river row off the hand. `container-type` drops to `inline-size`:
                    // size containment would make this box ignore its own content and collapse, and
                    // `100cqh` belongs to `Table`'s square, which a flow page does not have.
                    'relative flex min-h-0 flex-1 items-start justify-center px-2 pt-2 pb-16 [container-type:inline-size] roomy:flex-initial roomy:px-4 roomy:pt-4'
                  : // `short:py-1`: held sideways this area is the whole viewport height, so the
                    // square sits flush on the screen's top edge and the seat drawn there has its
                    // hand ring, its melds and their shadows cut off by it. The padding is on the
                    // size container, so `100cqh` is the room inside it and the square gives the
                    // 8px back rather than overflowing — it is 4px of air, not a scale change.
                    'board-room relative flex min-h-0 flex-1 items-center justify-center [container-type:size] short:py-1 roomy:p-4'
              }
            >
              {board ? (
                board
              ) : (
                // a boardless trainer (shanten, solo) has nothing to put in the middle of the stage,
                // and neither has one that has not dealt yet — solo's river lives in here, and a table
                // where you cannot see your own discards is not a table
                <div className={`max-h-full overflow-auto ${flow ? 'w-full' : 'px-2'}`}>
                  {children}
                </div>
              )}
              {status && (
                // Held sideways the square is limited by its height, so what is left over is a
                // gutter down each side of it — the HUD stands in the *right* one rather than over
                // the felt (a 338px board cannot spare its top-left corner: that is a seat's plate
                // and a third of its river), `top-2`/`right-2` off the screen's own edges. The left
                // is the chrome column's crowded edge; the right is the slot the verdict chip
                // vacated when it unified on top-centre, and the two clear each other there (chip
                // centred, card top-right). Every other shape takes the strip above the board.
                // Capped rather than filling the gutter it stands in: a card the width of the
                // gutter beside a 338px felt is a HUD the size of the board, which reads as the
                // board being small. `--gutter` is measured off the same container the square
                // measures itself against.
                <div className="pointer-events-none absolute inset-0 hidden [--gutter:calc((100cqw-min(100cqw,100cqh/var(--table-height-share,1))*var(--board-scale,1))/2)] [--hud-w:clamp(7rem,calc(var(--gutter)-1rem),8rem)] short:block">
                  <div
                    data-no-tsumogiri
                    className="pointer-events-auto absolute top-2 right-2 w-[var(--hud-w)]"
                  >
                    <StatusCard>{status}</StatusCard>
                  </div>
                </div>
              )}
              {!drawerOpen && noticeCompact && noticeShown && (
                // pointer-events-none: a notice must never sit between the reader and a tile they are
                // about to click, which is the whole difference between this and a dialog. Top-centre
                // in every shape, transient: held sideways it briefly covers the toimen hand ring,
                // the same trade it already made over tiles on a desktop — it never blocks input,
                // and feedback you have to wait out beats feedback that parks itself over the board.
                // Compact here:
                // a phone mid-drill has no room for `notice`'s tile lists and ukeire counts, and the
                // full breakdown is a tap away in the panel. Gated on the *drawer* alone: that shape
                // is over the top of the board, so a float under it is one nobody can see. A docked
                // panel covers nothing, and a verdict that only ever appeared on phones was one a
                // desktop reader had to go looking for in the log
                // `flow` moves it to the foot of the board area instead: that content is anchored to
                // the top and starts with the wall count and the dora indicator, which is exactly
                // what a notice at the top covers — and dora is something you read *while* deciding.
                // The `pb-16` the flow area carries is the strip it lands in, so it never reaches
                // the river above it either
                <div
                  className={`pointer-events-none absolute inset-x-2 top-2 flex justify-center ${flow && !board ? 'top-auto bottom-2' : ''}`}
                >
                  <div className="max-h-[45%] max-w-md overflow-y-auto rounded-xl bg-white/95 p-3 text-sm shadow-lg ring-1 ring-black/10 dark:bg-neutral-900/95 dark:ring-white/10">
                    {noticeCompact}
                  </div>
                </div>
              )}
              {end && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/40 p-3">
                  <div className="max-h-full w-[min(92vw,28rem)] overflow-y-auto rounded-xl bg-white p-4 shadow-xl dark:bg-neutral-900">
                    {end}
                  </div>
                </div>
              )}
              {controls && (
                // bottom-centre, the mirror of `noticeCompact`'s top-centre float: the board area's
                // own bottom edge *is* the hand strip's top edge, so this lands exactly where a
                // claim prompt or the kita/kan row used to sit in flow, but costs the board no
                // height when it appears or disappears. The same translucent card `noticeCompact`
                // wraps its own content in — this now floats over whatever the felt is drawing
                // underneath (tiles, a river, a seat plate), not the page's plain background, and
                // wants the same contrast guarantee. `pointer-events-auto` only on the content — the
                // wrapper must never intercept a tap meant for the felt under it
                <div className="pointer-events-none absolute inset-x-2 bottom-2 flex justify-center">
                  <div
                    data-no-tsumogiri
                    className={`pointer-events-auto max-w-full overflow-x-auto rounded-xl bg-white/95 p-2 shadow-lg ring-1 ring-black/10 dark:bg-neutral-900/95 dark:ring-white/10 ${keepSeatControlsClear ? 'seat-clear-controls' : ''}`}
                  >
                    {controls}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Always the bottom-most row, so it owns the home-indicator inset. On a short
            table the shared play column already owns both side insets; only symmetric
            tile padding belongs here. Its own height no longer varies turn to turn wherever the board is limited by
            height: the claim prompt and the kita/kan row float over the board instead (`controls`
            above), and `HandDisplay` sizes itself to this strip rather than wrapping into a second
            row (its own `--hand-slots`/`--hand-tile-w`, declared there because a custom property
            only cascades downward — a cap written here could never read a count published inside).
            `[container-type:inline-size]` is what makes that measurable: `100cqw` in the row below
            is this box's content width, so the docked session panel is not room the hand has.
            `max-h-[35svh]`/`overflow-auto` are what is left for a phone held upright, where the
            row does still wrap — and can, because the felt there is limited by width, not by what
            this strip leaves. */}
          <div
            data-testid="hand-strip"
            onPointerDownCapture={handleContextMenu ? rememberPointer : undefined}
            onContextMenu={handleContextMenu}
            className={`flex max-h-[35svh] shrink-0 justify-center overflow-auto pr-[max(0.5rem,env(safe-area-inset-right))] pb-[calc(0.5rem+env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] [container-type:inline-size] ${tableAndHand ? 'short:px-2' : ''}`}
          >
            {hand}
          </div>
        </div>

        {/* wide enough to hold both: the panel is a column of its own beside the board rather than
          something you open over it, so the full feedback, the score and the log are all readable
          without ever hiding a tile. Its width is a ramp rather than one number: 320px where the
          board still wants every pixel (1024px, where it docks at all), growing to 448px on a
          desktop, where a 16:9 board is limited by its height and the width is spare. What the
          extra buys is the log's own tiles — a full hand reads on one line either way, at the
          size the column can afford (`LogList`'s own cap) */}
        {docked && (
          <aside
            data-testid="session-panel"
            className="flex w-[clamp(20rem,26vw,28rem)] shrink-0 flex-col border-l border-neutral-200 bg-white p-2 pt-[calc(0.5rem+env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[calc(0.5rem+env(safe-area-inset-bottom))] dark:border-neutral-800 dark:bg-neutral-950"
          >
            <SessionPanel logHero={logHero} logEntries={logEntries} />
          </aside>
        )}

        {/* below `lg` the same panel is a drawer spanning the whole stage, so it covers the hand
          strip too. Opened from a row that sits above the hand, a panel that stopped at the
          board's bottom edge left the tiles it was meant to be read over showing underneath it.
          It sits *above* the chrome row (`z-50` against its `z-40`) and brings a scrim with it,
          the same shape every dialog in the app has: pressing outside closes it, so covering the
          button that opened it costs nothing */}
        {drawerOpen && (
          <div
            onClick={(e) => e.target === e.currentTarget && setLogOpen(false)}
            className="absolute inset-0 z-50 bg-black/40"
          >
            <div
              data-testid="log-drawer"
              // it reaches the top of the stage, so it owns the top inset too — under Safari's bars
              // the first log row would otherwise start beneath the notch
              className="absolute inset-y-0 right-0 flex w-[min(90vw,22rem)] flex-col border-l border-neutral-200 bg-white p-2 pt-[calc(0.5rem+env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[calc(0.5rem+env(safe-area-inset-bottom))] dark:border-neutral-800 dark:bg-neutral-950"
            >
              <SessionPanel logHero={logHero} logEntries={logEntries} />
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
