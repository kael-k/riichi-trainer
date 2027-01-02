import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('settingsStore table section', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('defaults every model selector to Balanced in a clean install', async () => {
    const { useSettings } = await import('./settingsStore')
    const s = useSettings.getState()
    expect([
      s.match.logRating,
      s.scoring.model,
      s.efficiency.model,
      s.efficiency.soloModel,
      s.folding.model,
    ]).toEqual(Array(5).fill('balanced'))
    expect(s.folding.objective).toBe('loss')
  })

  it('retains explicit saved models and old grading preferences', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        version: 3,
        state: {
          match: { logRating: 'play-for-first' },
          efficiency: { evGrading: false, soloObjective: 'offense' },
          folding: { evGrading: true, objective: 'risk' },
          scoring: { model: 'avoid-last' },
        },
      }),
    )
    const { useSettings } = await import('./settingsStore')
    const s = useSettings.getState()
    expect(s.match.logRating).toBe('play-for-first')
    expect(s.efficiency.model).toBe('classic')
    expect(s.efficiency.soloModel).toBe('heuristic')
    expect(s.folding.model).toBe('heuristic')
    expect(s.folding.objective).toBe('risk')
    expect(s.scoring.model).toBe('avoid-last')
  })

  it('defaults table to empty global/apps layers on a fresh install', async () => {
    const { useSettings } = await import('./settingsStore')
    expect(useSettings.getState().table).toEqual({ global: {}, apps: {} })
  })

  it('persists a table update, read back by resolveTableSettings', async () => {
    const { useSettings } = await import('./settingsStore')
    const { resolveTableSettings } = await import('./tableSettings')
    useSettings.getState().update('table', { global: { showOpponentHands: true } })
    expect(useSettings.getState().table.global.showOpponentHands).toBe(true)
    expect(resolveTableSettings('efficiency', useSettings.getState().table).showOpponentHands).toBe(
      true,
    )
  })

  it('drops a v2 blob instead of merging it, falling back to table defaults', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        state: {
          table: { global: { showOpponentHands: true }, apps: {} },
          showOpponentHands: true,
          efficiency: { showShanten: true, timerEnabled: true, showUkeire: true, deadWall: true },
        },
        version: 2,
      }),
    )
    const { useSettings } = await import('./settingsStore')
    expect(useSettings.getState().table).toEqual({ global: {}, apps: {} })
  })

  it('merges every section, including table, so a partial v3 blob keeps new defaults intact', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        state: { scoring: { exactFu: true } },
        version: 3,
      }),
    )
    const { useSettings } = await import('./settingsStore')
    const state = useSettings.getState()
    expect(state.scoring.exactFu).toBe(true)
    // a field the persisted blob omitted still comes from the fresh default, not `undefined`
    expect(state.scoring.testHan).toBe(true)
    expect(state.table).toEqual({ global: {}, apps: {} })
  })

  it('fills the chinitsu section in for a v3 blob written before it existed', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({ state: { theme: 'dark', scoring: { exactFu: true } }, version: 3 }),
    )
    const { useSettings } = await import('./settingsStore')
    const state = useSettings.getState()
    expect(state.theme).toBe('dark')
    expect(state.chinitsu).toEqual({ suit: 'p', hands: 'both', noten: false })
  })

  it.each([undefined, 'statistical', 'unknown', 'efficiency', 'heuristic', 'avoid-last'])(
    'hydrates Match review without changing any seat or trainer: %s',
    async (logRating) => {
      localStorage.setItem(
        'riichi-trainer-settings',
        JSON.stringify({
          version: 3,
          state: {
            theme: 'dark',
            match: logRating ? { logRating } : undefined,
            folding: { feedbackAtEnd: true },
          },
        }),
      )
      const { useSettings } = await import('./settingsStore')
      const s = useSettings.getState()
      expect(s.match.logRating).toBe(
        logRating === 'efficiency' || logRating === 'heuristic' || logRating === 'avoid-last'
          ? logRating
          : 'balanced',
      )
      expect(s.folding.feedbackAtEnd).toBe(true)
      expect(s.theme).toBe('dark')
      s.update('match', { logRating: 'efficiency' })
      expect(
        JSON.parse(localStorage.getItem('riichi-trainer-settings')!).state.match.logRating,
      ).toBe('efficiency')
    },
  )

  it('merges a partial chinitsu section field by field', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({ state: { chinitsu: { suit: 's' } }, version: 3 }),
    )
    const { useSettings } = await import('./settingsStore')
    // a blob from before `noten` existed gets it from the default, the same way
    expect(useSettings.getState().chinitsu).toEqual({ suit: 's', hands: 'both', noten: false })
  })

  it('keeps the rest of a v3 blob that still carries the removed efficiency/shanten sections', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        state: {
          efficiency: { showShanten: false, timerEnabled: false, showUkeire: false },
          shanten: { timerEnabled: false },
          scoring: { exactFu: true },
          locale: 'ja',
        },
        version: 3,
      }),
    )
    const { useSettings } = await import('./settingsStore')
    // the version was deliberately left at 3 when those two sections were dropped: a bump would
    // discard the whole blob, costing every existing reader the settings they did choose. The
    // stale keys ride along on the state object (the merge spreads the blob wholesale) but are
    // off the `Settings` type and unread — what matters is that everything else still loads
    expect(useSettings.getState().scoring.exactFu).toBe(true)
    expect(useSettings.getState().locale).toBe('ja')
    expect(useSettings.getState().scoring.testHan).toBe(true)
  })

  it('loads a v3 blob still carrying the retired lab’s table override, and never reads it', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        state: {
          table: { global: {}, apps: { lab: { threats: 3 }, folding: { threats: 2 } } },
          locale: 'ja',
        },
        version: 3,
      }),
    )
    const { useSettings } = await import('./settingsStore')
    const { resolveTableSettings } = await import('./tableSettings')
    const table = useSettings.getState().table
    expect(useSettings.getState().locale).toBe('ja')
    expect(resolveTableSettings('folding', table).threats).toBe(2)
    expect(resolveTableSettings('match', table).threats).toBe(1)
  })

  it('leaves a blob written before folding EV grading existed on its new defaults', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        state: { folding: { feedbackAtEnd: true } },
        version: 3,
      }),
    )
    const { useSettings } = await import('./settingsStore')
    const { FOLD_EV_BANDS } = await import('../table/evGrade')
    const folding = useSettings.getState().folding
    expect(folding.objective).toBe('loss')
    expect(folding.feedbackAtEnd).toBe(true)
    expect(folding.evGrading).toBe(false)
    expect(folding.evModel).toBe('houou')
    expect(folding.evBands).toEqual(FOLD_EV_BANDS)
  })

  it('defaults efficiency EV grading off, and merges a stale pre-existing blob key harmlessly', async () => {
    // this section existed once with a different shape (`showShanten`/`timerEnabled`/`showUkeire`)
    // and was removed; a blob from that era carries those keys under the same name
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        state: { efficiency: { showShanten: true, timerEnabled: true } },
        version: 3,
      }),
    )
    const { useSettings } = await import('./settingsStore')
    const { PUSH_EV_BANDS } = await import('../table/evGrade')
    const efficiency = useSettings.getState().efficiency
    expect(efficiency.soloObjective).toBe('classic')
    expect(efficiency.objective).toBe('push')
    expect(efficiency.evGrading).toBe(false)
    expect(efficiency.evModel).toBe('houou')
    expect(efficiency.evBands).toEqual(PUSH_EV_BANDS)
  })

  it('migrates retired v3 selection to Heuristic without losing preferences or distinct bands', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({
        version: 3,
        state: {
          advanced: true,
          sanma: true,
          locale: 'it',
          folding: {
            feedbackAtEnd: true,
            evGrading: true,
            evModel: 'statistical',
            evBands: { statistical: { near: 12, wrong: 34 }, houou: { near: 56, wrong: 78 } },
          },
          efficiency: {
            evGrading: false,
            evModel: 'statistical',
            evBands: { statistical: { near: 99, wrong: 111 } },
          },
        },
      }),
    )
    const { useSettings } = await import('./settingsStore')
    const { PUSH_EV_BANDS } = await import('../table/evGrade')
    const state = useSettings.getState()
    expect(state).toMatchObject({ advanced: true, sanma: true, locale: 'it' })
    expect(state.folding).toMatchObject({
      feedbackAtEnd: true,
      evGrading: true,
      evModel: 'houou',
      evBands: { statistical: { near: 12, wrong: 34 }, houou: { near: 56, wrong: 78 } },
    })
    expect(state.efficiency.evModel).toBe('houou')
    expect(state.efficiency.evGrading).toBe(false)
    expect(state.efficiency.evBands.houou).toEqual(PUSH_EV_BANDS.houou)
    state.update('folding', { evModel: 'statistical' })
    expect(useSettings.getState().folding.evModel).toBe('houou')
  })

  it('bumps persist version to 3', async () => {
    const { useSettings } = await import('./settingsStore')
    expect(useSettings.persist.getOptions().version).toBe(3)
  })

  it('leaves a blob written before the pacing fields existed on their new defaults', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({ state: { locale: 'ja' }, version: 3 }),
    )
    const { useSettings, DEFAULT_BOT_DELAY } = await import('./settingsStore')
    const state = useSettings.getState()
    expect(state.locale).toBe('ja')
    // `null` is "never chosen", the `tileScale` idiom: the shipped default can move later without
    // overriding anyone's stored 0
    expect(state.botDelay).toBeNull()
    expect(state.boardAnimation).toBe(true)
    expect(DEFAULT_BOT_DELAY).toBe(1000)
  })

  it('keeps a chosen 0 delay rather than reading it as never chosen', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({ state: { botDelay: 0, boardAnimation: false }, version: 3 }),
    )
    const { useSettings } = await import('./settingsStore')
    expect(useSettings.getState().botDelay).toBe(0)
    expect(useSettings.getState().boardAnimation).toBe(false)
  })

  it('keeps right-click discard off for existing installs and persists an explicit opt-in', async () => {
    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({ version: 3, state: { theme: 'dark' } }),
    )
    const { useSettings } = await import('./settingsStore')
    expect(useSettings.getState().rightClickTsumogiri).toBe(false)
    useSettings.getState().setRightClickTsumogiri(true)
    vi.resetModules()
    const { useSettings: reloaded } = await import('./settingsStore')
    expect(reloaded.getState()).toMatchObject({ rightClickTsumogiri: true, theme: 'dark' })
  })

  it('kiriageMangan defaults off at the top level and survives a persist round-trip', async () => {
    const { useSettings } = await import('./settingsStore')
    expect(useSettings.getState().kiriageMangan).toBe(false)
    useSettings.getState().setKiriageMangan(true)
    expect(useSettings.getState().kiriageMangan).toBe(true)

    localStorage.setItem(
      'riichi-trainer-settings',
      JSON.stringify({ state: { kiriageMangan: true }, version: 3 }),
    )
    vi.resetModules()
    const { useSettings: reloaded } = await import('./settingsStore')
    expect(reloaded.getState().kiriageMangan).toBe(true)
  })
})

describe('useAdvancedSettings', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.resetModules()
  })

  it('no longer exposes showWall, while showTsumogiri/aka/exactFu still resolve', async () => {
    const { useAdvancedSettings } = await import('./useAdvancedSettings')
    const { result } = renderHook(() => useAdvancedSettings())
    expect(result.current).not.toHaveProperty('showWall')
    expect(result.current.showTsumogiri).toBe(false) // advanced is off by default
    expect(result.current.aka).toBe(true) // aka's default is true regardless of advanced
    expect(result.current.exactFu).toBe(false)
  })

  it('evGrading resolves off unless both advanced and the folding setting are on', async () => {
    const { useSettings } = await import('./settingsStore')
    const { useAdvancedSettings } = await import('./useAdvancedSettings')
    useSettings.getState().update('folding', { evGrading: true })
    expect(renderHook(() => useAdvancedSettings()).result.current.evGrading).toBe(false)
    useSettings.getState().setAdvanced(true)
    expect(renderHook(() => useAdvancedSettings()).result.current.evGrading).toBe(true)
  })

  it('efficiencyEvGrading resolves independently of folding’s own evGrading', async () => {
    const { useSettings } = await import('./settingsStore')
    const { useAdvancedSettings } = await import('./useAdvancedSettings')
    useSettings.getState().setAdvanced(true)
    useSettings.getState().update('efficiency', { evGrading: true })
    expect(renderHook(() => useAdvancedSettings()).result.current.efficiencyEvGrading).toBe(true)
    expect(renderHook(() => useAdvancedSettings()).result.current.evGrading).toBe(false)
  })
})
