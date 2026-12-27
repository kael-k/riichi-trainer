import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, afterAll, expect, it, vi } from 'vitest'
import { beginTurn, createRound } from '../../core/round'
import { createMatch } from '../../core/match'
import type { DiscardAnalysis } from '../../core/discardAnalysis'
import { discardAnalysisSnapshotOf } from '../../core/table'
import '../i18n'
import { CompareDiscardsButton } from './DiscardComparisonDialog'
import type { DiscardComparison } from './comparison'
import { requestDiscardAnalysis } from './discardAnalysisClient'

vi.mock('./discardAnalysisClient', () => ({
  requestDiscardAnalysis: vi.fn(),
  settledDiscardAnalysis: () => undefined,
}))
// jsdom does not implement the native top layer. Browser tests use the real dialog.
beforeAll(() => {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false
      },
    },
  })
})
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
})
const request = vi.mocked(requestDiscardAnalysis)
const empty: DiscardAnalysis = {
  version: 1,
  model: 'heuristic',
  ruleset: 'yonma',
  calibration: 'uncalibrated',
  candidates: [],
}
function decision(seed: string): DiscardComparison {
  const options = {
    sanma: false,
    aka: false,
    match: createMatch(false),
    calls: false,
    riichi: false,
    wins: false,
  }
  const round = createRound([], 1, options, seed)
  beginTurn(round, options)
  const snapshot = discardAnalysisSnapshotOf({ round, options }, 0)!
  return { snapshot, tile: snapshot.view.drawn!, mode: 'classicEfficiency', solo: true }
}
function open() {
  fireEvent.click(screen.getByRole('button', { name: 'Compare discards' }))
}
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})
it('requests only after opening and discards late replies if a different record replaces this row', async () => {
  let resolve!: (data: DiscardAnalysis) => void
  request.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const first = decision('old'),
    next = decision('new')
  const view = render(<CompareDiscardsButton comparison={first} />)
  expect(request).not.toHaveBeenCalled()
  open()
  expect(request).toHaveBeenCalledWith(first.snapshot, false)
  expect(screen.getByRole('status')).toHaveTextContent('Analyzing')
  view.rerender(<CompareDiscardsButton comparison={next} />)
  await act(async () => resolve(empty))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(request).toHaveBeenCalledTimes(1)
})
it('keeps a worker failure distinct from no options and lets the learner retry the same public decision', async () => {
  request.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(empty)
  const d = decision('retry')
  render(<CompareDiscardsButton comparison={d} />)
  open()
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('No legal discard to compare.')).toBeVisible()
  expect(request.mock.calls).toEqual([
    [d.snapshot, false],
    [d.snapshot, false],
  ])
})
