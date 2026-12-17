import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useSessionStats } from './useSessionStats'

afterEach(() => vi.restoreAllMocks())

it('counts an overlapping manual and drawer pause only once', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
  const { result } = renderHook(useSessionStats)
  act(() => result.current.startClock())
  clock.mockReturnValue(150)
  act(() => result.current.togglePause())
  clock.mockReturnValue(200)
  act(() => result.current.setLogPaused(true))
  clock.mockReturnValue(250)
  act(() => result.current.setLogPaused(false))
  expect(result.current.paused).toBe(true)
  expect(result.current.elapsedNow()).toBe(50)

  clock.mockReturnValue(300)
  act(() => result.current.togglePause())
  clock.mockReturnValue(325)
  expect(result.current.paused).toBe(false)
  expect(result.current.elapsedNow()).toBe(75)
})

it('restarts the clock beneath an open drawer without counting covered time', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
  const { result } = renderHook(useSessionStats)
  act(() => result.current.startClock())
  clock.mockReturnValue(150)
  act(() => {
    result.current.togglePause()
    result.current.setLogPaused(true)
  })

  clock.mockReturnValue(200)
  act(() => result.current.startClock())
  clock.mockReturnValue(275)
  expect(result.current.paused).toBe(true)
  expect(result.current.elapsedNow()).toBe(0)

  act(() => result.current.setLogPaused(false))
  clock.mockReturnValue(325)
  expect(result.current.paused).toBe(false)
  expect(result.current.elapsedNow()).toBe(50)
})
