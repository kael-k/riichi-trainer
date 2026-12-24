import { describe, expect, it } from 'vitest'
import {
  resolveSeatConfig,
  resolveTableSettings,
  TABLE_DEFAULTS,
  withSeatEv,
  type SeatConfig,
  type TableApp,
} from './tableSettings'

const APPS: TableApp[] = ['efficiency', 'efficiencySolo', 'folding', 'scoring', 'match']

describe('resolveTableSettings', () => {
  it('returns the app defaults untouched when both layers are empty', () => {
    expect(resolveTableSettings('folding', { global: {}, apps: {} })).toEqual(
      TABLE_DEFAULTS.folding,
    )
  })

  it('applies a global override to every app', () => {
    expect(resolveTableSettings('folding', { global: { threats: 2 }, apps: {} }).threats).toBe(2)
    expect(resolveTableSettings('scoring', { global: { threats: 2 }, apps: {} }).threats).toBe(2)
  })

  it('lets a per-app override win over the global layer, for that app only', () => {
    const table = { global: { threats: 2 }, apps: { folding: { threats: 3 } } }
    expect(resolveTableSettings('folding', table).threats).toBe(3)
    expect(resolveTableSettings('scoring', table).threats).toBe(2)
  })

  it('inherits a key absent from both layers', () => {
    const resolved = resolveTableSettings('efficiency', {
      global: { showOpponentHands: true },
      apps: {},
    })
    expect(resolved.showOpponentHands).toBe(true)
  })

  it('resolves every field for every TableApp', () => {
    for (const app of APPS) {
      const resolved = resolveTableSettings(app, { global: {}, apps: {} })
      expect(resolved.opponentWins).toBeDefined()
      expect(resolved.threats).toBeDefined()
      expect(resolved.showOpponentHands).toBeDefined()
    }
  })

  it('matches the shipped folding defaults', () => {
    expect(TABLE_DEFAULTS.folding.threats).toBe(1)
    expect(TABLE_DEFAULTS.folding.opponentWins).toBe(false)
  })

  it('does not let an app override leak into a sibling app', () => {
    const table = { global: {}, apps: { efficiency: { showOpponentHands: true } } }
    expect(resolveTableSettings('efficiency', table).showOpponentHands).toBe(true)
    expect(resolveTableSettings('scoring', table).showOpponentHands).toBe(false)
  })
})

describe('resolveSeatConfig', () => {
  it('resolves old EV seat selections to Heuristic while retaining configured objectives', () => {
    const config: SeatConfig = {
      modes: ['manual', 'ev', 'ev'],
      ev: [
        undefined,
        { model: 'statistical', objective: 'points' },
        { model: 'houou', objective: 'placement' },
      ],
    }
    expect(resolveSeatConfig(config, 3, 0).ev).toEqual([
      { model: 'houou', objective: 'placement' },
      { model: 'houou', objective: 'points' },
      { model: 'houou', objective: 'placement' },
    ])
    expect(config.ev?.[1]?.model).toBe('statistical')
    expect(withSeatEv(config.ev, 1, { objective: 'placement' })[1]).toEqual({
      model: 'houou',
      objective: 'placement',
    })
  })

  it('puts every seat on efficiency but the default seat, with no configuration at all', () => {
    expect(resolveSeatConfig(null, 4, 2).modes).toEqual([
      'efficiency',
      'efficiency',
      'manual',
      'efficiency',
    ])
  })

  it('keeps a second manual seat alongside the default one', () => {
    const config: SeatConfig = { modes: ['efficiency', 'manual', 'manual', 'efficiency'] }
    expect(resolveSeatConfig(config, 4, 2).modes).toEqual(config.modes)
  })

  it('honours the default seat being given away, as long as another seat stays manual', () => {
    // the graded seat number itself never moves with the config — resolveSeatConfig only
    // ever fills in modes, it does not decide which seat is graded
    const config: SeatConfig = { modes: ['efficiency', 'manual', 'efficiency', 'efficiency'] }
    expect(resolveSeatConfig(config, 4, 0).modes).toEqual(config.modes)
  })

  it('forces the default seat back to manual when the config leaves nobody manual at all', () => {
    const config: SeatConfig = { modes: ['efficiency', 'efficiency', 'efficiency', 'efficiency'] }
    expect(resolveSeatConfig(config, 4, 2).modes).toEqual([
      'efficiency',
      'efficiency',
      'manual',
      'efficiency',
    ])
  })
})
