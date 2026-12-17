import { beforeEach, describe, expect, it } from 'vitest'
import { useLog } from './log'

describe('log undo history', () => {
  beforeEach(() => useLog.getState().clear())

  it('records each decision even when several rows are written before a render', () => {
    const { log, undo } = useLog.getState()
    log({ key: 'log.dealt', situation: 'dealt' })
    log({ key: 'log.replay', situation: 'replay' })
    log({ key: 'log.shanten.result', situation: 'hand=A' })
    log({ key: 'log.shanten.result', situation: 'hand=B' })
    log({ key: 'log.rewound' })

    expect(undo()).toBe('hand=B')
    expect(undo()).toBe('hand=A')
    expect(undo()).toBeUndefined()
    expect(useLog.getState().entries.map((entry) => entry.situation)).toEqual([
      'dealt',
      'replay',
      'hand=A',
      'hand=B',
      undefined,
      undefined,
      undefined,
    ])
  })

  it('clears prior undo targets even if a new answer immediately follows', () => {
    const { log, clear, undo } = useLog.getState()
    log({ key: 'log.shanten.result', situation: 'hand=A' })
    clear()
    log({ key: 'log.shanten.result', situation: 'hand=B' })

    expect(undo()).toBe('hand=B')
    expect(undo()).toBeUndefined()
    expect(useLog.getState().entries.map((entry) => entry.key)).toEqual([
      'log.shanten.result',
      'log.wentBack',
    ])
  })
})
