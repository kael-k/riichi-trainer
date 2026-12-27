import { useTranslation } from 'react-i18next'
import { SettingRow } from '../settings/SettingsDialog'
import { useSettings } from '../settings/settingsStore'

export function MatchLogSettings() {
  const { t } = useTranslation()
  const rating = useSettings((s) => s.match.logRating)
  const update = useSettings((s) => s.update)
  return (
    <>
      <SettingRow label={t('match.logRating')}>
        <select
          value={rating}
          className="min-h-11 max-w-[55%] rounded-lg border border-neutral-300 bg-white px-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          onChange={(e) =>
            update('match', {
              logRating: e.target.value === 'efficiency' ? 'efficiency' : 'heuristic',
            })
          }
        >
          <option value="heuristic">{t('seats.evModel.houou')}</option>
          <option value="efficiency">{t('log.stats.shapeLabel')}</option>
        </select>
      </SettingRow>
      <p className="text-xs text-neutral-600 dark:text-neutral-400">{t('match.logRatingHelp')}</p>
    </>
  )
}
