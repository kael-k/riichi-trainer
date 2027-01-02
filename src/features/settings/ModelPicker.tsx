import { useTranslation } from 'react-i18next'
import { MODELS, type ModelSelection } from '../../core/modelSelection'
import { SELECT_CLASS } from './SeatPanel'

export function ModelPicker({
  value,
  change,
}: {
  value: ModelSelection
  change: (value: ModelSelection) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="flex flex-col items-end gap-1">
      <select
        className={SELECT_CLASS}
        aria-label={t('models.label')}
        value={value}
        onChange={(e) => change(e.target.value as ModelSelection)}
      >
        {MODELS.map((model) => (
          <option key={model} value={model}>
            {t('models.' + model)}
          </option>
        ))}
      </select>
      <a
        className="text-xs underline text-neutral-500"
        href={import.meta.env.BASE_URL + 'docs/model/learned.html'}
        target="_blank"
        rel="noreferrer"
      >
        RiichiLab · CC BY 4.0
      </a>
    </div>
  )
}
