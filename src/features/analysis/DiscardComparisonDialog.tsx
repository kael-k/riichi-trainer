import { ArrowDownUp, ChevronDown, Columns3, X } from 'lucide-react'
import { Fragment, useEffect, useMemo, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Tile } from '../../components/tiles/Tile'
import { useSettings, type MatchLogRating } from '../settings/settingsStore'
import type { DiscardAnalysis } from '../../core/discardAnalysis'
import { openRowEvidence } from '../../core/reviewOpenRow'
import { seatWind } from '../situation/urlCodec'
import { tileCode } from '../../core/tiles'
import { isLearnedModel, learnedReview } from '../../core/modelSelection'
import { LearnedComparison, LearnedDefenseComparison } from './LearnedComparison'
import { CandidateEvidence } from './CandidateEvidence'
import {
  defaultSort,
  comparisonRows,
  sortedRows,
  lowerFirst,
  type DiscardComparison,
  type Metric,
  type Perspective,
  type Sort,
} from './comparison'
import { requestDiscardAnalysis, settledDiscardAnalysis } from './discardAnalysisClient'
import './comparison.css'

export function CompareDiscardsButton({
  comparison,
  compact = false,
}: {
  comparison: DiscardComparison
  compact?: boolean
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState<DiscardComparison>()
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        title={compact ? t('comparison.title') : undefined}
        className="inline-flex min-h-11 items-center justify-center gap-2 text-xs font-semibold text-teal-800 underline-offset-2 hover:underline dark:text-teal-300"
        onClick={() => setOpen(comparison)}
      >
        <Columns3 aria-hidden="true" className="size-3.5" />
        <span className={compact ? 'sr-only' : undefined}>{t('comparison.title')}</span>
      </button>
      {open === comparison && (
        <ComparisonDialog comparison={comparison} close={() => setOpen(undefined)} />
      )}
    </>
  )
}

function ComparisonDialog({
  comparison,
  close,
}: {
  comparison: DiscardComparison
  close: () => void
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const rating = useSettings((s) => (comparison.mode === 'match' ? s.match.logRating : undefined))
  const learned = useMemo(
    () =>
      rating && isLearnedModel(rating) ? learnedReview(comparison.snapshot.view, rating) : null,
    [rating, comparison],
  )
  const [heuristicDetails, setHeuristicDetails] = useState(false)
  const effectiveRating = rating && isLearnedModel(rating) ? 'heuristic' : rating
  const showHeuristic = (!learned && !comparison.learnedDefense) || heuristicDetails
  const includePush = effectiveRating === 'heuristic'
  const [data, setData] = useState<DiscardAnalysis | 'failed' | undefined>(() =>
    settledDiscardAnalysis(comparison.snapshot, includePush),
  )
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement
    dialog.showModal()
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = overflow
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  useEffect(() => {
    if (!showHeuristic) return
    let current = true
    void requestDiscardAnalysis(comparison.snapshot, includePush).then(
      (r) => {
        if (current) setData(r)
      },
      () => {
        if (current) setData('failed')
      },
    )
    return () => {
      current = false
    }
  }, [comparison, includePush, attempt, showHeuristic])
  const { view } = comparison.snapshot
  const analysis = data && data !== 'failed' ? data : undefined
  const rule = view.sanma ? 'Sanma' : 'Yonma'
  const mode = comparison.mode
  const modeLabel = t(
    (
      {
        match: 'comparison.notGraded',
        classicDefense: 'comparison.classicDefense',
        classicEfficiency: 'objective.name.classic',
        legacyOffense: 'objective.name.push',
        wholeHandFold: 'objective.name.fold',
        speed: 'objective.name.speed',
        offense: 'objective.name.offense',
        risk: 'objective.name.risk',
        loss: 'objective.name.loss',
      } as const
    )[mode],
  )
  return createPortal(
    <dialog
      ref={ref}
      aria-modal="true"
      aria-labelledby={id}
      className="comparison-dialog bg-white text-neutral-900 shadow-2xl dark:bg-neutral-950 dark:text-neutral-100"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const r = e.currentTarget.getBoundingClientRect()
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            close()
        }
      }}
    >
      <header className="comparison-head flex items-center justify-between gap-3 border-b border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-neutral-950">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold tracking-widest text-teal-700 uppercase dark:text-teal-300">
            {t('comparison.kicker')}
            {' / '}
            {rule}
          </p>
          <h2 id={id} className="text-lg font-semibold tracking-tight">
            {t('comparison.title')}
          </h2>
        </div>
        <button
          type="button"
          aria-label={t('common.close')}
          onClick={close}
          className="grid size-11 shrink-0 place-content-center rounded-full border border-neutral-200 dark:border-neutral-700"
        >
          <X className="size-5" />
        </button>
      </header>
      <div className="comparison-scroll px-4 pt-3 pb-5">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="text-sm font-medium">
            {mode === 'match' ? (
              modeLabel
            ) : (
              <>
                <span className="text-neutral-500 dark:text-neutral-400">
                  {t('comparison.gradeLabel')}:{' '}
                </span>
                {comparison.learnedReferenceGrading && comparison.learnedReference
                  ? t('models.' + comparison.learnedReference.objective) +
                    ' · ' +
                    t('models.policy')
                  : modeLabel}
              </>
            )}
          </p>
          {view.sanma && (
            <span className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
              {t('comparison.provisional')}
            </span>
          )}
        </div>
        {rating && isLearnedModel(rating) && !learned && (
          <p className="mb-2 text-xs">{t('models.fallback', { model: t('models.' + rating) })}</p>
        )}
        {comparison.learnedReference && (
          <LearnedComparison
            review={comparison.learnedReference}
            comparison={comparison}
            advisory
          />
        )}
        {(learned || comparison.learnedDefense) && (
          <>
            {learned ? (
              <LearnedComparison review={learned} comparison={comparison} />
            ) : (
              <LearnedDefenseComparison comparison={comparison} />
            )}
            <button
              type="button"
              className="my-3 min-h-11 rounded border px-3 text-sm"
              aria-expanded={heuristicDetails}
              onClick={() => setHeuristicDetails(!heuristicDetails)}
            >
              {t('seats.evModel.houou')} · {t('common.showDetail')}
            </button>
          </>
        )}
        {comparison.learnedReferenceGrading && (
          <h3 className="mt-4 mb-2 text-sm font-semibold">
            {t('log.stats.shapeLabel')} · {t('seats.evModel.houou')}
          </h3>
        )}
        {!showHeuristic ? null : analysis ? (
          <Review
            key={effectiveRating}
            analysis={analysis}
            comparison={
              comparison.learnedDefense
                ? {
                    ...comparison,
                    bestTiles: undefined,
                    learnedDefense: undefined,
                    mode: 'classicDefense',
                  }
                : comparison.learnedReferenceGrading
                  ? { ...comparison, bestTiles: undefined }
                  : comparison
            }
            rating={effectiveRating}
          />
        ) : data === 'failed' ? (
          <p role="status">
            {t('comparison.failed')}{' '}
            <button
              className="min-h-11 underline"
              onClick={() => {
                setData(undefined)
                setAttempt((v) => v + 1)
              }}
            >
              {t('comparison.retry')}
            </button>
          </p>
        ) : (
          <p role="status">{t('comparison.loading')}</p>
        )}
      </div>
    </dialog>,
    document.body,
  )
}

function Review({
  analysis,
  rating,
  comparison,
}: {
  analysis: DiscardAnalysis
  rating?: MatchLogRating
  comparison: DiscardComparison
}) {
  const { t, i18n } = useTranslation()
  const tableId = useId()
  const [perspective, setPerspective] = useState<Perspective>('overview')
  const initialSort = defaultSort(comparison.mode, rating)
  const [sort, setSort] = useState<Sort>(initialSort)
  const [reverse, setReverse] = useState(false)
  const [filter, setFilter] = useState(false)
  const [expanded, setExpanded] = useState<string>()
  const solo = !!comparison.solo || comparison.snapshot.view.players.length === 1
  const defenseDrill = comparison.threats !== undefined && !solo
  const { view } = comparison.snapshot
  const opponents = analysis.candidates[0]?.opponents ?? []
  const watches = opponents
    .map((o) => ({ opponent: o, watch: openRowEvidence(view, o.seat) }))
    .filter((o) => o.watch?.flagged)
  const wind = (seat: number) =>
    t('windFull.' + seatWind(seat, view.match.dealer, view.players.length))
  // Compare a fixed, named opponent for every tile; never rank differing priced subsets as if they
  // represented the whole table. Leave the aggregate intact and selectable when coverage is partial.
  const [selectedSeat, setSelectedSeat] = useState<number | undefined>(() =>
    analysis.candidates.some((c) => c.defense.anyRonRisk.value === null)
      ? (opponents.find((o) => o.openRead || o.yakuEvidence === 'riichi')?.seat ??
        watches[0]?.opponent.seat)
      : undefined,
  )
  const matchDefense = perspective === 'defense' && comparison.mode === 'match'
  const defenseSeat = matchDefense ? selectedSeat : undefined
  const rows = comparisonRows(
    analysis.candidates,
    comparison,
    analysis.matchPushScores,
    defenseSeat,
  )
  const leaders = rows.filter((r) => r.best).length
  const first = analysis.candidates[0]
  if (!first) return <p>{t('comparison.empty')}</p>
  const sorted = sortedRows(rows, sort, reverse).filter((r) => !filter || r.best || r.chosen)
  const views: Perspective[] = solo ? ['overview', 'offense'] : ['overview', 'offense', 'defense']
  // In deep competing hands, show the same ordinary-hand goal for every cut
  // in place of the unpriced conditional-payment column.
  const target = first.offense.ordinaryAlternative?.targetShanten
  const showProgress =
    target !== undefined &&
    rows.every(
      (r) =>
        r.candidate.offense.ordinaryAlternative?.targetShanten === target &&
        r.values.ordinaryProgress !== null,
    )
  // Wide: a purpose-sized comparison, not a spreadsheet of every field at once.
  // Narrow: surface two useful measures per row; every measure remains in the disclosure.
  const groups: Record<Perspective, Metric[]> = {
    overview: [
      'shanten',
      'ukeire',
      ...(solo ? (['speed', 'win', 'gain'] as const) : (['gain', 'risk', 'defense'] as const)),
    ],
    offense: [
      'shanten',
      'ukeire',
      'speed',
      'win',
      showProgress ? 'ordinaryProgress' : 'value',
      'gain',
    ],
    defense: ['risk', 'cost', 'defense'],
  }
  if (comparison.mode === 'speed' && !groups.overview.includes('speed'))
    groups.overview.splice(2, 0, 'speed')
  if (initialSort === 'push') groups.overview.unshift('push')
  if (comparison.legacyScores?.length) groups.overview.push('grade')
  // A deep ordinary route has no scored leaves. When switching to Offense from
  // an unavailable sort, start on the comparison that has data.
  const offenseSort = showProgress ? 'ordinaryProgress' : 'gain'
  const fields = groups[perspective]
  const compact: Metric[] =
    perspective === 'defense' || (defenseDrill && perspective === 'overview')
      ? ['risk', 'defense']
      : perspective === 'offense'
        ? showProgress
          ? ['ordinaryProgress', 'win']
          : ['win', 'gain']
        : ['shanten', 'ukeire']
  if (comparison.legacyScores?.length && perspective === 'overview') compact[1] = 'grade'
  else if (comparison.mode === 'offense' && perspective === 'overview') compact[1] = 'gain'
  if (fields.includes(sort as Metric) && !compact.includes(sort as Metric))
    compact[1] = sort as Metric
  const setOrder = (v: Sort, toggle: boolean) => {
    setReverse(toggle && sort === v ? !reverse : false)
    setSort(v)
  }
  const defaultAsc = lowerFirst(sort)
  const direction = reverse ? !defaultAsc : defaultAsc
  const formatter = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 })
  const percent = new Intl.NumberFormat(i18n.language, {
    style: 'percent',
    maximumFractionDigits: 2,
  })
  const fmt = (metric: Metric, n: number | null) =>
    n === null
      ? '—'
      : ['win', 'risk', 'speed', 'ordinaryProgress'].includes(metric)
        ? n > 0 && n < 0.00005
          ? '<' + percent.format(0.0001)
          : percent.format(n)
        : formatter.format(n || 0)
  const sortFields: Sort[] = [
    ...(initialSort === 'push' ? [] : (['objective'] as const)),
    'tile',
    ...fields,
  ]
  const colLabel = (field: Sort) =>
    field === 'objective' && comparison.mode === 'match'
      ? t('log.stats.shapeLabel')
      : t('comparison.fields.' + field, { target })
  return (
    <>
      <p className="mb-1 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
        {t(
          solo
            ? 'comparison.scopeSolo'
            : defenseDrill
              ? 'comparison.scopeRiichi'
              : 'comparison.scopeAll',
          { n: comparison.threats?.length },
        )}
      </p>
      <p className="mb-3 text-xs text-neutral-600 dark:text-neutral-300">
        {initialSort === 'push' && <>{t('comparison.pushHelp')} </>}
        {t('comparison.uncalibrated')} {t('comparison.unknown')}
      </p>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="inline-flex rounded-lg bg-neutral-100 p-1 dark:bg-neutral-800">
          {views.map((v) => (
            <button
              type="button"
              key={v}
              aria-pressed={v === perspective}
              className={
                'min-h-11 rounded-md px-3 text-sm font-medium ' +
                (v === perspective
                  ? 'bg-white text-teal-900 shadow-sm dark:bg-neutral-950 dark:text-teal-200'
                  : 'text-neutral-600 dark:text-neutral-300')
              }
              onClick={() => {
                setPerspective(v)
                if (!groups[v].includes(sort as Metric) && sort !== 'objective' && sort !== 'tile')
                  setOrder(
                    v === 'overview' ? initialSort : v === 'offense' ? offenseSort : 'defense',
                    false,
                  )
              }}
            >
              {t('comparison.' + (v === 'defense' ? 'defenseView' : v))}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 text-xs">
          <label className="flex items-center gap-2">
            {t('comparison.sort')}
            <select
              value={sort}
              className="min-h-11 max-w-44 rounded border border-neutral-300 px-2 dark:border-neutral-700 dark:bg-neutral-900"
              onChange={(e) => setOrder(e.target.value as Sort, false)}
            >
              {sortFields.map((f) => (
                <option value={f} key={f}>
                  {colLabel(f)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="grid size-11 place-content-center rounded"
            onClick={() => setReverse((v) => !v)}
            aria-label={
              t('comparison.reverse') +
              ' · ' +
              t('comparison.' + (direction ? 'ascending' : 'descending'))
            }
          >
            <ArrowDownUp className="size-4" />
          </button>
        </div>
      </div>
      {matchDefense && (
        <section className="mb-3 rounded border border-neutral-200 px-3 py-2 text-xs dark:border-neutral-700">
          <label className="flex flex-wrap items-center gap-2 font-semibold">
            {t('comparison.defenseAgainst')}
            <select
              className="min-h-11 rounded border px-2 dark:bg-neutral-900"
              value={selectedSeat ?? 'all'}
              onChange={(e) =>
                setSelectedSeat(e.target.value === 'all' ? undefined : Number(e.target.value))
              }
            >
              <option value="all">{t('comparison.allOpponents')}</option>
              {opponents.map((o) => (
                <option key={o.seat} value={o.seat}>
                  {wind(o.seat)}
                </option>
              ))}
            </select>
          </label>
          {watches.map(({ opponent: o, watch }) => (
            <p key={o.seat}>
              {t('log.stats.openWatch', { wind: wind(o.seat) })}:{' '}
              {t('log.stats.openWatchMelds', { count: watch!.melds })} ·{' '}
              {t('log.stats.openDiscardRow', { row: watch!.row })} ·{' '}
              {o.openRead ? t('comparison.modeledWatch') : t('log.stats.openWatchUnpriced')}
            </p>
          ))}
          {defenseSeat !== undefined && (
            <p>{t('comparison.singleOpponent', { wind: wind(defenseSeat) })}</p>
          )}
        </section>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-neutral-200 text-xs text-neutral-600 dark:border-neutral-800 dark:text-neutral-300">
        <span>
          {t('comparison.subtitle', {
            count: rows.length,
            rules: analysis.ruleset === 'yonma' ? 'Yonma' : 'Sanma',
          })}
        </span>
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={filter} onChange={(e) => setFilter(e.target.checked)} />
          {t('comparison.filter')}
        </label>
      </div>
      {perspective !== 'defense' && (
        <p className="mb-2 text-xs text-neutral-600 dark:text-neutral-300">
          {t('comparison.horizon', {
            speed: first.speed.ownDraws,
            draws: first.offense.horizonOwnDraws,
          })}
          {showProgress && <> {t('comparison.ordinaryHelp', { target })}</>}
        </p>
      )}
      <table className="comparison-grid w-full text-sm tabular-nums">
        <caption className="sr-only">{t('comparison.all')}</caption>
        <thead>
          <tr>
            {(['tile', ...fields] as const).map((f) => (
              <th
                key={f}
                scope="col"
                aria-sort={sort === f ? (direction ? 'ascending' : 'descending') : undefined}
              >
                <button type="button" className="min-h-11 px-1" onClick={() => setOrder(f, true)}>
                  {colLabel(f)}
                  {sort === f ? <span aria-hidden="true">{direction ? ' ↑' : ' ↓'}</span> : null}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => {
            const c = r.candidate,
              code = tileCode(c.tile.id, c.tile.red),
              open = expanded === code,
              detailId = tableId + code
            return (
              <Fragment key={code}>
                <tr
                  className={
                    'comparison-row border-b border-neutral-200 dark:border-neutral-800 ' +
                    (r.chosen ? 'bg-teal-50/80 dark:bg-teal-950/40' : '')
                  }
                >
                  <th scope="row" className="comparison-tile">
                    <button
                      type="button"
                      aria-label={t('comparison.inspect', { tile: code })}
                      aria-expanded={open}
                      aria-describedby={r.chosen || r.best ? detailId + '-badges' : undefined}
                      aria-controls={open ? detailId : undefined}
                      onClick={() => setExpanded(open ? undefined : code)}
                      className="flex min-h-12 w-full items-center gap-1.5 rounded px-1 text-left"
                    >
                      <ChevronDown
                        aria-hidden="true"
                        className={'size-3 shrink-0 ' + (open ? 'rotate-180' : '')}
                      />
                      <span className="flex [--tile-w:1.5rem]" aria-hidden="true">
                        <Tile {...c.tile} />
                      </span>
                      <span className="flex flex-col">
                        <span className="font-semibold">
                          {code}
                          {c.equivalentCopies > 1 && (
                            <span className="ml-1 text-xs font-normal text-neutral-500">
                              ×{c.equivalentCopies}
                            </span>
                          )}
                        </span>
                        {defenseSeat !== undefined && (
                          <span className="text-xs font-normal">
                            {t(
                              'folding.tier.' +
                                c.opponents.find((o) => o.seat === defenseSeat)!.geometry.tier,
                            )}
                          </span>
                        )}
                        {(r.chosen || r.best) && (
                          <span
                            id={detailId + '-badges'}
                            className="flex flex-wrap gap-x-1 text-[10px] leading-tight"
                          >
                            {r.chosen && (
                              <span className="font-semibold text-teal-800 dark:text-teal-300">
                                {t('comparison.chosen')}
                              </span>
                            )}
                            {r.best && (
                              <span>{t(leaders > 1 ? 'comparison.tied' : 'comparison.best')}</span>
                            )}
                          </span>
                        )}
                      </span>
                    </button>
                  </th>
                  {fields.map((field) => (
                    <td
                      key={field}
                      className={compact.includes(field) ? 'compact-metric' : 'wide-metric'}
                    >
                      <span className="metric-label">{colLabel(field)}</span>
                      <span className={r.values[field] === null ? 'text-neutral-500' : ''}>
                        {fmt(field, r.values[field])}
                      </span>
                    </td>
                  ))}
                </tr>
                {open && (
                  <tr className="comparison-detail">
                    <td colSpan={fields.length + 1}>
                      <div id={detailId}>
                        <CandidateEvidence candidate={c} comparison={comparison} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
      <p className="mt-4 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
        {comparison.mode === 'classicEfficiency' && <>{t('comparison.classicHints')} </>}
        {t(
          comparison.mode === 'match'
            ? 'comparison.matchNoGrade'
            : leaders
              ? 'comparison.marks'
              : 'comparison.noBest',
        )}
      </p>
    </>
  )
}
