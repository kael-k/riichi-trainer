import { useTranslation } from 'react-i18next'
import { SettingRow } from '../settings/SettingsDialog'
import type { TrainerObjective } from './trainerObjectives'

type Choice = TrainerObjective | 'classic' | 'push' | 'fold'
export function ObjectivePicker<T extends Choice>({
  value,
  choices,
  change,
}: {
  value: T
  choices: readonly T[]
  change: (v: T) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <SettingRow label={t('objective.label')}>
        <select
          className="min-h-11 max-w-[60%] rounded border border-neutral-300 px-2 text-sm dark:border-neutral-700 dark:bg-neutral-900"
          value={value}
          onChange={(e) => {
            const next = choices.find((x) => x === e.target.value)
            if (next) change(next)
          }}
        >
          {choices.map((x) => (
            <option key={x} value={x}>
              {t('objective.name.' + x)}
            </option>
          ))}
        </select>
      </SettingRow>
      <p className="text-xs text-neutral-600 dark:text-neutral-400">
        {t('objective.help.' + value)}
      </p>
    </>
  )
}
