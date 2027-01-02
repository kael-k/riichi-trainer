import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { completeWall } from '../../core/wall'
import { useLog } from '../../store/log'
import '../i18n'
import { useSettings } from '../settings/settingsStore'
import { ScoringPage } from './ScoringPage'
import { encodeScoringWallUrl } from './scoringUrl'

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }))
  useSettings.getState().update('scoring', {
    table: true,
    testHan: true,
    testFu: true,
    testPoints: false,
  })
})
afterEach(() => vi.unstubAllGlobals())

async function openScoring(query: string) {
  render(
    <MemoryRouter initialEntries={['/scoring?' + query]}>
      <ScoringPage />
    </MemoryRouter>,
  )
  await screen.findByRole('button', { name: 'Check answer' })
  return within(screen.getByTestId('centre-panel'))
}

async function openWall(seed: string) {
  return openScoring(
    encodeScoringWallUrl(completeWall([], false, true, seed), {
      sanma: false,
      aka: true,
      kiriageMangan: false,
    }),
  )
}

describe('scoring with the table visible', () => {
  it.each([
    ['Ron', '', '1', '30'],
    ['Tsumo', '&flags=tsumo', '2', '20'],
  ])(
    'names %s on a pinned pinfu hand, then accepts its han and fu',
    async (method, flags, han, fu) => {
      const centre = await openScoring('hand=123456m234789p55s&win=4p&seat=S' + flags)
      expect(centre.getByText(method, { exact: true })).toBeInTheDocument()

      fireEvent.change(screen.getByRole('spinbutton', { name: 'Han' }), { target: { value: han } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Fu' }), { target: { value: fu } })
      fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
      expect(
        useLog.getState().entries.find((e) => e.key === 'log.scoring.result')?.params,
      ).toMatchObject({ correct: true })
    },
  )

  it('keeps the pinned Ippatsu clue alongside the win method', async () => {
    const centre = await openScoring('hand=123456m234789p55s&win=4p&seat=S&flags=riichi-ippatsu')
    expect(centre.getByText('Ron', { exact: true })).toBeInTheDocument()
    expect(centre.getByText('Ippatsu', { exact: true })).toBeInTheDocument()
  })

  it('shows a real Ippatsu despite opponents opening before riichi', async () => {
    // The finished board omits calls' times; both recorded calls predate North's
    // riichi, and East deals into the winner before North discards again.
    const centre = await openWall('scoring-ippatsu-0')
    expect(screen.getAllByTestId('seat-calls')).not.toHaveLength(0)
    expect(centre.getByText('Ippatsu', { exact: true })).toBeInTheDocument()
    expect(centre.queryByText('No ippatsu', { exact: true })).not.toBeInTheDocument()
  })

  it('shows when a call on the declaration discard cancelled Ippatsu', async () => {
    // East self-draws on its first turn after declaring, but South called the declaration
    // discard. Its final open meld alone would not show when that call happened.
    const centre = await openWall('scoring-ippatsu-72')
    expect(screen.getAllByTestId('seat-calls')).not.toHaveLength(0)
    expect(centre.getByText('No ippatsu', { exact: true })).toBeInTheDocument()
    expect(centre.queryByText('Ippatsu', { exact: true })).not.toBeInTheDocument()
  })

  it('shows No ippatsu when a call removed a later discard from the winner’s river', async () => {
    // The ronned hand's latest visible discard is still turned sideways, but East has taken
    // another turn: West called its later discard before dealing in on the next throw.
    const centre = await openWall('scoring-ippatsu-81')
    expect(centre.getByText('No ippatsu', { exact: true })).toBeInTheDocument()
  })

  it('shows No ippatsu when the riichi mark moved to a later discard', async () => {
    // South claimed the declaration tile. The next East discard carries the sideways mark,
    // although East does not self-draw until its second turn after declaring.
    const centre = await openWall('scoring-ippatsu-349')
    expect(centre.getByText('No ippatsu', { exact: true })).toBeInTheDocument()
  })

  it.each([
    ['scoring-ippatsu-1', true],
    ['scoring-ippatsu-94', false],
  ])(
    'leaves win method and Ippatsu to board reading on an unambiguous wall (%s)',
    async (seed, ron) => {
      const centre = await openWall(seed)
      expect(centre.queryByText(/^(Ron|Tsumo|(?:No )?ippatsu)$/i)).not.toBeInTheDocument()
      const ringInRiver = screen
        .getAllByTestId('river')
        .some((river) => river.querySelector('.outline-red-500') !== null)
      expect(ringInRiver).toBe(ron)
    },
  )
})

describe('physical winning five', () => {
  it('still separates the only red five on a legacy kind-only hand link', async () => {
    await openScoring('hand=123406m234789p55s&win=5m&flags=tsumo')
    expect(
      screen.getByTestId('hand-strip').querySelector('.outline-red-500 use[href="#tile-0m"]'),
    ).not.toBeNull()
  })

  it.each([
    { seed: 61, method: 'tsumo', win: '5m', held: '0m', han: 2, fu: 30 },
    { seed: 61, method: 'tsumo', win: '0m', held: '5m', han: 2, fu: 30 },
    { seed: 23, method: 'ron', win: '5p', held: '0p', han: 3, fu: 40 },
    { seed: 138, method: 'ron', win: '0s', held: '5s', han: 2, fu: 30 },
  ])(
    'rings $win on $method while keeping $held in hand',
    async ({ seed, method, win, held, han, fu }) => {
      const wall = completeWall([], false, true, 'red-identity-audit-' + seed)
      if (win === '0m') {
        // Swap the redness of East's two fives without changing the shape or the aka count.
        wall[52] = { ...wall[52], red: false }
        wall[89] = { ...wall[89], red: true }
      }
      await openScoring(
        encodeScoringWallUrl(wall, { sanma: false, aka: true, kiriageMangan: false }),
      )

      const face = (code: string) => `use[href="#tile-${code}"]`
      const hand = screen.getByTestId('hand-strip')
      if (method === 'tsumo') {
        expect(hand.querySelector('.outline-red-500')?.querySelector(face(win))).toBeTruthy()
      } else {
        const riverRing = screen
          .getAllByTestId('river')
          .map((r) => r.querySelector('.outline-red-500'))
          .find(Boolean)
        expect(riverRing?.parentElement?.querySelector(face(win))).toBeTruthy()
        expect(hand.querySelector(face(win))).toBeNull()
      }
      expect(hand.querySelector(face(held))).not.toBeNull()

      // With no table both methods must separate the physical winning five beside the hand.
      act(() => useSettings.getState().update('scoring', { table: false }))
      const ring = screen.getByTestId('board-area').querySelector('.outline-red-500')
      expect(ring?.querySelector(face(win))).toBeTruthy()
      expect(ring?.parentElement?.querySelector(face(held))).toBeTruthy()
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Han' }), { target: { value: han } })
      fireEvent.change(screen.getByRole('spinbutton', { name: 'Fu' }), { target: { value: fu } })
      fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
      expect(
        useLog.getState().entries.find((e) => e.key === 'log.scoring.result')?.params,
      ).toMatchObject({ correct: true })
    },
  )
})

it('offers every model in the generator settings and preserves the displayed scoring question', async () => {
  useSettings.getState().update('scoring', { model: 'balanced' })
  await openScoring('hand=123456m234789p55s&win=4p&seat=S')
  fireEvent.click(screen.getByRole('button', { name: /^Settings$/ }))
  const picker = screen.getByRole('combobox', { name: 'Model' })
  expect(picker).toHaveValue('balanced')
  expect(
    within(picker)
      .getAllByRole('option')
      .map((item) => item.textContent),
  ).toEqual(['Balanced', 'Avoid Last', 'Play for First', 'Heuristic', 'Classic'])
  fireEvent.change(picker, { target: { value: 'play-for-first' } })
  expect(useSettings.getState().scoring.model).toBe('play-for-first')
  fireEvent.click(screen.getByRole('button', { name: /^Close$/ }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Han' }), { target: { value: '1' } })
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Fu' }), { target: { value: '30' } })
  fireEvent.click(screen.getByRole('button', { name: 'Check answer' }))
  expect(
    useLog.getState().entries.find((e) => e.key === 'log.scoring.result')?.params,
  ).toMatchObject({ correct: true })
  act(() => useSettings.getState().update('scoring', { model: 'balanced' }))
})
