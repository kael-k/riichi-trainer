import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Tile } from '../../components/tiles/Tile'
import { tileCode } from '../../core/tiles'
import { seatWind } from '../situation/urlCodec'
import type { DiscardComparison } from './comparison'

import {
  learnedTile,
  recommended,
  learnedChosen,
  type Review,
  type Action,
} from './learnedComparisonData'

export function LearnedComparison({
  review,
  comparison,
  advisory = false,
}: {
  advisory?: boolean
  review: Review
  comparison: DiscardComparison
}) {
  const { t, i18n } = useTranslation()
  const fields = [
    ['policy', 'policy'],
    ['speed', 'readyTwo'],
    ['win', 'handWin'],
    ['winGain', 'grossWin'],
    ['dealIn', 'dealIn'],
    ['immediateLoss', 'loss'],
    ['net', 'netPoints'],
    ['utility', 'rankUtility'],
  ] as const
  const displayed = advisory ? fields.filter(([field]) => field === 'policy') : fields
  type Field = (typeof fields)[number][0]
  const [sort, setSort] = useState<Field>('policy')
  const best = recommended(review.actions)
  const chosen = learnedChosen(review, comparison)
  const percent = new Intl.NumberFormat(i18n.language, {
    style: 'percent',
    maximumFractionDigits: 2,
  })
  const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 })
  const format = (a: Action, field: Field) =>
    (field === 'utility' && review.objective !== 'balanced') ||
    field === 'policy' ||
    field === 'speed' ||
    field === 'win' ||
    field === 'dealIn'
      ? percent.format(a[field])
      : a[field] === null
        ? '—'
        : number.format(a[field])
  const direction = sort === 'dealIn' || sort === 'immediateLoss' ? 1 : -1
  const sorted = [...review.actions].sort(
    (a, b) =>
      (a[sort] === null
        ? b[sort] === null
          ? 0
          : 1
        : b[sort] === null
          ? -1
          : direction * (a[sort]! - b[sort]!)) || a.tile - b.tile,
  )
  const { view } = comparison.snapshot
  return (
    <section className="space-y-3">
      <h3 className="font-semibold">{t('models.' + review.objective)}</h3>
      <p className="text-xs">
        {t(advisory ? 'models.efficiencyTransfer' : 'models.forecastNotice')}
      </p>
      <label className="flex items-center gap-2 text-xs">
        {t('comparison.sort')}
        <select
          className="min-h-11 rounded border px-2 dark:bg-neutral-900"
          value={sort}
          onChange={(e) => setSort(e.target.value as Field)}
        >
          {displayed.map(([field, label]) => (
            <option key={field} value={field}>
              {t('models.' + label)}
            </option>
          ))}
        </select>
      </label>
      {sorted.map((a) => (
        <details
          key={a.tile}
          className="rounded border border-neutral-200 p-2 dark:border-neutral-700"
        >
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center gap-2 text-sm">
            <span className="inline-flex items-center gap-1 [--tile-w:1.5rem]">
              <Tile {...learnedTile(a.tile)} />
              {tileCode(learnedTile(a.tile).id, learnedTile(a.tile).red)}
            </span>
            <span>
              {t('models.policy')}: {percent.format(a.policy)}
            </span>
            {a === best && (
              <span className="font-semibold text-teal-700 dark:text-teal-300">
                {t('models.recommended')}
              </span>
            )}
            {a === chosen && <span>{t('comparison.chosen')}</span>}
            {!advisory && (
              <span className="ml-auto">
                {t('models.netPoints')}: {number.format(a.net)}
              </span>
            )}
          </summary>
          <dl className="grid grid-cols-2 gap-x-2 gap-y-1 pt-2 text-xs tabular-nums">
            {displayed.map(([field, label]) => (
              <div key={field}>
                <dt>{t('models.' + label)}</dt>
                <dd className="font-semibold">{format(a, field)}</dd>
              </div>
            ))}
            {!advisory && (
              <>
                <div>
                  <dt>{t('models.first')}</dt>
                  <dd>{percent.format(a.placement[0])}</dd>
                </div>
                <div>
                  <dt>{t('models.fourth')}</dt>
                  <dd>{percent.format(a.placement[3])}</dd>
                </div>
              </>
            )}
            <div>
              <dt>{t('comparison.fields.shanten')}</dt>
              <dd>{a.shanten}</dd>
            </div>
            <div>
              <dt>{t('comparison.fields.ukeire')}</dt>
              <dd>{a.ukeire}</dd>
            </div>
          </dl>
          {!advisory &&
            a.opponents.map((o) => (
              <p key={o.seat} className="mt-1 text-xs">
                {t('windFull.' + seatWind(o.seat, view.match.dealer, view.players.length))}:{' '}
                {t('models.dealIn')} {percent.format(o.dealIn)} · {t('models.loss')}{' '}
                {number.format(o.dealIn * (o.loss ?? 0))}
              </p>
            ))}
        </details>
      ))}
      <p className="text-xs text-neutral-500">{review.credit}</p>
    </section>
  )
}

/** Folding grade values are the captured cohort, not full-table forecasts. Other
 * Heuristic evidence remains available separately, without changing the recorded grade. */
export function LearnedDefenseComparison({ comparison }: { comparison: DiscardComparison }) {
  const { t, i18n } = useTranslation()
  const data = comparison.learnedDefense!
  const [sort, setSort] = useState<'risk' | 'loss'>(comparison.mode === 'risk' ? 'risk' : 'loss')
  const pct = new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 2 })
  const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 })
  const code = (tile: { id: number; red: boolean }) => tileCode(tile.id, tile.red)
  return (
    <section className="space-y-2 text-sm">
      <h3 className="font-semibold">{t('models.' + data.model)}</h3>
      <p className="text-xs">
        {t('comparison.scopeRiichi', { n: comparison.threats?.length })}{' '}
        {t('models.forecastNotice')}
      </p>
      <label className="flex items-center gap-2">
        {t('comparison.sort')}
        <select
          className="min-h-11 rounded border px-2 dark:bg-neutral-900"
          value={sort}
          onChange={(e) => setSort(e.target.value as 'risk' | 'loss')}
        >
          <option value="risk">{t('models.dealIn')}</option>
          <option value="loss">{t('models.loss')}</option>
        </select>
      </label>
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr>
            <th>{t('comparison.fields.tile')}</th>
            <th>{t('models.dealIn')}</th>
            <th>{t('models.loss')}</th>
          </tr>
        </thead>
        <tbody>
          {[...data.rows]
            .sort(
              (a, b) =>
                a[sort] - b[sort] ||
                a.tile.id - b.tile.id ||
                Number(a.tile.red) - Number(b.tile.red),
            )
            .map((row) => (
              <tr key={code(row.tile)} className="border-b dark:border-neutral-700">
                <td className="py-1">
                  <span className="inline-flex items-center gap-1 [--tile-w:1.5rem]">
                    <Tile {...row.tile} />
                    {code(row.tile)}
                  </span>
                  {code(row.tile) === code(comparison.tile) && (
                    <span className="ml-1">{t('comparison.chosen')}</span>
                  )}
                  {comparison.bestTiles?.some((tile) => code(tile) === code(row.tile)) && (
                    <span className="ml-1 font-semibold">{t('comparison.best')}</span>
                  )}
                </td>
                <td className="text-right">{pct.format(row.risk)}</td>
                <td className="text-right">{number.format(row.loss)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </section>
  )
}
