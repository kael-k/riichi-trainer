import type { TFunction } from 'i18next'
import type { EvModelName } from '../../core/evModel'
import type { LogEntry as RoundLogEntry } from '../../core/round'
import type { ActionStats } from '../../core/table'
import { parseTenhou, tileCode, type ParsedTile } from '../../core/tiles'
import { formatElapsedMs } from '../../lib/formatElapsed'
import type { LogDetail, LogEntry } from '../../store/log'
import type { MatchLogRating } from '../settings/settingsStore'
import { WINDS, type Wind } from '../situation/urlCodec'

interface ShantenResultParams {
  hand: number
  guess: number
  actual: number
  paths: string[]
  correct: boolean
  elapsedMs: number
}

interface ChinitsuResultParams {
  hand: number
  /** Tenhou codes, ascending — the sentence draws them as tiles (`splitTileCodes`). */
  waits: string[]
  picked: string[]
  correct: boolean
  elapsedMs: number
}

interface ScoringResultParams {
  hand: number
  han: number
  correct: boolean
  elapsedMs: number
}

interface FoldingDiscardParams {
  turn: number
  tile: string
  tier: string
  best: string
  bestTier: string
  correct: boolean
}

/** What ended a round, in exactly the shape both the log row (`log.match.result`) and the
 *  match drill's own round-end card need — `formatMatchResult` below is the one place that turns
 *  it into a sentence, so the two never read a settlement differently. */
export interface MatchResultParams {
  roundWind: string
  roundNumber: number
  honba: number
  kind: 'win' | 'exhaustive' | 'abort'
  abortReason?: 'four-winds'
  /** The winner and (on a ron) the discarder, named by the wind they were **sitting that round**
   *  rather than by a seat index. A match rotates its dealer, so a seat index is not a wind —
   *  `useMatchRound` resolves both through `urlCodec.ts#seatWind` at write time, which is also
   *  what keeps an old log row honest about a round whose dealer has since moved on. */
  winner?: Wind
  loser?: Wind
  /** The pao seat, if a recorded call caused native liability. */
  responsible?: Wind
}

/** "East 1: South wins off West" / "East 1 · 2: North tsumo" / "East 1: exhaustive draw" /
 *  "East 1: hand abandoned" — shared by the log panel's own row and `MatchPage`'s round-end card,
 *  so the wording can only ever say one thing about a settled round. */
export function formatMatchResult(t: TFunction, p: MatchResultParams): string {
  const round = t(p.honba > 0 ? 'table.roundLineRepeat' : 'table.roundLine', {
    wind: t(`windFull.${p.roundWind}`),
    number: p.roundNumber,
    repeat: p.honba,
  })
  if (p.kind === 'win' && p.winner !== undefined) {
    const win =
      p.loser === undefined
        ? t('log.match.tsumo', { round, wind: t(`wind.${p.winner}`) })
        : t('log.match.ron', {
            round,
            winner: t(`wind.${p.winner}`),
            loser: t(`wind.${p.loser}`),
          })
    return p.responsible === undefined
      ? win
      : t('log.match.pao', { win, wind: t(`wind.${p.responsible}`) })
  }
  if (p.abortReason === 'four-winds') return t('log.match.fourWinds', { round })
  return t(p.kind === 'exhaustive' ? 'log.match.exhaustive' : 'log.match.abort', { round })
}

/** Keys carrying a `shanten` param (every efficiency discard/kita/kan outcome) get a trailing
 *  clause naming the resulting shanten — composed here rather than baked in at log time, so a
 *  language switch re-translates the whole line. */
/** Match rows whose only render-time work is turning their own `wind` letter into a word. */
const MATCH_WIND_KEYS = new Set([
  'log.match.discard',
  'log.match.discardForced',
  'log.match.riichi',
  'log.match.kita',
  'log.match.ankan',
  'log.match.kakan',
])

const EFFICIENCY_SHANTEN_KEYS = new Set([
  'log.efficiency.discardBest',
  'log.efficiency.discardBestDrew',
  'log.efficiency.discardMistake',
  'log.efficiency.discardMistakeDrew',
  'log.efficiency.kitaBest',
  'log.efficiency.kitaMistake',
  'log.efficiency.kanBest',
  'log.efficiency.kanMistake',
])

/** Most log entries are a direct t(key, params). The shanten result entry composes two
 *  optional trailing clauses (path names, elapsed time) from raw data at render time, so
 *  switching language re-translates the whole line instead of leaving stale fragments
 *  from whatever language was active when the entry was logged. */
export function formatLogEntry(entry: LogEntry, t: TFunction): string {
  if (entry.key === 'log.shanten.result') {
    const { hand, guess, actual, paths, correct, elapsedMs } =
      entry.params as unknown as ShantenResultParams
    const showPaths = !(paths.length === 1 && paths[0] === 'standard')
    const via = showPaths
      ? ` ${t('shanten.via', { paths: paths.map((p) => t(`shanten.path.${p}`)).join(' / ') })}`
      : ''
    const time = ` ${t('shanten.inTime', { time: formatElapsedMs(elapsedMs) })}`
    return t('log.shanten.result', {
      hand,
      guess,
      actual,
      via,
      result: t(correct ? 'shanten.correct' : 'shanten.wrong'),
      time,
    })
  }
  // the waits and (when wrong) the picks travel as raw codes and are joined here, so the sentence
  // draws them as tiles in every language and "none" is translated at render like the rest
  if (entry.key === 'log.chinitsu.result') {
    const { hand, waits, picked, correct, elapsedMs } =
      entry.params as unknown as ChinitsuResultParams
    const none = t('chinitsu.none')
    return t('log.chinitsu.result', {
      hand,
      waits: waits.length > 0 ? waits.join(' ') : t('chinitsu.noWaits'),
      picked: correct
        ? ''
        : t('chinitsu.youPicked', { tiles: picked.length > 0 ? picked.join(' ') : none }),
      result: t(correct ? 'chinitsu.correct' : 'chinitsu.wrong'),
      time: ` ${t('chinitsu.inTime', { time: formatElapsedMs(elapsedMs) })}`,
    })
  }
  if (entry.key === 'log.scoring.result') {
    const { hand, han, correct, elapsedMs } = entry.params as unknown as ScoringResultParams
    const time = ` ${t('scoring.inTime', { time: formatElapsedMs(elapsedMs) })}`
    return t('log.scoring.result', {
      hand,
      han,
      result: t(correct ? 'scoring.correct' : 'scoring.wrong'),
      time,
    })
  }
  if (entry.key === 'log.folding.discard') {
    const { turn, tile, tier, best, bestTier, correct } =
      entry.params as unknown as FoldingDiscardParams
    // the tier names are translated here rather than baked in at log time, so switching language
    // re-reads the whole line — same reason the shanten entry composes its clauses at render
    return t(correct ? 'log.folding.safe' : 'log.folding.risky', {
      turn,
      tile,
      tier: t(`folding.tier.${tier}`),
      best,
      bestTier: t(`folding.tier.${bestTier}`),
    })
  }
  if (entry.key === 'log.folding.dealIn') {
    const { seat, points, tile } = entry.params as unknown as {
      seat: number
      points: number
      tile: string
    }
    return t('log.folding.dealIn', { wind: t(`wind.${WINDS[seat]}`), points, tile })
  }
  if (entry.key === 'log.match.result') {
    return formatMatchResult(t, entry.params as unknown as MatchResultParams)
  }
  // the match's own action log: every seat's turn, not just the reader's. Its rows carry the
  // *wind letter* rather than a seat index — a match rotates its dealer, so only the writer knows
  // which wind a seat was sitting — and the two-letter rows (`call`) name both. All that is left
  // here is turning those letters into words, plus the call's own kind.
  if (entry.key === 'log.match.pass') {
    const { wind, from, tile, offers } = entry.params as {
      wind: Wind
      from: Wind
      tile: string
      offers: string[]
    }
    return t('log.match.pass', {
      wind: t('wind.' + wind),
      from: t('wind.' + from),
      tile,
      offers: offers.map((kind) => t('seats.claim.' + kind)).join(' / '),
    })
  }
  if (entry.key === 'log.match.call') {
    const { wind, from, kind, tiles, called } = entry.params as unknown as {
      wind: Wind
      from: Wind
      kind: 'pon' | 'chi' | 'minkan'
      tiles: string
      called: string
    }
    return t('log.match.call', {
      wind: t(`wind.${wind}`),
      from: t(`wind.${from}`),
      kind: t(`seats.claim.${kind}`),
      tiles,
      called,
    })
  }
  if (MATCH_WIND_KEYS.has(entry.key)) {
    const { wind } = entry.params as unknown as { wind: Wind }
    return t(entry.key, { ...entry.params, wind: t(`wind.${wind}`) })
  }
  if (EFFICIENCY_SHANTEN_KEYS.has(entry.key)) {
    const shanten = (entry.params as { shanten?: number } | undefined)?.shanten
    const shantenSuffix =
      shanten !== undefined ? ` ${t('log.efficiency.shanten', { count: shanten })}` : ''
    return t(entry.key, { ...entry.params, shantenSuffix })
  }
  return t(entry.key, entry.params)
}

/** One expanded-row detail line. Same idea as `formatLogEntry`'s own special cases — the one
 *  key that needs render-time composition (the wind name, looked up from a raw seat number) gets
 *  its own branch, everything else is a plain `t(key, params)`. `termName` resolves a scoring
 *  yaku/yakuman name through the `translatedTerms` setting, the same as `ScoreBreakdown` used to —
 *  passed in rather than read from the store here, so a setting flip re-renders the row. */
export function formatLogDetail(
  detail: LogDetail,
  t: TFunction,
  termName: (group: 'yaku' | 'yakuman' | 'flags', name: string) => string,
): string {
  // "Your 9m — non-suji" / "Safest 1m vs East — genbutsu": the subject is in the key, the tier is
  // translated here (not baked in at log time) and the threat's wind is an optional clause,
  // composed the same way `formatLogEntry` composes its own — only present with more than one
  // threat to tell apart
  if (detail.key === 'log.folding.yourTile' || detail.key === 'log.folding.safestTile') {
    const { seat, tier } = detail.params as unknown as { seat?: number; tier: string }
    const vs = seat === undefined ? '' : t('log.folding.vs', { wind: t(`wind.${WINDS[seat]}`) })
    return t(detail.key, { vs, tier: t(`folding.tier.${tier}`) })
  }
  // names the band the row was graded against (the grading UI must show the
  // band it graded against") — one shared key for every trainer that writes it (folding's fold
  // branch, efficiency's push branch), and the model name is a term (`seats.evModel.*`), not raw
  // text, since it is the same label the seat panel already uses for the same two models
  if (detail.key === 'log.evBand') {
    const { model, near, wrong, delta } = detail.params as unknown as {
      model: EvModelName
      near: number
      wrong: number
      delta: number
    }
    return t('log.evBand', { model: t(`seats.evModel.${model}`), near, wrong, delta })
  }
  if (detail.key === 'log.match.delta') {
    const { wind, amount } = detail.params as unknown as { wind: Wind; amount: string }
    return t('log.match.delta', { wind: t(`wind.${wind}`), amount })
  }
  if (detail.key === 'log.scoring.field') {
    const { labelKey, expected, answer } = detail.params as unknown as {
      labelKey: string
      expected: number
      answer?: number
    }
    const label = t(labelKey)
    return answer === undefined
      ? t('log.scoring.field', { label, expected })
      : t('log.scoring.fieldWrong', { label, expected, answer })
  }
  if (detail.key === 'log.scoring.limit') {
    const { limit } = detail.params as unknown as { limit: string }
    return t(`scoring.limit.${limit}`)
  }
  if (detail.key === 'log.scoring.detailLine') {
    const { group, name, labelKey, valueKey, count } = detail.params as unknown as {
      group?: 'yaku' | 'yakuman'
      name?: string
      labelKey?: string
      valueKey: string
      count?: number
    }
    const label = group && name !== undefined ? termName(group, name) : t(labelKey!)
    const value = count === undefined ? t(valueKey) : t(valueKey, { count })
    return t('log.scoring.detailLine', { label, value })
  }
  return t(detail.key, detail.params)
}

/**
 * A priced action's lines — the playing policy, points what-ifs, then riichi safety — each a label and its facts
 * joined " · ". Tiles travel as codes and the caller draws the line through `splitTileCodes`, so
 * every language names them the same way. `made` is the logged action itself (`log[at]`), which
 * is how "best" is shown only when it is not what was done.
 *
 * Display modeled deal-in risk, including a zero into riichi; the tier only describes declared
 * threats. `soloWin` is never shown — it is not a win rate.
 */
export function formatStatsLines(
  stats: ActionStats,
  made: RoundLogEntry,
  t: TFunction,
  locale: string,
  sanma = false,
  summary?: MatchLogRating,
): string[] {
  if (stats.kind === 'call' && stats.ronOffered) return [t('log.stats.ronNotRated')]
  const passOptions = made.kind === 'pass' && stats.kind === 'call' ? stats.alternatives : undefined
  if (
    (summary === 'heuristic' && !stats.policy) ||
    (summary === 'efficiency' && !stats.efficiency && !passOptions?.length)
  )
    return [t('log.stats.noRating')]
  const points = new Intl.NumberFormat(locale, {
    signDisplay: 'exceptZero',
    maximumFractionDigits: 0,
  })
  const percent = new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  const ev = (value: number) => points.format(Math.round(value))
  const line = (label: string, facts: string[]) =>
    t('log.stats.line', { label, facts: facts.join(' · ') })

  const lines = summary
    ? []
    : stats.models.map((price) => {
        const label = t('log.stats.model', {
          model: t(`seats.evModel.${price.model}`),
          objective: t(`seats.evObjective.${price.objective}`),
        })
        if (price.unsupported) return line(label, [t('log.stats.unsupported')])
        if ('chosen' in price) {
          const facts = [t('log.stats.ev', { ev: ev(price.chosen.ev) })]
          if (price.best.tile !== price.chosen.tile) {
            facts.push(
              t('log.stats.best', { tile: tileCode(price.best.tile), ev: ev(price.best.ev) }),
            )
          }
          if (
            stats.kind === 'discard' &&
            (stats.danger || stats.policy?.openReads?.length || price.chosen.dealIn > 0)
          ) {
            facts.push(
              t('log.stats.dealIn', { percent: percent.format(price.chosen.dealIn * 100) }),
            )
          }
          if (price.model === 'statistical' && stats.policy?.openReads?.length) {
            facts.push(t('log.stats.noOpenRisk'))
          }
          return line(label, facts)
        }
        const facts = [
          ...(made.kind === 'pass'
            ? []
            : [
                price.call === null
                  ? t('log.stats.notPriced')
                  : t('log.stats.call', { ev: ev(price.call) }),
              ]),
          t('log.stats.pass', { ev: ev(price.pass) }),
        ]
        const best = price.best.call
        const same =
          made.kind === 'call' &&
          best !== null &&
          best.kind === made.call.kind &&
          best.from.join() === made.call.from.join()
        if (!same && !(made.kind === 'pass' && best === null)) {
          facts.push(
            best === null
              ? t('log.stats.bestPass')
              : t('log.stats.bestCall', {
                  kind: t(`seats.claim.${best.kind}`),
                  // space-separated: `splitTileCodes` only finds a code standing on its own
                  tiles: best.from.map((id) => tileCode(id)).join(' '),
                }),
          )
        }
        if (price.model === 'statistical' && stats.policy?.openReads?.length)
          facts.push(t('log.stats.noOpenRisk'))
        return line(label, facts)
      })
  if (
    stats.kind === 'call' &&
    stats.alternatives?.length &&
    (!summary || (made.kind === 'pass' && summary === 'efficiency'))
  ) {
    const raw = summary === 'efficiency'
    const optionLines = stats.alternatives.map(({ call, ev: score, shape }) => {
      const after = shape.bestAfter ?? shape.beforeReplacement
      const label =
        t('seats.claim.' + call.kind) + ' (' + call.from.map((id) => tileCode(id)).join(' ') + ')'
      const facts = [
        t('log.stats.shapePass', {
          count: t('log.stats.shapeCount', {
            shanten: shape.pass.shanten,
            unseen: shape.pass.unseen,
          }),
        }),
      ]
      if (after)
        facts.push(t('log.stats.afterMeld', { shanten: after.shanten, unseen: after.unseen }))
      if (!raw)
        facts.push(
          score !== null
            ? t('log.stats.ev', { ev: ev(score) })
            : t(
                after && after.shanten > shape.pass.shanten
                  ? 'log.stats.raisedShanten'
                  : 'log.stats.screened',
              ),
        )
      return line(label, facts)
    })
    if (raw) {
      if (optionLines.length === 1) return optionLines
      // Several legal chi shapes are alternatives, not a tie broken by enumeration order.
      const { pass } = stats.alternatives[0].shape
      return [
        line(t('log.stats.shapeLabel'), [
          t('log.stats.shapePass', {
            count: t('log.stats.shapeCount', { shanten: pass.shanten, unseen: pass.unseen }),
          }),
        ]),
      ]
    }
    lines.push(...optionLines)
  }
  if (!summary && stats.kind === 'discard' && stats.danger) {
    lines.push(
      line(t('log.stats.heuristic'), [
        t(`folding.tier.${stats.danger.tier}`),
        t('log.stats.safest', { tier: t(`folding.tier.${stats.danger.safest}`) }),
      ]),
    )
  }
  if (stats.efficiency && summary !== 'heuristic') {
    const facts: string[] = []
    const count = (shape: { shanten: number; unseen: number }) =>
      t('log.stats.shapeCount', { shanten: shape.shanten, unseen: shape.unseen })
    if (stats.kind === 'discard') {
      const { recorded, best } = stats.efficiency
      facts.push(t('log.stats.shapeCut', { tile: tileCode(recorded.tile), count: count(recorded) }))
      // Do not name one arbitrary member of an efficiency tie as the unique better discard.
      if (best.shanten !== recorded.shanten || best.unseen !== recorded.unseen)
        facts.push(t('log.stats.shapeBest', { tile: tileCode(best.tile), count: count(best) }))
    } else {
      const { pass, bestAfter, beforeReplacement } = stats.efficiency
      if (bestAfter)
        facts.push(
          t('log.stats.shapeFollow', { tile: tileCode(bestAfter.tile), count: count(bestAfter) }),
        )
      if (beforeReplacement)
        facts.push(t('log.stats.shapeKan', { count: count(beforeReplacement) }))
      facts.push(t('log.stats.shapePass', { count: count(pass) }))
    }
    const shape = line(t('log.stats.shapeLabel'), facts)
    if (summary === 'efficiency') return [shape]
    lines.unshift(shape)
  }
  const policy = stats.policy
  if (policy) {
    const label = t(
      policy.source === 'live' ? 'log.stats.policyLive' : 'log.stats.policyReference',
      {
        objective: t(`seats.evObjective.${policy.objective}`),
      },
    )
    const fmt = new Intl.NumberFormat(locale, {
      signDisplay: 'exceptZero',
      maximumFractionDigits: policy.objective === 'points' ? 0 : 2,
    })
    const value = (v: number | null) => (v === null ? '—' : fmt.format(v))
    const facts: string[] = []
    if (policy.kind === 'reaction') {
      facts.push(
        policy.call === null
          ? t('log.stats.policyPass')
          : t('log.stats.policyCall', {
              kind: t(`seats.claim.${policy.call.kind}`),
              tiles: policy.call.from.map((id) => tileCode(id)).join(' '),
            }),
      )
      facts.push(
        policy.bestCallValue === null
          ? t('log.stats.policyNoCall')
          : t('log.stats.policyCallVsPass', {
              call: value(policy.bestCallValue),
              pass: value(policy.passValue),
            }),
      )
    } else {
      const { action, comparison } = policy.decision
      if (action.kind === 'discard') {
        facts.push(
          t(comparison?.branch === 'fold' ? 'log.stats.policyFold' : 'log.stats.policyPush', {
            tile: tileCode(action.tile),
          }),
        )
        if (comparison?.block) {
          const block = comparison.block
          const pct = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 })
          facts.push(
            t('log.stats.policyBlock', {
              from: tileCode(block.from),
              tile: tileCode(action.tile),
            }),
            t('log.stats.policyBlockProgress', {
              target: block.target,
              before: pct.format(block.before),
              after: pct.format(block.after),
              overallBefore: pct.format(block.overallBefore),
              overallAfter: pct.format(block.overallAfter),
            }),
            t('log.stats.policyBlockValue', {
              before: value(block.exchangeBefore),
              after: value(block.exchangeAfter),
              push: value(comparison.push),
              fold: value(comparison.fold),
            }),
          )
        } else if (comparison) {
          facts.push(
            t('log.stats.policyPushVsFold', {
              push: value(comparison.push),
              fold: value(comparison.fold),
            }),
          )
          if (comparison.pushRoute === 'ordinary') facts.push(t('log.stats.policyOrdinaryRoute'))
        }
        if (comparison?.honorTie) {
          const tie = comparison.honorTie
          facts.push(
            t('log.stats.policyHonorTie', {
              kept: tileCode(tie.kept),
              indicator: tileCode(tie.indicator),
              copies: tie.copies,
              otherIndicator: tileCode(tie.otherIndicator),
              otherCopies: tie.otherCopies,
            }),
          )
          if (tie.earlierReturn) facts.push(t('log.stats.policyWindReturn'))
        }
        if (comparison?.riichiOpportunity !== undefined)
          facts.push(
            t('log.stats.riichiOpportunity', { value: value(comparison.riichiOpportunity) }),
          )
      } else if (action.kind === 'kita') {
        facts.push(t('log.stats.policyKita'))
      } else {
        facts.push(t('log.stats.policyKan', { tile: tileCode(action.tile) }))
      }
    }
    if (summary === 'heuristic')
      return [line(sanma ? t('log.stats.provisionalLabel', { label }) : label, [facts[0]])]
    const evidence = (policy.openReads ?? []).map((read) => {
      const ctx = read.evidence
      const facts = [
        t('log.stats.openEvidence', { melds: ctx.openMelds, tenpai: Math.round(ctx.tenpai * 100) }),
      ]
      if (read.rowWatch !== undefined)
        facts.push(t('log.stats.openDiscardRow', { row: read.rowWatch }))
      if (ctx.flush)
        facts.push(t('log.stats.openFlush', { suit: t(`chinitsu.suit.${ctx.flush.suit}`) }))
      if (read.recorded)
        facts.push(
          t('log.stats.openRisk', {
            tile: tileCode(read.recorded.tile),
            risk: percent.format(read.recorded.risk * 100),
          }),
        )
      if (read.recommended)
        facts.push(
          t('log.stats.openRisk', {
            tile: tileCode(read.recommended.tile),
            risk: percent.format(read.recommended.risk * 100),
          }),
        )
      if (read.lossIfRon !== undefined)
        facts.push(
          t('log.stats.openLoss', {
            points: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(
              read.lossIfRon,
            ),
          }),
        )
      return line(t('log.stats.openRead', { wind: t(`windFull.${WINDS[read.wind]}`) }), facts)
    })
    const watches = (policy.openWatches ?? []).map(({ wind, row, melds }) =>
      line(t('log.stats.openWatch', { wind: t(`windFull.${WINDS[wind]}`) }), [
        t('log.stats.openWatchMelds', { count: melds }),
        t('log.stats.openDiscardRow', { row }),
        t('log.stats.openWatchUnpriced'),
      ]),
    )
    lines.unshift(line(label, facts), ...evidence, ...watches)
  }
  if (stats.kind === 'discard') {
    for (const clue of stats.yakumanClues ?? []) {
      const wind = t(`windFull.${WINDS[clue.wind]}`)
      const yaku = t(`scoring.yakuman.${clue.yaku}`)
      const params = { wind, tile: tileCode(clue.tile), copies: clue.unseenCopies }
      const label = t('log.stats.yakumanClue', { yaku, wind })
      if (clue.kind === 'pair') {
        lines.push(line(label, [t('log.stats.yakumanPair', params)]))
        continue
      }
      lines.push(
        line(label, [
          t(
            clue.yaku === 'daisangen' ? 'log.stats.daisangenFeed' : 'log.stats.daisuushiiFeed',
            params,
          ),
          t(clue.calledSets ? 'log.stats.yakumanPao' : 'log.stats.yakumanAnkan'),
        ]),
      )
    }
  }
  // The recorded round's rule set, not the viewer's current preferences, determines provenance.
  // One note covers the policy, predicted payments and risks without relabeling recorded outcomes.
  if (
    sanma &&
    (policy || stats.models.some((price) => price.model === 'houou' && !price.unsupported))
  )
    lines.unshift(t('seats.evSanmaProvisional'))
  return lines
}

/** A tile named inside an already-formatted sentence: a suited digit (`0m`/`0p`/`0s` being the red
 *  five) or an honour, which only ever run `1z`–`7z`. Nothing else in this prose reads as one —
 *  the numbers it carries (turn, ukeire, points, a clock's `0:02.345`) are never followed straight
 *  by a suit letter, and no locale string contains the shape either. */
const TILE_CODE = /\b(0[mps]|[1-9][mps]|[1-7]z)\b/

/** Splits a formatted sentence into its prose and the tiles it names, so the log can draw them
 *  rather than leave `0p` and `4z` on screen — expert shorthand a beginner cannot read
 *  advanced depth stays behind a setting, beginner-safe defaults do not.
 *
 *  Tokenizing the finished sentence rather than giving `LogEntry` tile slots is deliberate: the
 *  codes are unambiguous, and slots would touch every log call site and every special case above
 *  for no rendering gain. It is locale-independent for the same reason — every translation
 *  receives its codes through the same params, so all four are fixed without touching the JSON. */
export function splitTileCodes(text: string): (string | ParsedTile)[] {
  // one capture group, so `split` alternates prose, code, prose, code…; the pattern guarantees
  // `parseTenhou` finds exactly one tile in a code
  return text
    .split(TILE_CODE)
    .flatMap<string | ParsedTile>((part, i) =>
      i % 2 === 0 ? (part ? [part] : []) : parseTenhou(part),
    )
}
