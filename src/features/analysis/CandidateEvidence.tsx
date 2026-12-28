import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Tile } from '../../components/tiles/Tile'
import type { DealInTerm, WaitShape } from '../../core/dealIn'
import type {
  DiscardEvidence,
  EvidenceNumber,
  OpponentDefenseEvidence,
} from '../../core/discardAnalysis'
import type { Range } from '../../core/offenseScenario'
import { tileCode } from '../../core/tiles'
import { seatWind } from '../situation/urlCodec'
import { comparisonDefense, type DiscardComparison } from './comparison'

function useEvidence() {
  const { t, i18n } = useTranslation(['evidence', 'translation'])
  const locale = i18n.resolvedLanguage ?? i18n.language ?? 'en'
  const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
  const percentage = new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 2,
  })
  const pct = (n: number | null) =>
    n === null ? '—' : n > 0 && n < 0.00005 ? '<' + percentage.format(0.0001) : percentage.format(n)
  const pts = (n: number | null) =>
    n === null
      ? '—'
      : n !== 0 && Math.abs(n) < 0.005
        ? n < 0
          ? '>' + decimal.format(-0.01)
          : '<' + decimal.format(0.01)
        : decimal.format(n === 0 ? 0 : n)
  const range = (r: Range | null, format: (n: number) => string) =>
    r === null ? '—' : `${format(r.min)} – ${format(r.max)}`
  const origin = (e: EvidenceNumber) =>
    t(
      (
        {
          rule: 'originRule',
          'derived-under-assumptions': 'originDerived',
          'heuristic-uncalibrated': 'originEstimated',
          unknown: 'originUnknown',
        } as const
      )[e.origin],
    )
  return { t, pct, pts, range, origin }
}

function Fact({ label, value, note }: { label: ReactNode; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="min-w-0 border-b border-neutral-200 py-1.5 last:border-b-0 dark:border-neutral-700">
      <dt className="text-neutral-600 dark:text-neutral-400">{label}</dt>
      <dd className="font-medium text-neutral-900 tabular-nums dark:text-neutral-100">
        {value}
        {note && <span className="ml-1.5 text-[10px] font-normal text-neutral-500">{note}</span>}
      </dd>
    </div>
  )
}

const factsClass = 'grid grid-cols-2 gap-x-3 text-xs'
const disclosureClass =
  'min-h-11 cursor-pointer py-3 font-medium text-neutral-800 dark:text-neutral-200'
const noteClass = 'text-xs leading-relaxed text-neutral-600 dark:text-neutral-400'
const subpanelClass = 'rounded-md border border-neutral-200 px-3 dark:border-neutral-700'

// Mount the hypothesis list only while its native details control is open. Do not
// materialize hundreds of fragments across all the candidates on initial render.
function LazyDetails({ summary, children }: { summary: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <details className={subpanelClass} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={disclosureClass}>{summary}</summary>
      {open && <div className="flex flex-col gap-2 pb-3">{children}</div>}
    </details>
  )
}

function ShapeGroup({ shape, terms }: { shape: WaitShape; terms: DealInTerm[] }) {
  const { t, pct } = useEvidence()
  const blocked = terms.filter((h) => h.dead !== undefined).length
  const live = terms.filter((h) => !h.dead && h.weight > 0).length
  const mass = terms.reduce((n, h) => n + h.probability, 0)
  const name = shape === 'sanmenchan' ? t('sanmenchan') : t('translation:chinitsu.shape.' + shape)
  const description = t('shapeSummary', { live, blocked, other: terms.length - live - blocked })
  return (
    <LazyDetails
      summary={
        <>
          {name}
          <span className="ml-2 text-xs font-normal text-neutral-500">{description}</span>
          <span className="block pl-4 text-xs font-normal text-neutral-500">
            {t('shapeMass')}: {pct(mass)}
          </span>
        </>
      }
    >
      <ul className="divide-y divide-neutral-200 text-xs dark:divide-neutral-700">
        {terms.map((h, i) => (
          <li key={i} className="flex flex-col gap-1 py-2">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-neutral-500">{t('holds')}:</span>
              <span className="break-words font-mono">
                {h.holds.map((id) => tileCode(id)).join(' ')}
              </span>
              <span className="text-neutral-500">{t('waitsFor')}:</span>
              <span className="break-words font-mono">
                {h.waits.map((id) => tileCode(id)).join(' ')}
              </span>
            </div>
            <span className={noteClass}>
              {h.dead
                ? t(({ genbutsu: 'safeTile', furiten: 'furiten', kabe: 'wall' } as const)[h.dead])
                : h.weight > 0
                  ? `${t('remaining')} · ${t('shapeMass')}: ${pct(h.probability)}`
                  : t('zeroWeight')}
            </span>
          </li>
        ))}
      </ul>
    </LazyDetails>
  )
}

function Hypotheses({ terms }: { terms: OpponentDefenseEvidence['waitHypotheses'] }) {
  const { t } = useEvidence()
  const shapes = new Map<WaitShape, DealInTerm[]>()
  for (const term of terms ?? []) {
    const group = shapes.get(term.shape) ?? []
    group.push(term)
    shapes.set(term.shape, group)
  }
  return (
    <LazyDetails summary={t('waits')}>
      {terms === null || !terms.length ? (
        <p className={noteClass}>{t('weightsUnavailable')}</p>
      ) : (
        <>
          <p className={noteClass}>{t('waitNote')}</p>
          {[...shapes].map(([shape, group]) => (
            <ShapeGroup key={shape} shape={shape} terms={group} />
          ))}
        </>
      )}
    </LazyDetails>
  )
}

function SeatEvidence({
  row,
  comparison,
}: {
  row: OpponentDefenseEvidence
  comparison: DiscardComparison
}) {
  const { t, pct, pts, origin, range } = useEvidence()
  const view = comparison.snapshot.view
  const wind = t(`translation:wind.${seatWind(row.seat, view.match.dealer, view.players.length)}`)
  const tier = t('translation:folding.tier.' + row.geometry.tier)
  const scenario = row.completionScenario
  const riskBasis = t(
    (
      {
        'yonma-empirical-shape-prior': 'prior',
        'sanma-provisional-shape-prior': 'provisional',
        unpriced: 'originUnknown',
      } as const
    )[row.riskBasis],
  )
  const legalBasis = t(
    (
      {
        'public-zero': 'legalPublic',
        'completion-scenario': 'legalScenario',
        'wait-prior-fallback': 'legalFallback',
        unpriced: 'originUnknown',
      } as const
    )[row.legalRiskBasis],
  )
  const payoutBasis = t(
    (
      {
        'candidate-conditioned-completions': 'candidatePrice',
        'yonma-empirical-threat-average': 'averagePrice',
        'sanma-provisional-threat-average': 'provisionalPrice',
        unpriced: 'originUnknown',
      } as const
    )[row.payoutBasis],
  )
  return (
    <LazyDetails
      summary={
        <>
          {wind} · {tier}
          <span className="ml-2 text-xs font-normal text-neutral-500">
            {pct(row.modeledLegalRonRisk.value)}
          </span>
        </>
      }
    >
      {row.geometry.because.length > 0 && (
        <div className="flex flex-wrap gap-1 [--tile-w:1.25rem]">
          {row.geometry.because.map((id) => (
            <Tile key={id} id={id} />
          ))}
        </div>
      )}
      <p className={noteClass}>
        {row.geometry.tier === 'genbutsu'
          ? t('genbutsu')
          : row.geometry.tier === 'honour'
            ? t('visible', { count: row.visibleCandidateCopies })
            : t('translation:folding.reason.' + row.geometry.tier)}
        {' · '}
        {t('geometryNote')}
      </p>
      <dl className={factsClass}>
        <Fact label={t('ready')} value={pct(row.readiness.value)} note={origin(row.readiness)} />
        <Fact
          label={t('yaku')}
          value={t(
            (
              {
                riichi: 'riichi',
                'visible-guaranteed': 'guaranteed',
                unconfirmed: 'unconfirmed',
                unknown: 'originUnknown',
              } as const
            )[row.yakuEvidence],
          )}
        />
        <Fact
          label={t('waitGivenTenpai')}
          value={pct(row.ronRiskIfTenpai.value)}
          note={origin(row.ronRiskIfTenpai)}
        />
        <Fact
          label={t('rawRisk')}
          value={pct(row.rawRonRisk.value)}
          note={origin(row.rawRonRisk)}
        />
        <Fact
          label={t('ronRisk')}
          value={pct(row.modeledLegalRonRisk.value)}
          note={origin(row.modeledLegalRonRisk)}
        />
        <Fact
          label={t('attributedRisk')}
          value={pct(row.attributedRonRisk.value)}
          note={origin(row.attributedRonRisk)}
        />
        <Fact
          label={t('pointsIfRon')}
          value={pts(row.conditionalPointsLost.value)}
          note={origin(row.conditionalPointsLost)}
        />
        <Fact
          label={t('lossEV')}
          value={pts(
            row.immediateExpectedLoss.value === null ? null : -row.immediateExpectedLoss.value,
          )}
          note={origin(row.immediateExpectedLoss)}
        />
        <Fact label={t('legalBasis')} value={riskBasis} note={legalBasis} />
        <Fact label={t('payoutBasis')} value={payoutBasis} />
        {row.threatAveragePointsLost.value !== null && (
          <Fact
            label={t('reference')}
            value={pts(row.threatAveragePointsLost.value)}
            note={origin(row.threatAveragePointsLost)}
          />
        )}
      </dl>
      {row.openRead && (
        <LazyDetails summary={t('openRead')}>
          <dl className={factsClass}>
            <Fact label={t('openMelds')} value={row.openRead.openMelds} />
            <Fact label={t('yakuhaiHan')} value={row.openRead.yakuhaiHan} />
            <Fact label={t('visibleBonus')} value={row.openRead.visibleDora} />
            {row.openRead.flush && (
              <Fact
                label={t('flushCue')}
                value={`${t('translation:chinitsu.suit.' + row.openRead.flush.suit)} · ${pts(row.openRead.flush.confidence)}`}
                note={t(row.openRead.flush.honoursMelded ? 'honours' : 'noHonours')}
              />
            )}
          </dl>
        </LazyDetails>
      )}
      {row.attributionScope === 'priced-opponents-only' && (
        <p className={noteClass}>{t('attributedSubset')}</p>
      )}
      {scenario && (
        <LazyDetails summary={t('completion')}>
          <p className={noteClass}>
            {t(scenario.method === 'exact-four-fixed-melds' ? 'fixedMelds' : 'sampled')}
            {' · '}
            {t('support', {
              feasible: scenario.feasible,
              attempted: scenario.attempted,
              legal: scenario.legal,
              priced: scenario.priced,
            })}
          </p>
          <dl className={factsClass}>
            <Fact label={t('scenarioShare')} value={pct(scenario.legalShare)} />
            <Fact label={t('scenarioPayout')} value={pts(scenario.meanPoints)} />
            <Fact
              label={t('sampleRange')}
              value={range(
                scenario.minPoints === null || scenario.maxPoints === null
                  ? null
                  : { min: scenario.minPoints, max: scenario.maxPoints },
                pts,
              )}
            />
          </dl>
          {(scenario.legalShareSimulationSE !== null ||
            scenario.meanPointsSimulationSE !== null) && (
            <p className={noteClass}>
              {t('simulationSE', {
                risk: pct(scenario.legalShareSimulationSE),
                points: pts(scenario.meanPointsSimulationSE),
              })}
            </p>
          )}
          <p className={noteClass}>{t('completionNote')}</p>
        </LazyDetails>
      )}
      <Hypotheses terms={row.waitHypotheses} />
    </LazyDetails>
  )
}

export function CandidateEvidence({
  candidate,
  comparison,
}: {
  candidate: DiscardEvidence
  comparison: DiscardComparison
}) {
  const { t, pct, pts, range, origin } = useEvidence()
  const { offense, speed, defense } = candidate
  const ordinary = offense.ordinaryAlternative
  const { risk, loss, conditional, scope } = comparisonDefense(candidate, comparison)
  const scenario = offense.initialDiscardScenario
  const solo = scope === 'solo'
  const unknownSeats = defense.unpricedSeats.map((seat) =>
    t(
      `translation:wind.${seatWind(seat, comparison.snapshot.view.match.dealer, comparison.snapshot.view.players.length)}`,
    ),
  )
  return (
    <div className="flex min-w-0 flex-col gap-3 p-3 text-left text-sm">
      <section className="space-y-2">
        <h4 className="font-semibold">{t('offense')}</h4>
        <p className={noteClass}>{t('improving')}</p>
        <div className="flex flex-wrap gap-1.5 [--tile-w:1.5rem]">
          {candidate.ukeire.map(({ tile, remaining }) => (
            <span
              key={tile}
              className={`inline-flex flex-col items-center ${remaining <= 0 ? 'opacity-50' : ''}`}
            >
              <Tile id={tile} />
              <span className="text-xs tabular-nums">{Math.max(0, remaining)}</span>
            </span>
          ))}
          {!candidate.ukeire.length && <span className={noteClass}>{t('none')}</span>}
        </div>
        <dl className={factsClass}>
          <Fact label={t('speed', { draws: speed.ownDraws })} value={pct(speed.tenpai)} />
          <Fact
            label={t('tenpai', { draws: offense.horizonOwnDraws })}
            value={pct(offense.tenpaiByHorizon.value)}
          />
          <Fact
            label={t('win')}
            value={pct(offense.selfDrawWinByHorizon.value)}
            note={origin(offense.selfDrawWinByHorizon)}
          />
          <Fact label={t('conditionalGain')} value={pts(offense.pointsIfWin.value)} />
          <Fact label={t('expectedGain')} value={pts(offense.expectedGain.value)} />
        </dl>
        <p className={noteClass}>
          {t(
            (
              {
                'advance-only-tree': 'tree',
                'collapsed-chain': 'collapsed',
                'unavailable-after-riichi': 'locked',
              } as const
            )[offense.method],
          )}
          {' · '}
          {t('offenseNote')}
        </p>
        {ordinary && (
          <section className="space-y-2">
            <h5 className="text-xs font-semibold">{t('ordinaryAlternative')}</h5>
            <dl className={factsClass}>
              <Fact label={t('ordinaryShanten')} value={String(ordinary.shanten)} />
              <Fact
                label={t('ordinaryProgress', { target: ordinary.targetShanten })}
                value={pct(ordinary.twoDrawProgress.value)}
                note={ordinary.twoDrawProgress.value !== null && t('ordinaryExact')}
              />
              <Fact label={t('ordinaryTenpai')} value={pct(ordinary.tenpaiByHorizon.value)} />
              <Fact label={t('ordinaryWin')} value={pct(ordinary.selfDrawWinByHorizon.value)} />
              <Fact
                label={t('exchangeTenpai')}
                value={pct(ordinary.withExchanges.tenpaiByHorizon.value)}
              />
              <Fact
                label={t('exchangeWin')}
                value={pct(ordinary.withExchanges.selfDrawWinByHorizon.value)}
              />
            </dl>
            <p className={noteClass}>{t('ordinaryNote', { draws: offense.horizonOwnDraws })}</p>
          </section>
        )}
        {!solo && (
          <LazyDetails summary={t('scenario')}>
            {scenario.scope !== 'unavailable' && (
              <>
                <dl className={factsClass}>
                  <Fact
                    label={t('survivesWin')}
                    value={range(scenario.survivingSelfDrawWin, pct)}
                  />
                  <Fact
                    label={t('winAfterSurvival')}
                    value={range(scenario.selfDrawWinIfSurvives, pct)}
                  />
                  <Fact
                    label={t('gainAfterSurvival')}
                    value={range(scenario.grossPointsAfterSurvival, pts)}
                  />
                  <Fact
                    label={t('gainIfSurvives')}
                    value={range(scenario.grossPointsIfSurvives, pts)}
                  />
                </dl>
                {scenario.drawMarginalSource === 'fixed-ready-physical-copy-model' && (
                  <p className={noteClass}>{t('fixedReady')}</p>
                )}
                {scenario.scope === 'priced-opponents-only' && (
                  <p className={noteClass}>{t('subsetScenario')}</p>
                )}
              </>
            )}
            {scenario.scope === 'unavailable' && <p className={noteClass}>{t('notAvailable')}</p>}
            <p className={noteClass}>{t('scenarioNote')}</p>
          </LazyDetails>
        )}
      </section>
      {!solo && (
        <section className="space-y-2 border-t border-neutral-200 pt-3 dark:border-neutral-700">
          <h4 className="font-semibold">{t('defense')}</h4>
          <p className={noteClass}>
            {t('bonusHan')}: {candidate.winningTileBonusHan}
          </p>
          <p className="text-xs font-medium">
            {t(scope === 'riichi' ? 'riichiGroup' : 'fullTable')}
          </p>
          <dl className={factsClass}>
            <Fact label={t('ronRisk')} value={pct(risk)} />
            <Fact label={t('pointsIfRon')} value={pts(conditional)} />
            <Fact label={t('lossEV')} value={pts(loss === null ? null : -loss)} />
          </dl>
          {scope === 'riichi' && (
            <>
              <p className="text-xs font-medium">{t('fullTable')}</p>
              <dl className={factsClass}>
                <Fact label={t('ronRisk')} value={pct(defense.anyRonRisk.value)} />
                <Fact
                  label={t('pointsIfRon')}
                  value={pts(
                    defense.anyRonRisk.value && defense.immediateExpectedLoss.value !== null
                      ? defense.immediateExpectedLoss.value / defense.anyRonRisk.value
                      : null,
                  )}
                />
                <Fact
                  label={t('lossEV')}
                  value={pts(
                    defense.immediateExpectedLoss.value === null
                      ? null
                      : -defense.immediateExpectedLoss.value,
                  )}
                />
              </dl>
            </>
          )}
          {defense.scope === 'partial' && (
            <>
              <p className="text-xs font-medium">{t('subset')}</p>
              <dl className={factsClass}>
                <Fact label={t('ronRisk')} value={pct(defense.modeledUnionRisk.value)} />
                <Fact
                  label={t('pointsIfRon')}
                  value={pts(
                    defense.modeledUnionRisk.value && defense.modeledExpectedLoss.value !== null
                      ? defense.modeledExpectedLoss.value / defense.modeledUnionRisk.value
                      : null,
                  )}
                />
                <Fact
                  label={t('lossEV')}
                  value={pts(
                    defense.modeledExpectedLoss.value === null
                      ? null
                      : -defense.modeledExpectedLoss.value,
                  )}
                />
              </dl>
            </>
          )}
          {unknownSeats.length > 0 && (
            <p className={noteClass}>{t('unknownSeats', { seats: unknownSeats.join(', ') })}</p>
          )}
          <p className={noteClass}>
            {t('fullTableNote')} {t('unpricedNote')}
          </p>
          <h4 className="pt-1 font-semibold">{t('opponent')}</h4>
          {candidate.opponents.map((row) => (
            <SeatEvidence key={row.seat} row={row} comparison={comparison} />
          ))}
        </section>
      )}
    </div>
  )
}
