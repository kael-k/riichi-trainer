import { fireEvent, render, screen, within } from '@testing-library/react'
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
