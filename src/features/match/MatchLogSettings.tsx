import { useTranslation } from 'react-i18next'
import { MODELS } from '../../core/modelSelection'
import { SELECT_CLASS } from '../settings/SeatPanel'
import type { MatchLogRating } from '../settings/settingsStore'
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
          aria-label={t('match.logRating')}
          className={SELECT_CLASS}
          onChange={(e) => update('match', { logRating: e.target.value as MatchLogRating })}
        >
          {MODELS.map((model) => (
            <option key={model} value={model === 'classic' ? 'efficiency' : model}>
              {model === 'classic' ? t('log.stats.shapeLabel') : t('models.' + model)}
            </option>
          ))}
        </select>
      </SettingRow>
      <p className="text-xs text-neutral-600 dark:text-neutral-400">{t('match.logRatingHelp')}</p>
      <p className="text-xs text-neutral-600 dark:text-neutral-400">{t('models.learnedScope')}</p>
      <p className="text-xs">
        <a
          className="underline"
          href="https://riichi.dev/games/downloads"
          target="_blank"
          rel="noreferrer"
        >
          RiichiLab
        </a>{' '}
        ·{' '}
        <a
          className="underline"
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY 4.0
        </a>{' '}
        ·{' '}
        <a
          className="underline"
          href="https://github.com/kael-k/riichi-trainer/blob/main/ml/NOTICE.md"
          target="_blank"
          rel="noreferrer"
        >
          NOTICE
        </a>
      </p>
    </>
  )
}
