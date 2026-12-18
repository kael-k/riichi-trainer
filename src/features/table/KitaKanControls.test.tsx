import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { parseTenhou } from '../../core/tiles'
import '../i18n'
import { KitaKanControls, kitaKanVisible } from './KitaKanControls'

const props = {
  sanma: false,
  hand: parseTenhou('111m9s'),
  drawn: parseTenhou('1m')[0],
  melds: [{ kind: 'pon' as const, tiles: parseTenhou('999s') }],
  canAct: true,
  onKita: vi.fn(),
  onKan: vi.fn(),
  onKakan: vi.fn(),
}

describe('KitaKanControls', () => {
  it('offers ankan and kakan with one live tile left, but neither with an empty live wall', () => {
    const { rerender } = render(<KitaKanControls {...props} wallLeft={1} />)
    expect(kitaKanVisible({ ...props, wallLeft: 1 })).toBe(true)
    expect(screen.getAllByRole('button', { name: /Kan/ })).toHaveLength(2)

    rerender(<KitaKanControls {...props} wallLeft={0} />)
    expect(kitaKanVisible({ ...props, wallLeft: 0 })).toBe(false)
    expect(screen.queryAllByRole('button')).toHaveLength(0)
  })

  it('renders Kita when the only North is drawn, and updates after the replacement', () => {
    const onKita = vi.fn()
    const draw = parseTenhou('4z')[0]
    const state = { ...props, sanma: true, hand: parseTenhou('19m'), drawn: draw, wallLeft: 20 }
    const { rerender } = render(<KitaKanControls {...state} onKita={onKita} />)
    expect(kitaKanVisible(state)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Kita' }))
    expect(onKita).toHaveBeenCalledOnce()

    const after = { ...state, drawn: parseTenhou('1p')[0] }
    rerender(<KitaKanControls {...after} onKita={onKita} />)
    expect(kitaKanVisible(after)).toBe(false)
    expect(screen.queryByRole('button', { name: 'Kita' })).not.toBeInTheDocument()
  })

  it('does not let a suspended or riichi-locked hand extract a held North', () => {
    const held = { ...props, sanma: true, hand: parseTenhou('4z'), wallLeft: 20 }
    const { rerender } = render(<KitaKanControls {...held} drawn={undefined} />)
    expect(screen.queryByRole('button', { name: 'Kita' })).not.toBeInTheDocument()

    rerender(<KitaKanControls {...held} canAct={false} drawn={parseTenhou('4z')[0]} />)
    expect(screen.queryByRole('button', { name: 'Kita' })).not.toBeInTheDocument()

    rerender(<KitaKanControls {...held} riichiLocked />)
    expect(screen.queryByRole('button', { name: 'Kita' })).not.toBeInTheDocument()

    rerender(<KitaKanControls {...held} riichiLocked drawn={parseTenhou('4z')[0]} />)
    expect(screen.getByRole('button', { name: 'Kita' })).toBeVisible()
  })

  it('offers Kita with one live tile but not after the last live draw', () => {
    const sanma = { ...props, sanma: true, hand: parseTenhou('19m'), drawn: parseTenhou('4z')[0] }
    const { rerender } = render(<KitaKanControls {...sanma} wallLeft={1} />)
    expect(kitaKanVisible({ ...sanma, wallLeft: 1 })).toBe(true)
    expect(screen.getByRole('button', { name: 'Kita' })).toBeVisible()

    rerender(<KitaKanControls {...sanma} wallLeft={0} />)
    expect(kitaKanVisible({ ...sanma, wallLeft: 0 })).toBe(false)
    expect(screen.queryByRole('button', { name: 'Kita' })).not.toBeInTheDocument()
  })
})
