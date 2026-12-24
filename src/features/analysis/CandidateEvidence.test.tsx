import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { analyzeDiscards, captureDiscardAnalysis } from '../../core/discardAnalysis'
import { handFromTenhou } from '../../core/hand'
import { createMatch } from '../../core/match'
import { createRound, seatView } from '../../core/round'
import { parseTenhou } from '../../core/tiles'
import i18n from '../i18n'
import { CandidateEvidence } from './CandidateEvidence'
import type { DiscardComparison } from './comparison'

function position(sanma = false, dealer = 0) {
  const options = {
    aka: true,
    sanma,
    calls: true,
    wins: true,
    riichi: true,
    match: createMatch(sanma),
  }
  options.match.dealer = dealer
  const state = createRound([], sanma ? 3 : 4, options, 'comparison')
  const hand = '123789p123789s05p'
  const own = state.players[0]
  own.hand = handFromTenhou(hand)
  own.concealed = parseTenhou(hand)
  own.drawn = own.concealed.at(-1)
  state.liveWall.length = state.players.length
  state.turn = 8
  state.visible = new Uint8Array(34)
  state.doraIndicators = parseTenhou('1z')
  state.visible[state.doraIndicators[0].id]++
  const view = seatView(state, options, 0)
  const tile = parseTenhou('5p')[0]
  const threat = { seat: 1, discards: [parseTenhou('2p')[0].id], passed: [], riichiTurn: 6 }
  const publicView = {
    ...view,
    players: view.players.map((p, i) => ({ ...p, riichi: i === 1 })),
    threats: [threat],
  }
  const snapshot = captureDiscardAnalysis(publicView)
  const candidate = analyzeDiscards(snapshot.view).candidates.find(
    (c) => c.tile.id === tile.id && !c.tile.red,
  )!
  const comparison: DiscardComparison = { snapshot, tile, mode: 'risk', threats: [1] }
  return { candidate, comparison }
}

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('en')
})
const open = async (summary: HTMLElement) => {
  const element = summary.closest('details')!
  await act(async () => {
    element.open = true
    fireEvent(element, new Event('toggle'))
  })
  await waitFor(() => expect(element).toHaveAttribute('open'))
}

describe('candidate evidence', () => {
  it('distinguishes the riichi cohort from missing full-table prices and the priced subset', () => {
    const { candidate, comparison } = position()
    render(<CandidateEvidence candidate={candidate} comparison={comparison} />)
    expect(screen.getByText('Declared-riichi group only')).toBeVisible()
    expect(screen.getByText('All opponents')).toBeVisible()
    expect(screen.getByText('Priced opponents only')).toBeVisible()
    expect(screen.getByText(/Unpriced seats:/)).toHaveTextContent(/not assumed safe/)
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    expect(screen.getByText(/Both projections count own draws only/)).toBeVisible()
  })

  it('does not tell the solo learner they have opponents or risk estimates', () => {
    const { candidate, comparison } = position()
    render(<CandidateEvidence candidate={candidate} comparison={{ ...comparison, solo: true }} />)
    expect(screen.queryByText('Immediate defense')).not.toBeInTheDocument()
    expect(screen.queryByText('Initial-discard sensitivity')).not.toBeInTheDocument()
    expect(screen.getByText('Solo self-draw win')).toBeVisible()
  })

  it('opens per-seat wait evidence in sanma, separating geometry and legal risk', async () => {
    const { candidate, comparison } = position(true)
    render(<CandidateEvidence candidate={candidate} comparison={comparison} />)
    expect(screen.queryByText('Sanma provisional shape prior')).not.toBeInTheDocument()
    const seat = screen.getByText(/S · Half suji/)
    await open(seat)
    expect(await screen.findByText('Sanma provisional shape prior')).toBeVisible()
    expect(screen.getByText('Structural wait risk')).toBeVisible()
    await open(screen.getByText('Modeled wait hypotheses'))
    expect(await screen.findByText('Ryanmen')).toBeVisible()
    await open(screen.getByText('Ryanmen'))
    expect(await screen.findAllByText(/Would wait on/)).not.toHaveLength(0)
  })

  it('rotates winds from the actual dealer and renders tiny nonzero risk as nonzero', async () => {
    const { candidate, comparison } = position(true, 1)
    candidate.opponents[0].modeledLegalRonRisk.value = 0.000001
    render(<CandidateEvidence candidate={candidate} comparison={comparison} />)
    const seat = screen.getByText(/E · Half suji/)
    await open(seat)
    expect(screen.getAllByText('<0.01%').length).toBeGreaterThan(0)
    expect(screen.queryByText(/\{\{/)).not.toBeInTheDocument()
  })

  it('exposes public open-hand cues as heuristic weights rather than probabilities', async () => {
    const { candidate, comparison } = position()
    candidate.opponents[0].openRead = {
      tenpai: 0.8,
      openMelds: 3,
      yakuhaiHan: 1,
      visibleDora: 2,
      flush: { suit: 'p', confidence: 0.8, honoursMelded: true },
    }
    render(<CandidateEvidence candidate={candidate} comparison={comparison} />)
    await open(screen.getByText(/S · Half suji/))
    await open(await screen.findByText('Public open-hand cues'))
    expect(
      await screen.findByText(/Flush cue \(heuristic weight, not a probability\)/),
    ).toBeVisible()
    expect(screen.getByText('Honours exposed; chinitsu ruled out')).toBeVisible()
  })

  it.each([
    ['it', 'Efficienza e attacco'],
    ['ja', '牌効率・攻撃'],
    ['zh', '牌效与进攻'],
  ] as const)('renders localized evidence (%s)', async (locale, heading) => {
    await i18n.changeLanguage(locale)
    const { candidate, comparison } = position()
    render(<CandidateEvidence candidate={candidate} comparison={comparison} />)
    expect(screen.getByText(heading)).toBeVisible()
  })
})
