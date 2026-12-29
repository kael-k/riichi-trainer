import { BrickWall } from 'lucide-react'
import { Fragment, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Meld } from '../../core/agari'
import {
  suitOf,
  tileCode,
  tileLabel,
  tileName,
  type ParsedTile,
  type RiverTile,
  type TileId,
} from '../../core/tiles'
import { dealtSeat } from '../../core/wall'
import { useSettings } from '../../features/settings/settingsStore'
import { useAdvancedSettings } from '../../features/settings/useAdvancedSettings'
import { useShowTileNumbers } from '../../features/settings/useShowTileNumbers'
import { InfoPopover } from '../InfoPopover'
import { ChromeLabel, CHROME_BUTTON } from '../TrainerControls'

interface TileProps {
  /** Omit for a face-down tile. */
  id?: TileId
  red?: boolean
  className?: string
}

/** One tile face rendered from the SVG sprite. Width comes from `--tile-w`. */
export function Tile({ id, red = false, className = '' }: TileProps) {
  const { t } = useTranslation()
  const showNumbers = useShowTileNumbers()
  return (
    <svg
      viewBox="0 0 300 400"
      role="img"
      aria-label={id === undefined ? t('common.faceDownTile') : tileName(id)}
      className={`aspect-3/4 w-(--tile-w) shrink-0 drop-shadow-sm ${className}`}
    >
      {id === undefined ? (
        <use href="#tile-back" />
      ) : (
        <>
          <use href="#tile-front" />
          <use href={`#tile-${tileCode(id, red)}`} />
          {showNumbers && (
            <text
              x="286"
              y="76"
              textAnchor="end"
              fontSize="63"
              fontWeight="800"
              fill="#dc2626"
              stroke="#fff"
              strokeWidth="10"
              paintOrder="stroke"
              className="pointer-events-none select-none"
            >
              {tileLabel(id, red)}
            </text>
          )}
        </>
      )}
    </svg>
  )
}

interface TileButtonProps extends TileProps {
  onClick?: () => void
  /** Renders the same box inert rather than swapping it for a bare `Tile` when a tile isn't
   *  playable — a hand whose own box changes shape turn to turn is what resizes the felt under
   *  it (`HandDisplay` is the one caller that varies this per tile). `active:scale-95` needs no
   *  override for it: a disabled `<button>` never fires `:active` in any browser this app
   *  supports. */
  disabled?: boolean
}

/** Tappable tile with a ≥44px hit area. */
function TileButton({ id, red, onClick, disabled, className = '' }: TileButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-hand-tile
      disabled={disabled}
      className={`flex min-h-11 flex-col items-center justify-start rounded p-0.5 transition-transform active:scale-95 ${className}`}
    >
      <Tile id={id} red={red} />
    </button>
  )
}

/** A tile turned on its side — the "this one was claimed" marker on an open meld, and the
 *  riichi declaration tile in a river. The rotated tile's box is its own height wide and its
 *  width tall, so the wrapper swaps the two and centres the (overflowing) upright tile.
 *  Takes the tile as children, not as an id, so a river can hand it an already-shaded one. */
function SidewaysTile({ children }: { children: ReactNode }) {
  return (
    <span className="grid h-(--tile-w) w-[calc(var(--tile-w)*4/3)] place-items-center [&>*]:rotate-90">
      {children}
    </span>
  )
}

/** One called set. Ankan is drawn with its two outer tiles face-down, same convention as a
 *  concealed tile elsewhere in the app. Open calls lay their leftmost tile sideways — `Meld`
 *  doesn't record which seat it came from, so the rotated tile is always the first one rather
 *  than encoding the caller's direction. */
export function MeldDisplay({ meld }: { meld: Meld }) {
  const last = meld.tiles.length - 1
  // mount-once, like every other board animation: a meld is keyed positionally at both draw sites
  // (the felt's seat ring and `HandDisplay`), so this element is new on exactly the render the
  // call is made and the animation runs then and never again — no "which meld is new" tracking
  const animate = useSettings((s) => s.boardAnimation)
  return (
    <div className={`flex items-end ${animate ? 'motion-safe:animate-meld-in' : ''}`}>
      {meld.tiles.map((t, i) => {
        const hidden = meld.kind === 'ankan' && (i === 0 || i === last)
        if (meld.kind === 'ankan' || i > 0) {
          return (
            <span key={i}>
              <Tile id={hidden ? undefined : t.id} red={t.red} />
            </span>
          )
        }
        return (
          <SidewaysTile key={i}>
            <Tile id={t.id} red={t.red} />
          </SidewaysTile>
        )
      })}
    </div>
  )
}

/** Where a thrown tile's own slot was in the sorted row it left — the first tile that now sorts
 *  after it, or the end of the row. Pure presentation, over the sort the hand is already drawn in.
 *  Shared by the felt's own rows (`Table`) and the hand below the board, so the hole a tedashi
 *  leaves is the same shape wherever the reader is watching from. It cannot be mistaken for the
 *  drawn tile's own gap, which is a fraction of a tile wide and, at the one moment this is set,
 *  not on screen at all — the seat has just gone back to thirteen.
 *
 *  **A face-down row gets the hole in its middle instead, and that is the whole point of the
 *  flag.** A hidden hand has no readable sort: every other trainer hands the felt `BACK_TILE`
 *  filler for one (`useMatchRound`, folding's threats — thirteen copies of id 0),
 *  so the sorted position of anything thrown out of it is `hand.length`, a spacer past the last
 *  tile that a centred row renders as a half-tile shudder rather than a hole. Which slot it came
 *  out of is not information the reader is owed anyway — *that* one left the hand at all is —
 *  and putting it dead centre both draws it and leaks nothing about where the tile sorted among
 *  the tiles still hidden. */
// eslint-disable-next-line react-refresh/only-export-components
export function gapIndex(
  hand: ParsedTile[] | undefined,
  tile: ParsedTile,
  concealed?: boolean,
): number {
  if (!hand) return -1
  if (concealed) return hand.length >> 1
  const i = hand.findIndex((t) => t.id > tile.id)
  return i === -1 ? hand.length : i
}

interface HandDisplayProps {
  tiles: ParsedTile[]
  /** Drawn tile shown rightmost, separated from the hand; clicks report index `tiles.length`. */
  drawn?: ParsedTile
  /** Extra classes on the drawn tile's wrapper — how the scoring trainer rings the winning tile. */
  drawnClassName?: string
  onTileClick?: (index: number) => void
  concealed?: boolean
  /** This hand's called sets and nuki, drawn to its right at three-quarter size — the same place
   *  and the same proportion the felt gives every other seat (`Table`'s own ring, which draws its
   *  hands at `100cqw/16` and its calls at `100cqw/22`). The seat the board is drawn from has no
   *  hand on the felt at all: its tiles are here, so its calls belong here beside them rather than
   *  stranded on the board's edge at a size its own hand never matches. */
  melds?: Meld[]
  nuki?: ParsedTile[]
  /** Only the drawn tile may be clicked — the hand proper is inert. Riichi locks every later
   *  discard to tsumogiri (`finishTurn`'s `forcedTsumogiri`, which the engine enforces whatever a
   *  caller hands it), so a declared seat must not be offered a choice the engine will refuse. */
  lockedToDrawn?: boolean
  forbiddenDiscards?: readonly TileId[]
  /** A tile this hand has just thrown, still in flight to the river: its slot stays open until
   *  whoever set this clears it (`useRound`'s `tedashi`). The same hole the felt gives every other
   *  seat — the reader's own discard is the one they are looking straight at, so it is the one
   *  place a tedashi that reads as a tsumogiri is most obviously wrong. */
  tedashi?: ParsedTile
}

export function HandDisplay({
  tiles,
  drawn,
  drawnClassName = '',
  onTileClick,
  concealed,
  melds,
  nuki,
  lockedToDrawn,
  forbiddenDiscards,
  tedashi,
}: HandDisplayProps) {
  const gap = tedashi ? gapIndex(tiles, tedashi, concealed) : -1
  const render = (tile: ParsedTile, i: number) => {
    // `i === tiles.length` is the drawn tile, the one thing still live under the lock. Always a
    // `TileButton` now, playable or not — a bare `Tile` here used to swap the row's own box
    // (`p-0.5`, `min-h-11`) in and out the instant a turn arrived and left, which is what resized
    // the felt under it (`BoardStage`'s board area caps itself off this strip's own height).
    const playable =
      Boolean(onTileClick) &&
      !(lockedToDrawn && i < tiles.length) &&
      !forbiddenDiscards?.includes(tile.id)
    return (
      <TileButton
        key={i}
        id={concealed ? undefined : tile.id}
        red={tile.red}
        disabled={!playable}
        onClick={playable ? () => onTileClick?.(i) : undefined}
      />
    )
  }
  const callTileCount = (melds?.reduce((n, m) => n + m.tiles.length, 0) ?? 0) + (nuki?.length ?? 0)
  const hasCalls = callTileCount > 0
  // How wide this row needs to be, in tile-width units. Three things routinely pushed a hand past
  // a flat 14-tile budget and wrapped it — which doubles the strip's height, and with it changes
  // the board's size, since the felt caps itself off whatever the strip leaves: the drawn tile's
  // own slot plus its `ml-2` (1.2), the tedashi spacer (1), and the calls block — its own left
  // margin plus every tile in it at 3/4 scale (0.8 + 0.75 per tile). Floored at 14 so a plain
  // hand, the common case mid another seat's turn, is never capped tighter than a full one.
  //
  // **The cap is declared here, on the row that knows the count, not on the strip around it**: a
  // custom property only cascades downward, so a `var(--hand-slots)` in a declaration on an
  // ancestor would silently take the fallback and never see this number at all.
  const handSlots = Math.max(
    14,
    tiles.length +
      (drawn ? 1.2 : 0) +
      (gap >= 0 ? 1 : 0) +
      (hasCalls ? 0.8 + 0.75 * callTileCount : 0),
  )
  return (
    // `items-end`: the calls are drawn smaller than the hand, and they sit on the same line the
    // tiles do rather than hanging from its top edge.
    // `--hand-tile-w` is this row's own tile width: the caller's `--tile-w-base` while it fits,
    // and the strip's own room divided by `--hand-slots` when it doesn't — measured against the
    // nearest inline-size container (`BoardStage`'s hand strip), so the docked session panel is
    // not room the hand thinks it has. The 4.5rem beside it is what stays fixed regardless of the
    // count: `p-0.5` each side of every tile button, the gap before the drawn one, and 0.5rem of
    // slack against fractional widths. Re-declaring `--tile-w` off it is not optional — its own
    // `var()` resolved once at whichever ancestor declared it, so overriding only the base would
    // leave every plain tile uncapped.
    //
    // **Both the cap and `flex-nowrap` are gated to the screens where a second row costs the board
    // its size** (`sizable:` — a tablet or a desktop; `short:` — a phone held sideways, which is
    // height-limited the same way). A phone held upright is limited by its *width*, so the felt
    // does not shrink when this row takes two lines — and there, wrapping at the default tile size
    // reads far better than fitting fourteen tiles plus a meld across 390px would. The two
    // variants repeat the same declarations rather than sharing a selector: they are separate
    // media queries that never overlap, and a custom variant cannot be OR'd onto another.
    //
    // `justify-center` is for the wrapped case and for a short hand: either way the row can end up
    // narrower than the strip around it, and would otherwise sit flush left of the felt the same
    // seat is drawn on.
    <div
      className="flex flex-wrap items-end justify-center [--hand-tile-w:var(--tile-w-base)] [--tile-w:var(--hand-tile-w)] sizable:flex-nowrap sizable:[--hand-tile-w:min(var(--tile-w-base),calc((100cqw-4.5rem)/var(--hand-slots)))] short:flex-nowrap short:[--hand-tile-w:min(var(--tile-w-base),calc((100cqw-4.5rem)/var(--hand-slots)))]"
      style={{ '--hand-slots': handSlots } as CSSProperties}
    >
      {tiles.map((tile, i) => (
        // the hole a tedashi leaves, held open for the tile's flight — a spacer rather than a
        // margin, since `render` hands back a button whose className is its own business
        <Fragment key={i}>
          {i === gap && <span className="w-(--tile-w) shrink-0" />}
          {render(tile, i)}
        </Fragment>
      ))}
      {gap === tiles.length && <span className="w-(--tile-w) shrink-0" />}
      {drawn && <div className={`ml-2 ${drawnClassName}`}>{render(drawn, tiles.length)}</div>}
      {hasCalls && (
        <div
          data-testid="hand-calls"
          // off `--hand-tile-w`, not `--tile-w-base`: the calls are part of what `--hand-slots`
          // priced, so they have to shrink with the rest of the row rather than staying at the
          // uncapped size and pushing it past the strip anyway
          className="ml-[calc(var(--hand-tile-w)*0.8)] flex items-end gap-1 [--tile-w:calc(var(--hand-tile-w)*0.75)]"
        >
          {melds?.map((meld, i) => (
            <MeldDisplay key={i} meld={meld} />
          ))}
          {nuki && nuki.length > 0 && (
            <div className="flex">
              {nuki.map((tile, i) => (
                <Tile key={i} id={tile.id} red={tile.red} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/** One discard. A tsumogiri (straight off the draw, never in the hand) is greyed, the usual
 *  convention; a ronned tile is ringed where it lies, which is what says "this hand was won off
 *  a discard" without a label. Both overlays go on the tile itself rather than the sideways
 *  wrapper, so a riichi declared on that tile rotates them along with the face. `claiming` nudges
 *  it toward its own discarder (a positive `translate-y` in the river's own unrotated frame — row
 *  0 sits nearest the felt centre, later rows grow toward the seat's own edge, so "down" here is
 *  "away from the centre") and rings it amber, the same shape the `win` outline already uses one
 *  hue over: a claimable discard reads as displaced rather than needing a caption to say which
 *  tile the prompt below is about. */
function Discard({ tile, claiming }: { tile: RiverTile; claiming?: boolean }) {
  const { showTsumogiri } = useAdvancedSettings()
  const animate = useSettings((s) => s.boardAnimation)
  // unconditional, and mount-once for the same reason `MeldDisplay` is: river tiles are keyed by
  // their row and their place in it, so the tile that just landed is a genuinely new node and this
  // runs at its own mount. Which of the two it gets is the flag the river already carries — a
  // tsumogiri comes in from the isolated 14th tile's slot, a tedashi straight out of the hand.
  // `claiming`'s own nudge is a static transform on this same element and would be overwritten
  // while the animation runs, so it takes the plain class: a claimed tile has been on the river
  // for a beat already by the time anyone is asked about it.
  const flight =
    animate && !claiming
      ? tile.tsumogiri
        ? 'motion-safe:animate-discard-tsumogiri'
        : 'motion-safe:animate-discard-tedashi'
      : ''
  const face = (
    <span className={`relative flex ${claiming ? 'translate-y-[22%]' : ''} ${flight}`}>
      <Tile id={tile.id} red={tile.red} />
      {tile.tsumogiri && showTsumogiri && (
        <span className="pointer-events-none absolute inset-0 rounded-[10%] bg-neutral-500/50" />
      )}
      {/* the permanent mark above is an *advanced* setting and so normally absent, which would
          leave a paced board with no tsumogiri read at all once the tile has finished arriving.
          Same grey, same convention, faded out to nothing: a brief pulse says "straight off the
          draw" without turning the standing mark on for a reader who has not asked for it. */}
      {tile.tsumogiri && !showTsumogiri && animate && (
        <span className="pointer-events-none absolute inset-0 rounded-[10%] bg-neutral-500/50 motion-safe:animate-tsumogiri-flash motion-reduce:hidden" />
      )}
      {tile.win && (
        <span className="pointer-events-none absolute inset-0 rounded-[10%] outline-2 outline-red-500" />
      )}
      {claiming && (
        <span className="pointer-events-none absolute inset-0 rounded-[10%] outline-2 outline-amber-500" />
      )}
    </span>
  )
  return tile.riichi ? <SidewaysTile>{face}</SidewaysTile> : face
}

/** Discard pile, 6 tiles per row like a real river. Rows are flex, not grid columns, so a
 *  sideways riichi tile can widen its own row the way it does on a real table. Tile size is
 *  the caller's `--tile-w` — the table sets its own, the flat trainer layout scales it down.
 *
 *  `wide` lets those rows stand side by side instead of stacking, which is a river read off the
 *  felt — the solo trainer's own, eighteen rows deep by the time the wall is out. The rows
 *  themselves are still six: they wrap into whatever width the caller gives this box (twelve
 *  tiles' worth, there) with a gap between the pair, so reading order and the six-tile beat a
 *  player counts a river by both survive. The caller owns the width, since a river that widens
 *  as it fills walks the hand below it across the screen.
 *
 *  `claiming` marks the *last* tile as the one a claim is pending on (`finishTurn` pushes a
 *  discard before resolving reactions, so the claimed tile is always the river's own last one) —
 *  one boolean rather than an index, since there is never more than one live claim at a time. */
export function River({
  tiles,
  wide,
  claiming,
}: {
  tiles: RiverTile[]
  wide?: boolean
  claiming?: boolean
}) {
  const rows: RiverTile[][] = []
  for (let i = 0; i < tiles.length; i += 6) rows.push(tiles.slice(i, i + 6))
  return (
    <div className={wide ? 'flex w-full flex-wrap gap-x-2' : 'flex w-fit flex-col'}>
      {rows.map((row, i) => (
        <div key={i} className="flex items-center">
          {row.map((tile, j) => (
            <Discard
              key={j}
              tile={tile}
              claiming={claiming && i === rows.length - 1 && j === row.length - 1}
            />
          ))}
        </div>
      ))}
    </div>
  )
}

/** A wall slot as the reveal draws it: `undefined` is one the reader may not see — a recorded
 *  game's tiles its record never showed — drawn face down. */
type WallSlot = ParsedTile | undefined

/** One wall tile, greyed exactly like a tsumogiri discard (`Discard` above) once it has left the
 *  wall. Unconditional — not gated on `showTsumogiri`, which is about reading opponents' rivers,
 *  not about showing the wall honestly. `mine` is the exception: a tile dealt to the seat the
 *  board is being watched from keeps its colour and takes a ring, so the reader can pick their own
 *  thirteen out of a deal that hands four tiles to each seat in turn. */
function WallTile({ tile, drawn, mine }: { tile: WallSlot; drawn: boolean; mine?: boolean }) {
  return (
    <span className="relative flex">
      <Tile id={tile?.id} red={tile?.red} />
      {drawn && !mine && (
        <span className="pointer-events-none absolute inset-0 rounded-[10%] bg-neutral-500/50" />
      )}
      {mine && (
        <span className="pointer-events-none absolute inset-0 rounded-[10%] outline-2 outline-amber-500" />
      )}
    </span>
  )
}

/** One block of the wall, chunked into groups of four that never break across a line — the way the
 *  wall stands in stacks and the way a deal comes off it (`DEAL_CHUNKS`, `core/wall.ts`), so the
 *  rhythm of the row says which four went together. */
function WallRow({
  tiles,
  drawn,
  mine,
}: {
  tiles: WallSlot[]
  drawn: (index: number) => boolean
  mine?: (index: number) => boolean
}) {
  const groups: WallSlot[][] = []
  for (let i = 0; i < tiles.length; i += 4) groups.push(tiles.slice(i, i + 4))
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {groups.map((group, g) => (
        <span key={g} className="flex shrink-0">
          {group.map((tile, i) => (
            <WallTile key={i} tile={tile} drawn={drawn(g * 4 + i)} mine={mine?.(g * 4 + i)} />
          ))}
        </span>
      ))}
    </div>
  )
}

/** One labelled block of the reveal — dealt hands, live wall, dead wall — each on its own line
 *  rather than run together behind inline markers. */
function WallSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-neutral-400 dark:text-neutral-500">{label}</span>
      {children}
    </div>
  )
}

/** The whole wall as built, dealt hands first, then live tiles, then dead, with a marker at each
 *  seam. It is a button in the stage's chrome row (`BoardStage`'s `wall` slot) rather than a row
 *  in the session panel behind a setting: seeing the wall in draw order is a deliberate peek, and
 *  a peek wants a button of its own, not a preference somebody has to find first. Every tile it
 *  was dealt with is shown, not just what's left:
 *  already-dealt hands, already-drawn live tiles and already-taken dead-wall tiles are all greyed
 *  rather than omitted, so the summary count (which stays the *remaining* count) and the row don't
 *  have to agree on length. */
export function WallDetails({
  dealt,
  liveWall,
  liveWallDrawn,
  deadWall,
  replacements,
  seat,
  players,
}: {
  /** Every seat's starting hand, in dealing order — always face-down/greyed, since it was drawn
   *  before this display's "already drawn" concept even applies. */
  dealt: WallSlot[]
  /** Whole live wall as dealt, draw order — not just what's left. */
  liveWall: WallSlot[]
  /** How many of `liveWall`, from the front, are genuine draws. `replacements` more, off the
   *  tail, were pulled into the dead wall to backfill a kan (also greyed). */
  liveWallDrawn: number
  /** All 14 dead-wall tiles in build order: dora indicator(s), the rest of the dora/ura stacks,
   *  then the four rinshan tiles. Empty when the dead wall is off. */
  deadWall: WallSlot[]
  /** Replacement (rinshan) draws taken so far — greys the last `replacements` tiles of `deadWall`
   *  (taken as kan draws) and, in tandem, the last `replacements` tiles of `liveWall` (pulled in
   *  to backfill them). */
  replacements: number
  /** The seat the board is being watched from — its own dealt tiles are ringed and left in colour.
   *  Perspective, not "your seat": rotating the board moves which thirteen are marked. Pass
   *  `players` alongside it, since where a seat's tiles fall depends on how many were dealt to. */
  seat?: number
  players?: number
}) {
  const { t } = useTranslation()
  const remaining = liveWall.length - liveWallDrawn - replacements
  const mine =
    seat !== undefined && players !== undefined
      ? (index: number) => dealtSeat(index, players) === seat
      : undefined
  return (
    <InfoPopover
      triggerLabel={t('table.wallButton')}
      trigger={
        <>
          <BrickWall className="size-5" />
          <ChromeLabel>{t('table.wallButton')}</ChromeLabel>
        </>
      }
      triggerClassName={CHROME_BUTTON}
      icon={<BrickWall className="size-4" />}
      dialogTitle={t('common.wallDetails', { count: remaining })}
      wide
    >
      {/* Sized by its own clamp rather than off `--tile-w-base`: the dialog is portalled to
          <body>, so it never sees the stage's scaled base and resolves the raw viewport clamp
          instead — which shrinks with width exactly where the reveal can least afford it. A tile
          in here is read, not played, but at ~14px on a phone it was unreadable. The flat range
          keeps it legible on a phone and stops it ballooning on a desktop; fewer tiles per row is
          the trade, and the dialog already scrolls. */}
      <div className="flex flex-col gap-2 [--tile-w:clamp(1.5rem,6.4vw,1.75rem)]">
        {dealt.length > 0 && (
          <WallSection label={t('common.dealtMarker')}>
            <WallRow tiles={dealt} drawn={() => true} mine={mine} />
          </WallSection>
        )}
        <WallSection label={t('common.liveWallMarker')}>
          <WallRow
            tiles={liveWall}
            drawn={(i) => i < liveWallDrawn || i >= liveWall.length - replacements}
          />
        </WallSection>
        {deadWall.length > 0 && (
          <WallSection label={t('common.deadWallMarker')}>
            <WallRow tiles={deadWall} drawn={(i) => i >= deadWall.length - replacements} />
          </WallSection>
        )}
      </div>
    </InfoPopover>
  )
}

/** Improving tiles with remaining counts; exhausted ones dimmed. */
export function UkeireTiles({ tiles }: { tiles: { tile: TileId; remaining: number }[] }) {
  // grouped per suit, and each group is one non-wrapping flex item: the row then breaks *between*
  // suits or not at all, never mid-suit. Nothing else changes — the groups sit in the same order
  // `ukeire` returned them in
  const groups: { tile: TileId; remaining: number }[][] = []
  for (const entry of tiles) {
    const last = groups.at(-1)
    if (last && suitOf(last[0].tile) === suitOf(entry.tile)) last.push(entry)
    else groups.push([entry])
  }
  return (
    <div className="flex flex-wrap gap-2 [--tile-w:calc(var(--tile-w-base)*0.8)]">
      {groups.map((group) => (
        <div key={group[0].tile} className="flex gap-1">
          {group.map(({ tile, remaining }) => (
            <div
              key={tile}
              className={`flex flex-col items-center ${remaining === 0 ? 'opacity-30' : ''}`}
            >
              <Tile id={tile} />
              <span className="text-xs text-neutral-500">{remaining}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
