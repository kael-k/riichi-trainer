import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WIDE_QUERY } from '../components/tiles/BoardStage'
import { EfficiencySoloPage } from '../features/efficiency-solo/EfficiencySoloPage'
import '../features/i18n'
import { ShantenPage } from '../features/shanten/ShantenPage'

function viewport(docked: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: docked && query === WIDE_QUERY,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }))
}

const pause = () => screen.getByRole('button', { name: 'Pause timer', exact: true })
const resume = () => screen.getByRole('button', { name: 'Resume timer', exact: true })
const closeDrawer = () => fireEvent.keyDown(document, { key: 'Escape' })

function openDrawer() {
  fireEvent.click(screen.getByRole('button', { name: 'Show log', exact: true }))
  expect(screen.getByTestId('log-drawer')).toBeInTheDocument()
}

const pages = [
  ['Shanten', '/shanten?hand=1122334455667m', ShantenPage],
  ['Efficiency Solo', '/efficiency-solo?wall=1234m56789p1122s4z&sanma=0', EfficiencySoloPage],
] as const

beforeEach(() => viewport(false))
afterEach(() => vi.unstubAllGlobals())

describe.each(pages)('%s log timer', (_, route, Page) => {
  const loadPage = () =>
    render(
      <MemoryRouter initialEntries={[route]}>
        <Page />
      </MemoryRouter>,
    )

  it('pauses only during a covering drawer and does not lift a manual pause', () => {
    loadPage()
    expect(pause()).toBeInTheDocument()

    openDrawer()
    expect(resume()).toBeInTheDocument()
    closeDrawer()
    expect(pause()).toBeInTheDocument()

    fireEvent.click(pause())
    openDrawer()
    expect(resume()).toBeInTheDocument()
    closeDrawer()
    expect(screen.queryByTestId('log-drawer')).not.toBeInTheDocument()
    expect(resume()).toBeInTheDocument()
    fireEvent.click(resume())
    expect(pause()).toBeInTheDocument()
  })

  it('keeps the timer running beside the docked desktop panel', () => {
    viewport(true)
    loadPage()
    expect(screen.getByTestId('session-panel')).toBeInTheDocument()
    expect(screen.queryByTestId('log-drawer')).not.toBeInTheDocument()
    expect(pause()).toBeInTheDocument()
  })
})

it('does not reveal a stopped Shanten hand when the drawer closes', () => {
  const [, route, Page] = pages[0]
  render(
    <MemoryRouter initialEntries={[route]}>
      <Page />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByRole('button', { name: 'New hand', exact: true }))
  const reveal = () => screen.getByRole('button', { name: 'Reveal hand', exact: true })
  expect(reveal()).toBeInTheDocument()
  openDrawer()
  closeDrawer()
  expect(reveal()).toBeInTheDocument()
  fireEvent.click(reveal())
  expect(pause()).toBeInTheDocument()
})
